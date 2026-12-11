import { BrowserWindow, dialog, Notification } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CampusNoticeState } from '@shared/ipc-contracts'
import { CAMPUS_LIST, CAMPUS_NOTICE_ROWS, campusNoticeLink, newCampusNotices, readCampusNotices } from './campus-notices'

const PARTITION = 'persist:campus-notices'
const PORTAL = ['http://my.bupt.edu.cn', 'https://my.bupt.edu.cn']
const AUTH = 'https://auth.bupt.edu.cn'
const INTERVAL = 15 * 60_000
const TIMEOUT = 20_000

// The CAS page ships a compatibility form for when its embedded form cannot render.
const SHOW_CAS_COMPATIBILITY_FORM = String.raw`(() => {
  if (location.origin !== 'https://auth.bupt.edu.cn' || location.pathname !== '/authserver/login') return
  const iframe = document.querySelector('#loginIframe')
  const fallback = document.querySelector('#default')
  const form = fallback?.querySelector('form#loginForm')
  if (!form || form.method !== 'post' || new URL(form.action).origin !== location.origin ||
      !form.querySelector('input[name="username"]') || !form.querySelector('input[name="password"]')) return

  if (iframe) {
    const frame = iframe.contentDocument
    if (frame?.location.pathname !== '/authserver/cas/login-normal.html' ||
        frame.readyState !== 'complete' || !frame.body || frame.body.textContent.trim() ||
        frame.body.children.length) return
    fallback.style.display = 'block'
    iframe.remove()
  }
  if (getComputedStyle(fallback).display === 'none') return
  const error = document.querySelector('#errorDiv')?.textContent.trim()
  if (error && !fallback.textContent.includes(error)) {
    const message = document.createElement('p')
    message.setAttribute('role', 'alert')
    message.textContent = error
    form.before(message)
  }
})()`

function isNoticeList(url: URL): boolean {
  return PORTAL.includes(url.origin) && url.pathname === '/list.jsp' && url.searchParams.get('wbtreeid') === '1154'
}

function campusWindow(parent?: BrowserWindow): BrowserWindow {
  const window = new BrowserWindow({
    title: '北邮校内通知',
    width: 980,
    height: 740,
    parent,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { partition: PARTITION, nodeIntegration: false, contextIsolation: true, sandbox: true }
  })
  function guard(event: { preventDefault(): void }, raw: string): void {
    const destination = URL.canParse(raw) ? new URL(raw) : undefined
    if (!destination || ![...PORTAL, AUTH].includes(destination.origin)) event.preventDefault()
  }
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', guard)
  window.webContents.on('will-redirect', (event, url, _inPlace, isMainFrame) => {
    if (isMainFrame) guard(event, url)
  })
  return window
}

export class CampusNoticeMonitor {
  private readonly file: string
  private seen = new Set<string>()
  private current: CampusNoticeState = { status: 'login' }
  private timer?: NodeJS.Timeout
  private checking?: BrowserWindow
  private portal?: BrowserWindow
  private notification?: Notification
  private stopped = false

  constructor(
    userDataDir: string,
    private readonly onChange: (state: CampusNoticeState) => void,
    private readonly getParentWindow: () => BrowserWindow | null
  ) {
    this.file = join(userDataDir, 'campus-notices.json')
    try {
      if (existsSync(this.file)) {
        const ids: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
        if (Array.isArray(ids)) this.seen = new Set(ids.filter((id): id is string => typeof id === 'string' && /^\d+$/.test(id)))
      }
    } catch {
      // A missing or unreadable baseline can be re-created after a successful check.
    }
  }

