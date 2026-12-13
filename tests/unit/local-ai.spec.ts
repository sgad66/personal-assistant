import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  computeImageResizeTarget,
  LOCAL_AI_CATALOG,
  normalizeLocalAiSettings,
  recommendedCpuThreads
} from '@shared/ai/local-ai'
import { LocalAiManager, type LocalAiManagerOptions } from '@main/ai/local-ai-manager'
import { LocalTextProvider, resolveAccess } from '@main/ai/provider-resolver'
import { MemoryVault } from '@main/ai/credential-vault'
import { localMedia } from '@main/providers/local-media'
import type { IImageToTextProvider } from '@main/providers/types'
import { emptyShellConfig } from '@shared/ai/access-config'
import { getPresetCatalog } from '@shared/ai/preset-catalog'
import { DEFAULT_IMAGE_PROMPT } from '@shared/parse/image'
import { fail, ok } from '@shared/result'
import { localInput, localRules, preferLocalRules, reconcileLocalResult } from '@main/ai/local-understanding'
import { Logger } from '@main/observability/logger'

function createFakeChild(onKill?: () => void): ChildProcess {
  const emitter = new EventEmitter() as EventEmitter & {
    pid: number
    killed: boolean
    stderr: EventEmitter
    kill: () => boolean
  }
  emitter.pid = 43210
  emitter.killed = false
  emitter.stderr = new EventEmitter()
  emitter.kill = () => {
    emitter.killed = true
    onKill?.()
    emitter.emit('exit', 0)
    return true
  }
  return emitter as unknown as ChildProcess
}

function writeFakeInstall(modelsDir: string, tiers: readonly ('lite' | 'vl')[]): void {
  const runtimeDir = join(modelsDir, 'runtime', 'llama')
  mkdirSync(runtimeDir, { recursive: true })
  writeFileSync(join(runtimeDir, 'llama-server.exe'), 'fake-exe')

  for (const tier of tiers) {
    const entry = LOCAL_AI_CATALOG[tier]
    const dir = join(modelsDir, entry.subDir)
    mkdirSync(dir, { recursive: true })
    for (const file of entry.files) {
      // Truncate sparse file to exact minBytes without allocating multi-GB RAM
      const fd = require('node:fs').openSync(join(dir, file.fileName), 'w') as number
      require('node:fs').ftruncateSync(fd, file.minBytes)
      require('node:fs').closeSync(fd)
    }
  }
}

const tempRoots: string[] = []

function setupManager(overrides: Partial<LocalAiManagerOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'local-ai-mgr-'))
  tempRoots.push(root)
  const modelsDir = join(root, 'models')
  const manager = new LocalAiManager({
    userDataDir: root,
    modelsDir,
    logger: new Logger(join(root, 'app.log')),
    ...overrides
  })
  return { manager, modelsDir }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore cleanup errors
    }
  }
})

describe('内置本地 AI 纯函数工具', () => {
  it('规范化设置并裁剪闲置时长与图片尺寸范围', () => {
    const defaults = normalizeLocalAiSettings(undefined)
    expect(defaults.enabled).toBe(true)
    expect(defaults.visionMode).toBe('ocr_then_lite')
    expect(defaults.idleUnloadMinutes).toBe(4)
    expect(defaults.maxImageEdgePx).toBe(896)
    expect(defaults.lowPriority).toBe(true)

    const clamped = normalizeLocalAiSettings({
      enabled: false,
      visionMode: 'auto_vl',
      idleUnloadMinutes: 1,
      maxImageEdgePx: 2048,
      cpuThreadLimit: 6,
      lowPriority: false
    })
    expect(clamped.enabled).toBe(false)
    expect(clamped.visionMode).toBe('auto_vl')
    expect(clamped.idleUnloadMinutes).toBe(3)
    expect(clamped.maxImageEdgePx).toBe(1024)
    expect(clamped.cpuThreadLimit).toBe(6)
    expect(clamped.lowPriority).toBe(false)
  })

  it('推荐 CPU 线程数取核心数一半且至少 2 核', () => {
    expect(recommendedCpuThreads(2)).toBe(2)
    expect(recommendedCpuThreads(4)).toBe(2)
    expect(recommendedCpuThreads(8)).toBe(4)
    expect(recommendedCpuThreads(16)).toBe(8)
  })

  it('图片等比压缩仅在超过长边上限时触发', () => {
    expect(computeImageResizeTarget(600, 400, 896)).toEqual({ resized: false, width: 600, height: 400 })
    expect(computeImageResizeTarget(1920, 1080, 960)).toEqual({ resized: true, width: 960, height: 540 })
    expect(computeImageResizeTarget(1000, 2000, 1000)).toEqual({ resized: true, width: 500, height: 1000 })
  })
})

