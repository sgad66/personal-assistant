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
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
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

type DownloadProgress = (downloaded: number, total: number) => void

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
  private engineOperations: Promise<void> = Promise.resolve()
  private onEngineIdle?: () => void
  private shuttingDown = false
  private lastEmitAt = 0
  private readonly downloadTasks: Partial<Record<LocalAiTier, Promise<void>>> = {}
  private runtimeDownload?: {
    readonly task: Promise<void>
    readonly controller: AbortController
    readonly listeners: Set<DownloadProgress>
  }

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
    const port = await this.queueEngineOperation(async () => {
      const port = await this.ensureRunningLocked(tier, onProgress)
      this.clearIdleTimer()
      this.activeRequests += 1
      return port
    })
    try {
      return await fn(port)
    } finally {
      this.activeRequests -= 1
      if (this.activeRequests === 0) {
        this.onEngineIdle?.()
        this.onEngineIdle = undefined
        if (!this.shuttingDown && this.engineStatus === 'running') this.scheduleIdleUnload()
      }
      this.emitChanged(true)
    }
  }

  ensureRunning(tier: LocalAiTier, onProgress?: (stage: string) => void): Promise<number> {
    return this.queueEngineOperation(() => this.ensureRunningLocked(tier, onProgress))
  }

  private queueEngineOperation<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.engineOperations.then(operation)
    this.engineOperations = result.then(() => undefined, () => undefined)
    return result
  }

  private async waitForEngineIdle(): Promise<void> {
    if (this.activeRequests === 0) return
    await new Promise<void>((resolve) => { this.onEngineIdle = resolve })
  }

  private async ensureRunningLocked(tier: LocalAiTier, onProgress?: (stage: string) => void): Promise<number> {
    if (this.shuttingDown || !this.isReadyFor(tier)) {
      throw new Error('本地内置 AI 模型尚未安装或已关闭')
    }

    const child = this.activeChild
    const port = this.activePort
    if (
      this.engineStatus === 'running' &&
      this.activeTier === tier &&
      port !== undefined &&
      child &&
      !child.killed
    ) {
      if (await this.healthCheckFn(port) && this.activeChild === child && this.settings.enabled) return port
    }

    await this.waitForEngineIdle()
    if (this.engineStatus !== 'stopped' || this.activeChild) {
      await this.stopEngine()
    }
    if (this.shuttingDown || !this.isReadyFor(tier)) {
      throw new Error('本地内置 AI 模型尚未安装或已关闭')
    }
    return this.startEngine(tier, onProgress)
  }

  async unloadNow(): Promise<LocalAiStatusView> {
    return this.queueEngineOperation(async () => {
      await this.waitForEngineIdle()
      await this.stopEngine()
      return this.getStatusView()
    })
  }

  private async stopEngine(): Promise<void> {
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
  }

  shutdown(): void {
    this.shuttingDown = true
    this.clearIdleTimer()
    this.runtimeDownload?.controller.abort()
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
    if (this.shuttingDown || tracker.status === 'downloading') {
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
    // 同一档位重试前，等上一任务关闭 .part 写入流。
    const previous = this.downloadTasks[tier] ?? Promise.resolve()
    this.downloadTasks[tier] = previous.then(() => this.runDownload(tier, controller)).catch(() => undefined)
    this.emitChanged(true)

    return this.getStatusView()
  }

  async cancelDownload(tier: LocalAiTier): Promise<LocalAiStatusView> {
    const tracker = this.downloads[tier]
    tracker.controller?.abort()
    tracker.controller = undefined
    if (!this.downloads.lite.controller && !this.downloads.vl.controller) {
      this.runtimeDownload?.controller.abort()
    }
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
    await this.downloadTasks[tier]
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
    if (this.shuttingDown || !this.settings.enabled) throw new Error('本地内置 AI 已关闭')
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
        stdio: ['ignore', 'ignore', 'pipe']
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

    let spawnError: Error | undefined
    child.on('error', (error) => { spawnError = error })
    child.once('exit', (code) => {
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
      if (this.shuttingDown || !this.settings.enabled) {
        await this.stopEngine()
        throw new Error('本地内置 AI 已关闭')
      }
      if (spawnError || this.activeChild !== child) {
        const msg = spawnError?.message || stderrTail.trim() || '本地引擎启动后意外退出'
        if (this.activeChild === child) await this.stopEngine()
        this.engineStatus = 'error'
        this.activeTier = null
        this.activePort = undefined
        this.lastError = msg.slice(-180)
        this.emitChanged(true)
        throw new Error(this.lastError)
      }
      if (await this.healthCheckFn(port) && !spawnError && this.activeChild === child && this.settings.enabled) {
        this.engineStatus = 'running'
        this.lastError = undefined
        this.emitChanged(true)
        return port
      }
      await sleep(250)
    }

    await this.stopEngine()
    this.engineStatus = 'error'
    this.lastError = '本地引擎启动超时'
    this.emitChanged(true)
    throw new Error(this.lastError)
  }

  private scheduleIdleUnload(): void {
    this.clearIdleTimer()
    const delayMs = this.settings.idleUnloadMinutes * 60_000
    this.idleDeadlineAt = this.clock() + delayMs
    const timer = setTimeout(() => {
      void this.queueEngineOperation(async () => {
        if (this.idleTimer === timer && this.activeRequests === 0) await this.stopEngine()
      })
    }, delayMs)
    this.idleTimer = timer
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

    try {
      controller.signal.throwIfAborted()
      mkdirSync(modelDir, { recursive: true })
      if (!this.isRuntimeInstalled()) {
        tracker.stageText = '正在下载 llama.cpp 推理运行时…'
        this.emitChanged(true)
        await this.ensureRuntimeDownloaded(controller.signal, (dl, tot) => {
          if (tracker.controller !== controller || controller.signal.aborted) return
          tracker.downloadedBytes = dl
          tracker.totalBytes = tot || 30 * 1024 * 1024
          tracker.progressPercent = tot > 0 ? Math.min(95, Math.max(1, Math.round((dl / tot) * 15))) : 5
          this.emitChanged(false)
        })
      }
      controller.signal.throwIfAborted()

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
            if (tracker.controller !== controller || controller.signal.aborted) return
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

      if (tracker.controller !== controller || controller.signal.aborted) return
      tracker.status = 'installed'
      tracker.progressPercent = 100
      tracker.downloadedBytes = this.measureModelBytes(tier)
      tracker.totalBytes = tracker.downloadedBytes
      tracker.stageText = '已就绪'
      tracker.errorText = undefined
      tracker.controller = undefined
      this.emitChanged(true)
    } catch (err) {
      if (tracker.controller !== controller) return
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
    onProgress: DownloadProgress
  ): Promise<void> {
    signal.throwIfAborted()
    while (this.runtimeDownload?.controller.signal.aborted) {
      await this.runtimeDownload.task.catch(() => undefined)
      signal.throwIfAborted()
    }
    if (this.isRuntimeInstalled()) return

    if (!this.runtimeDownload) {
      const controller = new AbortController()
      const listeners = new Set<DownloadProgress>()
      const task = Promise.resolve().then(() => this.installRuntime(controller.signal, (downloaded, total) => {
        for (const listener of listeners) listener(downloaded, total)
      })).finally(() => { this.runtimeDownload = undefined })
      this.runtimeDownload = { task, controller, listeners }
    }
    const { task, listeners } = this.runtimeDownload
    listeners.add(onProgress)
    try {
      await task
    } finally {
      listeners.delete(onProgress)
    }
  }

  private async installRuntime(signal: AbortSignal, onProgress: DownloadProgress): Promise<void> {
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

    signal.throwIfAborted()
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
        let existingBytes = existsSync(partPath) ? statSync(partPath).size : 0
        const headers = { 'User-Agent': 'PersonalAssistant/1.0' }
        const resumeHeaders = existingBytes > 0 ? { ...headers, Range: `bytes=${existingBytes}-` } : headers
        let res = await this.fetchFn(url, { headers: resumeHeaders, signal, redirect: 'follow' })
        if (res.status === 416 && existingBytes > 0) {
          await res.body?.cancel().catch(() => undefined)
          rmSync(partPath, { force: true })
          existingBytes = 0
          res = await this.fetchFn(url, { headers, signal, redirect: 'follow' })
        }
        if (!res.ok) {
          lastError = `HTTP ${res.status}`
          await res.body?.cancel().catch(() => undefined)
          continue
        }
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
        if (contentType.includes('text/html')) {
          lastError = '源返回了网页而非模型文件'
          await res.body?.cancel().catch(() => undefined)
          continue
        }

        const isAppend = res.status === 206 && existingBytes > 0
        if (!isAppend && existsSync(partPath)) {
          unlinkSync(partPath)
        }
        const baseOffset = isAppend ? existingBytes : 0
        const lenHeader = Number(res.headers.get('content-length') ?? '0')
        const totalBytes = lenHeader > 0 ? baseOffset + lenHeader : 0

        const body = res.body
        if (!body) {
          lastError = '空响应流'
          continue
        }

        let downloaded = baseOffset
        await pipeline(
          Readable.fromWeb(body),
          async function* (chunks: AsyncIterable<Buffer>) {
            for await (const chunk of chunks) {
              downloaded += chunk.byteLength
              onProgress(downloaded, totalBytes)
              yield chunk
            }
          },
          createWriteStream(partPath, { flags: isAppend ? 'a' : 'w' }),
          { signal }
        )
        signal.throwIfAborted()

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
  await new Promise<void>((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.off('exit', done)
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
    try {
      child.kill('SIGTERM')
    } catch {
      done()
    }
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
