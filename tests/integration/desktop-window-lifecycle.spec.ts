import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { isAppNavigation } from '@main/window-navigation'

class FakeWindow extends EventEmitter {
  readonly webContents = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    executeJavaScript: vi.fn().mockResolvedValue(undefined)
  })
  destroyed = false
  visible = false

  loadURL = vi.fn()
  loadFile = vi.fn()
  bounds = { x: 0, y: 0, width: 320, height: 180 }
  getBounds = () => ({
    ...this.bounds,
    width: this.bounds.width + electron.boundsPadding,
    height: this.bounds.height + electron.boundsPadding
  })
  setBounds = vi.fn((bounds: FakeWindow['bounds']) => { this.bounds = bounds })
  setPosition = vi.fn((x: number, y: number) => { this.bounds = { ...this.bounds, x, y } })
  shape: FakeWindow['bounds'][] = []
  setShape = vi.fn((rects: FakeWindow['bounds'][]) => { this.shape = rects })
  getHitBounds() {
    const rect = this.shape[0]
    if (!rect) return this.bounds
    return { ...rect, x: this.bounds.x + rect.x, y: this.bounds.y + rect.y }
  }
  input(type: string) {
    this.webContents.emit('input-event', {}, { type })
  }
  setAlwaysOnTop = vi.fn()
  hookWindowMessage(message: number, callback: (hit: Buffer) => void) {
    this.on(String(message), callback)
  }
  isVisible = () => this.visible
  isMinimized = () => false
  isDestroyed = () => this.destroyed
  moveTop = vi.fn()

  show() {
    this.visible = true
    this.emit('show')
  }

  focus() {
    this.emit('focus')
  }

  hide() {
    this.visible = false
    this.emit('hide')
  }

  close() {
    let prevented = false
    this.emit('close', { preventDefault: () => { prevented = true } })
    if (!prevented) {
      this.destroyed = true
      this.emit('closed')
    }
  }
}

const electron = vi.hoisted(() => ({
  requestLock: vi.fn(),
  setToolTip: vi.fn(),
  whenReady: vi.fn(),
  quit: vi.fn(),
  registerIpc: vi.fn(),
  openExternal: vi.fn(),
  cursor: { x: 0, y: 0 },
  boundsPadding: 0,
  scaleFactor: 2,
  secondaryArea: null as FakeWindow['bounds'] | null,
  path: '',
  windows: [] as FakeWindow[]
}))

vi.mock('electron', () => {
  const area = { x: 0, y: 0, width: 1200, height: 800 }
  function displayAt({ x }: { x: number }) {
    const workArea = x < 0 && electron.secondaryArea ? electron.secondaryArea : area
    return { workArea, workAreaSize: workArea }
  }
  return {
    app: Object.assign(new EventEmitter(), {
      requestSingleInstanceLock: electron.requestLock,
      whenReady: electron.whenReady,
      quit: electron.quit,
      isPackaged: false,
      getPath: () => electron.path,
      getAppPath: () => electron.path,
      setPath: vi.fn(),
      setName: vi.fn(),
      userAgentFallback: 'Mozilla/5.0 时屿/1.0.0 Electron/33',
      setAppUserModelId: vi.fn()
    }),
    BrowserWindow: class extends FakeWindow {
      constructor() {
        super()
        electron.windows.push(this)
      }
    },
    Tray: class extends EventEmitter {
      setToolTip = electron.setToolTip
      setContextMenu = vi.fn()
      isDestroyed = () => false
      destroy = vi.fn()
    },
    Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() },
    ipcMain: { handle: electron.registerIpc },
    screen: {
      getAllDisplays: () => [{ workArea: area, scaleFactor: electron.scaleFactor }],
      getDisplayNearestPoint: displayAt,
      getDisplayMatching: displayAt,
      getCursorScreenPoint: () => electron.cursor,
      getPrimaryDisplay: () => ({ workArea: area })
    },
    clipboard: {},
    globalShortcut: { register: vi.fn(), unregister: vi.fn(), unregisterAll: vi.fn() },
    nativeImage: { createFromDataURL: vi.fn() },
    net: { fetch: vi.fn() },
    safeStorage: { isEncryptionAvailable: () => false },
    shell: { openExternal: electron.openExternal }
  }
})

beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  electron.windows.length = 0
  electron.cursor = { x: 0, y: 0 }
  electron.boundsPadding = 0
  electron.scaleFactor = 2
  electron.secondaryArea = null
  electron.path = mkdtempSync(join(tmpdir(), 'pa-window-lifecycle-'))
  electron.whenReady.mockResolvedValue(undefined)
  vi.stubEnv('PA_USER_DATA', electron.path)
  vi.stubEnv('PA_START_SILENT', '1')
  vi.stubEnv('PA_PROGRESS_FILE', '')
  vi.stubEnv('ELECTRON_RENDERER_URL', '')
})

afterEach(async () => {
  const { app } = await import('electron')
  app.emit('before-quit', {})
  app.removeAllListeners()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(electron.path, { force: true, recursive: true })
})

it('never schedules bootstrap for an instance that did not obtain the lock', async () => {
  electron.requestLock.mockReturnValue(false)
  await import('@main/index')
  expect(electron.quit).toHaveBeenCalledTimes(1)
  expect(electron.whenReady).not.toHaveBeenCalled()
  expect(electron.registerIpc).not.toHaveBeenCalled()
}, 15_000)

it('uses 时屿 for the app and tray while keeping the selected profile', async () => {
  electron.requestLock.mockReturnValue(true)
  const { app } = await import('electron')
  await import('@main/index')
  await vi.waitFor(() => expect(electron.setToolTip).toHaveBeenCalledWith('时屿'))
  expect(app.setName).toHaveBeenCalledWith('时屿')
  expect(app.userAgentFallback).toBe('Mozilla/5.0 personal-assistant/1.0.0 Electron/33')
  expect(app.setPath).toHaveBeenCalledWith('userData', electron.path)
  expect(app.setPath).toHaveBeenCalledWith('sessionData', electron.path)
})

it('runs one manual desktop scan from Ctrl+Shift+S without revealing the main window', async () => {
  electron.requestLock.mockReturnValue(true)
  const { app, globalShortcut, Menu } = await import('electron')
  const { DesktopMonitorService } = await import('@main/monitor/monitor-service')
  const scan = vi.spyOn(DesktopMonitorService.prototype, 'scanNow')
    .mockResolvedValue({ status: 'no_schedule', summary: '未发现新日程', createdCount: 0 })
  const register = vi.mocked(globalShortcut.register).mockReturnValue(true)
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const bindings = register.mock.calls.filter(([key]) => key === 'Ctrl+Shift+S')
  expect(bindings).toHaveLength(1)
  const trigger = bindings[0]![1]
  expect(vi.mocked(Menu.buildFromTemplate).mock.calls[0]![0]).toContainEqual(
    expect.objectContaining({ label: '立即扫描桌面 (Ctrl+Shift+S)', click: trigger })
  )
  expect(scan).not.toHaveBeenCalled()
  trigger()
  expect(scan).toHaveBeenCalledOnce()
  expect(scan).toHaveBeenCalledWith({ force: true })
  expect(electron.windows[0]!.isVisible()).toBe(false)
  app.emit('will-quit', {})
  expect(globalShortcut.unregisterAll).toHaveBeenCalledOnce()
  scan.mockRestore()
})

it('keeps the tray scan action available when the global shortcut is taken', async () => {
  electron.requestLock.mockReturnValue(true)
  const { globalShortcut, Menu } = await import('electron')
  vi.mocked(globalShortcut.register).mockReturnValue(false)
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  expect(vi.mocked(Menu.buildFromTemplate).mock.calls[0]![0]).toContainEqual(
    expect.objectContaining({ label: '立即扫描桌面（Ctrl+Shift+S 不可用）', click: expect.any(Function) })
  )
})