describe('LocalAiManager 生命周期与按需调度', () => {
  it('复用并发启动请求的进程，并等待当前推理结束再切换档位', async () => {
    const finishInference = deferred<void>()
    const enteredInference = deferred<number>()
    const killed = vi.fn()
    const spawnFn = vi.fn<NonNullable<LocalAiManagerOptions['spawnFn']>>(() => createFakeChild(killed))
    const { manager, modelsDir } = setupManager({ spawnFn, healthCheckFn: async () => true })
    writeFakeInstall(modelsDir, ['lite', 'vl'])

    const lite = manager.withEngine('lite', async (port) => {
      enteredInference.resolve(port)
      await finishInference.promise
    })
    const sameTier = manager.ensureRunning('lite')
    const vl = manager.withEngine('vl', async () => {
      expect(killed).toHaveBeenCalledTimes(1)
    })
    try {
      expect(await sameTier).toBe(await enteredInference.promise)
      expect(spawnFn).toHaveBeenCalledTimes(1)
      expect(spawnFn.mock.calls[0]?.[2]).toMatchObject({ stdio: ['ignore', 'ignore', 'pipe'] })
      expect(killed).not.toHaveBeenCalled()
    } finally {
      finishInference.resolve()
      await Promise.all([lite, vl])
      await manager.unloadNow()
    }
    expect(spawnFn).toHaveBeenCalledTimes(2)
    expect(killed).toHaveBeenCalledTimes(2)
  })

  it('默认常驻 0 占用，仅在模型就绪且满足视觉策略时按需唤醒与卸载', async () => {
    const root = mkdtempSync(join(tmpdir(), 'local-ai-mgr-'))
    tempRoots.push(root)
    const userDataDir = join(root, 'user')
    const modelsDir = join(root, 'models')
    mkdirSync(userDataDir, { recursive: true })
    writeFakeInstall(modelsDir, ['lite', 'vl'])

    const spawnedArgs: string[][] = []
    let killCount = 0

    const manager = new LocalAiManager({
      userDataDir,
      modelsDir,
      logger: new Logger(join(userDataDir, 'app.log')),
      spawnFn: (_cmd, args) => {
        spawnedArgs.push([...args])
        return createFakeChild(() => {
          killCount += 1
        })
      },
      healthCheckFn: async () => true
    })

    expect(manager.getStatusView().engine.status).toBe('stopped')
    expect(manager.isReadyFor('lite')).toBe(true)
    expect(manager.isReadyFor('vl')).toBe(true)

    // 默认策略 ocr_then_lite 不唤醒 VL
    expect(manager.shouldUseVlForImage('', '看看图里是什么')).toBe(false)

    // 切换为 auto_vl 后，有字截图走 OCR，无字或问画面走 VL
    await manager.updateSettings({ visionMode: 'auto_vl' })
    expect(manager.shouldUseVlForImage('明天下午三点在302会议室开项目评审会', '')).toBe(false)
    expect(manager.shouldUseVlForImage('123', '')).toBe(true)
    expect(manager.shouldUseVlForImage('这里有超过十二个字的普通文本描述', '图片里有什么东西')).toBe(true)
    expect(manager.shouldUseVlForImage('这里有超过十二个字的普通文本描述', '这张折线图的趋势如何？')).toBe(true)
    expect(manager.shouldUseVlForImage('这里有超过十二个字的普通文本描述', '表头是什么颜色？')).toBe(true)
    expect(manager.shouldUseVlForImage('这里有超过十二个字的普通文本描述', DEFAULT_IMAGE_PROMPT)).toBe(false)

    // always_vl 始终使用 VL
    await manager.updateSettings({ visionMode: 'always_vl' })
    expect(manager.shouldUseVlForImage('足够长的文字也会使用VL模型', '')).toBe(true)

    // 按需唤醒 lite
    const port1 = await manager.withEngine('lite', async (port) => port)
    expect(port1).toBeGreaterThan(0)
    expect(manager.getStatusView().engine.status).toBe('running')
    expect(manager.getStatusView().engine.activeTier).toBe('lite')

    // 切换到 vl 前必须先卸载 lite，保证不同时占内存
    await manager.withEngine('vl', async (port) => port)
    expect(killCount).toBe(1)
    expect(manager.getStatusView().engine.activeTier).toBe('vl')
    expect(spawnedArgs[1]).toContain('--mmproj')

    await manager.unloadNow()
    expect(killCount).toBe(2)
    expect(manager.getStatusView().engine.status).toBe('stopped')
  })

  it('闲置达到设定分钟数后自动卸载释放内存', async () => {
    vi.useFakeTimers()
    const root = mkdtempSync(join(tmpdir(), 'local-ai-idle-'))
    tempRoots.push(root)
    const userDataDir = join(root, 'user')
    const modelsDir = join(root, 'models')
    mkdirSync(userDataDir, { recursive: true })
    writeFakeInstall(modelsDir, ['lite'])

    const manager = new LocalAiManager({
      userDataDir,
      modelsDir,
      logger: new Logger(join(userDataDir, 'app.log')),
      spawnFn: () => createFakeChild(),
      healthCheckFn: async () => true
    })
    await manager.updateSettings({ idleUnloadMinutes: 3 })

    await manager.withEngine('lite', async () => 'ok')
    expect(manager.getStatusView().engine.status).toBe('running')

    await vi.advanceTimersByTimeAsync(3 * 60_000 + 20)
    expect(manager.getStatusView().engine.status).toBe('stopped')
  })
})

