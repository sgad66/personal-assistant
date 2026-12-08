import { describe, expect, it } from 'vitest'
import type { PendingIntent, ScheduleEvent } from '@shared/domain/types'
import {
  AUTO_SCHEDULE_MIN_CONFIDENCE,
  CHECKIN_GRACE_MS,
  DEFAULT_CHECKIN_TIMES,
  DEFAULT_MONITOR_SETTINGS,
  checkinPeriodLabel,
  createMonitorState,
  dueCheckinSlot,
  filterAutoScheduleCandidates,
  nextCheckinSlot,
  normalizeMonitorSettings,
  slotKeyOf
} from '@shared/monitor/rules'
import { MINUTE_MS } from '@shared/time-kit'
import { at } from '../helpers/harness'

describe('monitor rules', () => {
  it('defaults check-in schedule to 10:00, 14:00, and 20:00', () => {
    expect(DEFAULT_CHECKIN_TIMES).toEqual(['10:00', '14:00', '20:00'])
    expect(DEFAULT_MONITOR_SETTINGS.checkinTimes).toEqual(['10:00', '14:00', '20:00'])
    expect(checkinPeriodLabel('10:00')).toBe('上午')
    expect(checkinPeriodLabel('14:00')).toBe('下午')
    expect(checkinPeriodLabel('20:00')).toBe('晚上')
  })

  it('normalizes interval bounds and custom check-in clocks cleanly', () => {
    const normalized = normalizeMonitorSettings({
      intervalMinutes: 120,
      checkinTimes: ['20:00', '10:00', '10:00', 'bad-clock', '14:00']
    })
    expect(normalized.intervalMinutes).toBe(60)
    expect(normalized.checkinTimes).toEqual(['10:00', '14:00', '20:00'])
  })

  it('triggers dueCheckinSlot for 10:00, 14:00, 20:00 within grace window and deduplicates per slot', () => {
    const state = createMonitorState()

    expect(dueCheckinSlot(DEFAULT_MONITOR_SETTINGS, state, at(2026, 4, 15, 9, 59))).toBeUndefined()
    expect(dueCheckinSlot(DEFAULT_MONITOR_SETTINGS, state, at(2026, 4, 15, 10, 0))).toBe('10:00')
    expect(dueCheckinSlot(DEFAULT_MONITOR_SETTINGS, state, at(2026, 4, 15, 11, 29))).toBe('10:00')
    expect(
      dueCheckinSlot(DEFAULT_MONITOR_SETTINGS, state, at(2026, 4, 15, 10, 0) + CHECKIN_GRACE_MS)
    ).toBeUndefined()

    const after10 = {
      ...state,
      sentCheckinSlots: [slotKeyOf(at(2026, 4, 15, 10, 0), '10:00')]
    }
    expect(dueCheckinSlot(DEFAULT_MONITOR_SETTINGS, after10, at(2026, 4, 15, 10, 5))).toBeUndefined()
    expect(dueCheckinSlot(DEFAULT_MONITOR_SETTINGS, after10, at(2026, 4, 15, 14, 15))).toBe('14:00')
    expect(dueCheckinSlot(DEFAULT_MONITOR_SETTINGS, after10, at(2026, 4, 15, 20, 45))).toBe('20:00')

    expect(
      dueCheckinSlot(
        { ...DEFAULT_MONITOR_SETTINGS, checkinEnabled: false },
        state,
        at(2026, 4, 15, 10, 0)
      )
    ).toBeUndefined()
  })

  it('computes nextCheckinSlot across same day and next day', () => {
    const state = createMonitorState()
    expect(nextCheckinSlot(DEFAULT_MONITOR_SETTINGS, state, at(2026, 4, 15, 9, 30))?.slot).toBe('10:00')
    expect(nextCheckinSlot(DEFAULT_MONITOR_SETTINGS, state, at(2026, 4, 15, 10, 5))?.slot).toBe('14:00')
    expect(nextCheckinSlot(DEFAULT_MONITOR_SETTINGS, state, at(2026, 4, 15, 20, 5))?.slot).toBe('10:00')
  })

  it('filters auto-schedule candidates by confidence, time window, and duplicates', () => {
    const now = at(2026, 4, 15, 10, 0)
    const existingEvents: ScheduleEvent[] = [
      {
        eventId: 'evt-1',
        title: '产品评审会',
        startAt: at(2026, 4, 16, 15, 0),
        endAt: at(2026, 4, 16, 16, 0),
        sourceModality: 'text',
        hasConflict: false,
        status: 'active',
        reminderStatus: 'not_reminded',
        snoozeCount: 0,
        createdAt: now,
        updatedAt: now
      }
    ]
    const candidates: PendingIntent[] = [
      {
        title: '提交季度汇报',
        startAt: at(2026, 4, 16, 10, 0),
        sourceModality: 'image',
        originalText: '提交季度汇报',
        missingFields: [],
        confidence: AUTO_SCHEDULE_MIN_CONFIDENCE + 0.1
      },
      {
        title: '模糊待办',
        startAt: at(2026, 4, 16, 11, 0),
        sourceModality: 'image',
        originalText: '模糊待办',
        missingFields: [],
        confidence: AUTO_SCHEDULE_MIN_CONFIDENCE - 0.1
      },
      {
        title: '昨天会议',
        startAt: now - 30 * MINUTE_MS,
        sourceModality: 'image',
        originalText: '昨天会议',
        missingFields: [],
        confidence: 0.9
      },
      {
        title: '产品评审会',
        startAt: at(2026, 4, 16, 15, 5),
        sourceModality: 'image',
        originalText: '产品评审会',
        missingFields: [],
        confidence: 0.9
      }
    ]

    const qualified = filterAutoScheduleCandidates(candidates, existingEvents, [], now)
    expect(qualified).toHaveLength(1)
    expect(qualified[0]?.title).toBe('提交季度汇报')
  })
})
