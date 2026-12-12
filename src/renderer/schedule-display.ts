import type { WeekItem } from '@shared/domain/types'
import {
  addDays, formatDateLabel, formatDateShort, formatTime, getWeekStart,
  isSameDay, MINUTE_MS, startOfDay, weekEndExclusive
} from '@shared/time-kit'

/** Keep a new appointment in the week the user is looking at, including late on Sunday. */
export function initialWeekStartTime(weekStart: number, now: number): number {
  if (weekStart !== getWeekStart(now)) return new Date(weekStart).setHours(9, 0, 0, 0)
  const nextHour = new Date(now)
  nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0)
  return Math.min(nextHour.getTime(), weekEndExclusive(weekStart) - MINUTE_MS)
}

export function dateWithYear(date: number): string {
  return `${new Date(date).getFullYear()}年${formatDateShort(date)}`
}

export function dateWithWeekday(date: number): string {
  return `${new Date(date).getFullYear()}年${formatDateLabel(date)}`
}

/** The week query uses an exclusive end. A deadline at Monday 00:00 appears on Sunday. */
export function eventWeekStart(item: Pick<WeekItem, 'startAt' | 'endAt' | 'isDeadlineOnly'>): number {
  return getWeekStart(item.isDeadlineOnly ? item.endAt - 1 : item.startAt)
}

export function weekRangeLabel(weekStart: number): string {
  const start = new Date(weekStart)
  const end = new Date(addDays(weekStart, 6))
  const endLabel = start.getFullYear() !== end.getFullYear()
    ? dateWithYear(end.getTime())
    : start.getMonth() !== end.getMonth() ? formatDateShort(end.getTime()) : `${end.getDate()}日`
  return `${dateWithYear(weekStart)} – ${endLabel}`
}

/** The part of a multi-day event that belongs to this column. */
export function dayTimeLabel(item: WeekItem, date: number): string {
  if (item.timeLabel === 'all_day_pending') return '时间待定'
  if (item.isDeadlineOnly) {
    const deadline = item.deadlineAt ?? item.endAt
    return `${isSameDay(date, deadline) ? '' : '次日'}${formatTime(deadline)} 截止`
  }
  const start = startOfDay(date)
  const untilMidnight = item.endAt >= addDays(start, 1)
  if (item.startAt < start) return untilMidnight ? '全天延续' : `续至 ${formatTime(item.endAt)}`
  return `${formatTime(item.startAt)}–${untilMidnight ? '24:00' : formatTime(item.endAt)}`
}

export function eventWhen(item: WeekItem): string {
  if (item.timeLabel === 'all_day_pending') return '时间待定'
  if (item.isDeadlineOnly) {
    const deadline = item.deadlineAt ?? item.endAt
    return `截止 ${dateWithWeekday(deadline)} ${formatTime(deadline)}`
  }
  const end = isSameDay(item.startAt, item.endAt)
    ? formatTime(item.endAt)
    : `${dateWithYear(item.endAt)} ${formatTime(item.endAt)}`
  return `${dateWithWeekday(item.startAt)} ${formatTime(item.startAt)} – ${end}`
}