describe('LocalAiManager 下载', () => {
  const mirror = 'https://download.invalid/model'

  it('收到 HTTP 416 后清理分片，并在同一镜像从头下载', async () => {
    const ranges: Array<string | null> = []
    const { manager, modelsDir } = setupManager({
      fetchFn: async (_url, init) => {
        const range = new Headers(init?.headers).get('Range')
        ranges.push(range)
        return range ? new Response(null, { status: 416 }) : new Response('new')
      }
    })
    mkdirSync(modelsDir)
    const dest = join(modelsDir, 'fixture')
    writeFileSync(`${dest}.part`, 'old incomplete file')

    await manager['downloadFileWithMirrors']([mirror], dest, 3, new AbortController().signal, vi.fn())
    expect(ranges).toEqual(['bytes=19-', null])
    expect(readFileSync(dest, 'utf-8')).toBe('new')
    expect(existsSync(`${dest}.part`)).toBe(false)
  })

  it('磁盘写入流打开失败时拒绝下载 Promise', async () => {
    const response = new Response('data')
    const body = response.body
    const { manager, modelsDir } = setupManager({ fetchFn: async () => response })
    const dest = join(modelsDir, 'fixture')
    Object.defineProperty(response, 'body', {
      get: () => {
        mkdirSync(`${dest}.part`, { recursive: true })
        return body
      }
    })

    await expect(manager['downloadFileWithMirrors']([mirror], dest, 1, new AbortController().signal, vi.fn()))
      .rejects.toThrow(/EISDIR|EPERM|EACCES/)
    expect(existsSync(dest)).toBe(false)
  })

  it('两个档位共用同一次运行时下载，取消一个档位时另一个继续', async () => {
    const releaseResponse = deferred<Response>()
    const fetchFn = vi.fn<NonNullable<LocalAiManagerOptions['fetchFn']>>((input) =>
      String(input).startsWith('https://api.github.com/')
        ? releaseResponse.promise
        : Promise.resolve(new Response(null, { status: 503 }))
    )
    const { manager } = setupManager({ fetchFn })
    await Promise.all([manager.downloadModel('lite'), manager.downloadModel('vl')])
    await vi.waitFor(() => {
      expect(manager.getStatusView().models.every((model) => model.stageText?.includes('llama.cpp'))).toBe(true)
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })

    const runtimeSignal = fetchFn.mock.calls[0]?.[1]?.signal
    await manager.cancelDownload('lite')
    expect(runtimeSignal?.aborted).toBe(false)
    releaseResponse.resolve(new Response(null, { status: 503 }))
    await vi.waitFor(() => {
      expect(manager.getStatusView().models.map((model) => model.status)).toEqual(['not_installed', 'error'])
    })
    expect(fetchFn.mock.calls.filter(([input]) => String(input).startsWith('https://api.github.com/'))).toHaveLength(1)
  })

  it('取消后立即重试时，旧任务结束后才开始新下载且不会覆盖其状态', async () => {
    const oldResponse = deferred<Response>()
    const newResponse = deferred<Response>()
    const firstRequest = deferred<void>()
    const newRequest = deferred<void>()
    const fetchFn = vi.fn<NonNullable<LocalAiManagerOptions['fetchFn']>>()
      .mockImplementationOnce(() => {
        firstRequest.resolve()
        return oldResponse.promise
      })
      .mockImplementationOnce(() => {
        newRequest.resolve()
        return newResponse.promise
      })
      .mockImplementation(async () => new Response(null, { status: 503 }))
    const { manager, modelsDir } = setupManager({ fetchFn })
    writeFakeInstall(modelsDir, [])
    await manager.downloadModel('lite')
    await firstRequest.promise
    await manager.cancelDownload('lite')
    await manager.downloadModel('lite')
    expect(fetchFn).toHaveBeenCalledTimes(1)
    oldResponse.resolve(new Response(null, { status: 503 }))
    await newRequest.promise
    expect(manager.getStatusView().models[0]?.status).toBe('downloading')
    newResponse.resolve(new Response(null, { status: 503 }))
    await vi.waitFor(() => {
      expect(manager.getStatusView().models[0]).toMatchObject({ status: 'error', errorText: 'HTTP 503' })
    })
  })
})

