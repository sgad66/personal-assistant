import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, safeStorage, screen, shell, Tray, type Point, type Rectangle } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { copyMissing, importProfile, sharedHome } from './shared-storage'
import { ProfileLocation } from './storage/profile-location'
import { protectWindowNavigation } from './window-navigation'
import { createAppContext } from './app-context'
import { registerStorage } from './ipc/storage'
import { registerIpcHandlers } from './ipc/handlers'
import { registerFocusTimer } from './focus-timer'
import { createSyncRuntime } from './sync/runtime'
import { registerSocial } from './social/runtime'
import { GatherService } from './gather/service'
import { skinSchema, type OrbSkin } from '@shared/forum'
import { assistantCalendar } from './social/dispatcher'
import { DesktopMonitorService } from './monitor/monitor-service'
import { LocalWebsiteBrowser } from './connectors/website-browser'
import { WebsiteVault, websiteDirectory } from './connectors/website-vault'
import type { ConciergeNotice } from './concierge/service'
import { MonitorScheduler } from './monitor/monitor-scheduler'
import { AutoLaunchService } from './services/auto-launch-service'
import { Notifier } from './reminder/notifier'
import { registerShield } from './reminder/shield-runtime'
import {
  IPC_CHANNELS,
  type AutoLaunchPatch,
  type ClipboardSnapshotDto,
  type ConnectorsView,
  type GoalChangeNotice,
  type SubmitEnvelope
} from '@shared/ipc-contracts'
import { summarizeUfoReply } from '@shared/capture/ufo-scene'
import { computeImageResizeTarget } from '@shared/ai/local-ai'
import { UI_TEXT } from '@shared/message-catalog'
import { buildSplashHtml, splashBackgroundColor } from '@shared/ui/splash-html'
import { normalizeFontPreset, type FontPreset } from '@shared/ui/font-presets'
import { buildMiniHtml, MINI_ORB_SIZE, MINI_ORB_SLIDE_MS } from './mini/mini-window'
import { destroyUfoOverlays, showDesktopUfoOverlay, showUfoCompletePopup } from './ufo-overlay'
import { PlainFileVault, type ICredentialVault } from './ai/credential-vault'
import { SafeStorageVault } from './ai/safe-storage-vault'
import { setHttpFetchImpl } from './providers/http-client'

let mainWindow: BrowserWindow | null = null
let websiteBrowser: LocalWebsiteBrowser | undefined
let wakeOnStartup = false
let splashWindow: BrowserWindow | null = null
let miniWindow: BrowserWindow | null = null
type MiniMode = 'widget' | 'orb'
const MINI_WIDGET_WIDTH = 320
const MINI_WIDGET_HEIGHT = 180
const MINI_ORB_HOVER_WIDTH = 340
const MINI_ORB_HOVER_HEIGHT = 208
const MINI_FRAME_MS = 16
const MINI_DRAG_THRESHOLD = 4
const MINI_ORB_IDLE_MS = 800
const MINI_ORB_LEAVE_MS = 90
const MINI_NATIVE_DRAG = process.platform === 'win32'
const MINI_ORB_SHAPE = process.platform === 'win32' || process.platform === 'linux'
let miniMode: MiniMode = 'widget'
let miniReady = false
let miniWantsVisible = false
let miniOrbHovered = false
let miniOrbTucked = false
let miniOrbBounds: Rectangle | null = null
let miniWidgetPos: Rectangle | null = null
let miniOrbSide: 'left' | 'right' = 'right'
let miniOrbUp = false
// The orb's logical bounds always describe the ball, even with the panel open.
let miniOrbOffset: Point = { x: 0, y: 0 }
let miniFixedSize: Pick<Rectangle, 'width' | 'height'> | null = null
let miniMouseDown: Point | null = null
let miniMouseUp: Point | null = null
let miniDragState: {
  cursorStart: Point
  offsetX: number
  offsetY: number
  bounds: Rectangle
  moved: boolean
} | null = null
const miniTimers: {
  motion?: NodeJS.Timeout
  move?: NodeJS.Immediate
  leave?: NodeJS.Timeout
  hoverCheck?: NodeJS.Timeout
  idle?: NodeJS.Timeout
  clip?: NodeJS.Timeout
} = {}
let currentUiStyle: 'pixel16' | 'classic' | 'nebula' = 'pixel16'
let currentFontPreset: FontPreset = 'theme'
let orbSkin: OrbSkin = 'follow'
let currentTheme: 'light' | 'dark' = 'light'
let tray: Tray | null = null
let isQuitting = false
let closeToTray = true
let splashStartedAt = 0
let startupPercent = 8
let startupStage = '正在准备运行环境'
let startupDetail = '正在检查本机运行环境…'
let startupStepIndex = 0
let startupHydrated = false
let ufoCaptureBusy = false
let focusMode = false
let focusTimer: ReturnType<typeof registerFocusTimer> | undefined
const DESKTOP_SCAN_SHORTCUT = 'Ctrl+Shift+S'
const CAPTURE_SHORTCUTS = ['CommandOrControl+Shift+V', 'Alt+V']
let desktopScanShortcutRegistered = false

const progressFile = process.env.PA_PROGRESS_FILE?.trim() || ''
const externalSplash = process.env.PA_LAUNCHER_SPLASH === '1'
const isSilentStart = process.argv.includes('--silent') || process.env.PA_START_SILENT === '1'

const TRAY_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAABjSURBVFhH7c6xCQAhFINh57lR3MqJrnMBy9viFtFeQUIUbf4HaR4kfCHHp95M6B+nAwDAFFDevy7dl4bNPgB0gDDmdAAA0AHOAdgKEMacDgAAOsA5AFsBwpjTmQJOBACA64AGPZAyNWzs46oAAAAASUVORK5CYII='
let context: ReturnType<typeof createAppContext> | null = null
let autoLaunchService: AutoLaunchService | null = null
let closeSocial: (() => void) | undefined

function buildAppSplashHtml(): string {
  return buildSplashHtml({
    uiStyle: currentUiStyle,
    theme: currentTheme,
    percent: 0,
    stage: startupStage,
    detail: startupDetail,
    stepIndex: startupStepIndex,
    showSteps: true
  })
}

const customUserData = process.env.PA_USER_DATA?.trim()
const projectRoot = app.isPackaged ? dirname(process.execPath) : app.getAppPath()
const defaultHome = sharedHome(process.env.LOCALAPPDATA || app.getPath('appData'))
const sharedDir = process.env.PA_SHARED_DIR?.trim() || defaultHome
if (process.versions.electron) process.env.PA_SHARED_DIR = sharedDir
const profile = new ProfileLocation(sharedDir, projectRoot, customUserData)
const oldData = app.getPath('userData')
// The single-instance key must not change during migration. Select the final session
// directory after taking the lock, before Chromium, safeStorage or the data stores start.
const lockRoot = customUserData || sharedDir
mkdirSync(lockRoot, { recursive: true })
app.setPath('userData', lockRoot)
let dataDir = profile.current.directory
app.setName(UI_TEXT.appName)
// Keep the HTTP product token ASCII for Electron sessions, including website monitors.
app.userAgentFallback = app.userAgentFallback.replace(UI_TEXT.appName, 'personal-assistant')

function loadInitialUiPrefs(): void {
  const candidates = [
    join(dataDir, 'ui-prefs.json'),
    join(projectRoot, '.launcher', 'ui-theme.json')
  ]
  for (const file of candidates) {
    try {
      if (!existsSync(file)) continue
      const parsed = JSON.parse(readFileSync(file, 'utf-8').replace(/^\uFEFF/, '')) as {
        uiStyle?: unknown
        fontPreset?: unknown
        theme?: unknown
        orbSkin?: unknown
        closeToTray?: unknown
      }
      currentUiStyle = parsed.uiStyle === 'classic' ? 'classic' : parsed.uiStyle === 'nebula' ? 'nebula' : 'pixel16'
      currentFontPreset = normalizeFontPreset(parsed.fontPreset)
      currentTheme = parsed.theme === 'dark' ? 'dark' : 'light'
      orbSkin = skinSchema.catch('follow').parse(parsed.orbSkin)
      if (typeof parsed.closeToTray === 'boolean') closeToTray = parsed.closeToTray
      return
    } catch {
      // 忽略损坏的偏好文件
    }
  }
}

