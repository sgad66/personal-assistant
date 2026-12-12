import type { ReminderRecord, ScheduleEvent } from '@shared/domain/types'
import { messageKeyOf } from '@shared/error-catalog'
import type { ReminderOutcome, ReminderResponse } from '@shared/ipc-contracts'
import {
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  DEFAULT_DEADLINE_REMINDER_TIME,
  computeNextDeadlineReminderAt,
  type DeadlineReminderConfig
} from '@shared/reminder/deadline-reminder'
import { REMINDER_LEAD_MS, truncateToMinute } from '@shared/time-kit'
import { fail, ok, type Result } from '@shared/result'
import type { DataStore } from './data-store'

const SNOOZE_DELAY_MS = 5 * 60_000

const DEFAULT_DEADLINE_CONFIG: DeadlineReminderConfig = {
  intervalHours: DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  anchorTime: DEFAULT_DEADLINE_REMINDER_TIME
}

export function voidEventReminders(
  reminders: ReminderRecord[],
  eventId: string,
  preserveFiredPending = false
): void {
  for (const reminder of reminders) {
    if (reminder.eventId !== eventId) continue
    if (preserveFiredPending && reminder.firedAt !== undefined && reminder.response === undefined) {
      continue
    }
    if (!reminder.handled || reminder.response === undefined) {
      reminder.handled = true
      reminder.response = 'none'
    }
  }
}

export function scheduleEventReminder(
  reminders: ReminderRecord[],
  event: ScheduleEvent,
  now = Date.now(),
  deadlineConfig: DeadlineReminderConfig = DEFAULT_DEADLINE_CONFIG,
  preserveFiredPending = false
): ReminderRecord | undefined {
  voidEventReminders(reminders, event.eventId, preserveFiredPending)
  if (event.isDeadlineOnly) {
    const deadlineAt = event.deadlineAt ?? event.endAt
    const intervalHours = event.deadlineReminderIntervalHours ?? deadlineConfig.intervalHours
    const lastFiredAt = preserveFiredPending
      ? reminders
          .filter((r) => r.eventId === event.eventId && r.firedAt !== undefined)
          .reduce<number | undefined>((max, r) => (max === undefined || (r.firedAt ?? 0) > max ? r.firedAt : max), undefined)
      : undefined
    const plannedAt = computeNextDeadlineReminderAt({
      deadlineAt,
      intervalHours,
      anchorTime: deadlineConfig.anchorTime,
      now,
      ...(lastFiredAt !== undefined ? { lastFiredAt } : {})
    })
    if (plannedAt === undefined) return undefined
    const record: ReminderRecord = {
      reminderId: `rem_${event.eventId}_${plannedAt}`,
      eventId: event.eventId,
      plannedAt,
      channel: 'in_app',
      handled: false
    }
    reminders.push(record)
    return record
  }
  const record: ReminderRecord = {
    reminderId: `rem_${event.eventId}_${event.startAt}`,
    eventId: event.eventId,
    plannedAt: event.startAt - REMINDER_LEAD_MS,
    channel: 'in_app',
    handled: false
  }
  reminders.push(record)
  return record
}

function findPendingRecord(
  reminders: readonly ReminderRecord[],
  eventId: string,
  plannedAt: number
): ReminderRecord | undefined {
  // 旧数据可能保留改期前已经投递过的记录；同时截止事项投递后可能已预排下一周期的未触发记录（firedAt === undefined）。
  for (let index = reminders.length - 1; index >= 0; index -= 1) {
    const record = reminders[index]
    if (record.eventId !== eventId) continue
    if (record.firedAt === undefined) continue
    if (record.plannedAt === plannedAt && record.response === undefined) return record
  }
  return undefined
}

function wasSnoozed(record: ReminderRecord, reminders: readonly ReminderRecord[]): boolean {
  return record.isSnooze ?? reminders.some((previous) =>
    previous.eventId === record.eventId && previous.response === 'snooze' &&
    previous.respondedAt !== undefined &&
    truncateToMinute(previous.respondedAt + SNOOZE_DELAY_MS) === record.plannedAt
  )
}

