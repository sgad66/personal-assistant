import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { BrowserWindow, session, type Cookie, type Session } from 'electron'
import { captureDesktopScreen } from '../monitor/screen-capture'
import { extractDocument } from '../providers/local-media'
import { WEBSITE_DOM } from './website-dom'
import { httpsTarget, WebsiteError, type WebsitePage, websiteUrl } from './website-rules'
import type { WebsiteVault } from './website-vault'

interface Site { id: string; url: string }

export interface WebsiteBrowser {
  read(site: Site, link?: string): Promise<WebsitePage>
  attachment(site: Site, link: string, format: 'pdf' | 'docx'): Promise<string>
  open(site: Site, link?: string): Promise<void>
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
    const isolated = session.fromPartition('website-' + randomUUID(), { cache: false })
    const ctx: Context = { session: isolated, interactive: false, redirected: false, abort: new AbortController() }
    this.contexts.set(site.id, ctx)
    isolated.setPermissionCheckHandler(() => false)
    isolated.setPermissionRequestHandler((_contents, _permission, done) => done(false))
    isolated.on('will-download', event => event.preventDefault())
    isolated.webRequest.onBeforeRequest(({ url, method, resourceType }, done) => {
      const dest = httpsTarget(url)
      // Only the visible sign-in can follow an HTTPS redirect to a separate identity provider.
      const same = dest?.origin === target.origin
      const allow = dest && !ctx.abort.signal.aborted &&
        (ctx.interactive || (same && ['GET', 'HEAD'].includes(method)))
      if (!allow && resourceType === 'mainFrame' && dest && !same) ctx.redirected = true
      done({ cancel: !allow })
    })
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

  private async window(site: Site, interactive: boolean): Promise<Context & { win: BrowserWindow }> {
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
    win.webContents.on('will-navigate', (event, url) => { if (!httpsTarget(url)) event.preventDefault() })
    if (interactive) {
      this.generation++
      win.setContentProtection(true)
      win.on('page-title-updated', event => event.preventDefault())
      const setTitle = (url: string) => win.setTitle('网站访问 · ' + (httpsTarget(url)?.origin ?? '') + ' · 完成后关闭此窗口')
      setTitle(site.url)
      win.webContents.on('did-navigate', (_event, url) => setTitle(url))
    }
    return ctx as Context & { win: BrowserWindow }
  }

  async open(site: Site, link?: string): Promise<void> {
    const url = websiteUrl(link ?? site.url, site.url)
    if (!url) throw new WebsiteError('list')
    const { win } = await this.window(site, true)
    return new Promise<void>((resolve, reject) => {
      win.once('closed', resolve)
      win.show()
      void win.loadURL(url).catch(() => {
        if (win.isDestroyed() || win.webContents.isLoading()) return
        reject(new WebsiteError('network'))
        win.destroy()
      })
    })
  }

  async read(site: Site, link?: string): Promise<WebsitePage> {
    const url = websiteUrl(link ?? site.url, site.url)
    if (!url) throw new WebsiteError('list')
    const ctx = await this.window(site, false)
    const { win } = ctx
    const web = win.webContents
    let status = 0
    web.on('did-navigate', (_event, _url, code) => { status = code })
    const timer = setTimeout(() => { if (!win.isDestroyed()) win.destroy() }, 20_000)
    try {
      await win.loadURL(url)
      if (status === 401 || status === 403) throw new WebsiteError('login')
      if (status >= 400) throw new WebsiteError('network')
      for (let attempt = 0; ; attempt++) {
        if (!websiteUrl(web.getURL(), site.url)) throw new WebsiteError('login')
        const data: WebsitePage = await web.executeJavaScriptInIsolatedWorld(1001, [{ code: WEBSITE_DOM }])
        if (data.login || ctx.redirected) throw new WebsiteError('login')
        if (attempt >= 4 || (link ? data.body.length > 60 : data.links.some(row => row.date))) return data
        await delay(400)
      }
    } catch (error) {
      if (error instanceof WebsiteError) throw error
      throw new WebsiteError(ctx.redirected ? 'login' : 'network')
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
    const cookies = (await ctx.session.cookies.get({})).filter(cookie => {
      const domain = cookie.domain?.replace(/^\./, '')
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