function writeJsonAtomic(filePath: string, payload: unknown): boolean {
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    const tmp = `${filePath}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(payload), 'utf-8')
    try {
      renameSync(tmp, filePath)
    } catch {
      copyFileSync(tmp, filePath)
    }
    return true
  } catch {
    return false
  }
}

function persistUiPrefs(): boolean {
  const payload = { uiStyle: currentUiStyle, theme: currentTheme, updatedAt: Date.now() }
  const saved = writeJsonAtomic(join(dataDir, 'ui-prefs.json'), { ...payload, orbSkin, closeToTray, fontPreset: currentFontPreset })
  if (!app.isPackaged && !customUserData && sharedDir === defaultHome) {
    writeJsonAtomic(join(projectRoot, '.launcher', 'ui-theme.json'), payload)
  }
  return saved
}

function hydrateStartupProgress(): void {
  if (startupHydrated) return
  startupHydrated = true
  if (!progressFile) return
  try {
    const parsed = JSON.parse(readFileSync(progressFile, 'utf-8')) as {
      percent?: number
      stage?: string
      detail?: string
      stepIndex?: number
      status?: string
    }
    if (!parsed || parsed.status !== 'running') return
    if (typeof parsed.percent === 'number') {
      startupPercent = Math.max(startupPercent, Math.max(0, Math.min(100, Math.round(parsed.percent))))
    }
    if (typeof parsed.stage === 'string' && parsed.stage) startupStage = parsed.stage
    if (typeof parsed.detail === 'string' && parsed.detail) startupDetail = parsed.detail
    if (typeof parsed.stepIndex === 'number') {
      startupStepIndex = Math.max(0, Math.min(3, Math.floor(parsed.stepIndex)))
    }
  } catch {
    // 进度文件可能正被启动器重写，读不到就按默认值继续。
  }
}

function reportStartupProgress(
  percent: number,
  stage: string,
  detail: string,
  status: 'running' | 'done' = 'running',
  stepIndex = 3
): void {
  hydrateStartupProgress()
  const nextPercent = Math.max(0, Math.min(100, Math.round(percent)))
  if (status === 'done' || nextPercent >= startupPercent) {
    startupPercent = status === 'done' ? 100 : nextPercent
    startupStage = stage
    startupDetail = detail
    startupStepIndex = Math.max(0, Math.min(3, Math.floor(stepIndex)))
  }
  const payload = {
    percent: startupPercent,
    stage,
    detail,
    stepIndex: startupStepIndex,
    status,
    mainPid: process.pid,
    updatedAt: Date.now()
  }
  if (progressFile) {
    writeJsonAtomic(progressFile, payload)
  }
  if (splashWindow && !splashWindow.isDestroyed() && splashWindow.isVisible()) {
    void splashWindow.webContents
      .executeJavaScript(`window.__setSplashProgress && window.__setSplashProgress(${JSON.stringify(payload)})`)
      .catch(() => undefined)
  }
}

function extractWakeAckPath(argv: readonly string[]): string | undefined {
  for (const arg of argv) {
    if (arg.startsWith('--wake-ack=')) {
      const target = arg.slice('--wake-ack='.length).trim()
      if (target.length > 0) return target
    }
  }
  return undefined
}

function extractProgressPath(argv: readonly string[]): string | undefined {
  for (const arg of argv) {
    if (arg.startsWith('--progress-file=')) {
      const target = arg.slice('--progress-file='.length).trim()
      if (target.length > 0) return target
    }
  }
  return undefined
}

function writeWakeAck(argv: readonly string[]): void {
  const ackPath = extractWakeAckPath(argv)
  if (ackPath) {
    writeJsonAtomic(ackPath, { ok: true, mainPid: process.pid, wokenAt: Date.now() })
  }
  const remoteProgress = extractProgressPath(argv)
  if (remoteProgress) {
    writeJsonAtomic(remoteProgress, {
      percent: 100,
      stage: '已唤起窗口',
      detail: `正在切换到${UI_TEXT.appName}…`,
      stepIndex: 3,
      status: 'done',
      mainPid: process.pid,
      updatedAt: Date.now()
    })
  }
}

let gotLock = app.requestSingleInstanceLock()
if (gotLock) {
  try {
    const standard = sharedDir === defaultHome && !customUserData
    profile.start(standard ? join(app.getPath('desktop'), '个人助理共享', 'data') : undefined)
    dataDir = profile.current.directory
    mkdirSync(dataDir, { recursive: true })
    app.setPath('userData', dataDir)
    app.setPath('sessionData', dataDir)
    if (standard) {
      const legacy = join(projectRoot, '.app-data')
      importProfile(dataDir, [legacy, oldData, join(app.getPath('appData'), 'personal-assistant')])
      for (const base of [legacy, projectRoot]) {
        const models = join(base, 'models')
        if (existsSync(models) && !existsSync(join(sharedDir, 'models'))) copyMissing(models, join(sharedDir, 'models'))
      }
    }
  } catch (error) {
    gotLock = false
    dialog.showErrorBox('时屿无法打开资料', error instanceof Error ? error.message : '请检查资料目录和磁盘权限。')
  }
}
if (!gotLock) {
  app.quit()
} else {
  loadInitialUiPrefs()
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes('--silent')) {
      showMainWindow()
    }
    writeWakeAck(argv)
  })
}

function createSplashWindow(): void {
  splashStartedAt = Date.now()
  const splash = new BrowserWindow({
    width: 460,
    height: 320,
    frame: false,
    resizable: false,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    center: true,
    skipTaskbar: false,
    alwaysOnTop: false,
    title: 'PA_SPLASH_LOADER',
    backgroundColor: splashBackgroundColor(currentUiStyle, currentTheme),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  splashWindow = splash
  splash.once('ready-to-show', () => {
    if (splash.isDestroyed()) return
    splashStartedAt = Date.now()
    splash.show()
    const latest = { percent: startupPercent, stage: startupStage, detail: startupDetail, stepIndex: startupStepIndex }
    void splash.webContents.executeJavaScript(`window.__setSplashProgress(${JSON.stringify(latest)})`).catch(() => undefined)
  })
  splash.on('closed', () => {
    if (splashWindow === splash) splashWindow = null
  })
  void splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildAppSplashHtml()))
}

function revealWindow(window: BrowserWindow): void {
  reportStartupProgress(100, '启动完成', `正在进入${UI_TEXT.appName}…`, 'done')
  writeWakeAck(process.argv)
  const override = Number.parseInt(process.env.PA_SPLASH_MS ?? '', 10)
  const minimum = externalSplash ? 0 : Number.isFinite(override) && override > 0 ? override : 0
  const visible = splashWindow && !splashWindow.isDestroyed() && splashWindow.isVisible()
  const wait = Math.max(visible ? 120 : 0, Math.max(minimum, visible ? 420 : 0) - (Date.now() - splashStartedAt))
  setTimeout(() => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close()
      splashWindow = null
    }
    if (!window.isDestroyed()) {
      window.show()
      window.focus()
    }
  }, wait)
}

function createWindow(options?: { readonly silent?: boolean }): BrowserWindow {
  const silent = options?.silent === true
  const { workAreaSize } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const window = new BrowserWindow({
    width: Math.min(1180, workAreaSize.width),
    height: Math.min(820, workAreaSize.height),
    minWidth: Math.min(400, workAreaSize.width),
    minHeight: Math.min(420, workAreaSize.height),
    show: false,
    title: process.env.PA_WINDOW_TITLE?.trim() || UI_TEXT.appName,
    backgroundColor: splashBackgroundColor(currentUiStyle, currentTheme),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  if (!silent) {
    let revealed = false
    const reveal = (): void => {
      if (revealed) return
      revealed = true
      revealWindow(window)
    }
    window.once('ready-to-show', reveal)
    setTimeout(reveal, 8_000)
  }

  const devUrl = process.env.ELECTRON_RENDERER_URL
  const rendererPath = join(__dirname, '../renderer/index.html')
  protectWindowNavigation(window.webContents, devUrl || pathToFileURL(rendererPath).href)
  attachMainWindowListeners(window, silent)
  if (devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(rendererPath)
  }

  return window
}

function setMiniBounds(win: BrowserWindow | null, bounds: Rectangle): boolean {
  if (!win || win.isDestroyed()) return false
  const values = [bounds.x, bounds.y, bounds.width, bounds.height]
  if (!values.every(Number.isFinite)) return false
  const [x, y, width, height] = values.map(Math.round)
  if (![x, y, width, height].every(value => value >= -0x80000000 && value <= 0x7fffffff)) return false
  if (width <= 0 || height <= 0) return false
  win.setBounds({ x, y, width, height })
  // At fractional DPI, Electron's setPosition reads back a rounded-up size
  // and reapplies it on each move. Keep the original DIP size across displays.
  miniFixedSize = screen.getAllDisplays().some(display => !Number.isInteger(display.scaleFactor))
    ? { width, height }
    : null
  return true
}

function clampToWorkArea(bounds: Rectangle, area: Rectangle): Rectangle {
  const { width, height } = bounds
  return {
    ...bounds,
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))
  }
}

function dockMiniOrb(bounds: Rectangle, area: Rectangle): Rectangle {
  miniOrbSide = bounds.x + bounds.width / 2 < area.x + area.width / 2 ? 'left' : 'right'
  return {
    ...clampToWorkArea(bounds, area),
    x: miniOrbSide === 'left' ? area.x : area.x + Math.max(0, area.width - bounds.width)
  }
}

function clearMiniOrbTimers(): void {
  clearInterval(miniTimers.hoverCheck)
  miniTimers.hoverCheck = undefined
  clearTimeout(miniTimers.leave)
  clearTimeout(miniTimers.idle)
  clearTimeout(miniTimers.clip)
  miniTimers.leave = miniTimers.idle = miniTimers.clip = undefined
}

function stopMiniMotion(): void {
  if (miniTimers.move) clearImmediate(miniTimers.move)
  miniTimers.move = undefined
  clearInterval(miniTimers.motion)
  miniTimers.motion = undefined
  miniDragState = null
}

function resetMiniInteraction(): void {
  stopMiniMotion()
  clearMiniOrbTimers()
  miniMouseDown = miniMouseUp = null
  miniOrbHovered = miniOrbTucked = miniOrbUp = false
}

function syncMiniMode(target: BrowserWindow | null = miniWindow): void {
  if (!target || target.isDestroyed()) return
  const args = [miniMode, miniOrbHovered, miniOrbSide, miniOrbUp, miniOrbTucked]
  void target.webContents
    .executeJavaScript(`window.__setMiniMode && window.__setMiniMode(...${JSON.stringify(args)})`)
    .catch(() => undefined)
}

function containsCursor(bounds: Rectangle, { x, y } = screen.getCursorScreenPoint()): boolean {
  return x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height
}

function canUpdateMiniOrb(win: BrowserWindow): boolean {
  return win === miniWindow && !win.isDestroyed() && win.isVisible() && miniMode === 'orb' && !miniTimers.motion && !miniDragState
}

// Keep the transparent surface at its expanded size on Windows/Linux. Changing
// its shape clips both paint and input without resizing the compositor surface.
function placeMiniOrb(win: BrowserWindow, base: Rectangle): void {
  const area = screen.getDisplayMatching(base).workArea
  const down = area.y + area.height - base.y
  const up = base.y + base.height - area.y
  miniOrbUp = down < MINI_ORB_HOVER_HEIGHT && up > down
  const width = Math.max(base.width, Math.min(MINI_ORB_HOVER_WIDTH, area.width))
  const height = Math.max(base.height, Math.min(MINI_ORB_HOVER_HEIGHT, miniOrbUp ? up : down))
  miniOrbOffset = {
    x: miniOrbSide === 'left' ? 0 : width - base.width,
    y: miniOrbUp ? height - base.height : 0
  }
  setMiniBounds(win, { x: base.x - miniOrbOffset.x, y: base.y - miniOrbOffset.y, width, height })
}

function updateMiniOrbRegion(win: BrowserWindow, base: Rectangle): void {
  if (miniOrbHovered) {
    if (MINI_ORB_SHAPE) win.setShape([])
    else placeMiniOrb(win, base)
    return
  }
  // Only the visible half should intercept clicks. Keep the full logical bounds for drags.
  const width = miniOrbTucked ? base.width / 2 : base.width
  const inset = miniOrbSide === 'left' ? 0 : base.width - width
  if (MINI_ORB_SHAPE) {
    win.setShape([{ x: miniOrbOffset.x + inset, y: miniOrbOffset.y, width, height: base.height }])
  } else {
    miniOrbOffset = { x: 0, y: 0 }
    setMiniBounds(win, { ...base, x: base.x + inset, width })
  }
}

function setMiniOrbHover(win: BrowserWindow, hovered: boolean): void {
  const base = miniOrbBounds
  if (!base || !canUpdateMiniOrb(win)) return
  if (!hovered && (miniOrbTucked || miniTimers.idle)) return
  if (hovered && miniOrbHovered) {
    clearTimeout(miniTimers.leave)
    miniTimers.leave = undefined
    return
  }
  clearMiniOrbTimers()
  if (hovered) {
    miniOrbTucked = false
    miniOrbHovered = true
    updateMiniOrbRegion(win, base)
    syncMiniMode(win)
    // Caption regions don't dispatch DOM mouseleave. Watch only the open panel.
    if (MINI_NATIVE_DRAG) {
      miniTimers.hoverCheck = setInterval(() => {
        if (!canUpdateMiniOrb(win)) return
        const cursor = screen.getCursorScreenPoint()
        if (containsCursor(base, cursor)) return
        // The empty strip above or below the ball isn't part of the preview.
        const overPanel = miniOrbSide === 'left' ? cursor.x >= base.x + base.width : cursor.x < base.x
        if (!overPanel || !containsCursor(win.getBounds(), cursor)) setMiniOrbHover(win, false)
      }, MINI_ORB_LEAVE_MS)
    }
    return
  }
  if (miniOrbHovered) {
    miniOrbHovered = false
    updateMiniOrbRegion(win, base)
    syncMiniMode(win)
  }
  miniTimers.idle = setTimeout(() => {
    miniTimers.idle = undefined
    if (!canUpdateMiniOrb(win)) return
    if (containsCursor(base)) return setMiniOrbHover(win, true)
    miniOrbTucked = true
    syncMiniMode(win)
    // Wait for the slide before shrinking the hit region. Re-entry cancels both timers.
    miniTimers.clip = setTimeout(() => {
      miniTimers.clip = undefined
      if (!canUpdateMiniOrb(win) || !miniOrbTucked) return
      if (containsCursor(base)) return setMiniOrbHover(win, true)
      updateMiniOrbRegion(win, base)
    }, MINI_ORB_SLIDE_MS)
  }, MINI_ORB_IDLE_MS)
}

function requestMiniOrbHover(win: BrowserWindow, hovered: boolean): void {
  if (!miniOrbBounds || !canUpdateMiniOrb(win)) return
  if (MINI_NATIVE_DRAG && !hovered) return
  if (hovered) {
    // The old widget's last local pointer position can fire an enter on mode change.
    if (miniOrbHovered || containsCursor(miniOrbBounds)) setMiniOrbHover(win, true)
    return
  }
  // Ignore transient leave events while the hit region changes under the pointer.
  clearTimeout(miniTimers.leave)
  miniTimers.leave = setTimeout(() => {
    miniTimers.leave = undefined
    if (miniOrbBounds && !containsCursor(miniOrbBounds)) setMiniOrbHover(win, false)
  }, MINI_ORB_LEAVE_MS)
}

function settleMiniOrbHover(win: BrowserWindow): void {
  if (miniOrbBounds && canUpdateMiniOrb(win)) setMiniOrbHover(win, containsCursor(miniOrbBounds))
}

function applyMiniMode(mode: MiniMode): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return
  resetMiniInteraction()
  miniMode = mode
  const area = screen.getDisplayMatching(win.getBounds()).workArea
  if (mode === 'widget') {
    if (MINI_ORB_SHAPE) win.setShape([])
    const width = Math.min(MINI_WIDGET_WIDTH, Math.max(240, area.width - 16))
    const height = Math.min(MINI_WIDGET_HEIGHT, Math.max(160, area.height - 16))
    const bounds = {
      x: area.x + area.width - width - 16,
      y: area.y + area.height - height - 16,
      ...miniWidgetPos,
      width, height
    }
    const clamped = clampToWorkArea(bounds, screen.getDisplayMatching(bounds).workArea)
    miniWidgetPos = clamped
    setMiniBounds(win, clamped)
  } else {
    const bounds = miniOrbBounds ?? {
      width: MINI_ORB_SIZE, height: MINI_ORB_SIZE,
      x: area.x + area.width - MINI_ORB_SIZE,
      y: area.y + Math.round((area.height - MINI_ORB_SIZE) * 0.4)
    }
    miniOrbBounds = dockMiniOrb(bounds, screen.getDisplayMatching(bounds).workArea)
    if (MINI_ORB_SHAPE) placeMiniOrb(win, miniOrbBounds)
    updateMiniOrbRegion(win, miniOrbBounds)
  }
  syncMiniMode(win)
  settleMiniOrbHover(win)
}

function startMiniDrag(win: BrowserWindow): void {
  const cursorStart = miniMouseDown ?? screen.getCursorScreenPoint()
  const bounds = miniMode === 'orb' ? miniOrbBounds : miniWidgetPos
  if (!bounds || ![cursorStart.x, cursorStart.y].every(Number.isFinite)) return
  stopMiniMotion()
  clearMiniOrbTimers()
  if (miniMode === 'orb' && (miniOrbHovered || miniOrbTucked)) {
    miniOrbHovered = miniOrbTucked = false
    updateMiniOrbRegion(win, bounds)
    syncMiniMode(win)
  }
  miniDragState = {
    cursorStart,
    offsetX: cursorStart.x - bounds.x,
    offsetY: cursorStart.y - bounds.y,
    bounds,
    moved: false
  }
  // The pointer can already have moved by the time the renderer confirms capture.
  if (miniMouseDown && !miniMouseUp) queueMiniMove(win)
}

function queueMiniMove(win: BrowserWindow): void {
  if (!miniDragState || miniTimers.move || miniMouseUp) return
  // Coalesce a burst of native input into one move using the latest cursor.
  miniTimers.move = setImmediate(() => {
    miniTimers.move = undefined
    if (!miniMouseUp) moveMiniWindowToCursor(win)
  })
}

function moveMiniWindow(win: BrowserWindow, next: Rectangle): void {
  const x = miniMode === 'orb' ? next.x - miniOrbOffset.x : next.x
  const y = miniMode === 'orb' ? next.y - miniOrbOffset.y : next.y
  if (miniFixedSize) win.setBounds({ x, y, ...miniFixedSize })
  else win.setPosition(x, y)
  if (miniMode === 'orb') miniOrbBounds = next
  else miniWidgetPos = next
}

function moveMiniWindowToCursor(win: BrowserWindow, cursor?: Point): void {
  const state = miniDragState
  if (!state || win !== miniWindow || win.isDestroyed() || !win.isVisible()) {
    stopMiniMotion()
    return
  }
  const { x, y } = cursor ?? screen.getCursorScreenPoint()
  if (![x, y].every(Number.isFinite)) return
  if (!state.moved && Math.hypot(x - state.cursorStart.x, y - state.cursorStart.y) <= MINI_DRAG_THRESHOLD) return
  state.moved = true
  const next = { ...state.bounds, x: Math.round(x - state.offsetX), y: Math.round(y - state.offsetY) }
  if (next.x === state.bounds.x && next.y === state.bounds.y) return
  moveMiniWindow(win, next)
  state.bounds = next
}

function finishMiniDrag(win: BrowserWindow, cancelled: boolean): void {
  if (!miniDragState) return
  const cursor = miniMouseUp ?? screen.getCursorScreenPoint()
  miniMouseDown = miniMouseUp = null
  if (!cancelled) moveMiniWindowToCursor(win, cursor)
  const state = miniDragState
  stopMiniMotion()
  if (!state?.moved) {
    if (!cancelled && state && miniMode === 'orb') showMiniWindow()
    else settleMiniOrbHover(win)
    return
  }
  const { bounds } = state
  const area = !cancelled && [cursor.x, cursor.y].every(Number.isFinite)
    ? screen.getDisplayNearestPoint(cursor).workArea
    : screen.getDisplayMatching(bounds).workArea
  const safe = clampToWorkArea(bounds, area)
  if (miniMode === 'widget') {
    if (safe.x !== bounds.x || safe.y !== bounds.y) moveMiniWindow(win, safe)
  } else {
    animateMiniOrbDock(win, safe, dockMiniOrb(safe, area))
  }
}

function animateMiniOrbDock(win: BrowserWindow, start: Rectangle, end: Rectangle): void {
  if (start.x !== miniOrbBounds?.x || start.y !== miniOrbBounds.y) moveMiniWindow(win, start)
  const finish = (): void => {
    stopMiniMotion()
    miniOrbBounds = end
    if (MINI_ORB_SHAPE) placeMiniOrb(win, end)
    updateMiniOrbRegion(win, end)
    syncMiniMode(win)
    settleMiniOrbHover(win)
  }
  if (start.x === end.x) return finish()
  const startedAt = performance.now()
  miniTimers.motion = setInterval(() => {
    if (win !== miniWindow || win.isDestroyed() || !win.isVisible() || miniMode !== 'orb') {
      stopMiniMotion()
      return
    }
    const progress = Math.min(1, (performance.now() - startedAt) / MINI_ORB_SLIDE_MS)
    const x = Math.round(start.x + (end.x - start.x) * (1 - (1 - progress) ** 3))
    if (x !== miniOrbBounds?.x) moveMiniWindow(win, { ...start, x })
    if (progress === 1) finish()
  }, MINI_FRAME_MS)
}

function installNativeOrbDrag(win: BrowserWindow): void {
  // Windows routes draggable regions to the non-client area, bypassing DOM input.
  const WM_NCMOUSEMOVE = 0x00a0
  const WM_NCLBUTTONDOWN = 0x00a1
  const WM_CAPTURECHANGED = 0x0215
  const WM_EXITSIZEMOVE = 0x0232
  const HTCAPTION = 2
  win.hookWindowMessage(WM_NCMOUSEMOVE, () => {
    if (!miniOrbHovered && canUpdateMiniOrb(win)) requestMiniOrbHover(win, true)
  })
  win.hookWindowMessage(WM_NCLBUTTONDOWN, hit => {
    if (hit.readInt32LE() !== HTCAPTION || miniMode !== 'orb' || win !== miniWindow) return
    startMiniDrag(win)
  })
  win.on('will-move', () => {
    if (miniMode === 'orb' && miniDragState) miniDragState.moved = true
  })
  function release(): void {
    const drag = miniDragState
    if (!drag || miniMode !== 'orb') return
    // A click releases capture without a move. Let the native move loop unwind
    // before reading the final position or switching back to the widget.
    setImmediate(() => {
      if (drag !== miniDragState || win !== miniWindow || win.isDestroyed()) return
      const { x, y } = win.getBounds()
      const bounds = { ...drag.bounds, x: x + miniOrbOffset.x, y: y + miniOrbOffset.y }
      const cursor = screen.getCursorScreenPoint()
      stopMiniMotion()
      if (!drag.moved && Math.hypot(cursor.x - drag.cursorStart.x, cursor.y - drag.cursorStart.y) <= MINI_DRAG_THRESHOLD) {
        showMiniWindow()
        return
      }
      miniOrbBounds = bounds
      const area = screen.getDisplayNearestPoint(cursor).workArea
      const safe = clampToWorkArea(bounds, area)
      animateMiniOrbDock(win, safe, dockMiniOrb(safe, area))
    })
  }
  win.hookWindowMessage(WM_CAPTURECHANGED, release)
  win.hookWindowMessage(WM_EXITSIZEMOVE, release)
  win.on('moved', release)
}

function createMiniWindow(): BrowserWindow {
  const area = screen.getPrimaryDisplay().workArea
  const initialBounds = clampToWorkArea({
    x: area.x + area.width - MINI_WIDGET_WIDTH - 16,
    y: area.y + area.height - MINI_WIDGET_HEIGHT - 16,
    width: MINI_WIDGET_WIDTH, height: MINI_WIDGET_HEIGHT
  }, area)
  const win = new BrowserWindow({
    width: MINI_WIDGET_WIDTH,
    height: MINI_WIDGET_HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  setMiniBounds(win, initialBounds)
  win.setAlwaysOnTop(true, 'floating')
  // A Windows caption drag is handled directly by the OS. Remember its final
  // location only on release, keeping the requested size across DPI rounding.
  if (MINI_NATIVE_DRAG) {
    installNativeOrbDrag(win)
    let movingWidget = false
    win.on('will-move', () => { movingWidget = miniMode === 'widget' })
    win.on('moved', () => {
      if (!movingWidget) return
      movingWidget = false
      if (win !== miniWindow || miniMode !== 'widget' || !miniWidgetPos || !win.isVisible()) return
      const { x, y } = win.getBounds()
      const bounds = { ...miniWidgetPos, x, y }
      miniWidgetPos = clampToWorkArea(bounds, screen.getDisplayMatching(bounds).workArea)
      if (x !== miniWidgetPos.x || y !== miniWidgetPos.y) setMiniBounds(win, miniWidgetPos)
    })
  }
  win.webContents.on('input-event', (_event, input) => {
    if (MINI_NATIVE_DRAG) return
    if (input.type === 'mouseDown') {
      miniMouseDown = screen.getCursorScreenPoint()
      miniMouseUp = null
    } else if (input.type === 'mouseMove' || input.type === 'touchMove') {
      queueMiniMove(win)
    } else if (input.type === 'mouseUp') {
      miniMouseUp = screen.getCursorScreenPoint()
    }
  })
  win.once('ready-to-show', () => {
    if (miniWindow !== win || win.isDestroyed()) return
    miniReady = true
    if (miniWantsVisible) win.show()
  })
  win.webContents.on('did-finish-load', () => {
    if (miniWindow !== win || win.isDestroyed()) return
    syncMiniTheme()
    syncMiniMode(win)
    reloadMiniSchedule()
  })
  win.on('show', () => settleMiniOrbHover(win))
  win.on('hide', resetMiniInteraction)
  win.webContents.on('render-process-gone', () => {
    if (miniWindow === win) hideMiniWindow()
  })
  win.on('closed', () => {
    if (miniWindow === win) {
      resetMiniInteraction()
      miniWindow = null
      miniReady = false
      miniWantsVisible = false
    }
  })
  protectWindowNavigation(win.webContents)
  void win.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(buildMiniHtml(currentUiStyle, currentFontPreset, currentTheme, MINI_NATIVE_DRAG))
  )
  return win
}

function triggerDesktopScan(): void {
  if (focusMode) return
  void context?.monitor?.scanNow({ force: true })
}

function registerDesktopShortcuts(): void {
  try {
    desktopScanShortcutRegistered = globalShortcut.register(DESKTOP_SCAN_SHORTCUT, triggerDesktopScan)
  } catch {
    desktopScanShortcutRegistered = false
  }
  for (const key of CAPTURE_SHORTCUTS) {
    try {
      globalShortcut.register(key, () => { void triggerGlobalUfoCapture() })
    } catch {
      // The shortcut may already belong to another application.
    }
  }
}

function setFocusMode(enabled: boolean): void {
  if (focusMode === enabled || isQuitting) return
  focusMode = enabled
  if (enabled) {
    // Release the desktop shortcuts while the focus workspace is open.
    for (const key of [DESKTOP_SCAN_SHORTCUT, ...CAPTURE_SHORTCUTS]) globalShortcut.unregister(key)
    context?.monitorScheduler?.stop()
    hideMiniWindow()
    destroyUfoOverlays()
  } else {
    registerDesktopShortcuts()
    context?.monitorScheduler?.start()
  }
  refreshTrayMenu()
}

function buildTrayMenu(): Menu {
  if (focusMode) {
    return Menu.buildFromTemplate([
      { label: '返回专注模式', click: () => showMainWindow() },
      { type: 'separator' },
      { label: '退出应用', click: () => app.quit() }
    ])
  }
  const captureLabel =
    currentUiStyle === 'classic'
      ? '✦ 素笺摘录剪贴板 (Ctrl+Shift+V / Alt+V)'
      : currentUiStyle === 'nebula'
        ? '◉ 黑洞吞入剪贴板 (Ctrl+Shift+V / Alt+V)'
        : '🛸 UFO 捕获剪贴板 (Ctrl+Shift+V / Alt+V)'
  return Menu.buildFromTemplate([
    { label: '打开主窗口', click: () => showMainWindow() },
    { label: captureLabel, click: () => { void triggerGlobalUfoCapture() } },
    { label: '小窗模式', click: () => showMiniWindow() },
    { label: '侧边悬浮球', click: () => showOrbWindow() },
    { type: 'separator' },
    {
      label: desktopScanShortcutRegistered
        ? `立即扫描桌面 (${DESKTOP_SCAN_SHORTCUT})`
        : `立即扫描桌面（${DESKTOP_SCAN_SHORTCUT} 不可用）`,
      click: triggerDesktopScan
    },
    {
      label: '发起一次询问',
      click: () => {
        void context?.monitor?.runCheckinNow()
      }
    },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() }
  ])
}

function refreshTrayMenu(): void {
  if (!tray) return
  tray.setContextMenu(buildTrayMenu())
}

function createTray(): void {
  if (tray) return
  const icon = app.isPackaged
    ? nativeImage.createFromPath(join(process.resourcesPath, 'tray.png')).resize({ width: 24, height: 24 })
    : nativeImage.createFromDataURL(TRAY_ICON)
  tray = new Tray(icon)
  tray.setToolTip(UI_TEXT.appName)
  tray.setContextMenu(buildTrayMenu())
  tray.on('click', () => showMainWindow())
}

function hideToTray(): void {
  createTray()
  hideMiniWindow()
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
}

function hideMiniWindow(): void {
  miniWantsVisible = false
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.hide()
}

function syncMiniTheme(): void {
  if (!miniWindow || miniWindow.isDestroyed()) return
  const style = miniMode === 'orb' && orbSkin !== 'follow' ? orbSkin : currentUiStyle
  const args = [style, currentFontPreset, currentTheme]
  void miniWindow.webContents
    .executeJavaScript(`window.__applyMiniTheme && window.__applyMiniTheme(...${JSON.stringify(args)})`)
    .catch(() => undefined)
}

function reloadMiniSchedule(): void {
  if (!miniWindow || miniWindow.isDestroyed() || !miniWantsVisible) return
  void miniWindow.webContents
    .executeJavaScript('window.__reloadMiniSchedule && window.__reloadMiniSchedule()')
    .catch(() => undefined)
}

function showMiniWindow(): void {
  showDesktopMini('widget')
}

function showOrbWindow(): void {
  showDesktopMini('orb')
}

function showDesktopMini(mode: MiniMode): void {
  if (focusMode) return
  createTray()
  miniWantsVisible = true
  if (!miniWindow || miniWindow.isDestroyed()) miniWindow = createMiniWindow()
  const win = miniWindow
  applyMiniMode(mode)
  syncMiniTheme()
  if (miniReady) {
    reloadMiniSchedule()
    if (!win.isVisible()) win.show()
    win.focus()
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
}

function showMainWindow(page?: 'agent' | 'home'): void {
  if (isQuitting) return
  if (!context) {
    wakeOnStartup = true
    return
  }
  hideMiniWindow()
  focusTimer?.closeFloat()
  const existing = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  const win = existing ?? createWindow({ silent: true })
  mainWindow = win
  if (page) {
    const navigate = (): void => win.webContents.send(IPC_CHANNELS.navigatePage, page)
    if (existing) navigate()
    else win.webContents.once('did-finish-load', navigate)
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.moveTop()
  win.focus()
}

const MAX_CLIPBOARD_IMAGE_BYTES = 10 * 1024 * 1024
const IMAGE_MIME_BY_EXT: Readonly<Record<string, 'image/png' | 'image/jpeg' | 'image/webp'>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

function readSystemClipboard(): ClipboardSnapshotDto {
  if (websiteBrowser?.visible) return { kind: 'empty' }
  try {
    const img = clipboard.readImage()
    if (!img.isEmpty()) {
      const png = img.toPNG()
      if (png.byteLength > 0 && png.byteLength <= MAX_CLIPBOARD_IMAGE_BYTES) {
        const imageBase64 = png.toString('base64')
        return {
          kind: 'image',
          imageBase64,
          imageDataUrl: `data:image/png;base64,${imageBase64}`,
          imageMimeType: 'image/png',
          fileName: 'clipboard.png'
        }
      }
    }
  } catch {
    // ignore native image read failures
  }

  try {
    const fileBuf = clipboard.readBuffer('FileNameW')
    if (fileBuf.length >= 2) {
      const decoded = fileBuf.toString('utf16le')
      const nullIdx = decoded.indexOf('\0')
      const filePath = (nullIdx >= 0 ? decoded.slice(0, nullIdx) : decoded).trim()
      if (filePath && existsSync(filePath)) {
        const mime = IMAGE_MIME_BY_EXT[extname(filePath).toLowerCase()]
        if (mime && statSync(filePath).size <= MAX_CLIPBOARD_IMAGE_BYTES) {
          const bytes = readFileSync(filePath)
          const imageBase64 = bytes.toString('base64')
          return {
            kind: 'image',
            imageBase64,
            imageDataUrl: `data:${mime};base64,${imageBase64}`,
            imageMimeType: mime,
            fileName: basename(filePath) || 'clipboard.png'
          }
        }
      }
    }
  } catch {
    // ignore FileNameW read failures
  }

  const text = clipboard.readText().trim()
  if (text.length > 0) {
    return { kind: 'text', text }
  }
  return { kind: 'empty' }
}

async function triggerGlobalUfoCapture(): Promise<void> {
  if (focusMode || websiteBrowser?.visible) return
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const payload = readSystemClipboard()
  const style = currentUiStyle
  const isClassic = style === 'classic'
  const isNebula = style === 'nebula'

  if (payload.kind === 'empty') {
    showUfoCompletePopup(
      display,
      {
        title: isClassic || isNebula ? '剪贴板为空' : '🛸 剪贴板为空',
        sentExcerpt: '请先在微信或任意窗口选中文字并 Ctrl+C 复制',
        replyExcerpt: isNebula
          ? '复制后按 Ctrl+Shift+V 或 Alt+V，黑洞会在文字旁张开并把内容吸入对话'
          : isClassic
            ? '复制后按 Ctrl+Shift+V 或 Alt+V，素笺摘录会提取内容并送入对话'
            : '复制后按 Ctrl+Shift+V 或 Alt+V，UFO 会从底栏飞出扫描并自动发送',
        isError: true,
        autoCloseMs: 4500
      },
      style
    )
    return
  }

  const ctx = context
  if (ufoCaptureBusy || !ctx) return
  ufoCaptureBusy = true

  try {
    const animPromise = showDesktopUfoOverlay(display, cursor, payload, style)
    const submitPromise = (async (): Promise<{ ok: boolean; replyText: string }> => {
      try {
        const clientMessageId = `ufo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        let envelope: SubmitEnvelope
        if (payload.kind === 'image' && payload.imageBase64) {
          const bytes = Buffer.from(payload.imageBase64, 'base64')
          const mime = payload.imageMimeType ?? 'image/png'
          const tempFilePath = ctx.tempFiles.stageBytes(payload.fileName || 'clipboard.png', bytes, 'image')
          envelope = {
            clientMessageId,
            modality: 'image',
            parts: [{ kind: 'image', tempFilePath, byteSize: bytes.byteLength, mimeType: mime }]
          }
        } else {
          envelope = {
            clientMessageId,
            modality: 'text',
            parts: [{ kind: 'text', text: payload.text ?? '' }]
          }
        }

        const result = await ctx.conversation.submit(envelope)
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(IPC_CHANNELS.conversationChanged, { revision: Date.now() })
        }
        if (!result.ok) {
          return { ok: false, replyText: '参数校验未通过，未发送成功' }
        }
        const assistant = result.data.assistantMessage
        return {
          ok: assistant.status !== 'failed',
          replyText: assistant.content || '已存入 AI 助手对话。'
        }
      } catch (err) {
        return {
          ok: false,
          replyText: err instanceof Error && err.message ? err.message : '发送过程中发生异常'
        }
      }
    })()

    const [, submitResult] = await Promise.all([animPromise, submitPromise])
    if (focusMode) return
    showUfoCompletePopup(
      display,
      {
        title: submitResult.ok
          ? isNebula
            ? '已被黑洞吞入并投递'
            : isClassic
              ? '已摘录并投递'
              : '✓ UFO 已完成投递'
          : isNebula
            ? '黑洞投递遇到问题'
            : isClassic
              ? '摘录投递遇到问题'
              : '⚠ UFO 投递遇到问题',
        sentExcerpt:
          payload.kind === 'image'
            ? '已发送：剪贴板截图（自动写入 AI 助手对话框）'
            : `已发送：${summarizeUfoReply(payload.text ?? '', 34)}`,
        replyExcerpt: summarizeUfoReply(submitResult.replyText, 78),
        isError: !submitResult.ok,
        autoCloseMs: 7500
      },
      style
    )
  } finally {
    ufoCaptureBusy = false
  }
}

