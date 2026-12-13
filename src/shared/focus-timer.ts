import type { WeekItem } from './domain/types'

export const FOCUS_TASK_LIMIT = 160
export const FOCUS_MAX_MINUTES = 24 * 60
export const FOCUS_TIMER_HASH = '#focus-timer'

export type FocusStart =
  | { readonly task: string; readonly minutes: number }
  | { readonly eventId: string }

export type FocusTimer = {
  readonly task: string
} & (
  | { readonly phase: 'running'; readonly endsAt: number }
  | { readonly phase: 'paused'; readonly remainingMs: number }
  | { readonly phase: 'complete' }
)

export type FocusTimerAction = 'pause' | 'resume' | 'end' | 'float' | 'restore'

export function ongoingFocusItems(items: readonly WeekItem[], now: number): WeekItem[] {
  return items.filter((item) =>
    item.timeLabel === 'timed' && !item.isDeadlineOnly && item.startAt <= now && item.endAt > now
  ).sort((a, b) => a.endAt - b.endAt)
}

export function focusTimeLeft(timer: FocusTimer, now: number): string {
  const left = timer.phase === 'running' ? timer.endsAt - now : timer.phase === 'paused' ? timer.remainingMs : 0
  const seconds = Math.max(0, Math.ceil(left / 1000))
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':')
}