it.each(['exit', 'did-navigate', 'render-process-gone', 'closed'])('restores desktop features after focus mode ends via %s', async (reason) => {
  electron.requestLock.mockReturnValue(true)
  const { globalShortcut, Menu } = await import('electron')
  const { MonitorScheduler } = await import('@main/monitor/monitor-scheduler')
  const stop = vi.spyOn(MonitorScheduler.prototype, 'stop')
  const start = vi.spyOn(MonitorScheduler.prototype, 'start').mockImplementation(() => undefined)
  const register = vi.mocked(globalShortcut.register).mockReturnValue(true)
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const win = electron.windows[0]!
  const handler = (channel: string) => electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]
  const focus = handler(IPC_CHANNELS.desktopSetFocusMode)
  const source = { sender: win.webContents }
  const trayLabels = () => vi.mocked(Menu.buildFromTemplate).mock.calls.at(-1)![0].map((item) => item.label)
  const labels = trayLabels()
  const shortcuts = register.mock.calls.map(([key]) => key)
  register.mockClear()
  focus({}, true)
  focus(source, 'true')
  expect(stop).not.toHaveBeenCalled()

  focus(source, true)
  focus(source, true)
  expect(stop).toHaveBeenCalledOnce()
  expect(vi.mocked(globalShortcut.unregister).mock.calls.map(([key]) => key)).toEqual(shortcuts)
  expect(trayLabels()).toEqual(['返回专注模式', undefined, '退出应用'])
  handler(IPC_CHANNELS.desktopShowMini)({})
  handler(IPC_CHANNELS.desktopShowOrb)({})
  expect(electron.windows).toHaveLength(1)
  win.close() // Closing to tray preserves the current session.
  expect(start).not.toHaveBeenCalled()

  if (reason === 'exit') focus(source, false)
  else if (reason === 'closed') {
    handler(IPC_CHANNELS.desktopSetCloseToTray)({}, false)
    win.close()
  } else win.webContents.emit(reason)
  expect(start).toHaveBeenCalledOnce()
  expect(register.mock.calls.map(([key]) => key)).toEqual(shortcuts)
  expect(trayLabels()).toEqual(labels)
  start.mockRestore()
  stop.mockRestore()
})

it('only accepts shield controls from the main window and releases them on focus completion', async () => {
  electron.requestLock.mockReturnValue(true)
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const win = electron.windows[0]!
  Object.assign(win.webContents, { isDestroyed: () => false })
  const handler = (channel: string) => electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]
  const source = { sender: win.webContents }
  const action = { kind: 'enabled', value: true }
  const read = () => handler(IPC_CHANNELS.shieldRead)(source)
  expect(() => handler(IPC_CHANNELS.shieldAction)({ sender: {} }, action)).toThrow()
  expect(read().enabled).toBe(false)
  handler(IPC_CHANNELS.shieldAction)(source, action)
  handler(IPC_CHANNELS.focusStart)(source, { task: '测试', minutes: 10 })
  expect(read().active).toBe(true)
  handler(IPC_CHANNELS.focusAction)(source, 'pause')
  expect(read().active).toBe(false)
  handler(IPC_CHANNELS.focusAction)(source, 'resume')
  expect(read().active).toBe(true)
  handler(IPC_CHANNELS.focusAction)(source, 'end')
  expect(read().active).toBe(false)
})

