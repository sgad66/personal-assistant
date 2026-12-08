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
    const ctx = createAppContext({ userDataDir: dir, clock: () => now })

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
    expect(notices.some((n) => n.kind === 'auto_scheduled')).toBe(true)

    // Temp screenshot must be released after OCR completes.
    expect(stagedPath).not.toBe('')
    expect(existsSync(stagedPath)).toBe(false)
    expect(readdirSync(ctx.tempFiles.directory)).toHaveLength(0)

    // Re-scanning after interval with identical hash skips without creating duplicates.
    now += 10 * 60_000
    const unchanged = await monitor.scanIfDue()
    expect(unchanged?.status).toBe('unchanged')
    expect(activeEvents()).toHaveLength(1)

    // Even with a changed image hash, identical schedule text should not create duplicate events.
    imageHash = 'frame-hash-2'
    screenText = '明天下午三点在3号会议室开项目评审会'
    now += 10 * 60_000
    const repeat = await monitor.scanIfDue()
    expect(repeat?.status).toBe('unchanged')
    expect(activeEvents()).toHaveLength(1)
  })

  it('asks for new schedules and summarizes upcoming work at 10:00, 14:00, and 20:00', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-checkin-'))
    dirs.push(dir)

    let now = at(2026, 4, 15, 9, 55)
    const ctx = createAppContext({ userDataDir: dir, clock: () => now })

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
})
