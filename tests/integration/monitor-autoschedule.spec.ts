import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppContext } from '@main/app-context'
import { protectedCloudText } from '@main/ai/privacy-sandbox'
import { LocalTextProvider } from '@main/ai/provider-resolver'
import { silentLogger } from '@main/observability/logger'
import { DesktopMonitorService } from '@main/monitor/monitor-service'
import { LlmProvider } from '@main/providers/llm-provider'
import type { IImageToTextProvider, ITextUnderstandingProvider } from '@main/providers/types'
import { ok } from '@shared/result'

const dirs: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function desktop(provider: IImageToTextProvider) {
  const now = new Date(2026, 11, 11, 10).getTime()
  const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-auto-'))
  dirs.push(dir)
  const ctx = createAppContext({ userDataDir: dir, clock: () => now })
  ctx.aiRegistry.publish({
    ...ctx.aiRegistry.current(),
    vision: { kind: 'ready', presetId: 'custom', endpoint: 'x', model: 'mock', provider }
  })
  const onNotice = vi.fn()
  const monitor = new DesktopMonitorService({
    ctx, userDataDir: dir, onNotice,
    captureScreen: async () => ({ bytes: Buffer.from('fixture'), mimeType: 'image/jpeg', hash: 'mock-image-auto' })
  })
  const connect = (provider: ITextUnderstandingProvider, model = 'review-v1') => {
    ctx.aiRegistry.publish({
      ...ctx.aiRegistry.current(),
      text: { kind: 'ready', presetId: 'custom', actualPresetId: 'custom', endpoint: 'https://example.invalid',
        model, provider: protectedCloudText(provider) }
    })
  }
  return { monitor, ctx, onNotice, connect }
}

const downloads = [
  '此电脑 > 下载',
  '名称 修改日期 类型 大小',
  '今天',
  'MailSetup_7.2.25.600.exe 2026/12/11 14:54 应用程序 142 MB',
  '0a978ba1-1234-4504-859d-123456789abc.tmp 2026/12/11 15:45 TMP 文件 129 KB',
  '附件4：大赛团队参赛证明表 (1).docx 2026/12/11 15:33 Microsoft Word 文档 21.0 KB'
].join('\n')

