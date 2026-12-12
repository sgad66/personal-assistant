import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  DEFAULT_DEADLINE_REMINDER_TIME,
  computeNextDeadlineReminderAt,
  formatDeadlineIntervalLabel,
  formatDeadlineRemaining,
  normalizeDeadlineReminderIntervalHours
} from '@shared/reminder/deadline-reminder'
import { normalizeProactiveSettings, presetProactiveSettings } from '@shared/proactive/pacing'

function at(year: number, month: number, day: number, hour: number, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

describe('截止事项周期提醒计算', () => {
  it('周期提醒已触发时仍保留最终提醒，且最终提醒优先于太晚的首次锚点', () => {
    const now = at(2026, 12, 9, 8)
    const deadlineAt = at(2026, 12, 9, 9, 35)
    const finalAt = at(2026, 12, 9, 9, 25)
    expect(computeNextDeadlineReminderAt({
      deadlineAt, now, anchorTime: '09:30', intervalHours: 0, lastFiredAt: now - 60_000
    })).toBe(finalAt)
    expect(computeNextDeadlineReminderAt({
      deadlineAt, now, anchorTime: '09:30', intervalHours: 24
    })).toBe(finalAt)
  })
  it('默认 24 小时每天提醒，首次安排在今天或明天的锚点时刻', () => {
    const deadlineAt = at(2026, 12, 18, 23, 59)

    // 当前 08:00，尚未到今天的 09:30 -> 今天 09:30 提醒
    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 24,
        anchorTime: '09:30',
        now: at(2026, 12, 9, 8, 0)
      })
    ).toBe(at(2026, 12, 9, 9, 30))

    // 当前 14:00，已过今天 09:30 -> 明天 09:30 提醒
    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 24,
        anchorTime: '09:30',
        now: at(2026, 12, 9, 14, 0)
      })
    ).toBe(at(2026, 12, 10, 9, 30))
  })

  it('已触发一次后，每天/每两天/每周按步长推算下一次并最终停在截止前 10 分钟内', () => {
    const deadlineAt = at(2026, 12, 14, 18, 0)

    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 24,
        anchorTime: '09:30',
        now: at(2026, 12, 10, 9, 30),
        lastFiredAt: at(2026, 12, 10, 9, 30)
      })
    ).toBe(at(2026, 12, 11, 9, 30))

    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 48,
        anchorTime: '09:30',
        now: at(2026, 12, 10, 9, 30),
        lastFiredAt: at(2026, 12, 10, 9, 30)
      })
    ).toBe(at(2026, 12, 12, 9, 30))

    // 12月14日 09:30 触发后，下一轮应回落到 17:50（截止前 10 分钟）
    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 24,
        anchorTime: '09:30',
        now: at(2026, 12, 14, 9, 30),
        lastFiredAt: at(2026, 12, 14, 9, 30)
      })
    ).toBe(at(2026, 12, 14, 17, 50))

    // 已在截止前 10 分钟触发过，不再排下一次
    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 24,
        anchorTime: '09:30',
        now: at(2026, 12, 14, 17, 50),
        lastFiredAt: at(2026, 12, 14, 17, 50)
      })
    ).toBeUndefined()
  })

  it('支持每 6 小时与每 12 小时亚天级频率以及仅提醒一次（0）', () => {
    const deadlineAt = at(2026, 12, 12, 20, 0)
    const now = at(2026, 12, 10, 10, 0)

    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 6,
        anchorTime: '09:30',
        now,
        lastFiredAt: now
      })
    ).toBe(at(2026, 12, 10, 16, 0))

    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 12,
        anchorTime: '09:30',
        now,
        lastFiredAt: now
      })
    ).toBe(at(2026, 12, 10, 22, 0))

    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 0,
        anchorTime: '09:30',
        now
      })
    ).toBe(at(2026, 12, 12, 19, 50))

    expect(
      computeNextDeadlineReminderAt({
        deadlineAt,
        intervalHours: 0,
        anchorTime: '09:30',
        now,
        lastFiredAt: at(2026, 12, 12, 19, 50)
      })
    ).toBeUndefined()
  })

  it('已过截止时间不再安排提醒', () => {
    expect(
      computeNextDeadlineReminderAt({
        deadlineAt: at(2026, 12, 9, 12, 0),
        intervalHours: 24,
        anchorTime: '09:30',
        now: at(2026, 12, 9, 12, 0)
      })
    ).toBeUndefined()
  })

  it('ProactiveSettings 默认包含每天 09:30 截止提醒与可归一化区间', () => {
    const preset = presetProactiveSettings('gentle')
    expect(preset.deadlineReminderIntervalHours).toBe(DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS)
    expect(preset.deadlineReminderTime).toBe(DEFAULT_DEADLINE_REMINDER_TIME)

    const norm = normalizeProactiveSettings({
      deadlineReminderIntervalHours: 48,
      deadlineReminderTime: '18:15'
    })
    expect(norm.deadlineReminderIntervalHours).toBe(48)
    expect(norm.deadlineReminderTime).toBe('18:15')

    expect(normalizeDeadlineReminderIntervalHours(999)).toBe(168)
    expect(normalizeDeadlineReminderIntervalHours(0, 24, true)).toBe(0)
    expect(formatDeadlineIntervalLabel(undefined, 24)).toContain('每天一次')
    expect(formatDeadlineRemaining(at(2026, 12, 11, 14, 0), at(2026, 12, 10, 10, 0))).toBe('还有 1 天 4 小时截止')
  })
})
