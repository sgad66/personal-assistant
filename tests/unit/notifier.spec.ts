import type { BrowserWindow } from 'electron'
import { Notification } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { silentLogger } from '@main/observability/logger'
import { Notifier } from '@main/reminder/notifier'

vi.mock('electron', () => ({
  Notification: class {
    static isSupported = vi.fn(() => true)
    on = vi.fn()
    show = vi.fn()
  }
}))

describe('Notifier', () => {
  it.each([true, false])('后台窗口仍接收应用内提醒（系统通知支持：%s）', (systemSupported) => {
    vi.mocked(Notification.isSupported).mockReturnValue(systemSupported)
    const send = vi.fn()
    const window = {
      isDestroyed: () => false,
      isVisible: () => false,
      isMinimized: () => true,
      isFocused: () => false,
      webContents: { isDestroyed: () => false, send }
    } as unknown as BrowserWindow
    const payload = { eventId: 'fixture', plannedAt: 10, startAt: 20, title: '提醒', remainingMinutes: 10 }
    new Notifier(() => window, silentLogger).present(payload)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.reminderPresented, payload)
  })
})
