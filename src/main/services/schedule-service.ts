import type {
  ConflictItem,
  CreateOutcome,
  EventFeedback,
  InputModality,
  ScheduleEvent,
  ScheduleEventDetail,
  UpdateOutcome,
  WeekView
} from '@shared/domain/types'
import { messageKeyOf } from '@shared/error-catalog'
import { clampText, LIMITS } from '@shared/schemas'
import { getWeekStart, overlapsWith, truncateToMinute, type TimeInterval } from '@shared/time-kit'
import { recalcConflictFlags } from '@shared/schedule-conflicts'
import { fail, ok, type Result } from '@shared/result'
import type { DataStore, DbShape } from '../storage/data-store'
import { markEventDone, normalizeConcierge } from '../concierge/inbox'
import {
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  DEFAULT_DEADLINE_REMINDER_TIME,
  type DeadlineReminderConfig
} from '@shared/reminder/deadline-reminder'
import { scheduleEventReminder, voidEventReminders } from '../storage/reminder-repository'
import { toEventDetail, toConflictItem, assembleWeekView } from './week-view-assembler'
import type { Logger } from '../observability/logger'
import { canMoveForConflict, hasConflictBuffer } from './conflict-slots'

const DEFAULT_DEADLINE_CONFIG: DeadlineReminderConfig = {
  intervalHours: DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  anchorTime: DEFAULT_DEADLINE_REMINDER_TIME
}

export interface ConfirmedIntent {
  readonly evidence?: ScheduleEvent['evidence']
  readonly tripFor?: string
  readonly errandIds?: string[]
  readonly title: string
  readonly startAt?: number
  readonly endAt?: number
  readonly location?: string
  readonly note?: string
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly deadlineReminderIntervalHours?: number
  readonly sourceModality: InputModality
  readonly importSourceLabel?: string
  readonly sourceMediaId?: string
}

export interface CreateOptions {
  readonly allowConflict?: boolean
  readonly allowPast?: boolean
  readonly now?: number
  readonly moveAside?: ConflictMove
}

export interface ConflictMove {
  readonly eventId: string
  readonly slot: TimeInterval
}

export interface UpdatePatch {
  readonly mobility?: ScheduleEvent['mobility']
  readonly title?: string
  readonly startAt?: number
  readonly endAt?: number
  readonly location?: string
  readonly note?: string
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly deadlineReminderIntervalHours?: number | null
}

export function updatedEventInterval(current: ScheduleEvent, patch: UpdatePatch): { startAt: number; endAt: number } {
  const startAt = truncateToMinute(patch.startAt ?? current.startAt)
  const endAt = truncateToMinute(patch.endAt ?? startAt + (current.endAt - current.startAt))
  return { startAt, endAt }
}

interface ChangeListener {
  (notice: { revision: number; affectedWeekStarts: number[] }): void
}

export class ScheduleService {
  constructor(
    private readonly store: DataStore,
    private readonly logger: Logger,
    private readonly onChange?: ChangeListener,
    private readonly getDeadlineConfig?: () => DeadlineReminderConfig
  ) {}

  private deadlineConfig(): DeadlineReminderConfig {
    return this.getDeadlineConfig ? this.getDeadlineConfig() : DEFAULT_DEADLINE_CONFIG
  }

  detectConflict(interval: { startAt: number; endAt: number }, excludeEventId?: string): ConflictItem[] {
    const snapshot = this.store.snapshot()
    const conflicts = snapshot.events
      .filter((event) => event.status === 'active' && event.eventId !== excludeEventId && overlapsWith(event, interval))
      .map(toConflictItem)
      .sort((a, b) => a.startAt - b.startAt)
    if (conflicts.length > 0) {
      this.logger.log({ eventType: 'conflict.detected', resultStatus: 'success', durationMs: 0 })
    }
    return conflicts
  }

  findDuplicate(title: string, startAt: number, now: number): ScheduleEvent | undefined {
    const normalized = truncateToMinute(startAt)
    const duplicate = this.store
      .snapshot()
      .events.find(
        (event) =>
          event.status === 'active' &&
          event.title === title &&
          truncateToMinute(event.startAt) === normalized &&
          now - event.createdAt <= 24 * 60 * 60 * 1000
      )
    if (duplicate) {
      this.logger.log({ eventType: 'duplicate.rejected', resultStatus: 'failure', durationMs: 0 })
    }
    return duplicate
  }

