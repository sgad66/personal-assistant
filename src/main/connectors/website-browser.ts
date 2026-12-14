import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { BrowserWindow, session, type Cookie, type Session } from 'electron'
import { BUPT_AUTH, BUPT_PORTAL, type WebsiteView } from '@shared/website'
import { captureDesktopScreen } from '../monitor/screen-capture'
import { extractDocument } from '../providers/local-media'
import { WEBSITE_DOM } from './website-dom'
import {
  allowWebsiteRequest, BUPT_LOGIN_FRAME, isBuptLoginFile, isBuptQrSocket, WebsiteError, websiteLoadError,
  type WebsitePage, websiteTarget, websiteUrl, withoutHeader
} from './website-rules'
import type { WebsiteVault } from './website-vault'

interface Site { id: string; url: string }
type LoginSite = Pick<WebsiteView, 'id' | 'url' | 'session' | 'requiresLogin'>

export interface WebsiteBrowser {
  read(site: Site, link?: string): Promise<WebsitePage>
  attachment(site: Site, link: string, format: 'pdf' | 'docx'): Promise<string>
  open(site: LoginSite, link?: string): Promise<void>
  remember(site: Site): Promise<'saved' | 'memory'>
  clear(id: string): void
  stop(): void
}

interface Context {
  session: Session
  win?: BrowserWindow
  interactive: boolean
  redirected: boolean
  abort: AbortController
}

const MAX_DOCUMENT = 5 * 1024 * 1024

export class LocalWebsiteBrowser implements WebsiteBrowser {
  private readonly contexts = new Map<string, Context>()
  private generation = 0

  constructor(private readonly vault: WebsiteVault) {}

  get visible(): boolean {
    return [...this.contexts.values()].some(ctx => ctx.interactive)
  }

  // Also discard a capture that was already running when the sign-in opened.
  async captureScreen() {
    if (this.visible) return
    const generation = this.generation
    const sample = await captureDesktopScreen()
    return generation === this.generation ? sample : undefined
  }

  private async context(site: Site): Promise<Context> {
    const existing = this.contexts.get(site.id)
    if (existing) return existing
    const target = new URL(site.url)
    const campus = target.origin === BUPT_PORTAL
    const isolated = session.fromPartition('website-' + randomUUID(), { cache: false })
    const ctx: Context = { session: isolated, interactive: false, redirected: false, abort: new AbortController() }
    this.contexts.set(site.id, ctx)
    isolated.setPermissionCheckHandler(() => false)
    isolated.setPermissionRequestHandler((_contents, _permission, done) => done(false))
    isolated.on('will-download', event => event.preventDefault())
    isolated.webRequest.onBeforeRequest(({ url, method, resourceType, frame }, done) => {
      if (resourceType === 'webSocket') {
        const qr = campus && ctx.interactive && !ctx.abort.signal.aborted && method === 'GET' &&
          isBuptQrSocket(url, frame?.url)
        return done({ cancel: !qr })
      }
      const dest = websiteTarget(url, campus)
      const main = resourceType === 'mainFrame'
      const allow = dest && !ctx.abort.signal.aborted && allowWebsiteRequest(target, dest, method, ctx.interactive, main)
      if (!allow && main && dest && (campus ? dest.origin === BUPT_AUTH : dest.origin !== target.origin)) ctx.redirected = true
      done({ cancel: !allow })
    })
    // The legacy portal supplies HTML over HTTP. Only its HTTPS identity provider may run a login form.
    if (campus) {
      // The CAS server can return a blank 400 for public files with session
      // cookies. Keep these GETs anonymous in both directions.
      const loginFiles = [BUPT_AUTH + '/authserver/cas/*', BUPT_AUTH + '/js/*']
      isolated.webRequest.onBeforeSendHeaders({ urls: loginFiles }, (request, done) => {
        if (!isBuptLoginFile(request)) return done({})
        done({ requestHeaders: withoutHeader(request.requestHeaders, 'cookie') })
      })
      isolated.webRequest.onHeadersReceived({ urls: [BUPT_PORTAL + '/*', ...loginFiles] }, (request, done) => {
        if (isBuptLoginFile(request)) {
          return done({ responseHeaders: withoutHeader(request.responseHeaders ?? {}, 'set-cookie') })
        }
        // Error pages can include executable HTML too.
        if (request.resourceType !== 'mainFrame' || !request.url.startsWith(BUPT_PORTAL + '/')) return done({})
        const headers = { ...request.responseHeaders }
        headers['Content-Security-Policy'] = ["default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'"]
        headers['Referrer-Policy'] = ['no-referrer']
        done({ responseHeaders: headers })
      })
    }
    try {
      const stored = this.vault.read(site.id) as { origin: string; cookies: Cookie[] } | undefined
      if (stored) {
        if (stored.origin !== target.origin || !Array.isArray(stored.cookies)) throw new Error()
        for (const cookie of stored.cookies) {
          if (cookie.expirationDate && cookie.expirationDate <= Date.now() / 1000) continue
          const { name, value, path, secure, httpOnly, expirationDate, sameSite } = cookie
          await isolated.cookies.set({ url: target.origin + '/', name, value, path, secure, httpOnly,
            expirationDate, sameSite, domain: cookie.hostOnly ? undefined : cookie.domain })
        }
      }
      return ctx
    } catch {
      this.dispose(site.id)
      throw new WebsiteError('locked')
    }
  }

