import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import { cpus, constants as osConstants, setPriority, totalmem } from 'node:os'
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import {
  DEFAULT_LOCAL_AI_SETTINGS,
  LOCAL_AI_CATALOG,
  normalizeLocalAiSettings,
  recommendedCpuThreads,
  type LocalAiHardwareInfo,
  type LocalAiSettings,
  type LocalAiStatusView,
  type LocalAiTier,
  type LocalEngineStatus,
  type LocalModelDownloadStatus,
  type LocalModelState
} from '@shared/ai/local-ai'
import type { Logger } from '../observability/logger'
import { localHealthCheck, type LocalFetchFn, type LocalImageResizeFn } from './local-ai-client'

const execFileAsync = promisify(execFile)

const LLAMA_FALLBACK_ZIP_URLS: readonly string[] = [
  'https://ghfast.top/https://github.com/ggml-org/llama.cpp/releases/download/b5406/llama-b5406-bin-win-cpu-x64.zip',
  'https://gh-proxy.com/https://github.com/ggml-org/llama.cpp/releases/download/b5406/llama-b5406-bin-win-cpu-x64.zip',
  'https://github.com/ggml-org/llama.cpp/releases/download/b5406/llama-b5406-bin-win-cpu-x64.zip'
]

export type SpawnProcessFn = (
  command: string,
  args: readonly string[],
  options: Parameters<typeof spawn>[2]
) => ChildProcess

export interface LocalAiManagerOptions {
  readonly userDataDir: string
  readonly modelsDir: string
  readonly logger: Logger
  readonly clock?: () => number
  readonly onChanged?: (view: LocalAiStatusView) => void
  readonly openFolder?: (dirPath: string) => void
  readonly resizeImage?: LocalImageResizeFn
  readonly spawnFn?: SpawnProcessFn
  readonly fetchFn?: LocalFetchFn
  readonly healthCheckFn?: (port: number) => Promise<boolean>
}

interface DownloadTracker {
  status: LocalModelDownloadStatus
  downloadedBytes: number
  totalBytes: number
  progressPercent: number
  stageText?: string
  errorText?: string
  controller?: AbortController
}

export class LocalAiManager {
  private readonly settingsPath: string
  private readonly runtimeDir: string
  private readonly runtimeExePath: string
  private readonly clock: () => number
  private readonly spawnFn: SpawnProcessFn
  private readonly fetchFn: LocalFetchFn
  private readonly healthCheckFn: (port: number) => Promise<boolean>

  private settings: LocalAiSettings
  private engineStatus: LocalEngineStatus = 'stopped'
  private activeTier: LocalAiTier | null = null
  private activePort: number | undefined = undefined
  private activeChild: ChildProcess | null = null
  private activeRequests = 0
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private idleDeadlineAt: number | undefined = undefined
  private lastError: string | undefined = undefined
  private startPromise: Promise<number> | null = null
  private startPromiseTier: LocalAiTier | null = null
  private lastEmitAt = 0

  private readonly downloads: Record<LocalAiTier, DownloadTracker> = {
    lite: { status: 'not_installed', downloadedBytes: 0, totalBytes: 0, progressPercent: 0 },
    vl: { status: 'not_installed', downloadedBytes: 0, totalBytes: 0, progressPercent: 0 }
  }