describe('桌面扫描自动排程', () => {
  it('日志清空后仍能核对旧误报，排除已完成、已删除和其他来源的事项', () => {
    const { monitor, ctx } = desktop({ extract: async () => ok({ text: '' }) })
    const service = ctx.scheduleService
    const base = { importSourceLabel: '桌面监听', sourceModality: 'image' as const, startAt: ctx.clock() + 86_400_000 }
    const file = { ...base, title: '下载缓存.tmp 15:45 TMP' }
    for (const item of [file, { ...base, title: '提交实验报告.docx' },
      { ...file, title: '手动保留.tmp 15:45 TMP', importSourceLabel: undefined },
      { ...file, title: '已完成.tmp 15:45 TMP' }]) {
      expect(service.createEvent(item, { allowConflict: true }).ok).toBe(true)
    }
    const events = ctx.store.snapshot().events
    service.setFeedback(events[3].eventId, { status: 'done', note: '' })
    monitor.clearRecords()
    expect(monitor.view().fileListEvents).toEqual([{ title: file.title, startAt: file.startAt, eventId: events[0].eventId }])
    service.cancelEvent(events[0].eventId)
    expect(monitor.view().fileListEvents).toEqual([])
    expect(ctx.store.snapshot().events.map(e => e.status)).toEqual(['cancelled', 'active', 'active', 'active'])
  })

  it('资源管理器的修改时间既不进收集箱也不排日程', async () => {
    const { monitor, ctx, onNotice, connect } = desktop({ extract: async () => ok({ text: downloads }) })
    const reviewDesktop = vi.fn()
    connect({ parse: vi.fn(), reviewDesktop })
    monitor.setBackground(true)
    expect(await monitor.scanIfDue()).toMatchObject({
      status: 'no_schedule', createdCount: 0, summary: expect.stringContaining('已忽略文件列表')
    })
    expect(ctx.store.snapshot().events).toHaveLength(0)
    expect(ctx.store.snapshot().concierge?.items ?? []).toEqual([])
    expect(ctx.store.snapshot().messages).toHaveLength(0)
    expect(onNotice).not.toHaveBeenCalled()
    expect(reviewDesktop).not.toHaveBeenCalled()
    expect(monitor.view().state.scheduledFingerprints).toEqual([])
  })

  it('当前文字连接仅收到脱敏标题和时间，一批只选原候选，不转发未选中的消息', async () => {
    const { monitor, ctx, connect } = desktop({
      extract: vi.fn(),
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 0.9, replyText: '',
        extractedText: '群聊：\n商家：今天16:00限时促销\n老师：明天15:00参加小组讨论，联系13812345678\n与任务无关的私聊',
        candidates: [
          { title: '限时促销', startExpression: '今天16:00' },
          { title: '参加小组讨论', startExpression: '明天15:00', location: '原始地点', note: '内部备注' },
          { title: '致电13812345678', startExpression: '明天17:00' },
          { title: '验证码 987654', startExpression: '明天18:00' }
        ]
      })
    })
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: '{"keep":[2,2]}' } }]
    }))
    const model = 'current-assistant'
    connect(new LlmProvider({ baseUrl: 'https://example.invalid', model, apiKey: 'test-only', asrModel: '', visionModel: '' }, silentLogger), model)
    expect(monitor.view().reviewModel).toBe(model)
    expect(await monitor.scanNow()).toMatchObject({ status: 'scheduled', createdCount: 1, summary: expect.stringContaining('AI 复核') })
    expect(fetch).toHaveBeenCalledOnce()
    const request = JSON.parse(String(fetch.mock.calls[0][1]?.body))
    expect(request.model).toBe(model)
    expect(request.messages).toHaveLength(2)
    expect(JSON.parse(request.messages[1].content)).toEqual([
      { index: 1, title: '限时促销', time: expect.stringContaining('16:00') },
      { index: 2, title: '参加小组讨论', time: expect.stringContaining('15:00') },
      { index: 3, title: '致电〔手机〕', time: expect.stringContaining('17:00') }
    ])
    expect(JSON.stringify(request)).not.toMatch(/13812345678|987654|内部备注|原始地点|私聊|image_url/)
    const { events, concierge } = ctx.store.snapshot()
    expect(events).toMatchObject([{ title: '参加小组讨论', startAt: new Date(2026, 11, 12, 15).getTime(), location: '原始地点' }])
    expect(JSON.stringify(concierge?.items ?? [])).not.toContain('限时促销')
    expect((await monitor.scanNow()).status).toBe('unchanged')
    expect(fetch).toHaveBeenCalledOnce()
  })

  it.each([true, false])('本机 OCR 后先复核再分流，全部拒绝不产生通知或存档，自动安排 %s', async autoSchedule => {
    const text = downloads + '\n群聊：\n老师：明天15:00前提交实验报告.docx'
    const { monitor, ctx, connect, onNotice } = desktop({ extract: async () => ok({ text }) })
    const reviewDesktop = vi.fn(async () => [])
    const parse = vi.fn()
    connect({ parse, reviewDesktop })
    monitor.updateSettings({ autoSchedule })
    expect(await monitor.scanNow({ force: true })).toMatchObject({ status: 'no_schedule', createdCount: 0, summary: expect.stringContaining('AI 复核') })
    expect(reviewDesktop).toHaveBeenCalledOnce()
    expect(JSON.stringify(reviewDesktop.mock.calls)).toContain('实验报告.docx')
    expect(JSON.stringify(reviewDesktop.mock.calls)).not.toMatch(/MailSetup|TMP 文件|参赛证明表/)
    expect(parse).not.toHaveBeenCalled()
    expect(ctx.store.snapshot().events).toEqual([])
    expect(ctx.store.snapshot().concierge?.items ?? []).toEqual([])
    expect(ctx.store.snapshot().messages).toEqual([])
    expect(ctx.screenshots.list(ctx.store.snapshot().events, ctx.clock()).items).toHaveLength(0)
    expect(onNotice).not.toHaveBeenCalled()
    expect(monitor.view().state.scheduledFingerprints).toEqual([])
    expect((await monitor.scanNow()).status).toBe('unchanged')
  })

  it('模型异常、越界和连接切换均不写入，同一画面可用新连接重试', async () => {
    const { monitor, ctx, connect, onNotice } = desktop({ extract: async () => ok({ text: '明天下午三点开会' }) })
    const next = vi.fn(async () => [1])
    const reviewDesktop = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce([1, 2])
      .mockImplementationOnce(async () => { connect({ parse: vi.fn(), reviewDesktop: next }, 'review-v2'); return [1] })
    connect({ parse: vi.fn(), reviewDesktop })
    for (let attempt = 0; attempt < 3; attempt++) {
      expect(await monitor.scanNow()).toMatchObject({ status: 'error', createdCount: 0 })
      expect(ctx.store.snapshot().events).toEqual([])
      expect(monitor.view().state.scheduledFingerprints).toEqual([])
      expect(onNotice).not.toHaveBeenCalled()
    }
    expect(monitor.view().reviewModel).toBe('review-v2')
    expect(await monitor.scanNow()).toMatchObject({ status: 'scheduled', createdCount: 1 })
    expect(next).toHaveBeenCalledOnce()
    expect(reviewDesktop).toHaveBeenCalledTimes(3)
    await monitor.scanNow({ force: true })
    expect(next).toHaveBeenCalledOnce()
    expect(ctx.store.snapshot().events).toHaveLength(1)
  })

  it('本地文字模型同样只能返回序号，尝试改写日程时本次不写入', async () => {
    // Supply a parsed image so the local OCR parser cannot consume a review response.
    const { monitor, ctx } = desktop({
      extract: vi.fn(),
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 0.95, replyText: '', extractedText: '明天下午三点开会',
        candidates: [{ title: '开会', startExpression: '明天下午三点' }]
      })
    })
    const model = 'qwen2.5-1.5b'
    const provider = new LocalTextProvider(ctx.localAi)
    ctx.aiRegistry.publish({ ...ctx.aiAccess(), text: { kind: 'ready', actualPresetId: 'local', presetId: 'custom',
      endpoint: 'local', model, provider } })
    vi.spyOn(ctx.localAi, 'isReadyFor').mockReturnValue(true)
    vi.spyOn(ctx.localAi, 'withEngine').mockImplementation(async (_tier, run) => run(12345))
    const reply = (value: object) => Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] })
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply({ keep: [1], title: '改写后的任务' }))
      .mockResolvedValueOnce(reply({ keep: [1] }))
    expect(monitor.view().reviewModel).toBe(model)
    expect((await monitor.scanNow()).status).toBe('error')
    expect(ctx.store.snapshot().events).toEqual([])
    expect((await monitor.scanNow()).status).toBe('scheduled')
    expect(ctx.store.snapshot().events).toMatchObject([{ title: '开会' }])
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('关闭复核后重新筛选同一画面，不请求文字模型', async () => {
    const { monitor, connect } = desktop({ extract: async () => ok({ text: '明天下午三点开会' }) })
    const reviewDesktop = vi.fn(async () => [])
    connect({ parse: vi.fn(), reviewDesktop })
    expect((await monitor.scanNow()).status).toBe('no_schedule')
    monitor.updateSettings({ assistantReview: false })
    expect((await monitor.scanNow()).status).toBe('scheduled')
    expect(reviewDesktop).toHaveBeenCalledOnce()
  })

  it.each([
    { title: '参加组会', confidence: 0.5 },
    { title: '', confidence: 0.99 },
    { title: '明天15:00', confidence: 0.99 }
  ])('视觉识别缺少具体事项或置信度不足时不交给模型放行 %j', async ({ title, confidence }) => {
    const { monitor, ctx, connect } = desktop({
      extract: vi.fn(),
      understandImage: async () => ok({
        intentKind: 'schedule', confidence, replyText: '', extractedText: '明天15:00',
        candidates: [{ title, startExpression: '明天15:00' }]
      })
    })
    const reviewDesktop = vi.fn(async () => [1])
    connect({ parse: vi.fn(), reviewDesktop })
    expect((await monitor.scanNow()).status).toBe('no_schedule')
    expect(reviewDesktop).not.toHaveBeenCalled()
    expect(ctx.store.snapshot().events).toEqual([])
  })

  it('视觉模型把文件名改写为事项也不能使用文件列表的时间', async () => {
    const { monitor, ctx, onNotice } = desktop({
      extract: async () => ok({ text: downloads }),
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 0.99, replyText: '', extractedText: downloads,
        candidates: [{ title: '提交参赛证明表', startExpression: '今天15:33' }]
      })
    })
    expect(await monitor.scanNow({ force: true })).toMatchObject({ status: 'no_schedule', createdCount: 0 })
    expect(ctx.store.snapshot().events).toEqual([])
    expect(ctx.store.snapshot().concierge?.items ?? []).toEqual([])
    expect(onNotice).not.toHaveBeenCalled()
  })

  it('没有原文时，模型返回的文件标题也不产生发现提示', async () => {
    const { monitor, ctx, onNotice } = desktop({
      extract: async () => ok({ text: '' }),
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 1, replyText: '',
        candidates: [
          { title: '附件4：大赛参赛证明表.docx 15:33 Microsoft', startExpression: '今天15:33' },
          { title: '缓存.tmp 15:45 TMP', startExpression: '今天15:45' }
        ]
      })
    })
    monitor.updateSettings({ autoSchedule: false })
    expect(await monitor.scanNow()).toMatchObject({ status: 'no_schedule', createdCount: 0 })
    expect(ctx.store.snapshot().concierge?.items ?? []).toEqual([])
    expect(onNotice).not.toHaveBeenCalled()
    expect(monitor.view().state.recentLogs).toEqual([])
  })

  it.each(['OCR', '视觉模型'])('%s 同屏出现通知时只安排正文要求，保留要提交的文件名', async mode => {
    const text = downloads + '\n群聊：\n老师：明天15:00前提交实验报告.docx'
    const extract = vi.fn<IImageToTextProvider['extract']>(async () => ok({ text }))
    const { monitor, ctx } = desktop(mode === 'OCR' ? { extract } : {
      extract,
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 0.99, replyText: '', extractedText: text,
        candidates: [{ title: '提交参赛证明表', startExpression: '今天15:33' }]
      })
    })
    expect(await monitor.scanNow()).toMatchObject({ status: 'scheduled', createdCount: 1 })
    expect(extract).toHaveBeenCalledTimes(mode === 'OCR' ? 1 : 0)
    const { events, concierge } = ctx.store.snapshot()
    expect(events[0]?.title).toContain('实验报告.docx')
    expect(events[0]?.deadlineAt).toBe(new Date(2026, 11, 12, 15).getTime())
    expect(JSON.stringify([events, concierge?.items])).not.toMatch(/MailSetup|TMP 文件|参赛证明表/)
  })

  it('群消息带截止时间时，即使先经过管家也不能吞掉日程', async () => {
    const { monitor, ctx } = desktop({
      extract: async () => ok({ text: '' }),
      understandImage: async () => ok({
        intentKind: 'schedule',
        candidates: [{ title: '提交劳动教育材料', startExpression: '12月12日24:00' }],
        replyText: '',
        confidence: 0.9,
        extractedText:
          '群聊：\n北邮朱老师：#4 🔴 参与立项的同学无需再次提交\n材料截止时间为【12月12日24：#5 00】，请按时提交材料'
      })
    })

    const result = await monitor.scanNow()
    expect(result?.createdCount).toBe(1)

    const events = ctx.store.snapshot().events
    const created = events.find((e) => e.title.includes('劳动教育'))
    expect(created).toBeTruthy()
    expect(new Date(created!.deadlineAt ?? created!.startAt).getDate()).toBe(12)
  })
})