  private async window(site: Site, interactive: boolean) {
    const ctx = await this.context(site)
    if (ctx.abort.signal.aborted || ctx.win) throw new WebsiteError('busy')
    const win = new BrowserWindow({
      show: false, width: 1100, height: 780, autoHideMenuBar: true, fullscreenable: false,
      webPreferences: {
        session: ctx.session, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
        webviewTag: false, devTools: false, spellcheck: false, backgroundThrottling: false,
        allowRunningInsecureContent: false, disableDialogs: true
      }
    })
    ctx.win = win
    ctx.redirected = false
    ctx.interactive = interactive
    win.once('closed', () => {
      ctx.win = undefined
      ctx.interactive = false
    })
    win.setMenu(null)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-attach-webview', event => event.preventDefault())
    const target = new URL(site.url)
    const campus = target.origin === BUPT_PORTAL
    win.webContents.on('will-navigate', (event, url) => {
      const dest = websiteTarget(url, campus)
      if (!dest || !allowWebsiteRequest(target, dest, 'GET', interactive, true)) event.preventDefault()
    })
    if (interactive) {
      this.generation++
      win.setContentProtection(true)
      win.on('page-title-updated', event => event.preventDefault())
      const setTitle = (url: string) => {
        const origin = websiteTarget(url, campus)?.origin
        win.setTitle(origin === BUPT_PORTAL ? '北邮门户 · HTTP 只读，请勿输入账号或密码 · 查看后关闭此窗口'
          : '网站访问 · ' + (origin ?? '') + ' · 完成后关闭此窗口')
      }
      setTitle(site.url)
      win.webContents.on('did-navigate', (_event, url) => setTitle(url))
      if (campus) {
        win.webContents.on('before-input-event', (event) => {
          if (websiteTarget(win.webContents.getURL())?.origin !== BUPT_AUTH) event.preventDefault()
        })
        win.webContents.on('dom-ready', () => {
          if (websiteTarget(win.webContents.getURL(), true)?.origin === BUPT_PORTAL) {
            void win.webContents.insertCSS('input, textarea, select, button, [contenteditable] { display: none !important }').catch(() => undefined)
          }
        })
      }
    }
    return { ctx, win }
  }

  async open(site: LoginSite, link?: string): Promise<void> {
    const url = websiteUrl(link ?? site.url, site.url)
    if (!url) throw new WebsiteError('list')
    const campus = new URL(site.url).origin === BUPT_PORTAL
    // An interrupted CAS attempt can also cause a 400 on the next outer page.
    // Reopen a fresh partition on retry, retaining saved portal cookies in the vault.
    if (campus && !link && site.requiresLogin && site.session !== 'memory') this.dispose(site.id)
    const { win } = await this.window(site, true)
    return new Promise<void>((resolve, reject) => {
      win.once('closed', resolve)
      if (campus) {
        // A successful navigation of the outer page does not mean the login iframe loaded.
        let timer: NodeJS.Timeout | undefined
        let formLoaded = false
        const failed = () => {
          if (win.isDestroyed()) return
          reject(new WebsiteError('loginFrame'))
          win.destroy()
        }
        win.webContents.on('did-start-navigation', ({ url, isMainFrame }) => {
          if (isMainFrame) clearTimeout(timer)
          else if (url === BUPT_LOGIN_FRAME) {
            clearTimeout(timer)
            timer = setTimeout(failed, 20_000)
          }
        })
        win.webContents.on('did-frame-navigate', (_event, address, status, _text, main) => {
          if (main && !formLoaded && status === 400 && address.startsWith(BUPT_AUTH + '/authserver/login')) return failed()
          if (main || address !== BUPT_LOGIN_FRAME) return
          clearTimeout(timer)
          if (status >= 400) return failed()
          formLoaded = true
        })
        win.webContents.on('did-fail-load', (_event, code, _text, address, main) => {
          if (!main && address === BUPT_LOGIN_FRAME && code !== -3) failed()
        })
        win.once('closed', () => clearTimeout(timer))
      }
      win.show()
      void win.loadURL(url).catch(error => {
        if (win.isDestroyed() || win.webContents.isLoading()) return
        reject(websiteLoadError(error, site.url))
        win.destroy()
      })
    })
  }