function bootstrapApp(): void {
  const launchSilently = isSilentStart && !wakeOnStartup
  reportStartupProgress(8, '准备运行环境', '正在检查本机运行环境…', 'running', 0)
  if (!launchSilently && !externalSplash) createSplashWindow()
  setHttpFetchImpl((input, init) => net.fetch(input, init as Parameters<typeof net.fetch>[1]))
  const userDataDir = app.getPath('userData')
  let vault: ICredentialVault = new PlainFileVault()
  try {
    const safeVault = new SafeStorageVault()
    if (safeVault.isUsable) vault = safeVault
  } catch {
    vault = new PlainFileVault()
  }
  reportStartupProgress(16, '准备运行环境', '正在解锁本地凭据与模型目录…', 'running', 0)
  const modelsDir = join(sharedDir, 'models')
  const secretBox = {
    seal: (plain: string): string => {
      try {
        if (safeStorage.isEncryptionAvailable()) return 'sys:' + safeStorage.encryptString(plain).toString('base64')
      } catch {
        // 系统加密不可用时退回 base64 包装
      }
      return 'b64:' + Buffer.from(plain, 'utf-8').toString('base64')
    },
    open: (sealed: string): string | undefined => {
      try {
        if (sealed.startsWith('sys:')) return safeStorage.decryptString(Buffer.from(sealed.slice(4), 'base64'))
        if (sealed.startsWith('b64:')) return Buffer.from(sealed.slice(4), 'base64').toString('utf-8')
      } catch {
        return undefined
      }
      return undefined
    }
  }
  reportStartupProgress(28, '加载本地依赖', '正在读取本地数据库与日程…', 'running', 1)
  const websiteVault = new WebsiteVault(websiteDirectory(profile.current.identity, projectRoot), safeStorage)
  websiteBrowser = new LocalWebsiteBrowser(websiteVault)
  const baseContext = createAppContext({
    githubFetch: (url, init) => net.fetch(url, init as Parameters<typeof net.fetch>[1]),
    website: { browser: websiteBrowser, vault: websiteVault },
    userDataDir,
    modelsDir,
    vault,
    secretBox,
    openExternalUrl: (url) => shell.openExternal(url),
    openFileInFolder: (filePath) => {
      shell.showItemInFolder(filePath)
    },
    resizeImage: (filePath, maxEdgePx) => {
      try {
        const image = nativeImage.createFromPath(filePath)
        if (image.isEmpty()) return null
        const size = image.getSize()
        const target = computeImageResizeTarget(size.width, size.height, maxEdgePx)
        const processed = target.resized
          ? image.resize({ width: target.width, height: target.height, quality: 'good' })
          : image
        return { bytes: processed.toJPEG(85), mimeType: 'image/jpeg' }
      } catch {
        return null
      }
    }
  })
  const bootSnapshot = baseContext.store.snapshot()
  reportStartupProgress(
    46,
    '加载本地依赖',
    `已恢复 ${bootSnapshot.events.length} 条日程、${bootSnapshot.messages.length} 条对话与 ${bootSnapshot.goals.length} 个目标`,
    'running',
    1
  )
  const syncRuntime = createSyncRuntime(baseContext, userDataDir)
  let notifier: Notifier | null = null
  const { shield, stop: stopShield } = registerShield(baseContext, userDataDir, () => mainWindow, digest => {
    if (!baseContext.proactive.isQuietHours()) notifier?.presentDigest(digest)
  })
  app.once('before-quit', stopShield)
  const monitor = new DesktopMonitorService({
    captureScreen: websiteBrowser.captureScreen.bind(websiteBrowser),
    ctx: baseContext,
    userDataDir,
    proactive: baseContext.proactive,
    onNotice: (notice) => {
      const silent = shield.collect('monitor')
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.monitorNotice, silent ? { ...notice, silent } : notice)
      }
      if (!silent) notifier?.presentMonitor(notice.title, notice.body, 'agent')
    }
  })
  const monitorScheduler = new MonitorScheduler(monitor)
  context = { ...baseContext, sync: syncRuntime, monitor, monitorScheduler }
  baseContext.conversation.setScreenScanner((opts) => monitor.scanNow(opts))
  const ctx = context
  notifier = new Notifier(() => mainWindow, ctx.logger, {
    isSilentBackground: () => ctx.proactive.silentBackgroundNotify(),
    isFocusMode: () => focusMode,
    allowUrgentInFocus: () => shield.enabled,
    reminderPresentation: () => ctx.proactive.settings().scheduleReminderPresentation,
    showMainWindow,
    clock: ctx.clock
  })

  ctx.events.on('concierge-notice', (notice: ConciergeNotice) => {
    const silent = shield.collect('concierge', notice.urgent)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.monitorNotice, { kind: 'detected', at: notice.message.createdAt, ...notice, silent })
    }
    if (!silent) notifier?.presentConcierge(notice.title, notice.body, notice.urgent)
  })

  ctx.events.on('connectors-changed', (view: ConnectorsView) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.connectorsChanged, view)
    }
  })

  ctx.events.on('station-update', (channel: 'desktop' | 'app', message: string) => {
    if (channel === 'desktop') notifier?.presentStation(message)
    else if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.stationPopup, message)
  })

  reportStartupProgress(58, '装配本地服务', '正在启动提醒、监听与消息接入…', 'running', 2)
  registerIpcHandlers(ctx, () => mainWindow?.webContents)
  registerStorage(profile, () => mainWindow)
  focusTimer = registerFocusTimer(ctx, () => mainWindow, timer => {
    if (!isQuitting) shield.focusChanged(timer)
  })
  closeSocial = registerSocial(userDataDir, {
    calendar: assistantCalendar(ctx.scheduleService, ctx.store),
    onMessage(message) {
      if (message.type === 'focus_status') return
      const urgent = message.type === 'chat' && message.payload.urgent === true
      if (shield.collect('friends', urgent)) return
      const body = message.type === 'schedule_invite' ? '有一条日程邀请待确认' : '收到一条好友消息'
      notifier?.presentFriend(body + '，请前往「好友」查看。', urgent)
    }
  }, () => mainWindow?.webContents)
  const gather = new GatherService(ctx)
  ipcMain.handle(IPC_CHANNELS.gatherAction, (event, action: unknown) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('请在主窗口管理邀请。')
    return gather.dispatch(action)
  })
  ctx.events.on('local-records-reset', () => gather.close())
  app.once('before-quit', () => gather.close())
  void syncRuntime.init()
  reportStartupProgress(68, '装配本地服务', '本地服务已就绪，正在准备主窗口…', 'running', 2)

  ipcMain.handle(IPC_CHANNELS.desktopHideToTray, () => {
    hideToTray()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetCloseToTray, (_event, enabled: unknown) => {
    const next = enabled !== false
    if (closeToTray !== next) {
      closeToTray = next
      persistUiPrefs()
    }
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetFocusMode, (event, enabled: unknown) => {
    if (mainWindow && event.sender === mainWindow.webContents && typeof enabled === 'boolean') {
      setFocusMode(enabled)
    }
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowMini, () => {
    showMiniWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowOrb, () => {
    showOrbWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetMiniOrbHover, (event, hovered: unknown) => {
    const win = miniWindow
    if (win && !win.isDestroyed() && event.sender === win.webContents) requestMiniOrbHover(win, hovered === true)
  })

  ipcMain.handle(IPC_CHANNELS.desktopMiniDrag, (event, phase: unknown) => {
    const win = miniWindow
    if (!win || win.isDestroyed() || !win.isVisible() || event.sender !== win.webContents) return
    if (phase === 'start') startMiniDrag(win)
    if (phase === 'end' || phase === 'cancel') finishMiniDrag(win, phase === 'cancel')
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowMain, () => {
    showMainWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopOrbSkin, (_event, style: unknown) => {
    if (style === undefined) return orbSkin
    const previous = orbSkin
    orbSkin = skinSchema.parse(style)
    if (!persistUiPrefs()) {
      orbSkin = previous
      throw new Error('悬浮球皮肤保存失败')
    }
    syncMiniTheme()
    return orbSkin
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetUiStyle, (_event, style: unknown, fontPreset?: unknown) => {
    currentUiStyle = style === 'classic' ? 'classic' : style === 'nebula' ? 'nebula' : 'pixel16'
    if (fontPreset !== undefined) currentFontPreset = normalizeFontPreset(fontPreset)
    persistUiPrefs()
    syncMiniTheme()
    refreshTrayMenu()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetTheme, (_event, nextTheme: unknown) => {
    currentTheme = nextTheme === 'dark' ? 'dark' : 'light'
    persistUiPrefs()
    syncMiniTheme()
    return undefined
  })

  autoLaunchService = new AutoLaunchService({
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    projectRoot,
    userDataDir: dataDir,
    setLoginItemSettings: (settings) => {
      app.setLoginItemSettings({
        openAtLogin: settings.openAtLogin,
        path: settings.path,
        args: settings.args
      })
    }
  })

  ipcMain.handle(IPC_CHANNELS.desktopGetAutoLaunch, () => autoLaunchService!.getSettings())

  ipcMain.handle(IPC_CHANNELS.desktopSetAutoLaunch, (_event, patch: unknown) => {
    const raw = (patch && typeof patch === 'object' ? patch : {}) as AutoLaunchPatch
    return autoLaunchService!.updateSettings(raw)
  })

  ipcMain.handle(IPC_CHANNELS.desktopOpenAgent, () => {
    showMainWindow('agent')
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopReadClipboard, () => readSystemClipboard())

  registerDesktopShortcuts()

  ctx.events.on('ai-config-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.aiConfigChanged, notice)
    }
  })

  ctx.events.on('local-ai-changed', (view: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.localAiChanged, view)
    }
  })

  ctx.events.on('schedule-changed', (notice: { revision: number; affectedWeekStarts: number[] }) => {
    reloadMiniSchedule()
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.scheduleChanged, notice)
    }
  })

  ctx.events.on('reminder-poll', () => {
    ctx.scheduler.pollNow()
  })

  ctx.events.on('reminder-presented', (payload) => {
    notifier?.present(payload)
  })

  ctx.events.on('goal-changed', (notice: GoalChangeNotice) => {
    reloadMiniSchedule()
    const silent = notice.reason === 'run' && notice.message && shield.collect('goal')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.goalChanged, silent ? { ...notice, silent } : notice)
    }
  })

  ctx.events.on('memory-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.memoryChanged, notice)
    }
  })

  ctx.events.on('care-ran', (notice: { kind: 'morning' | 'evening' | 'weekly'; message?: { content?: string } }) => {
    const silent = ctx.care.settings().notify === false || shield.collect('care')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.careRan, silent ? { ...notice, silent } : notice)
    }
    if (silent) return
    const firstLine = notice.message?.content?.split('\n').find((line) => line.trim().length > 0) ?? ''
    notifier?.presentCare(
      notice.kind === 'morning' ? '今日计划' : notice.kind === 'evening' ? '晚间回顾' : '每周回顾',
      firstLine
    )
  })

  ctx.events.on('goal-run-finished', (result: { goal?: { title?: string }; summary?: string }) => {
    if (focusMode || shield.refresh().active || !ctx.proactive.tryConsume('goal', ctx.clock())) return
    const title = result.goal?.title ?? '目标'
    const summary = result.summary ?? '我完成了一次进度跟进，打开应用查看最新记录。'
    notifier?.presentGoal(title, summary)
  })

  ctx.events.on('conversation-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.conversationChanged, notice)
    }
  })

  const unbindSyncChanged = syncRuntime.onStateChanged((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.syncChanged, state)
    }
  })
  app.once('before-quit', unbindSyncChanged)

  ctx.events.on('local-records-reset', reloadMiniSchedule)

  ctx.events.on('mind-event', (notice: { kind: 'serendipity' | 'crystal' | 'kickoff' | 'rescue'; title: string; body: string }) => {
    if (notice.kind === 'rescue') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.mindEvent, notice)
      }
      return
    }
    const channel =
      notice.kind === 'kickoff'
        ? 'mind_kickoff'
        : notice.kind === 'crystal'
          ? 'mind_crystal'
          : 'mind_spark'
    const allowPopup = !shield.collect('mind') && !focusMode && ctx.proactive.tryConsume(channel, ctx.clock())
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(
        IPC_CHANNELS.mindEvent,
        allowPopup ? notice : { ...notice, silent: true }
      )
    }
    if (!allowPopup) return
    if (notice.kind === 'kickoff') {
      notifier?.presentMind(notice.title, notice.body, 'home')
    } else if (notice.kind === 'serendipity' || notice.kind === 'crystal') {
      notifier?.presentMind(notice.title, notice.body, 'home')
    }
  })

  reportStartupProgress(
    externalSplash ? 88 : 74,
    '等待主窗口就绪',
    '正在加载本地日程与 AI 对话模块…',
    'running',
    3
  )
  mainWindow = createWindow({ silent: launchSilently })
  // 托盘图标在首次启动时也要立刻出现，而不是等第一次「关闭到托盘」才创建。
  createTray()
  if (launchSilently) monitor.setBackground(true)
  reportStartupProgress(
    externalSplash ? 94 : 86,
    '加载界面',
    launchSilently ? '正在后台初始化并驻留托盘…' : '正在渲染主界面…',
    'running',
    3
  )
}

