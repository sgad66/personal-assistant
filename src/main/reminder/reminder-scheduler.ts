import type { ReminderPayload, ReminderResponse, ReminderOutcome } from '@shared/ipc-contracts'
import {
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  type DeadlineReminderConfig
} from '@shared/reminder/deadline-reminder'
import type { Result } from '@shared/result'
import { describeRemaining } from '@shared/time-kit'
import type { ReminderRepository } from '../storage/reminder-repository'
import type { ScheduleService } from '../services/schedule-service'
import type { Logger } from '../observability/logger'

const POLL_INTERVAL_MS = 15_000

export interface ReminderSchedulerDeps {
  readonly reminders: ReminderRepository
  readonly schedule: ScheduleService
  readonly logger: Logger
  readonly clock: () => number
  readonly present: (payload: ReminderPayload) => void
  readonly getDeadlineConfig?: () => DeadlineReminderConfig
}

export class ReminderScheduler {
  private timer: NodeJS.Timeout | null = null
  private queue: ReminderPayload[] = []
  private presenting = false
  private polling = false

  constructor(private readonly deps: ReminderSchedulerDeps) {}

  start(intervalMs = POLL_INTERVAL_MS): void {
    const safeInterval = Math.min(intervalMs, 30_000)
    if (this.timer) clearInterval(this.timer)
    this.timer = setInterval(() => this.pollNow(), safeInterval)
    if (typeof this.timer.unref === 'function') this.timer.unref()
    this.pollNow()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  pollNow(): void {
    if (this.polling) return
    this.polling = true
    try {
      const now = this.deps.clock()
      this.queue = this.queue.filter((payload) => {
        const pending = this.deps.reminders.findPending(payload.eventId, payload.plannedAt)
        return !pending.ok || pending.data !== undefined
      })
      const due = this.deps.reminders.findDue(now)
      if (!due.ok) return
      for (const record of due.data) {
        const event = this.deps.schedule.findEvent(record.eventId)
        if (!event || event.status !== 'active') continue
        const delivered = this.deps.reminders.markDelivered(record.eventId, record.plannedAt, 'in_app', now)
        if (!delivered.ok) continue
        const deadlineAt = event.isDeadlineOnly ? (event.deadlineAt ?? event.endAt) : undefined
        const effectiveInterval = event.isDeadlineOnly
          ? (event.deadlineReminderIntervalHours ??
            this.deps.getDeadlineConfig?.().intervalHours ??
            DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS)
          : undefined
        const payload: ReminderPayload = {
          eventId: event.eventId,
          plannedAt: record.plannedAt,
          title: event.title,
          startAt: event.startAt,
          remainingMinutes: describeRemaining(deadlineAt ?? event.startAt, now),
          ...(event.isDeadlineOnly ? { isDeadlineOnly: true } : {}),
          ...(deadlineAt !== undefined ? { deadlineAt } : {}),
          ...(effectiveInterval !== undefined ? { deadlineReminderIntervalHours: effectiveInterval } : {})
        }
        this.queue.push(payload)
        this.deps.logger.log({ eventType: 'reminder.delivered', resultStatus: 'success', durationMs: 0 })
      }
    } finally {
      this.polling = false
    }
    this.drainQueue()
  }

  drainQueue(): void {
    if (this.presenting) return
    const batch = this.queue
    this.queue = []
    this.presenting = true
    try {
      for (const payload of batch) {
        try {
          this.deps.present(payload)
        } catch {
          this.queue.push(payload)
        }
      }
    } finally {
      this.presenting = false
    }
  }

  handleResponse(response: ReminderResponse): Result<ReminderOutcome> {
    const result = this.deps.reminders.respond(response, this.deps.clock())
    if (!result.ok) return result
    this.deps.logger.log({ eventType: 'reminder.responded', resultStatus: 'success', durationMs: 0 })
    if (result.data.nextPlannedAt !== undefined) this.deps.logger.success('reminder.scheduled', 0)
    return result
  }

  emitExpiredSummary(): number {
    const now = this.deps.clock()
    const consumed = this.deps.reminders.consumeExpiredUnreminded(now)
    if (!consumed.ok || consumed.data === 0) return 0
    this.deps.logger.log({ eventType: 'reminder.summary_shown', resultStatus: 'success', durationMs: 0 })
    return consumed.data
  }

  pendingCount(): number {
    const pending = this.deps.reminders.allPending()
    return pending.ok ? pending.data.length : 0
  }

  clearQueue(): void {
    this.queue = []
  }
}
