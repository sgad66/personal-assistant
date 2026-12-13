import type { WeekItem } from './domain/types'

export const FOCUS_TASK_LIMIT = 160
export const FOCUS_MAX_MINUTES = 24 * 60
export const FOCUS_TIMER_HASH = '#focus-timer'

export type FocusStart =
  | { readonly task: string; readonly minutes: number; readonly resumeId?: string; readonly remainingMs?: number; readonly step?: string; readonly assignmentId?: string }
  | { readonly eventId: string }

export type FocusTimer = {
  readonly task: string
  /** Time available at the start of this session, unchanged across pauses. */
  readonly durationMs: number
  readonly reviewRequest?: number
  readonly session?: { id: string; step?: string; assignmentId?: string }
} & (
  | { readonly phase: 'running'; readonly endsAt: number }
  | { readonly phase: 'paused'; readonly remainingMs: number }
  | { readonly phase: 'complete' }
)

export type FocusTimerAction = 'pause' | 'resume' | 'end' | 'float' | 'restore' | 'record'

export function ongoingFocusItems(items: readonly WeekItem[], now: number): WeekItem[] {
  return items.filter((item) =>
    item.timeLabel === 'timed' && !item.isDeadlineOnly && item.startAt <= now && item.endAt > now
  ).sort((a, b) => a.endAt - b.endAt)
}

function remainingTimeMs(timer: FocusTimer, now: number): number {
  const left = timer.phase === 'running' ? timer.endsAt - now : timer.phase === 'paused' ? timer.remainingMs : 0
  return Math.max(0, left)
}

export function focusProgress(timer: FocusTimer, now: number): number {
  if (timer.phase === 'complete') return 1
  if (!(timer.durationMs > 0)) return 0
  const elapsed = timer.durationMs - remainingTimeMs(timer, now)
  return Math.max(0, elapsed / timer.durationMs)
}

export function focusTimeLeft(timer: FocusTimer, now: number): string {
  const seconds = Math.ceil(remainingTimeMs(timer, now) / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':')
}