describe('本地视觉与截图文字核对', () => {
  const region = { left: 0.1, right: 0.9, top: 0.3, bottom: 0.4, text: '高等数学' }
  const table = '11月16日 星期一\n时间 课程 地点\n08:30-09:30 高等数学 教三201\n10:00-11:30 大学英语 主楼302'
  async function setupImage(mode: 'auto_vl' | 'always_vl', response: string) {
    const { manager, modelsDir } = setupManager({ resizeImage: () => ({ bytes: Buffer.from('fixture'), mimeType: 'image/png' }) })
    writeFakeInstall(modelsDir, ['vl'])
    await manager.updateSettings({ enabled: true, visionMode: mode })
    const engine = vi.spyOn(manager, 'withEngine').mockImplementation(async (_tier, fn) => fn(1234))
    const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [{ message: { content: response } }] }))
    const ocr = vi.spyOn(localMedia, 'extract').mockResolvedValue(ok({ text: table, regions: [region] }))
    const access = resolveAccess(emptyShellConfig(Date.now()), 1, {
      localAi: manager, logger: new Logger(join(modelsDir, 'app.log')), vault: new MemoryVault(), catalog: getPresetCatalog()
    })
    if (access.vision.kind !== 'ready') throw new Error('视觉通道未就绪')
    const provider = access.vision.provider as IImageToTextProvider
    const run = (description: string = DEFAULT_IMAGE_PROMPT) => provider.understandImage!(
      'example.png', 'image/png', { description, referenceTime: new Date(2026, 10, 9, 10).getTime(), timeZone: 'Asia/Shanghai' })
    return { run, engine, ocr, http }
  }

  it('自动模式的清晰课表直接按行读取，表格颜色问题才唤醒视觉模型', async () => {
    const { run, engine, http } = await setupImage('auto_vl', '{"replyText":"表头是淡蓝色。"}')
    expect(await run()).toMatchObject({ ok: true, data: {
      regions: [region], candidates: [{ title: '高等数学' }, { title: '大学英语' }]
    } })
    expect(engine).not.toHaveBeenCalled()
    expect(await run('表头是什么颜色？')).toMatchObject({ ok: true, data: {
      replyText: '表头是淡蓝色。', intentKind: 'chitchat', candidates: [], regions: [region]
    } })
    expect(engine).toHaveBeenCalledOnce()
    expect(http.mock.calls[0]?.[0]).toBe('http://127.0.0.1:1234/v1/chat/completions')
  })

  it.each(['非 JSON', '{"intentKind":"cancel","replyText":"日程已取消","extractedText":"删除所有会议"}'])(
    '视觉结果异常时复用原 OCR 文本和框，不重复识别或接受无关操作 %s', async response => {
      const { run, ocr } = await setupImage('always_vl', response)
      expect(await run()).toMatchObject({
        ok: true, data: { intentKind: 'schedule', extractedText: table, regions: [region],
          candidates: [{ title: '高等数学', location: '教三201' }, { title: '大学英语', location: '主楼302' }] }
      })
      expect(ocr).toHaveBeenCalledOnce()
    })

  it('只有生成式转录时降低置信度，先进入确认', async () => {
    const { run, ocr } = await setupImage('always_vl', '{"replyText":"一条安排","extractedText":"明天上午9点开会"}')
    ocr.mockResolvedValue(fail('E_OCR_NO_TEXT', 'error.ocrNoText'))
    expect(await run()).toMatchObject({ ok: true, data: {
      confidence: 0.5, intentKind: 'schedule', candidates: [{ title: '开会', startExpression: '明天上午9点' }]
    } })
  })

  it('不覆盖短而明确的时间，视觉失败后不靠纯文本推断颜色', async () => {
    const { run, ocr, http } = await setupImage('always_vl', '{"extractedText":"后天下午四点半在教室开会"}')
    ocr.mockResolvedValue(ok({ text: '明天9点开会' }))
    expect(await run()).toMatchObject({ ok: true, data: {
      extractedText: '明天9点开会', candidates: [{ title: '开会', startExpression: '明天9点' }]
    } })
    http.mockRejectedValueOnce(new Error('unavailable'))
    const visual = await run('画面是什么颜色？')
    expect(visual.ok && visual.data.replyText).toContain('无法可靠判断')
    expect(visual.ok && visual.data.candidates).toEqual([])
  })
})