  constructor(private readonly options: LocalAiManagerOptions) {
    this.settingsPath = join(options.userDataDir, 'local-ai.json')
    this.runtimeDir = join(options.modelsDir, 'runtime', 'llama')
    this.runtimeExePath = join(this.runtimeDir, 'llama-server.exe')
    this.clock = options.clock ?? (() => Date.now())
    this.spawnFn = options.spawnFn ?? ((cmd, args, opts) => spawn(cmd, [...args], opts ?? {}))
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init))
    this.healthCheckFn = options.healthCheckFn ?? ((port) => localHealthCheck(port, 1200, this.fetchFn))
    this.settings = this.loadSettings()
  }

  getSettings(): LocalAiSettings {
    return this.settings
  }

  getImageResizer(): LocalImageResizeFn | undefined {
    return this.options.resizeImage
  }

  getHardwareInfo(): LocalAiHardwareInfo {
    const totalMemoryGb = Math.round((totalmem() / (1024 * 1024 * 1024)) * 10) / 10
    const cpuCores = Math.max(1, cpus().length || 4)
    return {
      totalMemoryGb,
      cpuCores,
      recommendedThreads: recommendedCpuThreads(cpuCores),
      vlRecommended: totalMemoryGb >= 15
    }
  }

  isRuntimeInstalled(): boolean {
    return existsSync(this.runtimeExePath)
  }

  isModelInstalled(tier: LocalAiTier): boolean {
    const entry = LOCAL_AI_CATALOG[tier]
    const dir = join(this.options.modelsDir, entry.subDir)
    return entry.files.every((spec) => {
      const filePath = join(dir, spec.fileName)
      try {
        return existsSync(filePath) && statSync(filePath).size >= spec.minBytes
      } catch {
        return false
      }
    })
  }

  isReadyFor(tier: LocalAiTier): boolean {
    if (!this.settings.enabled) return false
    return this.isRuntimeInstalled() && this.isModelInstalled(tier)
  }

  shouldUseVlForImage(ocrText: string, userPrompt = ''): boolean {
    if (!this.isReadyFor('vl')) return false
    const mode = this.settings.visionMode
    if (mode === 'ocr_then_lite') return false
    if (mode === 'always_vl') return true

    const compactOcr = ocrText.replace(/\s+/g, '').trim()
    if (compactOcr.length < 12) return true
    if (/(图里有什么|图片里有什么|画面|照片里|长什么样|什么东西|识别物体|看图)/.test(userPrompt)) {
      return true
    }
    return false
  }

  getStatusView(): LocalAiStatusView {
    const runtimeInstalled = this.isRuntimeInstalled()
    const models: LocalModelState[] = (['lite', 'vl'] as const).map((tier) => {
      const entry = LOCAL_AI_CATALOG[tier]
      const tracker = this.downloads[tier]
      const installed = this.isModelInstalled(tier)
      const installedBytes = this.measureModelBytes(tier)
      const status: LocalModelDownloadStatus =
        tracker.status === 'downloading'
          ? 'downloading'
          : installed
            ? 'installed'
            : tracker.status === 'error'
              ? 'error'
              : 'not_installed'
      return {
        tier,
        modelId: entry.modelId,
        displayName: entry.displayName,
        summary: entry.summary,
        approxDiskMb: entry.approxDiskMb,
        approxRamMb: entry.approxRamMb,
        status,
        installedBytes,
        progressPercent: status === 'installed' ? 100 : tracker.progressPercent,
        downloadedBytes: tracker.downloadedBytes,
        totalBytes: tracker.totalBytes,
        ...(tracker.stageText ? { stageText: tracker.stageText } : {}),
        ...(tracker.errorText ? { errorText: tracker.errorText } : {})
      }
    })

    return {
      settings: this.settings,
      engine: {
        status: this.engineStatus,
        activeTier: this.activeTier,
        runtimeInstalled,
        ...(this.activePort !== undefined ? { port: this.activePort } : {}),
        ...(this.idleDeadlineAt !== undefined ? { idleDeadlineAt: this.idleDeadlineAt } : {}),
        activeRequests: this.activeRequests,
        ...(this.lastError ? { lastError: this.lastError } : {})
      },
      hardware: this.getHardwareInfo(),
      modelsDir: this.options.modelsDir,
      models
    }
  }

  async updateSettings(patch: Partial<LocalAiSettings>): Promise<LocalAiStatusView> {
    const next = normalizeLocalAiSettings({ ...this.settings, ...patch })
    const prev = this.settings
    this.settings = next
    this.saveSettings(next)

    if (!next.enabled && this.engineStatus !== 'stopped') {
      await this.unloadNow()
    } else if (
      next.idleUnloadMinutes !== prev.idleUnloadMinutes &&
      this.engineStatus === 'running' &&
      this.activeRequests === 0
    ) {
      this.scheduleIdleUnload()
    }

    this.emitChanged(true)
    return this.getStatusView()
  }

  async withEngine<T>(
    tier: LocalAiTier,
    fn: (port: number) => Promise<T>,
    onProgress?: (stage: string) => void
  ): Promise<T> {
    this.clearIdleTimer()
    this.activeRequests += 1
    try {
      const port = await this.ensureRunning(tier, onProgress)
      return await fn(port)
    } finally {
      this.activeRequests = Math.max(0, this.activeRequests - 1)
      if (this.activeRequests === 0 && this.engineStatus === 'running') {
        this.scheduleIdleUnload()
      }
      this.emitChanged(true)
    }
  }

  async ensureRunning(tier: LocalAiTier, onProgress?: (stage: string) => void): Promise<number> {
    if (!this.isReadyFor(tier)) {
      throw new Error('本地内置 AI 模型尚未安装或已关闭')
    }

    if (
      this.engineStatus === 'running' &&
      this.activeTier === tier &&
      this.activePort !== undefined &&
      this.activeChild &&
      !this.activeChild.killed
    ) {
      if (await this.healthCheckFn(this.activePort)) {
        return this.activePort
      }
      await this.unloadNow()
    }

    if (this.startPromise && this.startPromiseTier === tier) {
      return this.startPromise
    }

    if (this.engineStatus !== 'stopped' || this.activeChild) {
      await this.unloadNow()
    }

    const promise = this.startEngine(tier, onProgress)
    this.startPromise = promise
    this.startPromiseTier = tier
    try {
      return await promise
    } finally {
      if (this.startPromise === promise) {
        this.startPromise = null
        this.startPromiseTier = null
      }
    }
  }

  async unloadNow(): Promise<LocalAiStatusView> {
    this.clearIdleTimer()
    const child = this.activeChild
    this.activeChild = null
    this.activePort = undefined
    this.activeTier = null
    this.engineStatus = 'stopped'

    if (child && !child.killed) {
      await terminateProcess(child)
    }
    this.emitChanged(true)
    return this.getStatusView()
  }

  shutdown(): void {
    this.clearIdleTimer()
    for (const tier of ['lite', 'vl'] as const) {
      this.downloads[tier].controller?.abort()
    }
    const child = this.activeChild
    this.activeChild = null
    this.activePort = undefined
    this.activeTier = null
    this.engineStatus = 'stopped'
    if (child && !child.killed) {
      try {
        child.kill('SIGTERM')
      } catch {
        // 忽略退出终止异常
      }
      if (process.platform === 'win32' && child.pid) {
        try {
          spawn('taskkill', ['/F', '/T', '/PID', String(child.pid)], {
            detached: true,
            windowsHide: true,
            stdio: 'ignore'
          }).unref()
        } catch {
          // 忽略
        }
      }
    }
  }

  async downloadModel(tier: LocalAiTier): Promise<LocalAiStatusView> {
    const tracker = this.downloads[tier]
    if (tracker.status === 'downloading') {
      return this.getStatusView()
    }
    const controller = new AbortController()
    tracker.status = 'downloading'
    tracker.downloadedBytes = 0
    tracker.totalBytes = LOCAL_AI_CATALOG[tier].files.reduce((sum, f) => sum + f.approxBytes, 0)
    tracker.progressPercent = 1
    tracker.stageText = '准备下载环境…'
    tracker.errorText = undefined
    tracker.controller = controller
    this.emitChanged(true)

    void this.runDownload(tier, controller).catch(() => undefined)
    return this.getStatusView()
  }

  async cancelDownload(tier: LocalAiTier): Promise<LocalAiStatusView> {
    const tracker = this.downloads[tier]
    tracker.controller?.abort()
    tracker.controller = undefined
    tracker.status = this.isModelInstalled(tier) ? 'installed' : 'not_installed'
    tracker.stageText = undefined
    tracker.errorText = undefined
    tracker.progressPercent = this.isModelInstalled(tier) ? 100 : 0
    this.emitChanged(true)
    return this.getStatusView()
  }

  async removeModel(tier: LocalAiTier): Promise<LocalAiStatusView> {
    if (this.downloads[tier].status === 'downloading') {
      await this.cancelDownload(tier)
    }
    if (this.activeTier === tier && this.engineStatus !== 'stopped') {
      await this.unloadNow()
    }
    const entry = LOCAL_AI_CATALOG[tier]
    const dir = join(this.options.modelsDir, entry.subDir)
    try {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true })
      }
    } catch {
      // 删除异常不影响后续状态重建
    }
    this.downloads[tier] = {
      status: 'not_installed',
      downloadedBytes: 0,
      totalBytes: 0,
      progressPercent: 0
    }
    this.emitChanged(true)
    return this.getStatusView()
  }

  openModelsDir(): { readonly opened: boolean } {
    const dir = join(this.options.modelsDir, 'llm')
    try {
      mkdirSync(dir, { recursive: true })
      if (this.options.openFolder) {
        this.options.openFolder(dir)
        return { opened: true }
      }
      return { opened: false }
    } catch {
      return { opened: false }
    }
  }

  private async startEngine(tier: LocalAiTier, onProgress?: (stage: string) => void): Promise<number> {
    const entry = LOCAL_AI_CATALOG[tier]
    const modelDir = join(this.options.modelsDir, entry.subDir)
    const mainModel = join(modelDir, entry.files[0]!.fileName)
    const mmprojModel = entry.files[1] ? join(modelDir, entry.files[1].fileName) : undefined
    const threads =
      this.settings.cpuThreadLimit > 0
        ? this.settings.cpuThreadLimit
        : this.getHardwareInfo().recommendedThreads

    this.engineStatus = 'starting'
    this.activeTier = tier
    this.lastError = undefined
    this.emitChanged(true)
    onProgress?.(tier === 'vl' ? '正在按需唤醒深度识图引擎…' : '正在按需唤醒本地 AI 引擎…')

    const port = await findFreePort()
    const args: string[] = [
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-m',
      mainModel,
      ...(mmprojModel ? ['--mmproj', mmprojModel] : []),
      '--threads',
      String(threads),
      '--threads-batch',
      String(threads),
      '--ctx-size',
      '4096',
      '--parallel',
      '1',
      '--no-webui'
    ]

    let child: ChildProcess
    try {
      child = this.spawnFn(this.runtimeExePath, args, {
        cwd: this.runtimeDir,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (err) {
      const reason = err instanceof Error ? err.message : '无法启动本地引擎进程'
      this.engineStatus = 'error'
      this.activeTier = null
      this.lastError = reason
      this.emitChanged(true)
      throw err
    }

    if (this.settings.lowPriority && child.pid) {
      try {
        setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL)
      } catch {
        // 某些沙盒环境不允许调整进程优先级时忽略
      }
    }

    let stderrTail = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf-8')).slice(-800)
    })

    let exitedEarly = false
    child.once('exit', (code) => {
      exitedEarly = true
      if (this.activeChild === child) {
        this.activeChild = null
        this.activePort = undefined
        this.activeTier = null
        this.engineStatus = 'stopped'
        if (code && code !== 0) {
          this.lastError = `本地引擎意外退出 (${code})`
        }
        this.emitChanged(true)
      }
    })

    this.activeChild = child
    this.activePort = port

    const deadline = this.clock() + 60_000
    while (this.clock() < deadline) {
      if (exitedEarly || this.activeChild !== child) {
        const msg = stderrTail.trim() || '本地引擎启动后意外退出'
        this.engineStatus = 'error'
        this.activeTier = null
        this.activePort = undefined
        this.lastError = msg.slice(-180)
        this.emitChanged(true)
        throw new Error(this.lastError)
      }
      if (await this.healthCheckFn(port)) {
        this.engineStatus = 'running'
        this.lastError = undefined
        this.emitChanged(true)
        return port
      }
      await sleep(250)
    }

    await this.unloadNow()
    this.engineStatus = 'error'
    this.lastError = '本地引擎启动超时'
    this.emitChanged(true)
    throw new Error(this.lastError)
  }

  private scheduleIdleUnload(): void {
    this.clearIdleTimer()
    const delayMs = this.settings.idleUnloadMinutes * 60_000
    this.idleDeadlineAt = this.clock() + delayMs
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      this.idleDeadlineAt = undefined
      if (this.activeRequests === 0) {
        void this.unloadNow()
      }
    }, delayMs)
    if (typeof this.idleTimer.unref === 'function') {
      this.idleTimer.unref()
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    this.idleDeadlineAt = undefined
  }

  private async runDownload(tier: LocalAiTier, controller: AbortController): Promise<void> {
    const tracker = this.downloads[tier]
    const entry = LOCAL_AI_CATALOG[tier]
    const modelDir = join(this.options.modelsDir, entry.subDir)
    mkdirSync(modelDir, { recursive: true })

    try {
      if (!this.isRuntimeInstalled()) {
        tracker.stageText = '正在下载 llama.cpp 推理运行时…'
        this.emitChanged(true)
        await this.ensureRuntimeDownloaded(controller.signal, (dl, tot) => {
          tracker.downloadedBytes = dl
          tracker.totalBytes = tot || 30 * 1024 * 1024
          tracker.progressPercent = tot > 0 ? Math.min(95, Math.max(1, Math.round((dl / tot) * 15))) : 5
          this.emitChanged(false)
        })
      }

      const files = entry.files
      const totalApprox = files.reduce((sum, f) => sum + f.approxBytes, 0)
      let completedBytes = 0

      for (let i = 0; i < files.length; i += 1) {
        const spec = files[i]!
        const destPath = join(modelDir, spec.fileName)
        if (existsSync(destPath) && statSync(destPath).size >= spec.minBytes) {
          completedBytes += statSync(destPath).size
          continue
        }
        tracker.stageText = `正在下载 ${spec.fileName} (${i + 1}/${files.length})…`
        this.emitChanged(true)

        await this.downloadFileWithMirrors(
          spec.urls,
          destPath,
          spec.minBytes,
          controller.signal,
          (fileDl, fileTotal) => {
            const denom = Math.max(totalApprox, completedBytes + (fileTotal || spec.approxBytes))
            const overallDl = completedBytes + fileDl
            tracker.downloadedBytes = overallDl
            tracker.totalBytes = denom
            tracker.progressPercent = Math.min(99, Math.max(2, Math.round((overallDl / denom) * 100)))
            this.emitChanged(false)
          }
        )
        completedBytes += existsSync(destPath) ? statSync(destPath).size : spec.approxBytes
      }

      tracker.status = 'installed'
      tracker.progressPercent = 100
      tracker.downloadedBytes = this.measureModelBytes(tier)
      tracker.totalBytes = tracker.downloadedBytes
      tracker.stageText = '已就绪'
      tracker.errorText = undefined
      tracker.controller = undefined
      this.emitChanged(true)
    } catch (err) {
      if (controller.signal.aborted) {
        tracker.status = this.isModelInstalled(tier) ? 'installed' : 'not_installed'
        tracker.stageText = undefined
        tracker.errorText = undefined
        tracker.controller = undefined
        this.emitChanged(true)
        return
      }
      tracker.status = 'error'
      tracker.stageText = undefined
      tracker.errorText = err instanceof Error ? err.message : '下载失败，请检查网络后重试'
      tracker.controller = undefined
      this.options.logger.failure('parse.failed', 'E_AI_NETWORK_FAILED', 0, 'network', {
        tier,
        sourceName: tracker.errorText
      })
      this.emitChanged(true)
    }
  }

  private async ensureRuntimeDownloaded(
    signal: AbortSignal,
    onProgress: (downloaded: number, total: number) => void
  ): Promise<void> {
    mkdirSync(this.runtimeDir, { recursive: true })
    const tmpZip = join(this.options.modelsDir, 'runtime', 'llama-win-cpu-x64.zip')
    const urls = await this.resolveLlamaReleaseUrls(signal)
    await this.downloadFileWithMirrors(urls, tmpZip, 5 * 1024 * 1024, signal, onProgress)

    const extractDir = join(this.options.modelsDir, 'runtime', 'llama-extract')
    if (existsSync(extractDir)) rmSync(extractDir, { recursive: true, force: true })
    mkdirSync(extractDir, { recursive: true })

    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${tmpZip.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
      ],
      { windowsHide: true, timeout: 60_000 }
    )

    const exeFound = findFileRecursive(extractDir, 'llama-server.exe')
    if (!exeFound) {
      throw new Error('压缩包中未找到 llama-server.exe')
    }
    const sourceDir = dirname(exeFound)
    for (const file of readdirSync(sourceDir)) {
      const src = join(sourceDir, file)
      const dst = join(this.runtimeDir, file)
      if (statSync(src).isFile()) {
        if (existsSync(dst)) unlinkSync(dst)
        renameSync(src, dst)
      }
    }
    if (process.platform !== 'win32' && existsSync(this.runtimeExePath)) {
      chmodSync(this.runtimeExePath, 0o755)
    }
    rmSync(tmpZip, { force: true })
    rmSync(extractDir, { recursive: true, force: true })
  }

  private async resolveLlamaReleaseUrls(signal: AbortSignal): Promise<readonly string[]> {
    try {
      const res = await this.fetchFn('https://api.github.com/repos/ggml-org/llama.cpp/releases/latest', {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PersonalAssistant/1.0' },
        signal
      })
      if (res.ok) {
        const data = (await res.json()) as {
          assets?: Array<{ name?: string; browser_download_url?: string }>
        }
        const asset = data.assets?.find(
          (a) =>
            typeof a.name === 'string' &&
            /win-cpu-x64\.zip$/i.test(a.name) &&
            typeof a.browser_download_url === 'string'
        )
        if (asset?.browser_download_url) {
          const direct = asset.browser_download_url
          return [
            `https://ghfast.top/${direct}`,
            `https://gh-proxy.com/${direct}`,
            direct,
            ...LLAMA_FALLBACK_ZIP_URLS
          ]
        }
      }
    } catch {
      // GitHub API 不可达时自动降级到备用列表
    }
    return LLAMA_FALLBACK_ZIP_URLS
  }

  private async downloadFileWithMirrors(
    urls: readonly string[],
    destPath: string,
    minBytes: number,
    signal: AbortSignal,
    onProgress: (downloaded: number, total: number) => void
  ): Promise<void> {
    const partPath = `${destPath}.part`
    mkdirSync(dirname(destPath), { recursive: true })
    let lastError = '所有下载源均不可用'

    for (const url of urls) {
      if (signal.aborted) throw new Error('下载已取消')
      try {
        const existingBytes = existsSync(partPath) ? statSync(partPath).size : 0
        const headers: Record<string, string> = { 'User-Agent': 'PersonalAssistant/1.0' }
        if (existingBytes > 0) {
          headers.Range = `bytes=${existingBytes}-`
        }
        const res = await this.fetchFn(url, { headers, signal, redirect: 'follow' })
        if (!res.ok && res.status !== 206) {
          lastError = `HTTP ${res.status}`
          continue
        }
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
        if (contentType.includes('text/html')) {
          lastError = '源返回了网页而非模型文件'
          continue
        }

        const isAppend = res.status === 206 && existingBytes > 0
        if (!isAppend && existsSync(partPath)) {
          unlinkSync(partPath)
        }
        const baseOffset = isAppend ? existingBytes : 0
        const lenHeader = Number(res.headers.get('content-length') ?? '0')
        const totalBytes = lenHeader > 0 ? baseOffset + lenHeader : 0

        if (!res.body) {
          lastError = '空响应流'
          continue
        }

        let downloaded = baseOffset
        const reader = res.body.getReader()
        const out = createWriteStream(partPath, { flags: isAppend ? 'a' : 'w' })

        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (signal.aborted) throw new Error('下载已取消')
            if (value && value.byteLength > 0) {
              await writeChunk(out, value)
              downloaded += value.byteLength
              onProgress(downloaded, totalBytes)
            }
          }
        } finally {
          await new Promise<void>((resolve) => out.end(resolve))
        }

        const finalSize = existsSync(partPath) ? statSync(partPath).size : 0
        if (finalSize < minBytes) {
          unlinkSync(partPath)
          lastError = '文件大小校验未通过'
          continue
        }
        if (existsSync(destPath)) unlinkSync(destPath)
        renameSync(partPath, destPath)
        return
      } catch (err) {
        if (signal.aborted) throw err
        lastError = err instanceof Error ? err.message : '网络请求异常'
      }
    }
    throw new Error(lastError)
  }

  private measureModelBytes(tier: LocalAiTier): number {
    const entry = LOCAL_AI_CATALOG[tier]
    const dir = join(this.options.modelsDir, entry.subDir)
    let total = 0
    for (const spec of entry.files) {
      const p = join(dir, spec.fileName)
      try {
        if (existsSync(p)) total += statSync(p).size
      } catch {
        // 忽略读取失败
      }
    }
    return total
  }

  private loadSettings(): LocalAiSettings {
    try {
      if (!existsSync(this.settingsPath)) return DEFAULT_LOCAL_AI_SETTINGS
      const parsed = JSON.parse(readFileSync(this.settingsPath, 'utf-8')) as unknown
      return normalizeLocalAiSettings(parsed)
    } catch {
      return DEFAULT_LOCAL_AI_SETTINGS
    }
  }

  private saveSettings(settings: LocalAiSettings): void {
    try {
      mkdirSync(dirname(this.settingsPath), { recursive: true })
      const tmp = `${this.settingsPath}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf-8')
      renameSync(tmp, this.settingsPath)
    } catch {
      // 忽略写入异常
    }
  }

  private emitChanged(force: boolean): void {
    if (!this.options.onChanged) return
    const now = this.clock()
    if (!force && now - this.lastEmitAt < 250) return
    this.lastEmitAt = now
    this.options.onChanged(this.getStatusView())
  }
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      server.close(() => {
        if (port > 0) resolve(port)
        else reject(new Error('无法分配本地空闲端口'))
      })
    })
  })
}

function writeChunk(stream: ReturnType<typeof createWriteStream>, chunk: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    if (stream.write(chunk)) {
      resolve()
    } else {
      stream.once('drain', resolve)
      stream.once('error', reject)
    }
  })
}

function findFileRecursive(dir: string, targetName: string): string | undefined {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      const nested = findFileRecursive(full, targetName)
      if (nested) return nested
    } else if (basename(full).toLowerCase() === targetName.toLowerCase()) {
      return full
    }
  }
  return undefined
}

async function terminateProcess(child: ChildProcess): Promise<void> {
  try {
    child.kill('SIGTERM')
  } catch {
    return
  }
  await new Promise<void>((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      if (process.platform === 'win32' && child.pid) {
        try {
          spawn('taskkill', ['/F', '/T', '/PID', String(child.pid)], {
            detached: true,
            windowsHide: true,
            stdio: 'ignore'
          }).unref()
        } catch {
          // 忽略强杀异常
        }
      } else {
        try {
          child.kill('SIGKILL')
        } catch {
          // 忽略
        }
      }
      done()
    }, 1800)
    child.once('exit', done)
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
