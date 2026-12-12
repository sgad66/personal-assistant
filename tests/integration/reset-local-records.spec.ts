import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppContext } from '../../src/main/app-context'
import { MindService } from '../../src/main/mind/mind-service'
import { DesktopMonitorService } from '../../src/main/monitor/monitor-service'
import { ProactiveService } from '../../src/main/proactive/proactive-service'
import { ScreenshotArchiveService } from '../../src/main/services/screenshot-archive'
import { resetLocalRecords } from '../../src/main/services/reset-local-records'
import { DataStore } from '../../src/main/storage/data-store'
import { appendChange, isCursorExpired } from '../../src/main/sync/change-log'
import { createSyncState } from '@shared/storage/normalize'
import { HOUR_MS } from '@shared/time-kit'
import { at } from '../helpers/harness'

describe('resetLocalRecords integration', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('clears all local records on disk and in memory while preserving settings and sync devices', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-reset-test-'))
    dirs.push(dir)

    const now = at(2026, 6, 10, 10, 0)
    const clock = (): number => now
    const baseCtx = createAppContext({ userDataDir: dir, clock })
    const monitor = new DesktopMonitorService({
      ctx: baseCtx,
      userDataDir: dir,
      proactive: baseCtx.proactive,
      captureScreen: async () => undefined
    })
    const ctx = { ...baseCtx, monitor }

    // 1. Configure custom settings & paired sync device that MUST be preserved
    ctx.care.updateSettings({ morningTime: '07:45' })
    ctx.mind.updateSettings({ kickoffTime: '22:00' })
    ctx.proactive.updateSettings({ pace: 'minimal' })
    monitor.updateSettings({ intervalMinutes: 30 })
    ctx.store.write((draft) => {
      const sync = createSyncState(now)
      sync.devices.push({
        deviceId: 'dev_keep_1',
        name: 'Pixel Test',
        platform: 'android',
        pairedAt: now,
        status: 'trusted',
        permission: 'read_write',
        credentialFingerprint: 'fp-123',
        credentialVault: 'plain',
        revocationEpoch: 0,
        lastClientSeq: 1,
        lastAckedCursor: 1,
        appVersionCode: 1
      })
      sync.changeLog.push({
        seq: 1,
        eventId: 'evt_1',
        revision: 1,
        kind: 'upsert',
        originDevice: 'desktop',
        at: now
      })
      sync.changeSeq = 1
      sync.processedOps.push({
        opId: 'op_1',
        deviceId: 'dev_keep_1',
        eventId: 'evt_1',
        outcome: 'applied',
        at: now
      })
      draft.sync = sync
    })

    // 2. Seed records across all stores
    const createdEvent = ctx.scheduleService.createEvent(
      {
        title: '产品评审会',
        startAt: now + 2 * HOUR_MS,
        endAt: now + 3 * HOUR_MS,
        sourceModality: 'text'
      },
      { allowConflict: true, allowPast: true }
    )
    expect(createdEvent.ok).toBe(true)

    await ctx.conversation.submit({
      clientMessageId: 'msg-reset-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '帮我记一下今天终于把同步协议修好了' }]
    })
    ctx.store.write((draft) => {
      draft.summary = {
        text: '测试对话摘要',
        coversUntil: draft.messages[0]?.messageId ?? 'm1',
        messageCount: draft.messages.length,
        updatedAt: now
      }
    })

    const createdGoal = ctx.goals.create({
      title: '每日阅读',
      instruction: '每天阅读 30 分钟',
      cadence: 'daily',
      hour: 20,
      minute: 0
    })
    expect(createdGoal.ok).toBe(true)

    const createdMemory = ctx.memories.add('喜欢在上午开会', 'preference', 'user')
    expect(createdMemory.ok).toBe(true)

    await ctx.mind.dropFragment({ text: '暗房灵感：整理本周产品迭代清单' })
    ctx.proactive.recordDelivered('monitor_scan', now)
    ctx.aiDiagnostics.record({
      at: now,
      channel: 'text',
      boundPresetName: 'DeepSeek',
      sourceName: 'DeepSeek',
      stage: 'connect_first_byte',
      failureClass: 'timeout',
      durationMs: 1200,
      autoRetried: false,
      retryCount: 0
    })
    ctx.screenshots.save({
      bytes: Buffer.from('fake-jpeg-data'),
      mimeType: 'image/jpeg',
      fileName: 'shot.jpg',
      source: 'scan',
      contentText: '屏幕截图文字内容',
      now
    })

    const srcImage = join(dir, 'sample-chat.png')
    writeFileSync(srcImage, Buffer.from('png-bytes'))
    const savedChatMedia = ctx.chatMedia.saveFromFile(srcImage, 'image', 'image/png')
    expect(savedChatMedia).toBeDefined()

    ctx.tempFiles.stageBytes('temp-upload.png', Buffer.from('temp-bytes'), 'image')
    await monitor.runCheckinNow('10:00')

    const emittedEvents: string[] = []
    ctx.events.on('schedule-changed', () => emittedEvents.push('schedule-changed'))
    ctx.events.on('conversation-changed', () => emittedEvents.push('conversation-changed'))
    ctx.events.on('goal-changed', () => emittedEvents.push('goal-changed'))
    ctx.events.on('memory-changed', () => emittedEvents.push('memory-changed'))
    ctx.events.on('local-records-reset', () => emittedEvents.push('local-records-reset'))

    // 3. Execute reset
    const oldCursor = ctx.store.snapshot().sync!.changeSeq
    const res = resetLocalRecords(ctx)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.data.clearedEvents).toBeGreaterThanOrEqual(1)
    expect(res.data.clearedMessages).toBeGreaterThanOrEqual(2)
    expect(res.data.clearedReminders).toBeGreaterThanOrEqual(1)
    expect(res.data.clearedGoals).toBe(1)
    expect(res.data.clearedMemories).toBe(1)
    expect(res.data.clearedMindFragments).toBeGreaterThanOrEqual(1)
    expect(res.data.clearedScreenshots).toBe(1)
    expect(res.data.clearedChatMedia).toBe(1)
    expect(res.data.clearedMonitorLogs).toBe(1)
    expect(emittedEvents).toEqual([
      'schedule-changed',
      'conversation-changed',
      'goal-changed',
      'memory-changed',
      'local-records-reset'
    ])

    // 4. Verify in-memory cleared state
    const snap = ctx.store.snapshot()
    expect(snap.events).toHaveLength(0)
    expect(snap.messages).toHaveLength(0)
    expect(snap.reminders).toHaveLength(0)
    expect(snap.goals).toHaveLength(0)
    expect(snap.memories).toHaveLength(0)
    expect(snap.summary).toBeUndefined()
    expect(snap.session.state).toBe('idle')
    expect(snap.sync?.changeLog).toHaveLength(0)
    expect(snap.sync?.conflicts).toHaveLength(0)
    expect(snap.sync?.processedOps).toHaveLength(0)
    expect(snap.sync?.devices).toHaveLength(1)
    expect(snap.sync?.devices[0]?.deviceId).toBe('dev_keep_1')
    expect(snap.careSettings.morningTime).toBe('07:45')

    expect(ctx.mind.view().fragments).toHaveLength(0)
    expect(ctx.mind.view().settings.kickoffTime).toBe('22:00')
    expect(monitor.view().state.recentLogs).toHaveLength(0)
    expect(monitor.view().settings.intervalMinutes).toBe(30)
    expect(ctx.screenshots.list(snap.events, now).items).toHaveLength(0)
    expect(ctx.proactive.view(now).sentToday).toBe(0)
    expect(ctx.proactive.view(now).settings.pace).toBe('minimal')
    expect(ctx.aiDiagnostics.list()).toHaveLength(0)
    expect(ctx.tempFiles.isEmpty()).toBe(true)

    const chatMediaDir = join(dir, 'chat-media')
    expect(existsSync(chatMediaDir) ? readdirSync(chatMediaDir) : []).toHaveLength(0)

    // 5. Verify fresh instances reloaded from disk match cleared state & preserved settings
    const reloadedStore = new DataStore({ filePath: join(dir, 'data.json'), clock })
    const reloadedSnap = reloadedStore.snapshot()
    expect(reloadedSnap.events).toHaveLength(0)
    expect(reloadedSnap.messages).toHaveLength(0)
    expect(reloadedSnap.reminders).toHaveLength(0)
    expect(reloadedSnap.goals).toHaveLength(0)
    expect(reloadedSnap.memories).toHaveLength(0)
    expect(reloadedSnap.summary).toBeUndefined()
    expect(reloadedSnap.careSettings.morningTime).toBe('07:45')
    expect(reloadedSnap.sync?.devices).toHaveLength(1)
    const sync = reloadedSnap.sync!
    expect(sync.changeSeq).toBe(oldCursor + 1)
    expect(isCursorExpired(sync, oldCursor)).toBe(true)
    expect(isCursorExpired(sync, sync.changeSeq)).toBe(false)
    const updated = appendChange(sync, {
      eventId: 'new-event', revision: 1, kind: 'upsert', originDevice: 'desktop'
    }, now)
    expect(isCursorExpired(updated.state, oldCursor)).toBe(true)

    const reloadedMind = new MindService({
      ctx: { store: reloadedStore, tempFiles: ctx.tempFiles, clock, aiAccess: () => ctx.aiAccess() },
      userDataDir: dir
    })
    expect(reloadedMind.view().fragments).toHaveLength(0)
    expect(reloadedMind.view().settings.kickoffTime).toBe('22:00')

    const reloadedMonitor = new DesktopMonitorService({
      ctx: baseCtx,
      userDataDir: dir,
      captureScreen: async () => undefined
    })
    expect(reloadedMonitor.view().state.recentLogs).toHaveLength(0)
    expect(reloadedMonitor.view().settings.intervalMinutes).toBe(30)

    const reloadedShots = new ScreenshotArchiveService({ dir: join(dir, 'screenshots'), clock })
    expect(reloadedShots.list([], now).items).toHaveLength(0)

    const reloadedProactive = new ProactiveService({ userDataDir: dir, clock })
    expect(reloadedProactive.view(now).sentToday).toBe(0)
    expect(reloadedProactive.view(now).settings.pace).toBe('minimal')
  })
})