  createEvent(intent: ConfirmedIntent, options: CreateOptions = {}): Result<CreateOutcome> {
    const now = options.now ?? this.store.now()
    const started = Date.now()
    const title = clampText(intent.title.trim(), LIMITS.titleChars)
    if (title.length === 0) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }
    if (intent.startAt === undefined) {
      return fail('E_MISSING_START_TIME', messageKeyOf('E_MISSING_START_TIME'))
    }
    const startAt = truncateToMinute(intent.startAt)
    const endAt = truncateToMinute(intent.endAt ?? startAt + 60 * 60 * 1000)
    if (endAt <= startAt) {
      return fail('E_TIME_INCONSISTENT', messageKeyOf('E_TIME_INCONSISTENT'))
    }
    if (startAt <= now && options.allowPast !== true) {
      return fail('E_TIME_IN_PAST', messageKeyOf('E_TIME_IN_PAST'))
    }
    if (this.findDuplicate(title, startAt, now)) {
      return fail('E_DUPLICATE_EVENT', messageKeyOf('E_DUPLICATE_EVENT'))
    }

    const move = this.validateConflictMove(options.moveAside, { startAt, endAt }, now)
    if (!move.ok) return move
    const conflicts = this.detectConflict({ startAt, endAt }, move.data?.eventId)
    if (conflicts.length > 0 && options.allowConflict !== true) {
      return fail('E_CONFLICT_EXISTS', messageKeyOf('E_CONFLICT_EXISTS'), false, {
        details: { title: conflicts[0]?.title ?? '' }
      })
    }