it('rebuilds a closed main window with the same listeners and protects both renderer windows', async () => {
  electron.requestLock.mockReturnValue(true)
  const { app } = await import('electron')
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const invoke = (channel: string, arg?: unknown) => electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]({}, arg)
  const assertListeners = (win: FakeWindow): void => {
    for (const event of ['close', 'closed', 'hide', 'minimize', 'blur', 'show', 'focus', 'restore']) {
      expect(win.listenerCount(event)).toBe(1)
    }
    expect(win.webContents.setWindowOpenHandler.mock.calls[0]?.[0]()).toEqual({ action: 'deny' })
    const request = { url: 'https://example.com/', preventDefault: vi.fn() }
    win.webContents.emit('will-navigate', request)
    expect(request.preventDefault).toHaveBeenCalledOnce()
  }

  assertListeners(electron.windows[0]!)
  electron.windows[0]!.close()
  expect(electron.windows[0]!.isDestroyed()).toBe(false)
  app.emit('window-all-closed')
  expect(electron.quit).not.toHaveBeenCalled()

  invoke(IPC_CHANNELS.desktopSetCloseToTray, false)
  electron.windows[0]!.close()
  expect(electron.windows[0]!.isDestroyed()).toBe(true)
  if (process.platform !== 'darwin') {
    expect(electron.quit).toHaveBeenCalledTimes(1)
  }
  invoke(IPC_CHANNELS.desktopShowMain)
  assertListeners(electron.windows[1]!)
  electron.windows[1]!.close()
  app.emit('second-instance', {}, [], electron.path, {})
  assertListeners(electron.windows[2]!)

  invoke(IPC_CHANNELS.desktopShowMini)
  const mini = electron.windows[3]!
  expect(mini.webContents.setWindowOpenHandler.mock.calls[0]?.[0]()).toEqual({ action: 'deny' })
  const navigation = { url: 'https://example.com/', preventDefault: vi.fn() }
  mini.webContents.emit('will-navigate', navigation)
  expect(navigation.preventDefault).toHaveBeenCalledOnce()
  electron.windows[2]!.close()
  app.emit('activate', {}, true)
  assertListeners(electron.windows[4]!)

  electron.openExternal.mockRejectedValue(new Error('操作系统拒绝打开'))
  await expect(invoke(IPC_CHANNELS.desktopOpenExternal, { url: 'https://example.com/' })).resolves.toEqual({
    opened: false, url: 'https://example.com/', error: '打开浏览器失败'
  })
})

it('allows only the dev server origin or the packaged renderer document', () => {
  expect(isAppNavigation('http://localhost:5173/preferences', 'http://localhost:5173/')).toBe(true)
  expect(isAppNavigation('http://localhost:5174/', 'http://localhost:5173/')).toBe(false)
  expect(isAppNavigation('file:///C:/app/index.html#agent', 'file:///C:/app/index.html')).toBe(true)
  expect(isAppNavigation('file:///C:/Downloads/index.html', 'file:///C:/app/index.html')).toBe(false)
  expect(isAppNavigation('about:blank', undefined)).toBe(false)
})

it.runIf(process.platform === 'win32')('remembers the native widget drag position without resizing the widget', async () => {
  electron.requestLock.mockReturnValue(true)
  electron.boundsPadding = 1
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const handler = (channel: string) => electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]
  handler(IPC_CHANNELS.desktopShowMini)({})
  const mini = electron.windows[1]!
  mini.emit('ready-to-show')
  const html = decodeURIComponent(mini.loadURL.mock.calls[0]![0])
  expect(html).toContain('-webkit-app-region: drag')
  expect(html).toContain('.card button { -webkit-app-region: no-drag; }')
  mini.setBounds.mockClear()
  mini.emit('will-move')
  mini.bounds = { ...mini.bounds, x: 120, y: 135 }
  mini.emit('moved')
  expect(mini.setBounds).not.toHaveBeenCalled()
  expect(mini.setPosition).not.toHaveBeenCalled()
  handler(IPC_CHANNELS.desktopShowOrb)({})
  handler(IPC_CHANNELS.desktopShowMini)({})
  expect(mini.bounds).toEqual({ x: 120, y: 135, width: 320, height: 180 })
  expect(mini.shape).toEqual([])

  mini.emit('will-move')
  mini.bounds.y = 725
  mini.emit('moved')
  expect(mini.bounds).toEqual({ x: 120, y: 620, width: 320, height: 180 })
})

