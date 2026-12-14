import type { ScheduleEvent } from '@shared/domain/types'
import { addDays, MINUTE_MS, overlapsWith, startOfDay, type TimeInterval } from '@shared/time-kit'

const BUFFER_MS = 10 * MINUTE_MS
const SLOT_STEP_MS = 5 * MINUTE_MS
const SEARCH_DAYS = 7

export function canMoveForConflict(event: ScheduleEvent, events: readonly ScheduleEvent[], now: number): boolean {
  return event.status === 'active' && event.startAt > now && event.endAt > event.startAt && !event.isDeadlineOnly && !event.tripFor &&
    event.variant !== 'conflict' && event.syncStatus !== 'conflict' &&
    !events.some(other => other.status === 'active' && other.tripFor === event.eventId)
}

function buffered(interval: TimeInterval): TimeInterval {
  return { startAt: interval.startAt - BUFFER_MS, endAt: interval.endAt + BUFFER_MS }
}

export function hasConflictBuffer(slot: TimeInterval, busy: readonly TimeInterval[], now: number): boolean {
  const window = buffered(slot)
  return window.startAt >= now && !busy.some(block => overlapsWith(block, window))
}

export function findConflictSlot(
  duration: number, busy: readonly TimeInterval[], now: number, after: number, nextAfter?: number
): TimeInterval | undefined {
  if (!Number.isFinite(duration) || duration <= 0) return undefined
  const firstDay = startOfDay(Math.max(now, after))
  const blocks = busy.map(buffered).sort((a, b) => a.startAt - b.startAt)
  const round = (time: number) => Math.ceil(time / SLOT_STEP_MS) * SLOT_STEP_MS
  for (let day = 0; day < SEARCH_DAYS; day++) {
    const date = new Date(addDays(firstDay, day))
    let cursor = round(Math.max(date.setHours(8), now + BUFFER_MS, after, nextAfter ?? 0))
    const close = date.setHours(21)
    for (const block of blocks) {
      if (block.endAt <= cursor) continue
      if (cursor + duration <= block.startAt || block.startAt >= close) break
      cursor = round(block.endAt)
    }
    if (cursor + duration <= close) return { startAt: cursor, endAt: cursor + duration }
  }
  return undefined
}