function scheduleDeadlineFollowUp(
  reminders: ReminderRecord[],
  event: ScheduleEvent,
  now: number,
  config: DeadlineReminderConfig,
  lastFiredAt: number
): ReminderRecord | undefined {
  voidEventReminders(reminders, event.eventId, true)
  const plannedAt = computeNextDeadlineReminderAt({
    deadlineAt: event.deadlineAt ?? event.endAt,
    intervalHours: event.deadlineReminderIntervalHours ?? config.intervalHours,
    anchorTime: config.anchorTime,
    now,
    lastFiredAt
  })
  if (plannedAt === undefined) return undefined
  const record: ReminderRecord = {
    reminderId: `rem_${event.eventId}_${plannedAt}`,
    eventId: event.eventId,
    plannedAt,
    channel: 'in_app',
    handled: false
  }
  reminders.push(record)
  return record
}

export class ReminderRepository {
  constructor(
    private readonly store: DataStore,
    private readonly getDeadlineConfig?: () => DeadlineReminderConfig
  ) {}

  private deadlineConfig(): DeadlineReminderConfig {
    return this.getDeadlineConfig ? this.getDeadlineConfig() : DEFAULT_DEADLINE_CONFIG
  }

  upsertForEvent(event: ScheduleEvent, now: number): Result<ReminderRecord[]> {
    return this.store.write((draft) => {
      const created = scheduleEventReminder(draft.reminders, event, now, this.deadlineConfig())
      return created ? [created] : []
    })
  }

  voidByEvent(eventId: string, _now: number): Result<void> {
    return this.store.write((draft) => {
      voidEventReminders(draft.reminders, eventId)
    })
  }

  findDue(now: number): Result<ReminderRecord[]> {
    return this.store.read((draft) => {
      const activeById = new Map(
        draft.events.filter((event) => event.status === 'active').map((event) => [event.eventId, event])
      )
      return draft.reminders
        .filter((reminder) => {
          if (reminder.handled) return false
          if (reminder.plannedAt > now) return false
          const event = activeById.get(reminder.eventId)
          if (!event) return false
          if (event.isDeadlineOnly) {
            const cutoff = event.deadlineAt ?? event.endAt
            return now < cutoff
          }
          if (event.startAt <= now) {
            const leadAt = event.startAt - REMINDER_LEAD_MS
            return reminder.plannedAt > leadAt
          }
          return true
        })
        .sort((a, b) => a.plannedAt - b.plannedAt || a.eventId.localeCompare(b.eventId))
    })
  }

  findPending(eventId: string, plannedAt: number): Result<ReminderRecord | undefined> {
    return this.store.read((draft) => {
      const event = draft.events.find((item) => item.eventId === eventId && item.status === 'active')
      return event ? findPendingRecord(draft.reminders, eventId, plannedAt) : undefined
    })
  }

  markDelivered(eventId: string, plannedAt: number, channel: ReminderRecord['channel'], now: number): Result<void> {
    return this.store.write((draft) => {
      const record = draft.reminders.find(
        (reminder) => reminder.eventId === eventId && reminder.plannedAt === plannedAt && !reminder.handled
      )
      if (!record) throw new Error('reminder not pending')
      record.handled = true
      record.firedAt = now
      record.channel = channel
      const event = draft.events.find((item) => item.eventId === eventId)
      if (event) {
        event.updatedAt = now
        if (event.isDeadlineOnly && event.status === 'active') {
          if (!wasSnoozed(record, draft.reminders)) event.snoozeCount = 0
          scheduleDeadlineFollowUp(draft.reminders, event, now, this.deadlineConfig(), now)
        }
      }
    })
  }