it.runIf(process.platform === 'win32')('tucks the idle orb and cancels the slide when the cursor returns', async () => {
  electron.requestLock.mockReturnValue(true)
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  vi.useFakeTimers()
  electron.registerIpc.mock.calls.find(([name]) => name === IPC_CHANNELS.desktopShowOrb)![1]({})
  const mini = electron.windows[1]!
  mini.emit('ready-to-show')
  const enter = () => {
    electron.cursor = { x: 1180, y: 320 }
    mini.emit(String(0xa0), Buffer.from([2, 0, 0, 0]))
  }
  vi.advanceTimersByTime(1000)
  expect(mini.getHitBounds()).toEqual({ x: 1164, y: 291, width: 36, height: 72 })
  enter()
  expect(mini.getHitBounds().width).toBe(340)
  electron.cursor = { x: 940, y: 410 } // over the preview
  vi.advanceTimersByTime(1500)
  expect(mini.getHitBounds().width).toBe(340)
  electron.cursor = { x: 1180, y: 410 } // empty space below the ball
  vi.advanceTimersByTime(930)
  expect(mini.getHitBounds().width).toBe(72)
  expect(mini.webContents.executeJavaScript).toHaveBeenLastCalledWith(expect.stringContaining('["orb",false,"right",false,true]'))
  enter()
  vi.advanceTimersByTime(1200)
  expect(mini.getHitBounds().width).toBe(340)
  expect(mini.webContents.executeJavaScript).toHaveBeenLastCalledWith(expect.stringContaining('["orb",true,"right",false,false]'))
  electron.cursor = { x: 300, y: 100 }
  vi.advanceTimersByTime(1200)
  expect(mini.getHitBounds().width).toBe(36)
})

it.runIf(process.platform === 'win32')('lets Windows move the orb, docks on release and distinguishes a click', async () => {
  electron.requestLock.mockReturnValue(true)
  electron.scaleFactor = 1.25
  electron.secondaryArea = { x: -1560, y: -50, width: 1560, height: 850 }
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'performance'] })
  electron.registerIpc.mock.calls.find(([name]) => name === IPC_CHANNELS.desktopShowOrb)![1]({})
  const mini = electron.windows[1]!
  mini.emit('ready-to-show')
  const caption = Buffer.from([2, 0, 0, 0])
  electron.cursor = { x: 1180, y: 320 }
  mini.emit(String(0xa0), caption)
  expect(mini.getHitBounds().width).toBe(340)
  mini.emit(String(0xa1), caption)
  expect(mini.getHitBounds().width).toBe(72)
  mini.setBounds.mockClear()
  electron.cursor = { x: -1260, y: 405 }
  mini.emit('will-move')
  mini.bounds = { ...mini.bounds, x: -1580, y: 376 }
  mini.input('mouseMove')
  vi.advanceTimersByTime(1500)
  expect(mini.getHitBounds().width).toBe(72)
  expect(mini.setBounds).not.toHaveBeenCalled()
  expect(mini.setPosition).not.toHaveBeenCalled()
  mini.emit(String(0x215))
  mini.emit(String(0x232))
  mini.emit('moved')
  vi.advanceTimersByTime(200)
  expect(mini.getHitBounds()).toEqual({ x: -1560, y: 376, width: 72, height: 72 })
  vi.advanceTimersByTime(1000)
  expect(mini.getHitBounds()).toEqual({ x: -1560, y: 376, width: 36, height: 72 })
  electron.cursor = { x: -1548, y: 410 }
  mini.emit(String(0xa1), caption)
  mini.emit(String(0x215))
  vi.advanceTimersByTime(1)
  expect(mini.getBounds().width).toBe(320)
})

// Exercise the pointer-capture fallback even when the test host uses native caption dragging.
async function loadPointerDragApp() {
  if (process.platform !== 'win32') return import('@main/index')
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }))
  try {
    return await import('@main/index')
  } finally {
    vi.unstubAllGlobals()
  }
}

