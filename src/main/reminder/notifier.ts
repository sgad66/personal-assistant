import type { BrowserWindow } from 'electron'
import { Notification } from 'electron'
import type { ReminderPayload } from '@shared/ipc-contracts'
import type { ShieldDigest } from '@shared/shield'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { formatDeadlineRemaining } from '@shared/reminder/deadline-reminder'
import { formatScheduleReminderStatus, type ReminderPresentation } from '@shared/reminder/presentation'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import type { Logger } from '../observability/logger'

const SYSTEM_NOTIFY_FLOOR_MS = 10 * 60_000

export interface NotifierOptions {
  readonly isSilentBackground?: () => boolean
  readonly isFocusMode?: () => boolean
  readonly allowUrgentInFocus?: () => boolean
  readonly reminderPresentation?: () => ReminderPresentation
  readonly showMainWindow?: () => void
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
    const presentation = this.options?.reminderPresentation?.() ?? 'automatic'
    const sendInApp = (target: BrowserWindow | null): boolean => {
      if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return false
      target.webContents.send(IPC_CHANNELS.reminderPresented, payload)
      return true
    }
    let inAppWindow = presentation !== 'system_notification' && sendInApp(window) ? window : null
    if (presentation === 'in_app') return
    if (inAppWindow && !this.options?.isFocusMode?.() && inAppWindow.isVisible() &&
      !inAppWindow.isMinimized() && inAppWindow.isFocused()) return

    const deliverInApp = (): void => {
      const current = this.getWindow()
      if (current && current !== inAppWindow && sendInApp(current)) inAppWindow = current
    }

    const failed = (): void => {
      this.logger.failure('reminder.delivered', 'E_NOTIFICATION_DENIED', 0)
      deliverInApp()
    }

    if (!Notification.isSupported()) {
      failed()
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
            : `日程提醒：${formatScheduleReminderStatus(payload.startAt, now)}`,
        body:
          isDeadline && deadlineAt !== undefined
            ? `${payload.title}（截止 ${formatDateLabel(deadlineAt)} ${formatTime(deadlineAt)}）`
            : payload.title,
        silent: false
      })
      notification.on('click', () => {
        const previous = this.getWindow()
        this.options?.showMainWindow?.()
        const current = this.getWindow()
        if (!current || current.isDestroyed()) return
        if (!this.options?.showMainWindow) {
          if (current.isMinimized()) current.restore()
          current.show()
          current.focus()
        }
        if (current === previous) deliverInApp()
        else current.webContents.once('did-finish-load', deliverInApp)
      })
      notification.on('failed', failed)
      notification.show()
    } catch {
      failed()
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

  presentFriend(body: string, urgent: boolean): void {
    this.presentSystem('好友互联', body, 'friends', urgent)
  }

  presentMind(title: string, body: string, targetPage: 'home' | 'agent' = 'home'): void {
    this.presentSystem(title, body, targetPage)
  }

  presentStation(body: string): void {
    if (!this.options?.isFocusMode?.()) this.showSystem('监控站有更新', body, 'station')
  }

  presentDigest(digest: ShieldDigest): void {
    this.presentSystem(`专注摘要 · ${digest.count} 条更新`, digest.lines.map(line => line.text).join('\n'), undefined, false, true)
  }

  private presentSystem(
    title: string,
    body: string,
    targetPage?: 'agent' | 'week' | 'home' | 'friends',
    urgent = false,
    digest = false
  ): void {
    const focus = this.options?.isFocusMode?.()
    // Friend messages have no equivalent foreground toast.
    const interrupt = urgent && this.options?.allowUrgentInFocus?.() && (focus || targetPage === 'friends')
    if (!interrupt && !digest && focus) return
    const window = this.getWindow()
    if (!interrupt && window && !window.isDestroyed() && window.isVisible() && window.isFocused()) return
    if (!Notification.isSupported()) return
    const now = this.options?.clock ? this.options.clock() : Date.now()
    if (!urgent && !digest && this.lastSystemNotifyAt > 0 && now - this.lastSystemNotifyAt < SYSTEM_NOTIFY_FLOOR_MS) {
      return
    }
    this.lastSystemNotifyAt = now
    this.showSystem(title, body, targetPage, urgent, digest)
  }

  private showSystem(title: string, body: string, targetPage?: 'agent' | 'week' | 'home' | 'station' | 'friends', urgent = false, digest = false): void {
    if (!Notification.isSupported()) return
    const silent = this.options?.isSilentBackground ? this.options.isSilentBackground() : true
    try {
      const notification = new Notification({ title, body, silent: digest || (!urgent && silent) })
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
