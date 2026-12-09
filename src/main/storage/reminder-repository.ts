import type { ReminderRecord, ScheduleEvent } from '@shared/domain/types'
import { messageKeyOf } from '@shared/error-catalog'
import type { ReminderOutcome, ReminderResponse } from '@shared/ipc-contracts'
import { REMINDER_LEAD_MS, truncateToMinute } from '@shared/time-kit'
import { fail, ok, type Result } from '@shared/result'
import type { DataStore } from './data-store'

const SNOOZE_DELAY_MS = 5 * 60_000

export function voidEventReminders(reminders: ReminderRecord[], eventId: string): void {
  for (const reminder of reminders) {
    if (reminder.eventId === eventId && (!reminder.handled || reminder.response === undefined)) {
      reminder.handled = true
      reminder.response = 'none'
    }
  }
}

export function scheduleEventReminder(reminders: ReminderRecord[], event: ScheduleEvent): ReminderRecord {
  voidEventReminders(reminders, event.eventId)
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
  // 旧数据可能保留改期前已经投递过的记录。每个事项只有最新记录可以响应。
  for (let index = reminders.length - 1; index >= 0; index -= 1) {
    const record = reminders[index]
    if (record.eventId !== eventId) continue
    if (record.plannedAt === plannedAt && record.firedAt !== undefined && record.response === undefined) return record
    return undefined
  }
  return undefined
}

export class ReminderRepository {
  constructor(private readonly store: DataStore) {}

  upsertForEvent(event: ScheduleEvent, _now: number): Result<ReminderRecord[]> {
    return this.store.write((draft) => [scheduleEventReminder(draft.reminders, event)])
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
      if (event) event.updatedAt = now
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
        event.reminderStatus = 'not_reminded'
        draft.reminders.push({
          reminderId: `rem_${eventId}_${nextPlannedAt}`,
          eventId,
          plannedAt: nextPlannedAt,
          channel: 'in_app',
          handled: false
        })
        return { eventId, reminderStatus: event.reminderStatus, snoozeCount: event.snoozeCount, nextPlannedAt }
      }
      event.reminderStatus = action === 'acknowledge' ? 'reminded' : 'ignored'
      return { eventId, reminderStatus: event.reminderStatus, snoozeCount: event.snoozeCount }
    })
  }

  countExpiredUnreminded(now: number): Result<number> {
    return this.store.read((draft) => {
      const unhandled = new Set(draft.reminders.filter((reminder) => !reminder.handled).map((reminder) => reminder.eventId))
      return draft.events.filter(
        (event) =>
          event.status === 'active' &&
          event.reminderStatus === 'not_reminded' &&
          event.startAt <= now &&
          unhandled.has(event.eventId)
      ).length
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
        if (event.startAt > now) continue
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