it('coalesces native mouse input without a drag timer, preserves the press offset and cancels pending moves', async () => {
  electron.requestLock.mockReturnValue(true)
  electron.boundsPadding = 1
  await loadPointerDragApp()
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const handler = (channel: string) => electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]
  vi.useFakeTimers()
  handler(IPC_CHANNELS.desktopShowOrb)({})
  const mini = electron.windows[1]!
  mini.emit('ready-to-show')
  const drag = (phase: string) => handler(IPC_CHANNELS.desktopMiniDrag)({ sender: mini.webContents }, phase)
  const start = mini.getHitBounds()
  electron.cursor = { x: start.x + 20, y: start.y + 20 }
  mini.input('mouseDown')
  electron.cursor = { x: start.x + 23, y: start.y + 22 }
  drag('start')
  mini.setBounds.mockClear()
  vi.advanceTimersByTime(1)
  expect(mini.setPosition).not.toHaveBeenCalled()
  electron.cursor = { x: Number.NaN, y: 100 }
  mini.input('mouseMove')
  vi.advanceTimersByTime(1)
  expect(mini.setPosition).not.toHaveBeenCalled()
  electron.cursor = { x: 720, y: 380 }
  vi.advanceTimersByTime(64)
  expect(mini.setPosition).not.toHaveBeenCalled()
  mini.input('mouseMove')
  electron.cursor = { x: 300.6, y: 220.3 }
  mini.input('mouseMove')
  vi.advanceTimersByTime(1)
  expect(mini.setPosition).toHaveBeenCalledOnce()
  expect(mini.getHitBounds()).toEqual({ ...start, x: 281, y: 200 })
  electron.cursor = { x: 302, y: 221 }
  mini.input('mouseMove')
  vi.advanceTimersByTime(1)
  expect(mini.getHitBounds()).toEqual({ ...start, x: 282, y: 201 })
  expect(mini.setBounds).not.toHaveBeenCalled()
  electron.cursor = { x: 600, y: 500 }
  mini.input('mouseMove')
  mini.hide()
  mini.setPosition.mockClear()
  drag('end')
  vi.advanceTimersByTime(1024)
  expect(mini.setPosition).not.toHaveBeenCalled()
  expect(mini.setBounds).not.toHaveBeenCalled()
})

it('docks the orb on a second display at its release height, tucks it while idle, and opens the widget on a click', async () => {
  electron.requestLock.mockReturnValue(true)
  electron.secondaryArea = { x: -1560, y: -50, width: 1560, height: 850 }
  await loadPointerDragApp()
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const handler = (channel: string) => electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] })
  handler(IPC_CHANNELS.desktopShowOrb)({})
  const mini = electron.windows[1]!
  mini.emit('ready-to-show')
  const drag = (phase: string) => handler(IPC_CHANNELS.desktopMiniDrag)({ sender: mini.webContents }, phase)
  const hover = (hovered: boolean) => handler(IPC_CHANNELS.desktopSetMiniOrbHover)({ sender: mini.webContents }, hovered)

  mini.setBounds.mockClear()
  vi.advanceTimersByTime(800)
  expect(mini.getHitBounds().width).toBe(72)
  vi.advanceTimersByTime(180)
  expect(mini.getHitBounds()).toEqual({ x: 1164, y: 291, width: 36, height: 72 })
  electron.cursor = { x: 1180, y: 320 }
  hover(true)
  expect(mini.getHitBounds()).toEqual({ x: 860, y: 291, width: 340, height: 208 })
  hover(false)
  vi.advanceTimersByTime(100)
  expect(mini.getHitBounds().width).toBe(340)
  electron.cursor = { x: 850, y: 320 }
  hover(false)
  vi.advanceTimersByTime(45)
  electron.cursor = { x: 1180, y: 320 }
  hover(true)
  vi.advanceTimersByTime(100)
  expect(mini.getHitBounds().width).toBe(340)
  mini.input('mouseDown')
  drag('start')
  expect(mini.getHitBounds().width).toBe(72)
  if (process.platform !== 'darwin') expect(mini.setBounds).not.toHaveBeenCalled()
  electron.cursor = { x: -1260, y: 405 }
  mini.input('mouseUp')
  electron.cursor = { x: 400, y: 300 }
  drag('end')
  vi.advanceTimersByTime(192)
  expect(mini.getHitBounds()).toEqual({ x: -1560, y: 376, width: 72, height: 72 })
  vi.advanceTimersByTime(5000)
  expect(mini.getHitBounds()).toEqual({ x: -1560, y: 376, width: 36, height: 72 })

  electron.cursor = { x: -1548, y: 410 }
  drag('start')
  drag('end')
  expect(mini.getBounds().width).toBe(320)
  vi.advanceTimersByTime(1500)
  expect(mini.getBounds().width).toBe(320)
})

