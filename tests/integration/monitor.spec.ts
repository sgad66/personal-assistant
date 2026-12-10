import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppContext } from '../../src/main/app-context'
import { DesktopMonitorService, type MonitorNoticeEvent } from '../../src/main/monitor/monitor-service'
import type { IImageToTextProvider } from '../../src/main/providers/types'
import { ok } from '@shared/result'
import { DAY_MS } from '@shared/time-kit'
import { at } from '../helpers/harness'

describe('DesktopMonitorService integration', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('auto-schedules from background screen captures, deduplicates repeats, and cleans temp screenshots', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-scan-'))
    dirs.push(dir)

    let now = at(2026, 4, 15, 11, 0)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })

    let screenText = '明天下午三点在3号会议室开项目评审会'
    let stagedPath = ''
    const extractMock = vi.fn<IImageToTextProvider['extract']>(async (tempFilePath) => {
      stagedPath = tempFilePath
      return ok({ text: screenText })
    })
    const baseAccess = ctx.aiRegistry.current()
    ctx.aiRegistry.publish({
      ...baseAccess,
      vision: {
        kind: 'ready',
        presetId: 'glm',
        endpoint: 'https://example.invalid',
        model: 'glm-4.6v-flash',
        provider: { extract: extractMock }
      }
    })

    let imageHash = 'frame-hash-1'
    const notices: MonitorNoticeEvent[] = []
    const monitor = new DesktopMonitorService({
      ctx,
      userDataDir: dir,
      captureScreen: async () => ({
        bytes: Buffer.from('fake-jpeg-bytes'),
        mimeType: 'image/jpeg',
        hash: imageHash
      }),
      onNotice: (notice) => notices.push(notice)
    })

    // Foreground should stay silent when polling.
    monitor.setBackground(false)
    expect(await monitor.scanIfDue()).toBeUndefined()
    expect(extractMock).not.toHaveBeenCalled()

    // Switching to background should scan and auto-create a schedule event.
    monitor.setBackground(true)
    const first = await monitor.scanIfDue()
    expect(first?.status).toBe('scheduled')
    expect(first?.createdCount).toBe(1)

    const activeEvents = () => ctx.store.snapshot().events.filter((e) => e.status === 'active')
    const events = activeEvents()
    expect(events).toHaveLength(1)
    expect(events[0]?.title).toContain('项目评审会')
    expect(events[0]?.importSourceLabel).toBe('桌面监听')
    expect(events[0]?.sourceMediaId).toMatch(/^img_shot_/)
    expect(notices.some((n) => n.kind === 'auto_scheduled')).toBe(true)
    const autoNotice = notices.find((n) => n.kind === 'auto_scheduled')
    expect(autoNotice?.message.media?.[0]?.mediaId).toBe(events[0]?.sourceMediaId)

    // Original screenshot file is preserved losslessly in archive while event is upcoming.
    const savedRaw = ctx.screenshots.read(events[0]!.sourceMediaId!)
    expect(savedRaw).not.toBeNull()
    expect(Buffer.from(savedRaw!.bytes).toString('utf-8')).toBe('fake-jpeg-bytes')

    // Temp screenshot must be released after OCR completes.
    expect(stagedPath).not.toBe('')
    expect(existsSync(stagedPath)).toBe(false)
    expect(readdirSync(ctx.tempFiles.directory)).toHaveLength(0)

    // Re-scanning after default 20-min interval with identical hash skips without creating duplicates.
    now += 25 * 60_000
    const unchanged = await monitor.scanIfDue()
    expect(unchanged?.status).toBe('unchanged')
    expect(activeEvents()).toHaveLength(1)

    // Even with a changed image hash, identical schedule text should not create duplicate events.
    imageHash = 'frame-hash-2'
    screenText = '明天下午三点在3号会议室开项目评审会'
    now += 25 * 60_000
    const repeat = await monitor.scanIfDue()
    expect(repeat?.status).toBe('unchanged')
    expect(activeEvents()).toHaveLength(1)

    // Once the scheduled event has ended, pruning automatically deletes the expired original screenshot.
    now = events[0]!.endAt + 60_000
    monitor.pruneScreenshots()
    expect(ctx.screenshots.read(events[0]!.sourceMediaId!)).toBeNull()
  })

  it('asks for new schedules and summarizes upcoming work at 10:00, 14:00, and 20:00', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-checkin-'))
    dirs.push(dir)

    let now = at(2026, 4, 15, 9, 55)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })

    // Seed an upcoming event and an active goal to verify summary content.
    ctx.scheduleService.createEvent(
      {
        title: '准备周会材料',
        startAt: now + 3 * 60 * 60_000,
        endAt: now + 4 * 60 * 60_000,
        sourceModality: 'text'
      },
      { allowConflict: true, allowPast: false, now }
    )
    ctx.goals.create({
      title: '完成季度项目复盘',
      instruction: '整理各模块数据与里程碑结论',
      cadence: 'daily'
    })

    const notices: MonitorNoticeEvent[] = []
    const monitor = new DesktopMonitorService({
      ctx,
      userDataDir: dir,
      captureScreen: async () => undefined,
      onNotice: (notice) => notices.push(notice)
    })

    expect(await monitor.runDueCheckin(now)).toBe(false)

    // 10:00 morning check-in
    now = at(2026, 4, 15, 10, 5)
    expect(await monitor.runDueCheckin(now)).toBe(true)
    expect(await monitor.runDueCheckin(now)).toBe(false)

    // 14:00 afternoon check-in
    now = at(2026, 4, 15, 14, 10)
    expect(await monitor.runDueCheckin(now)).toBe(true)

    // 20:00 evening check-in
    now = at(2026, 4, 15, 20, 0)
    expect(await monitor.runDueCheckin(now)).toBe(true)

    const checkins = notices.filter((n) => n.kind === 'checkin')
    expect(checkins).toHaveLength(3)
    expect(checkins.map((c) => c.title)).toEqual([
      '上午好 · 10:00 日程例行询问',
      '下午好 · 14:00 日程例行询问',
      '晚上好 · 20:00 日程例行询问'
    ])
    expect(checkins[0]?.message.content).toContain('有没有新的日程需要我帮你添加')
    expect(checkins[0]?.message.content).toContain('准备周会材料')
    expect(checkins[0]?.message.content).toContain('完成季度项目复盘')

    // Next day's 10:00 fires cleanly again.
    now = at(2026, 4, 15, 10, 0) + DAY_MS
    expect(await monitor.runDueCheckin(now)).toBe(true)
  })

  it('扫描微信群问卷截止通知时，在18号前（12月17日 09:00）自动安排提醒（兼容 OCR 与单跳多模态）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-deadline-'))
    dirs.push(dir)

    const now = at(2026, 12, 9, 21, 47)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })

    // 1. OCR -> Parser 路径：即使群消息只有“12月18日前完成问卷填写”，也能排进 12 月 17 日 09:00
    const baseAccess = ctx.aiRegistry.current()
    ctx.aiRegistry.publish({
      ...baseAccess,
      vision: {
        kind: 'ready',
        presetId: 'doubao',
        endpoint: 'https://ark.cn-beijing.volces.com/api/v3',
        model: 'doubao-seed-2-1-lite-260915',
        provider: {
          extract: async () =>
            ok({
              text: 'AI基础与应用教学评价:\nAI基础与应用教学评价问卷已在QMPlus平台开放，请同学们于12月18日前完成问卷填写'
            })
        }
      }
    })

    const monitor = new DesktopMonitorService({
      ctx,
      userDataDir: dir,
      captureScreen: async () => ({
        bytes: Buffer.from('fake-wechat-screen'),
        mimeType: 'image/jpeg',
        hash: 'wechat-hash-1'
      })
    })

    const ocrScan = await monitor.scanNow({ force: true })
    expect(ocrScan.status).toBe('scheduled')
    expect(ocrScan.createdCount).toBe(1)

    const eventsAfterOcr = ctx.store.snapshot().events.filter((e) => e.status === 'active')
    expect(eventsAfterOcr).toHaveLength(1)
    expect(eventsAfterOcr[0]?.startAt).toBe(at(2026, 12, 17, 9, 0))
    expect(eventsAfterOcr[0]?.endAt).toBe(at(2026, 12, 17, 10, 0))

    // 2. 单跳 understandImage 路径 + 对话触发“扫描这个页面”
    const dir2 = mkdtempSync(join(tmpdir(), 'pa-monitor-singlehop-'))
    dirs.push(dir2)
    const ctx2 = createAppContext({ userDataDir: dir2, modelsDir: join(dir2, 'models'), clock: () => now })
    const base2 = ctx2.aiRegistry.current()
    ctx2.aiRegistry.publish({
      ...base2,
      vision: {
        kind: 'ready',
        presetId: 'doubao',
        endpoint: 'https://ark.cn-beijing.volces.com/api/v3',
        model: 'doubao-seed-2-1-lite-260915',
        provider: {
          extract: async () => ok({ text: '' }),
          understandImage: async () =>
            ok({
              intentKind: 'schedule',
              replyText: '已识别到 12 月 18 日前需要填写教学评价问卷。',
              confidence: 0.95,
              extractedText: 'AI基础与应用教学评价问卷已在QMPlus平台开放，请同学们于12月18日前完成问卷填写',
              candidates: [
                {
                  title: '填写AI基础与应用教学评价问卷',
                  startExpression: '12月18日前',
                  note: 'QMPlus平台 Dashboard Timeline 设为 Next 30 days'
                }
              ]
            })
        }
      }
    })

    const monitor2 = new DesktopMonitorService({
      ctx: ctx2,
      userDataDir: dir2,
      captureScreen: async () => ({
        bytes: Buffer.from('fake-wechat-screen-2'),
        mimeType: 'image/jpeg',
        hash: 'wechat-hash-2'
      })
    })
    ctx2.conversation.setScreenScanner((opts) => monitor2.scanNow(opts))

    const turnRes = await ctx2.conversation.submit({
      clientMessageId: 'scan-page-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '帮我扫描这个页面' }]
    })
    expect(turnRes.ok).toBe(true)
    if (!turnRes.ok) return
    expect(turnRes.data.assistantMessage.sourceLabel).toBe('桌面扫描')
    expect(turnRes.data.assistantMessage.content).toContain('填写AI基础与应用教学评价问卷')

    const scheduledEvents = ctx2.store.snapshot().events.filter((e) => e.status === 'active')
    expect(scheduledEvents).toHaveLength(1)
    expect(scheduledEvents[0]?.title).toBe('填写AI基础与应用教学评价问卷')
    expect(scheduledEvents[0]?.startAt).toBe(at(2026, 12, 17, 9, 0))
  })

  it('enforces global proactive cooldown and quiet-hours pacing across monitor and care', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-pacing-'))
    dirs.push(dir)

    let now = at(2026, 4, 15, 10, 0)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })
    const monitor = new DesktopMonitorService({
      ctx,
      userDataDir: dir,
      proactive: ctx.proactive,
      captureScreen: async () => undefined
    })

    // 10:00 monitor check-in consumes global proactive slot
    expect(await monitor.runDueCheckin(now)).toBe(true)

    // 10:15 morning care is deferred because 60-min global cooldown is active
    now = at(2026, 4, 15, 10, 15)
    const beforeCount = ctx.store.snapshot().messages.length
    await ctx.care.runDue(now)
    expect(ctx.store.snapshot().messages.length).toBe(beforeCount)

    // 11:05 (65 min later) morning care is allowed again
    now = at(2026, 4, 15, 11, 5)
    await ctx.care.runDue(now)
    expect(ctx.store.snapshot().messages.length).toBe(beforeCount + 1)

    // Even if monitor interval was configured to 5 min, gentle pacing enforces >= 20 min floor
    monitor.updateSettings({ intervalMinutes: 5 })
    expect(ctx.proactive.effectiveMonitorInterval(monitor.view().settings.intervalMinutes)).toBe(20)
  })
})
