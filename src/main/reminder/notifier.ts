import type { BrowserWindow } from 'electron'
import { Notification } from 'electron'
import type { ReminderPayload } from '@shared/ipc-contracts'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { formatDeadlineRemaining } from '@shared/reminder/deadline-reminder'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import type { Logger } from '../observability/logger'

const SYSTEM_NOTIFY_FLOOR_MS = 10 * 60_000

export interface NotifierOptions {
  readonly isSilentBackground?: () => boolean
  readonly isFocusMode?: () => boolean
  readonly clock?: () => number
}

export class Notifier {
  private readonly notified = new Set<string>()
  private lastSystemNotifyAt = 0

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly logger: Logger,
    private readonly options?: NotifierOptions
  ) {}

  present(payload: ReminderPayload): void {
    const window = this.getWindow()
    const deliveredInApp = window !== null && !window.isDestroyed() && !window.webContents.isDestroyed()
    if (deliveredInApp) {
      window.webContents.send(IPC_CHANNELS.reminderPresented, payload)
      // Focus mode queues in-app reminders until exit, so send the due alert through the OS.
      if (!this.options?.isFocusMode?.() && window.isVisible() && !window.isMinimized() && window.isFocused()) return
    }

    if (!Notification.isSupported()) {
      this.logger.failure('reminder.delivered', 'E_NOTIFICATION_DENIED', 0)
      return
    }

    const key = `${payload.eventId}_${payload.plannedAt}`
    if (this.notified.has(key)) return
    this.notified.add(key)

    try {
      const now = this.options?.clock ? this.options.clock() : Date.now()
      const isDeadline = Boolean(payload.isDeadlineOnly && payload.deadlineAt !== undefined)
      const deadlineAt = payload.deadlineAt
      const notification = new Notification({
        title:
          isDeadline && deadlineAt !== undefined
            ? `截止提醒：${formatDeadlineRemaining(deadlineAt, now)}`
            : `日程提醒：还有 ${payload.remainingMinutes} 分钟`,
        body:
          isDeadline && deadlineAt !== undefined
            ? `${payload.title}（截止 ${formatDateLabel(deadlineAt)} ${formatTime(deadlineAt)}）`
            : payload.title,
        silent: false
      })
      notification.on('click', () => {
        const current = this.getWindow()
        if (!current || current.isDestroyed()) return
        if (current.isMinimized()) current.restore()
        current.show()
        current.focus()
        if ((!deliveredInApp || current !== window) && !current.webContents.isDestroyed()) {
          current.webContents.send(IPC_CHANNELS.reminderPresented, payload)
        }
      })
      notification.show()
    } catch {
      this.logger.failure('reminder.delivered', 'E_NOTIFICATION_DENIED', 0)
    }
  }

  presentGoal(title: string, body: string): void {
    this.presentSystem(`目标跟进 · ${title}`, body)
  }

  presentCare(title: string, body: string): void {
    this.presentSystem(title, body)
  }

  presentMonitor(title: string, body: string, targetPage: 'agent' | 'week' = 'agent'): void {
    this.presentSystem(title, body, targetPage)
  }

  presentConcierge(title: string, body: string, urgent: boolean): void {
    this.presentSystem(title, body, 'agent', urgent)
  }

  presentMind(title: string, body: string, targetPage: 'home' | 'agent' = 'home'): void {
    this.presentSystem(title, body, targetPage)
  }

  private presentSystem(
    title: string,
    body: string,
    targetPage?: 'agent' | 'week' | 'home',
    urgent = false
  ): void {
    if (this.options?.isFocusMode?.()) return
    const window = this.getWindow()
    if (window && !window.isDestroyed() && window.isVisible() && window.isFocused()) return
    if (!Notification.isSupported()) return
    const now = this.options?.clock ? this.options.clock() : Date.now()
    if (!urgent && this.lastSystemNotifyAt > 0 && now - this.lastSystemNotifyAt < SYSTEM_NOTIFY_FLOOR_MS) {
      return
    }
    this.lastSystemNotifyAt = now
    const silent = this.options?.isSilentBackground ? this.options.isSilentBackground() : true
    try {
      const notification = new Notification({ title, body, silent: urgent ? false : silent })
      notification.on('click', () => {
        const current = this.getWindow()
        if (!current || current.isDestroyed()) return
        if (current.isMinimized()) current.restore()
        current.show()
        current.focus()
        if (targetPage) {
          current.webContents.send(IPC_CHANNELS.navigatePage, targetPage)
        }
      })
      notification.show()
    } catch {
      this.logger.failure('reminder.delivered', 'E_NOTIFICATION_DENIED', 0)
    }
  }
}