it('keeps the requested size at fractional DPI and unfolds above a bottom-edge orb without moving it', async () => {
  electron.requestLock.mockReturnValue(true)
  electron.scaleFactor = 1.25
  electron.boundsPadding = 1
  await loadPointerDragApp()
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const handler = (channel: string) => electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]
  vi.useFakeTimers()
  handler(IPC_CHANNELS.desktopShowOrb)({})
  const mini = electron.windows[1]!
  mini.emit('ready-to-show')
  const drag = (phase: string) => handler(IPC_CHANNELS.desktopMiniDrag)({ sender: mini.webContents }, phase)
  const hover = (hovered: boolean) => handler(IPC_CHANNELS.desktopSetMiniOrbHover)({ sender: mini.webContents }, hovered)
  hover(true)
  expect(mini.getHitBounds().width).toBe(72)
  electron.cursor = { x: 1170, y: 330 }
  mini.input('mouseDown')
  const frame = mini.bounds
  electron.cursor = { x: 970, y: 630 }
  drag('start')
  vi.advanceTimersByTime(1)
  expect(mini.getHitBounds()).toEqual({ x: 928, y: 591, width: 72, height: 72 })
  for (let i = 1; i <= 20; i++) {
    electron.cursor = { x: 970 + i * 10, y: 630 + i * 7 }
    mini.input('mouseMove')
    vi.advanceTimersByTime(1)
    expect(mini.bounds).toMatchObject({ width: frame.width, height: frame.height })
  }
  expect(mini.setPosition).not.toHaveBeenCalled()
  mini.input('mouseUp')
  drag('end')
  expect(mini.getHitBounds()).toEqual({ x: 860, y: 592, width: 340, height: 208 })
  electron.cursor = { x: 500, y: 370 }
  hover(false)
  vi.advanceTimersByTime(100)
  expect(mini.getHitBounds()).toEqual({ x: 1128, y: 728, width: 72, height: 72 })
})

it('persists closeToTray=false and quits when closing main window even with hidden mini window and tray', async () => {
  electron.requestLock.mockReturnValue(true)
  await import('@main/index')
  await vi.waitFor(() => expect(electron.windows).toHaveLength(1))
  const invoke = (channel: string, arg?: unknown) =>
    electron.registerIpc.mock.calls.find(([name]) => name === channel)![1]({}, arg)

  invoke(IPC_CHANNELS.desktopShowMini)
  expect(electron.windows).toHaveLength(2)
  const mini = electron.windows[1]!
  invoke(IPC_CHANNELS.desktopShowMain)
  expect(mini.isVisible()).toBe(false)

  invoke(IPC_CHANNELS.desktopSetCloseToTray, false)
  const prefs = JSON.parse(readFileSync(join(electron.path, 'ui-prefs.json'), 'utf-8')) as {
    closeToTray?: unknown
  }
  expect(prefs.closeToTray).toBe(false)

  electron.windows[0]!.close()
  expect(electron.windows[0]!.isDestroyed()).toBe(true)
  if (process.platform !== 'darwin') {
    expect(electron.quit).toHaveBeenCalledTimes(1)
  }
})