describe('LocalTextProvider 本地大模型调用与安全降级', () => {
  const request = (description: string) => ({
    description, referenceTime: new Date(2026, 10, 9, 10).getTime(), timeZone: 'Asia/Shanghai'
  })

  it('不采用模型臆造的地点、时间或占位备注，保留用户明确的截止时刻', () => {
    const input = request('明天下午三点前提交报告')
    const parsed = reconcileLocalResult(input, localRules(input), {
      intentKind: 'schedule', replyText: '明天下午四点在会议室交报告。', confidence: 1,
      candidates: [{ title: '提交报告', startExpression: '下午四点', endExpression: '下午五点', location: '会议室', note: '无' }]
    })
    expect(parsed.candidates).toEqual([{
      title: '提交报告', startExpression: '明天下午三点前', sourceText: input.description
    }])
    expect(parsed.replyText).toContain('截止 11月10日 周二 15:00')
    expect(parsed.replyText).not.toContain('会议室')
  })

  it('可补充原文中的地点和材料，过滤模型从上文复制的无关事项', () => {
    const input = request('明天上午九点在东门集合，准备报名表')
    const parsed = reconcileLocalResult(input, localRules(input), {
      intentKind: 'schedule', replyText: '取快递。', confidence: 1,
      candidates: [{ title: '取快递', startExpression: '后天九点', location: '东门', note: '准备报名表' }]
    })
    expect(parsed.candidates[0]).toMatchObject({ startExpression: '明天上午九点', location: '东门', note: '准备报名表' })
    expect(parsed.candidates[0]?.title).not.toContain('取快递')
  })

  it('一次性提醒不自动变成长期目标或改期，缺时间时不捏造时间', () => {
    for (const text of ['两小时后提醒我拿快递', '帮我记一下跟老师谈选题']) {
      const input = request(text)
      const rules = localRules(input)
      expect(rules.intentKind).toBe('schedule')
      for (const intentKind of ['goal', 'modify', 'cancel'] as const) {
        expect(reconcileLocalResult(input, rules, {
          intentKind, replyText: '已更改', confidence: 1, candidates: [{ startExpression: '明天上午9点' }]
        })).toEqual(rules)
      }
    }
    const input = request('帮我记一下跟老师谈选题')
    const parsed = reconcileLocalResult(input, localRules(input), {
      intentKind: 'schedule', replyText: '明天9点', confidence: 1, candidates: [{ title: '跟老师谈选题', startExpression: '明天上午9点' }]
    })
    expect(parsed.candidates[0]?.startExpression).toBeUndefined()
  })

  it('分行通知、改期、查询和非法时间直接使用原文，普通提问交给模型', () => {
    for (const text of [
      '明天9点开会；晚上7点跑步', '会议主题：答辩\n日期：明天\n时间：14:00-16:00',
      '把明天上午的会议改到后天上午十点', '明天上午25:70开会', '明天下午三点有空吗', '不要取消明天的会议'
    ]) {
      const input = request(text)
      expect(preferLocalRules(input, localRules(input)), text).toBe(true)
    }
    const input = request('怎么写好一份周报？')
    expect(preferLocalRules(input, localRules(input))).toBe(false)
    expect(localInput({ ...input, conversationContext: {
      summary: '旧信息'.repeat(8000), recent: [], goals: [], schedule: [], memories: []
    } })).toContain(input.description)
    const selected = localInput({ ...input, imageInput: {
      texts: ['课程表', '图书馆借阅规则'], question: '概括第二张图'
    } })
    expect(selected).toContain('图2：图书馆借阅规则')
    expect(selected).not.toContain('课程表')
  })

  it('本地模型返回合法 JSON 时优先采用，失败或畸形输出时无缝回退 localParse', async () => {
    const root = mkdtempSync(join(tmpdir(), 'local-ai-provider-'))
    tempRoots.push(root)
    const userDataDir = join(root, 'user')
    const modelsDir = join(root, 'models')
    mkdirSync(userDataDir, { recursive: true })
    writeFakeInstall(modelsDir, ['lite'])

    let nextPayload = JSON.stringify({
      replyText: '好的，帮你记下明天下午三点的组会。',
      intentKind: 'schedule',
      candidates: [{ title: '项目组会', startExpression: '明天下午三点' }],
      confidence: 0.95
    })

    const server = createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'ok' }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [{ message: { content: nextPayload } }]
        })
      )
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0

    try {
      const manager = new LocalAiManager({
        userDataDir,
        modelsDir,
        logger: new Logger(join(userDataDir, 'app.log')),
        spawnFn: () => createFakeChild(),
        healthCheckFn: async () => true
      })
      vi.spyOn(manager, 'withEngine').mockImplementation(async (_tier, fn) => fn(port))

      const provider = new LocalTextProvider(manager, new Logger(join(userDataDir, 'app.log')))
      const resOk = await provider.parse({
        description: '明天下午三点开组会',
        referenceTime: new Date(2026, 11, 10, 10, 0).getTime(),
        timeZone: 'Asia/Shanghai'
      })
      expect(resOk.ok).toBe(true)
      if (resOk.ok) {
        expect(resOk.data.intentKind).toBe('schedule')
        expect(resOk.data.candidates[0]?.title).toBe('项目组会')
      }

      // 模拟返回非 JSON 乱码时无缝回退 localParse
      nextPayload = 'sorry i cannot format json'
      const resFallback = await provider.parse({
        description: '你能干什么？ 下午三点上课',
        referenceTime: new Date(2026, 11, 10, 10, 0).getTime(),
        timeZone: 'Asia/Shanghai'
      })
      expect(resFallback.ok).toBe(true)
      if (resFallback.ok) {
        expect(resFallback.data.intentKind).toBe('schedule')
        expect(resFallback.data.candidates[0]?.title).toBe('上课')
        expect(resFallback.data.usedLocalRules).toBe(true)
      }

      nextPayload = '进入普通零号大坝前，先在游戏地图上确认本局撤离点。'
      const tutorial = await provider.parse({
        description: '普坝跑刀教学', referenceTime: Date.now(), timeZone: 'Asia/Shanghai'
      })
      expect(tutorial.ok && tutorial.data).toMatchObject({ intentKind: 'chitchat', replyText: nextPayload, candidates: [] })
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
