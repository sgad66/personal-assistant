// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, ipcMain, shell } = require('electron')
const {
  readUiPrefs,
  resolveSkyMode,
  splashBackgroundColor,
  buildSplashHtml,
  readProgressFile
} = require('./lib/splash-template.cjs')
const { isPidAlive } = require('./lib/process-observe.cjs')

const argv = process.argv.slice(1).filter((entry) => !entry.startsWith('--'))
// Electron 启动 `electron.exe scripts/launcher/splash-runner.cjs <progressFile> <root>`
// process.argv = [electron.exe, splash-runner.cjs, progressFile, root]
const progressFile = process.argv[2] ? path.resolve(process.argv[2]) : ''
const rootDir = process.argv[3] ? path.resolve(process.argv[3]) : path.resolve(__dirname, '..', '..')
void argv

/** @type {BrowserWindow | null} */
let win = null
let closing = false
let lastSerialized = ''
let lastHeartbeatAt = Date.now()

const STALE_TIMEOUT_MS = 35 * 60 * 1000
const ORPHAN_IDLE_MS = 8 * 1000

function closeSplash() {
  if (closing) return
  closing = true
  try {
    if (win && !win.isDestroyed()) win.close()
  } catch {
    // 忽略关闭异常
  }
  setTimeout(() => app.quit(), 40)
}

function pushProgress(payload) {
  if (!win || win.isDestroyed() || !payload) return
  const serialized = JSON.stringify(payload)
  if (serialized === lastSerialized) return
  lastSerialized = serialized
  lastHeartbeatAt = Date.now()
  void win.webContents
    .executeJavaScript(`window.__setSplashProgress && window.__setSplashProgress(${serialized})`)
    .catch(() => undefined)
}

app.whenReady().then(() => {
  const prefs = readUiPrefs(rootDir)
  const skyMode = resolveSkyMode(prefs.theme)
  const initial = (progressFile && readProgressFile(progressFile)) || {}

  ipcMain.handle('splash:open-log', (_event, filePath) => {
    const target = typeof filePath === 'string' && filePath.trim() ? path.resolve(filePath) : ''
    if (target && fs.existsSync(target)) {
      void shell.openPath(target)
    } else {
      const logDir = path.join(rootDir, '.launcher', 'logs')
      if (fs.existsSync(logDir)) void shell.openPath(logDir)
    }
  })

  ipcMain.handle('splash:close', () => {
    closeSplash()
  })

  win = new BrowserWindow({
    width: 460,
    height: 320,
    frame: false,
    resizable: false,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    center: true,
    alwaysOnTop: false,
    title: 'PA_SPLASH_LOADER',
    backgroundColor: splashBackgroundColor(prefs.uiStyle, prefs.theme, skyMode),
    webPreferences: {
      preload: path.join(__dirname, 'splash-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => {
    if (win && !win.isDestroyed()) win.show()
  })
  win.on('closed', () => {
    win = null
    if (!closing) app.quit()
  })

  const html = buildSplashHtml({
    uiStyle: prefs.uiStyle,
    theme: prefs.theme,
    skyMode,
    percent: 0,
    stage: initial.stage || '正在准备启动环境',
    detail: initial.detail || '后台检查与初始化进行中，请稍候…',
    stepIndex: typeof initial.stepIndex === 'number' ? initial.stepIndex : 0,
    showSteps: true
  })

  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))

  const pollTimer = setInterval(() => {
    if (closing) {
      clearInterval(pollTimer)
      return
    }
    // Start the animation and its close deadline only after the first paint.
    if (!win || win.isDestroyed() || !win.isVisible()) return
    const payload = progressFile ? readProgressFile(progressFile) : null
    if (payload) {
      pushProgress(payload)
      if (payload.status === 'done') {
        clearInterval(pollTimer)
        // 留一点时间让进度条从当前位置动画走到 100%
        setTimeout(() => closeSplash(), 420)
        return
      }
      if (payload.status === 'error') {
        // 停留在错误界面等待用户点击查看日志或关闭
        return
      }
      if (
        typeof payload.launcherPid === 'number' &&
        payload.launcherPid > 0 &&
        Date.now() - (payload.updatedAt || lastHeartbeatAt) > ORPHAN_IDLE_MS &&
        !isPidAlive(payload.launcherPid) &&
        (!payload.mainPid || !isPidAlive(payload.mainPid))
      ) {
        clearInterval(pollTimer)
        closeSplash()
        return
      }
    }
    if (Date.now() - lastHeartbeatAt > STALE_TIMEOUT_MS) {
      clearInterval(pollTimer)
      closeSplash()
    }
  }, 60)
})

app.on('window-all-closed', () => {
  app.quit()
})