function attachMainWindowListeners(win: BrowserWindow, silent: boolean): void {
  win.webContents.on('input-event', (_event, input) => {
    if (input.type === 'mouseDown' || input.type === 'keyDown' || input.type === 'rawKeyDown') {
      context?.events.emit('shield-activity')
    }
  })
  let blurBgTimer: NodeJS.Timeout | undefined
  const clearBlurBgTimer = (): void => {
    clearTimeout(blurBgTimer)
    blurBgTimer = undefined
  }
  const background = (): void => {
    clearBlurBgTimer()
    context?.monitor?.setBackground(true)
  }
  const foreground = (): void => {
    clearBlurBgTimer()
    context?.monitor?.setBackground(false)
  }
  // A session belongs to one renderer document. Hiding to tray keeps it intact.
  const resetFocusMode = (): void => {
    if (mainWindow !== win) return
    focusTimer?.reset(true)
    setFocusMode(false)
  }
  win.webContents.on('did-navigate', resetFocusMode)
  win.webContents.on('render-process-gone', resetFocusMode)
  win.on('closed', () => {
    clearBlurBgTimer()
    if (mainWindow === win) {
      mainWindow = null
      focusTimer?.reset()
      context?.monitor?.setBackground(true)
      setFocusMode(false)
      if (!isQuitting && !closeToTray && process.platform !== 'darwin') {
        app.quit()
      }
    }
  })
  win.on('close', (event) => {
    if (isQuitting || !closeToTray) return
    event.preventDefault()
    hideToTray()
  })
  win.on('hide', background)
  win.on('minimize', background)
  win.on('show', foreground)
  win.on('focus', () => {
    foreground()
    win.webContents.send(IPC_CHANNELS.desktopPresence, 'foreground')
  })
  win.on('restore', foreground)
  win.on('blur', () => {
    win.webContents.send(IPC_CHANNELS.desktopPresence, 'background')
    clearBlurBgTimer()
    blurBgTimer = setTimeout(background, 3 * 60_000)
  })

  win.webContents.once('did-finish-load', () => {
    const ctx = context
    if (!ctx || win.isDestroyed()) return
    if (silent && !win.isVisible()) reportStartupProgress(100, '静默启动完成', '已驻留系统托盘', 'done')
    if (!silent) reportStartupProgress(96, '恢复提醒与订阅', '正在启动提醒、目标与消息接入…', 'running', 3)
    const expired = ctx.scheduler.emitExpiredSummary()
    if (expired > 0) win.webContents.send(IPC_CHANNELS.expiredSummary, { startedEventCount: expired })
    ctx.scheduler.start(15_000)
    ctx.goalScheduler.start(20_000)
    ctx.careScheduler.start(30_000)
    if (!focusMode) ctx.monitorScheduler?.start()
    ctx.mindScheduler.start(60_000)
    ctx.connectors.start()
  })
}

