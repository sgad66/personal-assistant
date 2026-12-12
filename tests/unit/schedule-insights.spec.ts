import { describe, expect, it } from 'vitest'
import type { DayColumn, WeekItem } from '@shared/domain/types'
import { dayTimeLabel, eventWeekStart, eventWhen, initialWeekStartTime, weekRangeLabel } from '@renderer/schedule-display'
import {
  buildWeekTimeline,
  busyMinutesOf,
  dayBlocksOf,
  focusOf,
  formatCountdown,
  formatDuration,
  freeBlocksOf,
  summarizeWeek
} from '@renderer/schedule-insights'

function at(year: number, month: number, day: number, hour: number, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

function makeItem(startAt: number, endAt: number, patch: Partial<WeekItem> = {}): WeekItem {
  return {
    eventId: `${startAt}-${endAt}`,
    title: '测试事项',
    startAt,
    endAt,
    timeLabel: 'timed',
    hasConflict: false,
    continuation: 'none',
    ...patch
  }
}

function makeDay(date: number, items: WeekItem[], isToday = false): DayColumn {
  return { date, isToday, items }
}

describe('focusOf', () => {
  it('优先返回正在进行的事项', () => {
    const now = at(2026, 11, 14, 10, 30)
    const ongoing = makeItem(at(2026, 11, 14, 10, 0), at(2026, 11, 14, 11, 0), { title: '进行中' })
    const next = makeItem(at(2026, 11, 14, 13, 0), at(2026, 11, 14, 14, 0), { title: '稍后' })
    const focus = focusOf([next, ongoing], now)
    expect(focus?.kind).toBe('ongoing')
    expect(focus?.item.title).toBe('进行中')
    expect(focus?.minutes).toBe(30)
  })

  it('没有进行中的事项时返回最近的下一项', () => {
    const now = at(2026, 11, 14, 9, 0)
    const later = makeItem(at(2026, 11, 14, 16, 0), at(2026, 11, 14, 17, 0), { title: '下午' })
    const sooner = makeItem(at(2026, 11, 14, 11, 0), at(2026, 11, 14, 12, 0), { title: '上午' })
    const focus = focusOf([later, sooner], now)
    expect(focus?.kind).toBe('next')
    expect(focus?.item.title).toBe('上午')
    expect(focus?.minutes).toBe(120)
  })

  it('没有安排时返回 undefined', () => {
    expect(focusOf([], Date.now())).toBeUndefined()
  })
})

describe('busyMinutesOf', () => {
  it('重叠时间只统计一次', () => {
    const dayStart = at(2026, 11, 14, 0, 0)
    const items = [
      makeItem(at(2026, 11, 14, 9, 0), at(2026, 11, 14, 11, 0)),
      makeItem(at(2026, 11, 14, 10, 0), at(2026, 11, 14, 12, 0))
    ]
    expect(busyMinutesOf(items, dayStart)).toBe(180)
  })
})

describe('freeBlocksOf', () => {
  it('找出工作时段内的可用空档', () => {
    const now = at(2026, 11, 14, 9, 0)
    const items = [makeItem(at(2026, 11, 14, 10, 0), at(2026, 11, 14, 12, 0))]
    const blocks = freeBlocksOf(items, now)
    expect(blocks).toHaveLength(2)
    expect(blocks[0].startAt).toBe(at(2026, 11, 14, 9, 0))
    expect(blocks[0].endAt).toBe(at(2026, 11, 14, 10, 0))
    expect(blocks[1].startAt).toBe(at(2026, 11, 14, 12, 0))
    expect(blocks[1].endAt).toBe(at(2026, 11, 14, 21, 0))
  })

  it('当前时间晚于工作结束时不返回空档', () => {
    expect(freeBlocksOf([], at(2026, 11, 14, 22, 0))).toEqual([])
  })
})

describe('buildWeekTimeline', () => {
  it('区分紧邻的短安排和真正的时间重叠，点击区域不会覆盖下一组', () => {
    const time = (hour: number, minute = 0): number => at(2026, 11, 14, hour, minute)
    const layout = buildWeekTimeline([makeDay(time(0), [
      makeItem(time(9), time(9, 5)),
      makeItem(time(9, 6), time(9, 16)),
      makeItem(time(10), time(10, 30)),
      makeItem(time(10), time(10, 20)),
      makeItem(time(10, 30), time(11)),
      makeItem(time(23, 59), at(2026, 11, 15, 0))
    ])])
    const groups = layout.days[0].groups
    expect(groups).toHaveLength(4)
    expect(groups[0]).toMatchObject({ compact: true, overlapping: false })
    expect(groups[1]).toMatchObject({ compact: true, overlapping: true })
    expect(groups[2].segments).toHaveLength(1)
    for (const [index, group] of groups.entries()) {
      expect(group.height).toBeGreaterThanOrEqual(22)
      expect(group.top + group.height).toBeLessThanOrEqual(groups[index + 1]?.top ?? layout.totalHeight)
    }
  })

  it('按时间生成区间，并为重叠事件分配并列车道', () => {
    const day = makeDay(
      at(2026, 11, 14, 0, 0),
      [
        makeItem(at(2026, 11, 14, 9, 0), at(2026, 11, 14, 10, 0)),
        makeItem(at(2026, 11, 14, 9, 30), at(2026, 11, 14, 11, 0)),
        makeItem(at(2026, 11, 14, 0, 0), at(2026, 11, 14, 0, 0), { timeLabel: 'all_day_pending' })
      ],
      true
    )
    const layout = buildWeekTimeline([day])
    const segments = layout.days[0].segments
    expect(layout.rangeStartHour).toBe(8)
    expect(layout.rangeEndHour).toBe(22)
    expect(layout.days[0].pending).toHaveLength(1)
    expect(segments).toHaveLength(2)
    expect(segments.every((segment) => segment.laneCount === 2)).toBe(true)
    expect(new Set(segments.map((segment) => segment.lane)).size).toBe(2)
    expect(segments[0].top).toBe(56)
    expect(segments[0].height).toBeGreaterThan(50)
  })

  it('把清晨事件纳入可视范围', () => {
    const day = makeDay(at(2026, 11, 14, 0, 0), [
      makeItem(at(2026, 11, 14, 6, 0), at(2026, 11, 14, 7, 0))
    ])
    const layout = buildWeekTimeline([day])
    expect(layout.rangeStartHour).toBe(6)
    expect(layout.rangeEndHour).toBe(22)
  })
})

describe('dayBlocksOf', () => {
  it('把事件映射为 24 小时带上的百分比区间', () => {
    const dayStart = at(2026, 11, 14, 0, 0)
    const blocks = dayBlocksOf([makeItem(at(2026, 11, 14, 9, 0), at(2026, 11, 14, 12, 0))], dayStart)
    expect(blocks[0].left).toBeCloseTo(37.5)
    expect(blocks[0].width).toBeCloseTo(12.5)
  })
})

describe('summarizeWeek', () => {
  it('跨天不重复计数，已排时长合并重叠区间并按本周裁剪', () => {
    const night = makeItem(at(2026, 11, 13, 22), at(2026, 11, 14, 2), { hasConflict: true })
    const days = [
      makeDay(at(2026, 11, 13, 0), [night]),
      makeDay(at(2026, 11, 14, 0), [
        { ...night, continuation: 'continues_from_prev' },
        makeItem(at(2026, 11, 14, 1), at(2026, 11, 14, 3), { hasConflict: true })
      ])
    ]
    expect(summarizeWeek(days)).toMatchObject({ total: 2, conflicts: 2, timedHours: 5 })
    expect(summarizeWeek(days.slice(1)).timedHours).toBe(3)
    expect(dayTimeLabel(night, days[0].date)).toBe('22:00–24:00')
    expect(dayTimeLabel(night, days[1].date)).toBe('续至 02:00')
  })

  it('统计总数、时长、最忙日与冲突', () => {
    const summary = summarizeWeek([
      makeDay(at(2026, 11, 14, 0, 0), [
        makeItem(at(2026, 11, 14, 9, 0), at(2026, 11, 14, 11, 0), { hasConflict: true }),
        makeItem(at(2026, 11, 14, 14, 0), at(2026, 11, 14, 15, 0))
      ]),
      makeDay(at(2026, 11, 15, 0, 0), [makeItem(at(2026, 11, 15, 9, 0), at(2026, 11, 15, 10, 0))])
    ])
    expect(summary.total).toBe(3)
    expect(summary.timedHours).toBe(4)
    expect(summary.busiestCount).toBe(2)
    expect(summary.conflicts).toBe(1)
  })
})

describe('格式化辅助函数', () => {
  it('新建默认落在所选周，周日晚间不会自动跳到下周', () => {
    const monday = at(2026, 12, 7, 0)
    const sunday = at(2026, 12, 13, 23, 45)
    expect(initialWeekStartTime(monday, sunday)).toBe(at(2026, 12, 13, 23, 59))
    expect(initialWeekStartTime(monday, at(2026, 12, 8, 13, 5))).toBe(at(2026, 12, 8, 14))
    expect(initialWeekStartTime(at(2026, 12, 14, 0), sunday)).toBe(at(2026, 12, 14, 9))
  })

  it('显示跨年日期，午夜截止事项定位到实际可见的周', () => {
    expect(weekRangeLabel(at(2026, 12, 28, 0))).toBe('2026年12月28日 – 2027年1月3日')
    const deadline = makeItem(at(2027, 1, 3, 23, 30), at(2027, 1, 4, 0), { isDeadlineOnly: true })
    expect(eventWeekStart(deadline)).toBe(at(2026, 12, 28, 0))
    expect(dayTimeLabel(deadline, deadline.startAt)).toBe('次日00:00 截止')
    expect(eventWhen(deadline)).toContain('截止 2027年1月4日')
  })

  it('格式化时长与倒计时', () => {
    expect(formatDuration(90 * 60_000)).toBe('1 小时 30 分')
    expect(formatDuration(45 * 60_000)).toBe('45 分钟')
    expect(formatCountdown(30)).toBe('30 分钟后')
    expect(formatCountdown(90)).toBe('1 小时 30 分后')
    expect(formatCountdown(0)).toBe('正在进行')
  })
})