    const eventId = `evt_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const isDeadlineOnly = intent.isDeadlineOnly === true
    const deadlineAt = isDeadlineOnly ? truncateToMinute(intent.deadlineAt ?? endAt) : undefined
    const event: ScheduleEvent = {
      ...(intent.tripFor ? { tripFor: intent.tripFor } : {}),
      ...(intent.errandIds ? { errandIds: intent.errandIds } : {}),
      eventId,
      title,
      startAt,
      endAt,
      ...(intent.location ? { location: clampText(intent.location, LIMITS.locationChars) } : {}),
      ...(intent.note ? { note: clampText(intent.note, LIMITS.noteChars) } : {}),
      ...(isDeadlineOnly ? { isDeadlineOnly: true } : {}),
      ...(deadlineAt !== undefined ? { deadlineAt } : {}),
      ...(intent.deadlineReminderIntervalHours !== undefined
        ? { deadlineReminderIntervalHours: intent.deadlineReminderIntervalHours }
        : {}),
      sourceModality: intent.sourceModality,
      ...(intent.evidence ? { evidence: intent.evidence } : {}),
      hasConflict: conflicts.length > 0,
      status: 'active',
      reminderStatus: 'not_reminded',
      snoozeCount: 0,
      createdAt: now,
      updatedAt: now,
      ...(intent.importSourceLabel ? { importSourceLabel: intent.importSourceLabel } : {}),
      ...(intent.sourceMediaId ? { sourceMediaId: intent.sourceMediaId } : {})
    }

    const written = this.store.write((draft) => {
      draft.events.push(event)
      this.applyConflictMove(draft, options.moveAside, now)
      recalcConflictFlags(draft.events)
      scheduleEventReminder(draft.reminders, event, now, this.deadlineConfig())
      return { event }
    })

    if (!written.ok) {
      this.logger.failure('schedule.write_failed', written.error.code, Date.now() - started)
      return written
    }

    this.logger.success('schedule.written', Date.now() - started)
    this.logger.success('reminder.scheduled', 0)
    this.emitChange(startAt, endAt, move.data?.startAt, move.data?.endAt, options.moveAside?.slot.startAt, options.moveAside?.slot.endAt)
    return ok({ eventId, event: written.data.event, conflicts })
  }

  updateEvent(eventId: string, patch: UpdatePatch, options: CreateOptions = {}): Result<UpdateOutcome> {
    const now = options.now ?? this.store.now()
    const current = this.store.snapshot().events.find((event) => event.eventId === eventId)
    if (!current || current.status !== 'active') {
      return fail('E_EVENT_NOT_FOUND', messageKeyOf('E_EVENT_NOT_FOUND'))
    }
    const { startAt, endAt } = updatedEventInterval(current, patch)
    if (endAt <= startAt) {
      return fail('E_TIME_INCONSISTENT', messageKeyOf('E_TIME_INCONSISTENT'))
    }
    const title = clampText((patch.title ?? current.title).trim(), LIMITS.titleChars)
    if (title.length === 0) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }

    const move = this.validateConflictMove(options.moveAside, { startAt, endAt }, now, eventId)
    if (!move.ok) return move
    const conflicts = this.detectConflict({ startAt, endAt }, eventId).filter(item => item.eventId !== move.data?.eventId)
    if (conflicts.length > 0 && options.allowConflict !== true) {
      return fail('E_CONFLICT_EXISTS', messageKeyOf('E_CONFLICT_EXISTS'), false, {
        details: { title: conflicts[0]?.title ?? '' }
      })
    }

    const startChanged = startAt !== current.startAt
    const deadlineFlagChanged =
      patch.isDeadlineOnly !== undefined && patch.isDeadlineOnly !== Boolean(current.isDeadlineOnly)
    const nextIsDeadlineOnly = patch.isDeadlineOnly ?? Boolean(current.isDeadlineOnly)
    const nextDeadlineAt = nextIsDeadlineOnly
      ? truncateToMinute(patch.deadlineAt ?? (startChanged || patch.endAt !== undefined ? endAt : current.deadlineAt ?? endAt))
      : undefined
    const deadlineAtChanged = nextIsDeadlineOnly && nextDeadlineAt !== current.deadlineAt
    const intervalChanged =
      patch.deadlineReminderIntervalHours !== undefined &&
      (patch.deadlineReminderIntervalHours === null
        ? current.deadlineReminderIntervalHours !== undefined
        : patch.deadlineReminderIntervalHours !== current.deadlineReminderIntervalHours)
    const reminderScheduleChanged = startChanged || deadlineFlagChanged || deadlineAtChanged || intervalChanged

    const written = this.store.write((draft) => {
      const event = draft.events.find((item) => item.eventId === eventId)
      if (!event) throw new Error('event not found')
      event.title = title
      if (patch.mobility) event.mobility = event.isDeadlineOnly || event.tripFor ? 'fixed' : patch.mobility
      event.startAt = startAt
      event.endAt = endAt
      if (patch.location !== undefined) event.location = clampText(patch.location, LIMITS.locationChars)
      if (patch.note !== undefined) event.note = clampText(patch.note, LIMITS.noteChars)
      if (patch.isDeadlineOnly !== undefined) {
        if (patch.isDeadlineOnly) {
          event.isDeadlineOnly = true
        } else {
          delete event.isDeadlineOnly
          delete event.deadlineAt
          delete event.deadlineReminderIntervalHours
        }
      }
      if (event.isDeadlineOnly && nextDeadlineAt !== undefined) {
        delete event.mobility
        event.deadlineAt = nextDeadlineAt
      }
      if (event.isDeadlineOnly && patch.deadlineReminderIntervalHours !== undefined) {
        if (patch.deadlineReminderIntervalHours === null) {
          delete event.deadlineReminderIntervalHours
        } else {
          event.deadlineReminderIntervalHours = patch.deadlineReminderIntervalHours
        }
      }
      event.updatedAt = now
      if (reminderScheduleChanged) {
        const preserveFiredPending = !startChanged && !deadlineFlagChanged && !deadlineAtChanged && intervalChanged
        if (!preserveFiredPending) {
          event.snoozeCount = 0
          event.reminderStatus = 'not_reminded'
        }
        scheduleEventReminder(draft.reminders, event, now, this.deadlineConfig(), preserveFiredPending)
      }
      this.applyConflictMove(draft, options.moveAside, now)
      if (startChanged || endAt !== current.endAt || move.data) recalcConflictFlags(draft.events)
      return { event }
    })

    if (!written.ok) {
      this.logger.failure('schedule.write_failed', written.error.code, 0)
      return written
    }
    this.logger.success('schedule.written', 0)
    if (reminderScheduleChanged) {
      this.logger.log({ eventType: 'reminder.voided', resultStatus: 'success', durationMs: 0 })
      this.logger.success('reminder.scheduled', 0)
    }
    this.emitChange(current.startAt, current.endAt, startAt, endAt,
      move.data?.startAt, move.data?.endAt, options.moveAside?.slot.startAt, options.moveAside?.slot.endAt)
    return ok({ eventId, event: written.data.event, conflicts })
  }

  private validateConflictMove(
    move: ConflictMove | undefined, primary: TimeInterval, now: number, primaryId?: string
  ): Result<ScheduleEvent | undefined> {
    if (!move) return ok(undefined)
    const { events } = this.store.snapshot()
    const event = events.find(item => item.eventId === move.eventId)
    if (!event || event.eventId === primaryId || !canMoveForConflict(event, events, now) || !overlapsWith(event, primary) ||
        !Number.isFinite(move.slot.endAt) || move.slot.startAt !== truncateToMinute(move.slot.startAt) ||
        move.slot.endAt - move.slot.startAt !== event.endAt - event.startAt ||
        !hasConflictBuffer(move.slot, [primary, ...events.filter(item => item.status === 'active' &&
          item.eventId !== primaryId && item.eventId !== move.eventId)], now)) {
      return fail('E_CONFLICT_EXISTS', messageKeyOf('E_CONFLICT_EXISTS'))
    }
    return ok(event)
  }

  private applyConflictMove(draft: Pick<DbShape, 'events' | 'reminders'>, move: ConflictMove | undefined, now: number): void {
    if (!move) return
    const event = draft.events.find(item => item.eventId === move.eventId)!
    event.startAt = move.slot.startAt
    event.endAt = move.slot.endAt
    event.updatedAt = now
    event.snoozeCount = 0
    event.reminderStatus = 'not_reminded'
    scheduleEventReminder(draft.reminders, event, now, this.deadlineConfig())
  }

  /** Validate against the final layout, so a move may use a slot vacated by the same batch. */
  rescheduleBatch(moves: readonly import('@shared/context/travel').Move[]): Result<void> {
    const now = this.store.now()
    const events = this.store.snapshot().events.filter(e => e.status === 'active')
    const byId = new Map(moves.map(move => [move.eventId, move]))
    const moving = events.filter(e => byId.has(e.eventId))
    if (!moves.length || moves.length !== byId.size || moving.length !== moves.length) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }
    const weeks = new Set<number>()
    for (const event of moving) {
      const move = byId.get(event.eventId)!
      const duration = event.endAt - event.startAt
      if (event.isDeadlineOnly || event.tripFor || event.variant === 'conflict' ||
          (event.mobility !== 'low' && event.mobility !== 'flexible') || event.mobility !== move.mobility ||
          event.startAt !== move.from || event.endAt !== move.endAt || move.from <= now ||
          move.to <= move.from || duration <= 0 || !Number.isFinite(new Date(move.to + duration).getTime()) ||
          move.to !== truncateToMinute(move.to)) {
        return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
      }
      event.startAt = move.to
      event.endAt = move.to + duration
      for (const ts of [move.from, move.endAt, event.startAt, event.endAt]) weeks.add(getWeekStart(ts))
    }
    if (moving.some(a => events.some(b => a !== b && overlapsWith(a, b)))) {
      return fail('E_CONFLICT_EXISTS', messageKeyOf('E_CONFLICT_EXISTS'))
    }
    const config = this.deadlineConfig()
    const written = this.store.write(draft => {
      for (const event of draft.events) {
        const move = byId.get(event.eventId)
        if (!move || event.status !== 'active') continue
        event.startAt = move.to
        event.endAt = move.to + (move.endAt - move.from)
        event.updatedAt = now
        event.snoozeCount = 0
        event.reminderStatus = 'not_reminded'
        scheduleEventReminder(draft.reminders, event, now, config)
      }
      recalcConflictFlags(draft.events)
    })
    if (written.ok) this.onChange?.({ revision: this.store.revision, affectedWeekStarts: [...weeks] })
    return written
  }

  rescheduleDeadlineReminders(now = this.store.now()): number {
    const cfg = this.deadlineConfig()
    const written = this.store.write((draft) => {
      let count = 0
      for (const event of draft.events) {
        if (event.status !== 'active' || !event.isDeadlineOnly || event.reminderStatus === 'ignored') {
          continue
        }
        scheduleEventReminder(draft.reminders, event, now, cfg, true)
        count += 1
      }
      return count
    })
    if (written.ok && written.data > 0) {
      this.logger.success('reminder.scheduled', 0)
    }
    return written.ok ? written.data : 0
  }

  cancelEvent(eventId: string, now = this.store.now()): Result<void> {
    const written = this.store.write((draft) => {
      const event = draft.events.find((item) => item.eventId === eventId && item.status === 'active')
      if (!event) throw new Error('event not found')
      event.status = 'cancelled'
      event.updatedAt = now
      voidEventReminders(draft.reminders, eventId)
      recalcConflictFlags(draft.events)
      return event.startAt
    })
    if (!written.ok) {
      return fail('E_EVENT_NOT_FOUND', messageKeyOf('E_EVENT_NOT_FOUND'))
    }
    this.logger.log({ eventType: 'reminder.voided', resultStatus: 'success', durationMs: 0 })
    this.emitChange(written.data, written.data)
    return ok(undefined)
  }

  setFeedback(eventId: string, feedback: EventFeedback | null): Result<void> {
    const event = this.findEvent(eventId)
    if (event?.status !== 'active') return fail('E_EVENT_NOT_FOUND', messageKeyOf('E_EVENT_NOT_FOUND'))
    const written = this.store.write((draft) => {
      const state = draft.concierge ??= normalizeConcierge()
      if (feedback?.status === 'done') {
        markEventDone(state, eventId, this.store.now())
        const completedAt = state.eventFeedback[eventId]?.completedAt
        state.eventFeedback[eventId] = { completedAt, note: feedback.note }
      } else {
        state.completedEvents = state.completedEvents.filter(id => id !== eventId)
        if (feedback) state.eventFeedback[eventId] = { progress: feedback.status, note: feedback.note }
        else delete state.eventFeedback[eventId]
      }
    })
    if (written.ok) this.emitChange(event.startAt, event.endAt)
    return written
  }

  getWeek(weekStart: number): Result<WeekView> {
    const snapshot = this.store.snapshot()
    const week = assembleWeekView({
      events: snapshot.events,
      weekStart,
      now: this.store.now(),
      revision: snapshot.revision
    })
    const completed = new Set(snapshot.concierge?.completedEvents)
    for (const day of week.days) {
      for (const item of day.items) {
        const feedback = snapshot.concierge?.eventFeedback[item.eventId]
        const status = completed.has(item.eventId) ? 'done' : feedback?.progress
        if (status) item.feedback = { status, note: feedback?.note ?? '' }
      }
    }
    return ok(week)
  }

  getDetail(eventId: string): Result<ScheduleEventDetail> {
    const event = this.store.snapshot().events.find((item) => item.eventId === eventId && item.status === 'active')
    if (!event) {
      return fail('E_EVENT_NOT_FOUND', messageKeyOf('E_EVENT_NOT_FOUND'))
    }
    return ok(toEventDetail(event))
  }

  findEvent(eventId: string): ScheduleEvent | undefined {
    return this.store.snapshot().events.find((item) => item.eventId === eventId)
  }

  resetReminderForEvent(eventId: string, plannedAt: number, snoozeCount: number): Result<void> {
    return this.store.write((draft) => {
      const event = draft.events.find((item) => item.eventId === eventId)
      if (!event) throw new Error('event not found')
      event.snoozeCount = snoozeCount
      event.reminderStatus = 'not_reminded'
      event.updatedAt = this.store.now()
      draft.reminders.push({
        reminderId: `rem_${eventId}_${plannedAt}`,
        eventId,
        plannedAt,
        channel: 'in_app',
        handled: false
      })
    })
  }

  private emitChange(...times: (number | undefined)[]): void {
    if (!this.onChange) return
    const weeks = new Set(times.filter((time): time is number => time !== undefined).map(getWeekStart))
    this.onChange({ revision: this.store.revision, affectedWeekStarts: Array.from(weeks) })
  }
}
