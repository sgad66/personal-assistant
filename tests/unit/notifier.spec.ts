import type { BrowserWindow } from 'electron'
import { Notification } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { silentLogger } from '@main/observability/logger'
import { Notifier } from '@main/reminder/notifier'

const { showNotification, onNotification, notificationOptions } = vi.hoisted(() => ({
  showNotification: vi.fn(), onNotification: vi.fn(), notificationOptions: vi.fn()
}))
vi.mock('electron', () => ({
  Notification: class {
    static isSupported = vi.fn(() => true)
    constructor(options: unknown) { notificationOptions(options) }
    on = onNotification
    show = showNotification
  }
}))

describe('Notifier', () => {
  it('监控站电脑弹窗可在前台显示，点击进入监控站', () => {
    vi.mocked(Notification.isSupported).mockReturnValue(true)
    onNotification.mockClear()
    showNotification.mockClear()
    const send = vi.fn()
    const window = {
      isDestroyed: () => false, isVisible: () => true, isFocused: () => true, isMinimized: () => false,
      show: vi.fn(), focus: vi.fn(), webContents: { send }
    } as unknown as BrowserWindow
    new Notifier(() => window, silentLogger).presentStation('仓库有新提交')
    expect(showNotification).toHaveBeenCalledOnce()
    expect(send).not.toHaveBeenCalled()
    onNotification.mock.calls.find(([type]) => type === 'click')![1]()
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.navigatePage, 'station')
  })

  it('护盾放行前台紧急好友消息，点击后回到好友页', () => {
    vi.mocked(Notification.isSupported).mockReturnValue(true)
    onNotification.mockClear()
    const send = vi.fn()
    const win = {
      isDestroyed: () => false, isVisible: () => true, isFocused: () => true, isMinimized: () => false,
      show: vi.fn(), focus: vi.fn(), webContents: { send }
    } as unknown as BrowserWindow
    const notifier = new Notifier(() => win, silentLogger, { allowUrgentInFocus: () => true })
    notifier.presentFriend('有紧急消息', true)
    onNotification.mock.calls.find(([name]) => name === 'click')![1]()
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.navigatePage, 'friends')
  })

  it('启用护盾时仅紧急消息可打断专注，结束摘要在后台静音发送', () => {
    vi.mocked(Notification.isSupported).mockReturnValue(true)
    showNotification.mockClear()
    notificationOptions.mockClear()
    const notifier = new Notifier(() => null, silentLogger, {
      isFocusMode: () => true, allowUrgentInFocus: () => true, isSilentBackground: () => false
    })
    notifier.presentConcierge('普通', '普通消息', false)
    expect(showNotification).not.toHaveBeenCalled()
    notifier.presentConcierge('紧急', '尽快查看', true)
    expect(notificationOptions).toHaveBeenLastCalledWith(expect.objectContaining({ silent: false, title: '紧急' }))
    notifier.presentDigest({ at: 10, count: 4, lines: [{ target: 'friends', text: '好友消息' }] })
    expect(notificationOptions).toHaveBeenLastCalledWith(expect.objectContaining({ silent: true, body: '好友消息' }))
    expect(showNotification).toHaveBeenCalledTimes(2)
  })

  it('专注时暂停主动打扰，仍推送已安排的日程提醒，退出后恢复', () => {
    vi.mocked(Notification.isSupported).mockReturnValue(true)
    showNotification.mockClear()
    const send = vi.fn()
    let active = true
    let visible = false
    const window = {
      isDestroyed: () => false,
      isVisible: () => visible,
      isMinimized: () => false,
      isFocused: () => visible,
      webContents: { isDestroyed: () => false, send }
    } as unknown as BrowserWindow
    const notifier = new Notifier(() => window, silentLogger, { isFocusMode: () => active })
    notifier.presentMonitor('扫描', '内容')
    notifier.presentStation('更新')
    notifier.presentCare('早安', '内容')
    notifier.presentConcierge('来信', '内容', true)
    notifier.presentGoal('目标', '内容')
    notifier.presentMind('启动包', '内容')
    expect(showNotification).not.toHaveBeenCalled()
    visible = true
    const payload = { eventId: 'fixture', plannedAt: 10, startAt: 20, title: '提醒', remainingMinutes: 10 }
    notifier.present(payload)
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.reminderPresented, payload)
    expect(showNotification).toHaveBeenCalledOnce()

    active = false
    notifier.present({ ...payload, eventId: 'next' })
    expect(showNotification).toHaveBeenCalledOnce()
    visible = false
    notifier.presentCare('早安', '内容')
    expect(showNotification).toHaveBeenCalledTimes(2)
  })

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

  it('按设置切换投递方式，点击系统通知后才打开应用内操作', () => {
    vi.mocked(Notification.isSupported).mockReturnValue(true)
    showNotification.mockClear()
    onNotification.mockClear()
    const send = vi.fn()
    const showMainWindow = vi.fn()
    let presentation: 'in_app' | 'system_notification' = 'in_app'
    const window = {
      isDestroyed: () => false, isVisible: () => false, isMinimized: () => true, isFocused: () => false,
      webContents: { isDestroyed: () => false, send }
    } as unknown as BrowserWindow
    const notifier = new Notifier(() => window, silentLogger, {
      reminderPresentation: () => presentation, showMainWindow, clock: () => 20
    })
    const payload = { eventId: 'in-app', plannedAt: 10, startAt: 20, title: '上课', remainingMinutes: 0 }
    notifier.present(payload)
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.reminderPresented, payload)
    expect(showNotification).not.toHaveBeenCalled()

    send.mockClear()
    presentation = 'system_notification'
    const systemPayload = { ...payload, eventId: 'system' }
    notifier.present(systemPayload)
    expect(showNotification).toHaveBeenCalledOnce()
    expect(notificationOptions).toHaveBeenLastCalledWith(expect.objectContaining({ title: '日程提醒：已开始' }))
    expect(send).not.toHaveBeenCalled()
    onNotification.mock.calls.find(([event]) => event === 'click')![1]()
    expect(showMainWindow).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.reminderPresented, systemPayload)
  })

  it('系统投递失败后退回应用内提醒', () => {
    vi.mocked(Notification.isSupported).mockReturnValue(true)
    onNotification.mockClear()
    const send = vi.fn()
    const window = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, send }
    } as unknown as BrowserWindow
    const notifier = new Notifier(() => window, silentLogger, { reminderPresentation: () => 'system_notification' })
    const payload = { eventId: 'fixture', plannedAt: 10, startAt: 20, title: '上课', remainingMinutes: 0 }
    notifier.present(payload)
    expect(send).not.toHaveBeenCalled()
    onNotification.mock.calls.find(([event]) => event === 'failed')![1]()
    expect(send).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.reminderPresented, payload)
  })
})
