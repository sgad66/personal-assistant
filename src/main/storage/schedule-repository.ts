import type { ScheduleEvent } from '@shared/domain/types'
import { addDays, getWeekStart, overlapsWith, startOfDay, truncateToMinute } from '@shared/time-kit'
import { recalcConflictFlags } from '@shared/schedule-conflicts'
import { messageKeyOf } from '@shared/error-catalog'
import { fail, ok, type Result } from '@shared/result'
import type { DataStore } from './data-store'

export class ScheduleRepository {
  constructor(private readonly store: DataStore) {}

  insert(event: ScheduleEvent): Result<ScheduleEvent> {
    return this.store.write((draft) => {
      draft.events.push(event)
      recalcConflictFlags(draft.events)
      return draft.events.find((item) => item.eventId === event.eventId) as ScheduleEvent
    })
  }

  update(eventId: string, patch: Partial<ScheduleEvent>): Result<ScheduleEvent> {
    return this.store.write((draft) => {
      const event = draft.events.find((item) => item.eventId === eventId)
      if (!event) throw new Error('event not found')
      Object.assign(event, patch)
      event.updatedAt = patch.updatedAt ?? Date.now()
      recalcConflictFlags(draft.events)
      return event
    })
  }

  cancel(eventId: string): Result<ScheduleEvent> {
    return this.store.write((draft) => {
      const event = draft.events.find((item) => item.eventId === eventId)
      if (!event) throw new Error('event not found')
      event.status = 'cancelled'
      event.updatedAt = Date.now()
      recalcConflictFlags(draft.events)
      return event
    })
  }

  findById(eventId: string): Result<ScheduleEvent | undefined> {
    return this.store.read((draft) => draft.events.find((item) => item.eventId === eventId))
  }

  all(): Result<ScheduleEvent[]> {
    return this.store.read((draft) => draft.events.slice())
  }

  activeEvents(): Result<ScheduleEvent[]> {
    return this.store.read((draft) => draft.events.filter((item) => item.status === 'active'))
  }

  findByWeek(weekStart: number): Result<ScheduleEvent[]> {
    return this.store.read((draft) => {
      const start = getWeekStart(weekStart)
      const end = addDays(start, 7)
      return draft.events.filter(
        (event) => event.status === 'active' && event.startAt < end && event.endAt > start
      )
    })
  }

  findByInterval(interval: { startAt: number; endAt: number }): Result<ScheduleEvent[]> {
    return this.store.read((draft) =>
      draft.events.filter(
        (event) =>
          event.status === 'active' &&
          overlapsWith({ startAt: event.startAt, endAt: event.endAt }, interval)
      )
    )
  }

  findDuplicate(title: string, startAt: number, now: number): Result<ScheduleEvent | undefined> {
    const normalized = truncateToMinute(startAt)
    return this.store.read((draft) =>
      draft.events.find(
        (event) =>
          event.status === 'active' &&
          event.title === title &&
          truncateToMinute(event.startAt) === normalized &&
          now - event.createdAt <= 24 * 60 * 60 * 1000
      )
    )
  }

  save(event: ScheduleEvent): Result<void> {
    return this.store.write((draft) => {
      const index = draft.events.findIndex((item) => item.eventId === event.eventId)
      if (index >= 0) draft.events[index] = event
      else draft.events.push(event)
      recalcConflictFlags(draft.events)
    })
  }

  recalcConflicts(_around: number): Result<number> {
    return this.store.write((draft) => {
      recalcConflictFlags(draft.events)
      return draft.events.filter((item) => item.hasConflict).length
    })
  }

  countActive(): Result<number> {
    return this.store.read((draft) => draft.events.filter((item) => item.status === 'active').length)
  }
}

export function weekDaysOf(weekStart: number): number[] {
  const start = getWeekStart(weekStart)
  return Array.from({ length: 7 }, (_unused, index) => addDays(start, index))
}

export function dayKey(ts: number): number {
  return startOfDay(ts)
}

export function ensureEventId(prefix = 'evt'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function notFound(): Result<never> {
  return fail('E_EVENT_NOT_FOUND', messageKeyOf('E_EVENT_NOT_FOUND'))
}

export { ok }
