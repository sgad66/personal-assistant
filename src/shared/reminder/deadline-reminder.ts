import { atClock } from '@shared/care/schedule'
import {
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  REMINDER_LEAD_MS,
  addDays,
  startOfDay,
  truncateToMinute
} from '@shared/time-kit'

export const DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS = 24
export const DEFAULT_DEADLINE_REMINDER_TIME = '09:30'

export interface DeadlineIntervalPreset {
  readonly hours: number
  readonly label: string
  readonly shortLabel: string
}

export const DEADLINE_INTERVAL_PRESETS: readonly DeadlineIntervalPreset[] = [
  { hours: 6, label: '每 6 小时一次', shortLabel: '每 6 小时' },
  { hours: 12, label: '每 12 小时（每天 2 次）', shortLabel: '每 12 小时' },
  { hours: 24, label: '每天提醒一次（默认）', shortLabel: '每天一次' },
  { hours: 48, label: '每 2 天提醒一次', shortLabel: '每 2 天' },
  { hours: 72, label: '每 3 天提醒一次', shortLabel: '每 3 天' },
  { hours: 168, label: '每周提醒一次', shortLabel: '每周一次' }
]

export interface DeadlineReminderConfig {
  readonly intervalHours: number
  readonly anchorTime: string
}

export interface ComputeNextDeadlineReminderInput {
  readonly deadlineAt: number
  readonly intervalHours: number
  readonly anchorTime: string
  readonly now: number
  readonly lastFiredAt?: number
}

export function normalizeDeadlineReminderIntervalHours(
  value: unknown,
  fallback = DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  allowZero = false
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const rounded = Math.round(value)
  if (allowZero && rounded === 0) return 0
  return Math.min(168, Math.max(1, rounded))
}

export function formatDeadlineIntervalLabel(
  hours: number | undefined,
  defaultHours = DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS
): string {
  if (hours === 0) return '仅截止前 10 分钟提醒'
  const effective = hours ?? defaultHours
  const preset = DEADLINE_INTERVAL_PRESETS.find((item) => item.hours === effective)
  if (preset) {
    return hours === undefined ? `跟随全局（${preset.shortLabel}）` : preset.shortLabel
  }
  if (effective % 24 === 0) {
    const days = Math.round(effective / 24)
    return days === 1 ? '每天一次' : `每 ${days} 天一次`
  }
  return `每 ${effective} 小时一次`
}

export function formatDeadlineRemaining(deadlineAt: number, now: number): string {
  const diffMs = deadlineAt - now
  if (diffMs <= 0) return '已到截止时间'
  const totalMinutes = Math.max(1, Math.ceil(diffMs / MINUTE_MS))
  if (totalMinutes < 60) return `还有 ${totalMinutes} 分钟截止`
  const totalHours = Math.floor(totalMinutes / 60)
  const remMinutes = totalMinutes % 60
  if (totalHours < 24) {
    return remMinutes > 0
      ? `还有 ${totalHours} 小时 ${remMinutes} 分钟截止`
      : `还有 ${totalHours} 小时截止`
  }
  const days = Math.floor(diffMs / DAY_MS)
  const remHours = Math.floor((diffMs - days * DAY_MS) / HOUR_MS)
  return remHours > 0 ? `还有 ${days} 天 ${remHours} 小时截止` : `还有 ${days} 天截止`
}

export function computeNextDeadlineReminderAt(
  input: ComputeNextDeadlineReminderInput
): number | undefined {
  const { deadlineAt, intervalHours, anchorTime, now, lastFiredAt } = input
  if (!Number.isFinite(deadlineAt) || !Number.isFinite(now)) return undefined
  if (now >= deadlineAt) return undefined

  const finalAt = truncateToMinute(deadlineAt - REMINDER_LEAD_MS)

  if (intervalHours === 0) {
    if (lastFiredAt !== undefined) {
      return lastFiredAt < finalAt && finalAt > now ? finalAt : undefined
    }
    return truncateToMinute(Math.max(now, finalAt))
  }

  if (intervalHours >= 24) {
    const stepDays = Math.max(1, Math.round(intervalHours / 24))
    if (lastFiredAt === undefined) {
      const todayAnchor = truncateToMinute(atClock(now, anchorTime))
      if (todayAnchor > now && todayAnchor <= finalAt) {
        return todayAnchor
      }
      const tomorrowAnchor = truncateToMinute(atClock(addDays(startOfDay(now), 1), anchorTime))
      if (tomorrowAnchor > now && tomorrowAnchor <= finalAt) {
        return tomorrowAnchor
      }
      return truncateToMinute(finalAt > now ? finalAt : now)
    }

    let nextSlot = truncateToMinute(atClock(addDays(startOfDay(lastFiredAt), stepDays), anchorTime))
    while (nextSlot <= now) {
      nextSlot = truncateToMinute(atClock(addDays(startOfDay(nextSlot), stepDays), anchorTime))
    }
    if (nextSlot < deadlineAt && nextSlot <= finalAt) {
      return nextSlot
    }
    if (finalAt > lastFiredAt && finalAt > now && finalAt < deadlineAt) {
      return finalAt
    }
    return undefined
  }

  const stepMs = Math.max(1, intervalHours) * HOUR_MS
  if (lastFiredAt === undefined) {
    const todayAnchor = truncateToMinute(atClock(now, anchorTime))
    const candidate =
      todayAnchor > now && todayAnchor < now + stepMs
        ? todayAnchor
        : truncateToMinute(now + stepMs)
    if (candidate < deadlineAt && candidate <= finalAt) {
      return candidate
    }
    if (finalAt > now && finalAt < deadlineAt) {
      return finalAt
    }
    return truncateToMinute(now)
  }

  let nextSlot = truncateToMinute(lastFiredAt + stepMs)
  while (nextSlot <= now) {
    nextSlot = truncateToMinute(nextSlot + stepMs)
  }
  if (nextSlot < deadlineAt && nextSlot <= finalAt) {
    return nextSlot
  }
  if (finalAt > lastFiredAt && finalAt > now && finalAt < deadlineAt) {
    return finalAt
  }
  return undefined
}
