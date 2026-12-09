import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DEFAULT_WEB_SETTINGS,
  extractReadableHtmlText,
  isSafeFetchUrl,
  isSafeHttpUrl,
  parseBingHtml,
  parseDuckDuckGoHtml,
  type WebPageSnapshot,
  type WebSearchResult,
  type WebSettings
} from '@shared/web/rules'

const SEARCH_TIMEOUT_MS = 3_000
const PAGE_TIMEOUT_MS = 3_500
const MAX_HTML_CHARS = 260_000

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
} as const

export interface WebAccessServiceOptions {
  readonly userDataDir: string
  readonly fetcher?: typeof fetch
  readonly openExternal?: (url: string) => Promise<void> | void
  readonly defaultEnabled?: boolean
}

export class WebAccessService {
  private readonly filePath: string
  private readonly fetcher: typeof fetch
  private readonly openExternal?: (url: string) => Promise<void> | void
  private settings: WebSettings

  constructor(options: WebAccessServiceOptions) {
    this.filePath = join(options.userDataDir, 'web-settings.json')
    this.fetcher = options.fetcher ?? fetch
    this.openExternal = options.openExternal
    this.settings = this.loadSettings(options.defaultEnabled ?? DEFAULT_WEB_SETTINGS.enabled)
  }

  private loadSettings(defaultEnabled: boolean): WebSettings {
    if (!existsSync(this.filePath)) {
      return { enabled: defaultEnabled }
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<WebSettings>
      return {
        enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : defaultEnabled
      }
    } catch {
      return { enabled: defaultEnabled }
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      writeFileSync(tmp, JSON.stringify(this.settings, null, 2), 'utf-8')
      renameSync(tmp, this.filePath)
    } catch {
      // Ignore write failures in constrained dirs
    }
  }

  getSettings(): WebSettings {
    return this.settings
  }

  setSettings(patch: Partial<WebSettings>): WebSettings {
    this.settings = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : this.settings.enabled
    }
    this.persist()
    return this.settings
  }

  async openUrl(rawUrl: string): Promise<{ readonly ok: boolean; readonly url?: string; readonly error?: string }> {
    const safeUrl = isSafeHttpUrl(rawUrl)
    if (!safeUrl) {
      return { ok: false, error: '仅支持打开安全的 http 或 https 网页链接' }
    }
    if (!this.openExternal) {
      return { ok: false, url: safeUrl, error: '当前运行环境不支持直接唤起外部浏览器' }
    }
    try {
      await this.openExternal(safeUrl)
      return { ok: true, url: safeUrl }
    } catch {
      return { ok: false, url: safeUrl, error: '打开浏览器失败' }
    }
  }

  async search(query: string, limit = 5): Promise<readonly WebSearchResult[]> {
    const cleanQuery = query.trim()
    if (!cleanQuery || !this.settings.enabled) return []

    const encoded = encodeURIComponent(cleanQuery)
    const engines: ReadonlyArray<{ url: string; parse: (html: string) => WebSearchResult[] }> = [
      {
        url: `https://cn.bing.com/search?q=${encoded}&ensearch=0`,
        parse: (html) => parseBingHtml(html, limit)
      },
      {
        url: `https://www.bing.com/search?q=${encoded}`,
        parse: (html) => parseBingHtml(html, limit)
      },
      {
        url: `https://html.duckduckgo.com/html/?q=${encoded}`,
        parse: (html) => parseDuckDuckGoHtml(html, limit)
      }
    ]

    const controllers = engines.map(() => new AbortController())
    try {
      const winner = await Promise.any(
        engines.map(async (engine, idx) => {
          const controller = controllers[idx]!
          const html = await this.fetchHtml(engine.url, SEARCH_TIMEOUT_MS, controller.signal)
          if (!html) throw new Error('empty')
          const items = engine.parse(html)
          if (items.length === 0) throw new Error('no_results')
          for (let j = 0; j < controllers.length; j += 1) {
            if (j !== idx) controllers[j]?.abort()
          }
          return items
        })
      )
      return winner
    } catch {
      return []
    }
  }

  async fetchPage(rawUrl: string, maxChars = 2800): Promise<WebPageSnapshot | undefined> {
    if (!this.settings.enabled) return undefined
    const safe = isSafeFetchUrl(rawUrl)
    if (!safe) return undefined
    const html = await this.fetchHtml(safe, PAGE_TIMEOUT_MS)
    if (!html) return undefined
    return extractReadableHtmlText(html, safe, maxChars)
  }

  private async fetchHtml(
    url: string,
    timeoutMs: number,
    externalSignal?: AbortSignal
  ): Promise<string | undefined> {
    if (externalSignal?.aborted) return undefined
    const controller = new AbortController()
    const onExternalAbort = (): void => controller.abort()
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await this.fetcher(url, {
        method: 'GET',
        headers: BROWSER_HEADERS,
        redirect: 'follow',
        signal: controller.signal
      })
      if (response.url && !isSafeFetchUrl(response.url)) return undefined
      if (!response.ok) return undefined
      const contentType = response.headers.get('content-type') ?? ''
      if (contentType && !/(text\/html|text\/plain|application\/xhtml)/i.test(contentType)) {
        return undefined
      }
      const text = await response.text()
      return text.length > MAX_HTML_CHARS ? text.slice(0, MAX_HTML_CHARS) : text
    } catch {
      return undefined
    } finally {
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    }
  }
}