  state(): CampusNoticeState {
    return this.current
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      if (this.seen.size && this.current.status !== 'login') void this.check()
    }, INTERVAL)
    if (this.seen.size) void this.check()
  }

  stop(): void {
    this.stopped = true
    clearInterval(this.timer)
    this.checking?.destroy()
    this.portal?.destroy()
    this.notification?.close()
  }

  async open(url = CAMPUS_LIST): Promise<void> {
    const destination = url === CAMPUS_LIST ? url : campusNoticeLink(url)?.url
    if (this.stopped || !destination) return
    if (!this.portal || this.portal.isDestroyed()) {
      const parent = this.getParentWindow()
      const portal = campusWindow(parent && !parent.isDestroyed() ? parent : undefined)
      this.portal = portal
      let attemptedLogin: URL | undefined
      const reportFailure = async (message: string): Promise<void> => {
        const login = attemptedLogin
        if (!login || portal.isDestroyed()) return
        attemptedLogin = undefined
        const { response } = await dialog.showMessageBox(portal, {
          type: 'error',
          title: '北邮统一身份认证',
          message,
          buttons: ['重新打开登录页', '关闭窗口'],
          cancelId: 1
        })
        if (portal.isDestroyed()) return
        if (response === 1) {
          portal.close()
        } else {
          // Ask CAS for its compatibility view while retaining the original service.
          login.searchParams.set('dev', '1')
          attemptedLogin = login
          try {
            await portal.loadURL(login.href)
          } catch {
            if (portal.isDestroyed() || !attemptedLogin) return
            attemptedLogin = undefined
            await dialog.showMessageBox(portal, {
              type: 'error',
              title: '北邮统一身份认证',
              message: '北邮登录页暂时无法加载，请稍后从监控站重新打开。'
            })
            if (!portal.isDestroyed()) portal.close()
          }
        }
      }
      portal.webContents.on('will-navigate', (_event, raw) => {
        const url = new URL(raw)
        if (url.origin === AUTH && url.pathname === '/authserver/login') attemptedLogin = url
      })
      portal.webContents.on('did-navigate', (_event, _url, status) => {
        if (status >= 400) {
          void reportFailure('北邮认证服务未完成登录（HTTP ' + status + '）。')
            .catch(() => { if (!portal.isDestroyed()) portal.close() })
        } else {
          attemptedLogin = undefined
        }
      })
      portal.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) {
          void reportFailure('认证页面加载失败，请检查网络连接后重试。')
            .catch(() => { if (!portal.isDestroyed()) portal.close() })
        }
      })
      portal.webContents.on('did-frame-finish-load', () => {
        const loaded = portal.webContents.getURL()
        if (URL.canParse(loaded) && new URL(loaded).origin === AUTH) {
          void portal.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: SHOW_CAS_COMPATIBILITY_FORM }])
            .catch(() => undefined)
        }
      })
      portal.webContents.on('did-finish-load', () => {
        const loaded = new URL(portal.webContents.getURL())
        if (isNoticeList(loaded)) void this.check()
      })
      portal.on('closed', () => { this.portal = undefined })
    }
    const portal = this.portal
    if (portal.isMinimized()) portal.restore()
    portal.show()
    portal.focus()
    const currentUrl = portal.webContents.getURL()
    if (destination === CAMPUS_LIST && currentUrl && new URL(currentUrl).origin === AUTH) return
    await portal.loadURL(destination)
  }

  async check(): Promise<void> {
    if (this.stopped || this.checking) return
    const window = campusWindow()
    this.checking = window
    const timeout = setTimeout(() => {
      if (!window.isDestroyed()) window.destroy()
    }, TIMEOUT)
    this.update({ ...this.current, status: 'checking' })
    try {
      await window.loadURL(CAMPUS_LIST)
      const loaded = new URL(window.webContents.getURL())
      if (loaded.origin === AUTH || (PORTAL.includes(loaded.origin) && loaded.pathname.endsWith('/clogin.jsp'))) {
        this.update({ ...this.current, status: 'login' })
        return
      }
      if (!isNoticeList(loaded)) throw new Error('Unexpected campus notice page')
      const result: unknown = await window.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: CAMPUS_NOTICE_ROWS }])
      const notices = readCampusNotices(result)
      if (!notices.length) throw new Error('No readable campus notices')
      const added = newCampusNotices(notices, this.seen)
      const seen = new Set([...this.seen, ...notices.map(({ id }) => id)])
      if (seen.size !== this.seen.size) {
        const temp = this.file + '.tmp'
        writeFileSync(temp, JSON.stringify([...seen]), 'utf8')
        renameSync(temp, this.file)
        this.seen = seen
      }
      this.update({ status: 'ready', latest: notices[0], newCount: added.length, checkedAt: Date.now() })
      if (added.length && Notification.isSupported()) {
        const body = added.length === 1 ? added[0]!.title : added[0]!.title + ' 等 ' + added.length + ' 条通知'
        const notification = new Notification({ title: '北邮校内通知', body })
        notification.on('click', () => { void this.open(added[0]!.url).catch(() => undefined) })
        this.notification = notification
        notification.show()
      }
    } catch {
      this.update({ ...this.current, status: 'unavailable' })
    } finally {
      clearTimeout(timeout)
      this.checking = undefined
      if (!window.isDestroyed()) window.destroy()
    }
  }

  private update(state: CampusNoticeState): void {
    if (this.stopped) return
    this.current = state
    this.onChange(state)
  }
}