  async read(site: Site, link?: string): Promise<WebsitePage> {
    const url = websiteUrl(link ?? site.url, site.url)
    if (!url) throw new WebsiteError('list')
    const { ctx, win } = await this.window(site, false)
    const web = win.webContents
    let status = 0
    web.on('did-navigate', (_event, _url, code) => { status = code })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      if (!win.isDestroyed()) win.destroy()
    }, 20_000)
    try {
      await win.loadURL(url)
      // A failed authentication redirect is still a sign-in prompt, even if
      // the identity provider responds with 400 after a user cancels.
      if (ctx.redirected || status === 401 || status === 403 ||
        (site.url.startsWith(BUPT_PORTAL + '/') && web.getURL().startsWith(BUPT_AUTH + '/'))) {
        throw new WebsiteError('login')
      }
      if (status >= 400) throw new WebsiteError('network')
      for (let attempt = 0; ; attempt++) {
        if (!websiteUrl(web.getURL(), site.url)) throw new WebsiteError('login')
        const code = link ? WEBSITE_DOM.detail : WEBSITE_DOM.list
        const data: WebsitePage = await web.executeJavaScriptInIsolatedWorld(1001, [{ code }])
        if (data.login || ctx.redirected) throw new WebsiteError('login')
        if (attempt >= 4 || (link ? data.body.length > 60 : data.links.some(row => row.date))) return data
        await delay(400)
      }
    } catch (error) {
      if (error instanceof WebsiteError) throw error
      if (ctx.redirected) throw new WebsiteError('login')
      if (timedOut) throw new WebsiteError('timeout')
      throw websiteLoadError(error, site.url)
    } finally {
      clearTimeout(timer)
      if (!win.isDestroyed()) win.destroy()
    }
  }

  async attachment(site: Site, link: string, format: 'pdf' | 'docx'): Promise<string> {
    const url = websiteUrl(link, site.url)
    if (!url) throw new WebsiteError('list')
    const ctx = await this.context(site)
    const response = await ctx.session.fetch(url, {
      credentials: 'include', redirect: 'error', signal: AbortSignal.any([ctx.abort.signal, AbortSignal.timeout(12_000)])
    })
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_DOCUMENT) {
      await response.body?.cancel()
      throw new WebsiteError('network')
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_DOCUMENT) {
        await reader.cancel()
        throw new WebsiteError('network')
      }
      chunks.push(value)
    }
    const bytes = Buffer.concat(chunks)
    if (!bytes.subarray(0, 5).toString('ascii').startsWith(format === 'pdf' ? '%PDF-' : 'PK')) throw new WebsiteError('list')
    return extractDocument(format, Uint8Array.from(bytes).buffer)
  }

  async remember(site: Site): Promise<'saved' | 'memory'> {
    const ctx = this.contexts.get(site.id)
    if (!ctx) return 'memory'
    const { origin, hostname } = new URL(site.url)
    // Persist only the target site's cookies. Browser storage and identity-provider profiles stay in memory.
    const cookies = (await ctx.session.cookies.get(origin === BUPT_PORTAL ? { url: site.url } : {})).filter(cookie => {
      const domain = cookie.domain?.replace(/^\./, '')
      if (origin === BUPT_PORTAL) return domain === hostname && !cookie.secure
      return domain && (domain === hostname || (!cookie.hostOnly && hostname.endsWith('.' + domain)))
    })
    if (!cookies.length || ctx.abort.signal.aborted) return 'memory'
    return this.vault.write(site.id, { origin, cookies }) ? 'saved' : 'memory'
  }

  private dispose(id: string) {
    const ctx = this.contexts.get(id)
    if (!ctx) return
    ctx.abort.abort()
    ctx.win?.destroy()
    this.contexts.delete(id)
    void ctx.session.clearStorageData().catch(() => undefined)
  }

  clear(id: string) {
    this.dispose(id)
    this.vault.remove(id)
  }

  stop() {
    for (const id of this.contexts.keys()) this.dispose(id)
  }
}