if (gotLock) {
  app.whenReady()
    .then(() => {
      Menu.setApplicationMenu(null)
      app.setAppUserModelId('com.personalassistant.app')
      bootstrapApp()
    })
    .catch(() => app.quit())

  app.on('activate', () => showMainWindow())
  app.on('window-all-closed', () => {
    if (!isQuitting && process.platform !== 'darwin' && (!closeToTray || !tray || tray.isDestroyed())) {
      app.quit()
    }
  })
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('before-quit', () => {
  isQuitting = true
  focusTimer?.reset()
  closeSocial?.()
  context?.connectors.stop()
  destroyUfoOverlays()
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
  if (tray && !tray.isDestroyed()) tray.destroy()
  if (!app.isPackaged) {
    try {
      const stateFile = join(sharedDir, '.launcher', 'state', 'launch-state.json')
      if (existsSync(stateFile)) {
        const parsed = JSON.parse(readFileSync(stateFile, 'utf-8')) as { pid?: number }
        if (parsed.pid === process.pid) unlinkSync(stateFile)
      }
    } catch {
      // 忽略状态文件清理异常
    }
  }
  if (context) {
    context.localAi.shutdown()
    void context.sync?.close()
    context.monitorScheduler?.stop()
    context.mindScheduler.stop()
    context.scheduler.stop()
    context.goalScheduler.stop()
    context.careScheduler.stop()
    context.tempFiles.releaseAll()
    context.store.close()
  }
})
