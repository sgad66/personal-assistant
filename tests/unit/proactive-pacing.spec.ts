import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_PROACTIVE_SETTINGS,
  canDeliverProactive,
  createProactiveState,
  effectiveMindSweepMs,
  effectiveMonitorIntervalMinutes,
  isInProactiveQuietHours,
  normalizeProactiveSettings,
  presetProactiveSettings,
  recordProactiveDelivery
} from '@shared/proactive/pacing'
import { ProactiveService } from '@main/proactive/proactive-service'
import { HOUR_MS, MINUTE_MS } from '@shared/time-kit'
import { at } from '../helpers/harness'

describe('proactive message pacing', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('defaults to gentle low-frequency pacing with 60-min gap, 4/day cap, and silent background notify', () => {
    expect(DEFAULT_PROACTIVE_SETTINGS.pace).toBe('gentle')
    expect(DEFAULT_PROACTIVE_SETTINGS.minIntervalMinutes).toBe(60)
    expect(DEFAULT_PROACTIVE_SETTINGS.maxDailyMessages).toBe(4)
    expect(DEFAULT_PROACTIVE_SETTINGS.silentBackgroundNotify).toBe(true)
    expect(effectiveMonitorIntervalMinutes(5, DEFAULT_PROACTIVE_SETTINGS)).toBe(20)
    expect(effectiveMindSweepMs(DEFAULT_PROACTIVE_SETTINGS)).toBe(4 * HOUR_MS)
  })

  it('blocks proactive messages during overnight quiet hours, cooldown, and daily cap', () => {
    const settings = DEFAULT_PROACTIVE_SETTINGS
    const initial = createProactiveState()

    expect(isInProactiveQuietHours(settings, at(2026, 12, 9, 22, 15))).toBe(true)
    expect(isInProactiveQuietHours(settings, at(2026, 12, 9, 7, 30))).toBe(true)
    expect(isInProactiveQuietHours(settings, at(2026, 12, 9, 10, 0))).toBe(false)

    expect(canDeliverProactive(settings, initial, at(2026, 12, 9, 22, 15))).toEqual({
      allowed: false,
      reason: 'quiet_hours'
    })

    const t1 = at(2026, 12, 9, 10, 0)
    expect(canDeliverProactive(settings, initial, t1)).toEqual({ allowed: true })
    const s1 = recordProactiveDelivery(initial, 'monitor_checkin', t1)

    // Within 60 min cooldown -> blocked
    expect(canDeliverProactive(settings, s1, t1 + 30 * MINUTE_MS)).toEqual({
      allowed: false,
      reason: 'cooldown'
    })
    // At 60 min -> allowed again
    const t2 = t1 + 60 * MINUTE_MS
    expect(canDeliverProactive(settings, s1, t2)).toEqual({ allowed: true })

    // Hit 4/day cap
    const s2 = recordProactiveDelivery(s1, 'care', t2)
    const s3 = recordProactiveDelivery(s2, 'monitor_scan', t2 + 70 * MINUTE_MS)
    const s4 = recordProactiveDelivery(s3, 'mind_kickoff', t2 + 140 * MINUTE_MS)
    expect(canDeliverProactive(settings, s4, t2 + 210 * MINUTE_MS)).toEqual({
      allowed: false,
      reason: 'daily_cap'
    })

    // Next morning after quiet hours -> cap resets cleanly
    expect(canDeliverProactive(settings, s4, at(2026, 12, 10, 9, 0))).toEqual({ allowed: true })
  })

  it('switches cleanly between minimal, gentle, and normal presets and persists across restarts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-proactive-'))
    dirs.push(dir)

    let now = at(2026, 12, 9, 11, 0)
    const svc = new ProactiveService({ userDataDir: dir, clock: () => now })
    expect(svc.settings().pace).toBe('gentle')
    expect(svc.settings().scheduleReminderPresentation).toBe('automatic')
    svc.updateSettings({ scheduleReminderPresentation: 'system_notification' })
    expect(svc.tryConsume('care', now)).toBe(true)
    expect(svc.tryConsume('mind_kickoff', now + 5 * MINUTE_MS)).toBe(false)

    const updated = svc.updateSettings({ pace: 'minimal' })
    expect(updated.settings.pace).toBe('minimal')
    expect(updated.settings.minIntervalMinutes).toBe(presetProactiveSettings('minimal').minIntervalMinutes)
    expect(updated.settings.maxDailyMessages).toBe(2)
    expect(svc.effectiveMonitorInterval(5)).toBe(60)

    const reloaded = new ProactiveService({ userDataDir: dir, clock: () => now })
    expect(reloaded.settings().pace).toBe('minimal')
    expect(reloaded.settings().scheduleReminderPresentation).toBe('system_notification')
    expect(reloaded.view(now).sentToday).toBe(1)

    const norm = normalizeProactiveSettings({ pace: 'normal', minIntervalMinutes: 5, maxDailyMessages: 99 })
    expect(norm.minIntervalMinutes).toBe(10)
    expect(norm.maxDailyMessages).toBe(20)
  })
})