  respond(response: ReminderResponse, now: number): Result<ReminderOutcome> {
    const { eventId, plannedAt, action } = response
    const pending = this.findPending(eventId, plannedAt)
    if (!pending.ok) return pending
    if (!pending.data) return fail('E_REMINDER_NOT_PENDING', messageKeyOf('E_REMINDER_NOT_PENDING'))

    return this.store.write<ReminderOutcome>((draft) => {
      const record = findPendingRecord(draft.reminders, eventId, plannedAt)
      const event = draft.events.find((item) => item.eventId === eventId && item.status === 'active')
      if (!record || !event) throw new Error('reminder not pending')
      record.response = action
      record.respondedAt = now
      event.updatedAt = now

      if (action === 'snooze') event.snoozeCount += 1
      if (action === 'snooze' && event.snoozeCount < 3) {
        const nextPlannedAt = truncateToMinute(now + SNOOZE_DELAY_MS)
        if (event.isDeadlineOnly) voidEventReminders(draft.reminders, eventId, true)
        event.reminderStatus = 'not_reminded'
        draft.reminders.push({
          reminderId: `rem_${eventId}_${nextPlannedAt}`,
          eventId,
          plannedAt: nextPlannedAt,
          channel: 'in_app',
          handled: false,
          isSnooze: true
        })
        return { eventId, reminderStatus: event.reminderStatus, snoozeCount: event.snoozeCount, nextPlannedAt }
      }
      if (action === 'acknowledge') {
        if (event.isDeadlineOnly) {
          event.snoozeCount = 0
          const nextFuture = draft.reminders.find(
            (r) => r.eventId === eventId && !r.handled && r.plannedAt > now
          ) ?? scheduleDeadlineFollowUp(draft.reminders, event, now, this.deadlineConfig(), record.firedAt ?? now)
          if (nextFuture) {
            event.reminderStatus = 'not_reminded'
            return {
              eventId,
              reminderStatus: event.reminderStatus,
              snoozeCount: event.snoozeCount,
              nextPlannedAt: nextFuture.plannedAt
            }
          }
        }
        event.reminderStatus = 'reminded'
        return { eventId, reminderStatus: event.reminderStatus, snoozeCount: event.snoozeCount }
      }
      if (action === 'ignore') {
        voidEventReminders(draft.reminders, eventId)
        event.reminderStatus = 'ignored'
        return { eventId, reminderStatus: event.reminderStatus, snoozeCount: event.snoozeCount }
      }
      if (event.isDeadlineOnly) {
        const hasFuture = draft.reminders.some((r) => r.eventId === eventId && !r.handled && r.plannedAt > now)
        if (hasFuture) {
          event.reminderStatus = 'not_reminded'
          return { eventId, reminderStatus: event.reminderStatus, snoozeCount: event.snoozeCount }
        }
      }
      event.reminderStatus = 'ignored'
      return { eventId, reminderStatus: event.reminderStatus, snoozeCount: event.snoozeCount }
    })
  }

  rescheduleAllDeadlineEvents(now: number): Result<number> {
    return this.store.write((draft) => {
      const cfg = this.deadlineConfig()
      let updated = 0
      for (const event of draft.events) {
        if (event.status !== 'active' || !event.isDeadlineOnly || event.reminderStatus === 'ignored') {
          continue
        }
        scheduleEventReminder(draft.reminders, event, now, cfg, true)
        updated += 1
      }
      return updated
    })
  }

  countExpiredUnreminded(now: number): Result<number> {
    return this.store.read((draft) => {
      const unhandled = new Set(draft.reminders.filter((reminder) => !reminder.handled).map((reminder) => reminder.eventId))
      return draft.events.filter((event) => {
        const cutoff = event.isDeadlineOnly ? (event.deadlineAt ?? event.endAt) : event.startAt
        return (
          event.status === 'active' &&
          event.reminderStatus === 'not_reminded' &&
          cutoff <= now &&
          unhandled.has(event.eventId)
        )
      }).length
    })
  }

  consumeExpiredUnreminded(now: number): Result<number> {
    return this.store.write((draft) => {
      let count = 0
      for (const reminder of draft.reminders) {
        if (reminder.handled) continue
        const event = draft.events.find((item) => item.eventId === reminder.eventId)
        if (!event) continue
        if (event.status !== 'active') continue
        const cutoff = event.isDeadlineOnly ? (event.deadlineAt ?? event.endAt) : event.startAt
        if (cutoff > now) continue
        if (event.reminderStatus !== 'not_reminded') continue
        reminder.handled = true
        reminder.response = 'none'
        count += 1
      }
      return count
    })
  }

  allPending(): Result<ReminderRecord[]> {
    return this.store.read((draft) => draft.reminders.filter((reminder) => !reminder.handled))
  }

  existsPending(eventId: string): Result<boolean> {
    return this.store.read((draft) =>
      draft.reminders.some((reminder) => reminder.eventId === eventId && !reminder.handled)
    )
  }

  noop(): Result<void> {
    return ok(undefined)
  }
}
