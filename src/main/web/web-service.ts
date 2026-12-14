import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { weatherCitySchema } from '@shared/schemas'
import { fetchCurrentWeather, lookupWeather } from './weather'
import { fetchPublicUrl, readLimitedText } from './public-fetch'
import {
  DEFAULT_WEB_SETTINGS,
  extractReadableHtmlText,
  isSafeFetchUrl,
  isSafeHttpUrl,
  parseBingHtml,
  parseDuckDuckGoHtml,
  parseSoHtml,
  parseToutiaoHtml,
  rankSearchResults,
  type WebPageSnapshot,
  type WebSearchResult,
  type WebSettings
} from '@shared/web/rules'

const SEARCH_TIMEOUT_MS = 3_000
const DEFAULT_RESULT_LIMIT = 16
const TARGET_PAGE_COUNT = 8
const PAGE_TIMEOUT_MS = 3_500
const MAX_HTML_BYTES = 1_000_000

export const BROWSER_HEADERS = {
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
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init))
    this.openExternal = options.openExternal
    this.settings = this.loadSettings(options.defaultEnabled ?? DEFAULT_WEB_SETTINGS.enabled)
  }

  private loadSettings(defaultEnabled: boolean): WebSettings {
    if (!existsSync(this.filePath)) {
      return { enabled: defaultEnabled }
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<WebSettings>
      const city = weatherCitySchema.safeParse(raw.weatherCity)
      return {
        ...(city.success && city.data ? { weatherCity: city.data } : {}),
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
      throw new Error('联网设置保存失败，请检查本机目录权限。')
    }
  }

  getSettings(): WebSettings {
    return this.settings
  }

  setSettings(patch: Partial<WebSettings>): WebSettings {
    const prior = this.settings
    const weatherCity = patch.weatherCity === undefined ? prior.weatherCity : weatherCitySchema.parse(patch.weatherCity)
    this.settings = { enabled: patch.enabled ?? prior.enabled, ...(weatherCity ? { weatherCity } : {}) }
    try { this.persist() } catch (err) {
      this.settings = prior
      throw err
    }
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

  async search(query: string, limit = DEFAULT_RESULT_LIMIT, signal?: AbortSignal): Promise<readonly WebSearchResult[]> {
    const cleanQuery = query.trim()
    if (!cleanQuery || !this.settings.enabled || limit <= 0) return []

    const encoded = encodeURIComponent(cleanQuery)
    const focused = /s\d{1,2}\s+(.+)/i.exec(cleanQuery)?.[1]
    const chineseQueries = /[\u3400-\u9fff]/.test(cleanQuery) ? [cleanQuery] : []
    if (focused && focused.length >= 4) chineseQueries.push(focused.replace(/(羁绊|阵容|出装|攻略)/g, ' $1 ').replace(/\s+/g, ' ').trim())
    const engines = [
      ...chineseQueries.flatMap(q => [
        { url: `https://m.so.com/s?q=${encodeURIComponent(q)}`, next: '&pn=2', parse: parseSoHtml },
        { url: `https://so.toutiao.com/search?keyword=${encodeURIComponent(q)}`, next: '&offset=10', parse: parseToutiaoHtml }
      ]),
      {
        url: `https://cn.bing.com/search?q=${encoded}&ensearch=0`,
        next: '&first=11', parse: parseBingHtml
      },
      {
        url: `https://www.bing.com/search?q=${encoded}`,
        next: '&first=11', parse: parseBingHtml
      },
      {
        url: `https://html.duckduckgo.com/html/?q=${encoded}`,
        next: '', parse: parseDuckDuckGoHtml
      }
    ]

    const batches = await Promise.all(engines.map(async engine => {
      const page = await this.fetchHtml(engine.url, SEARCH_TIMEOUT_MS, signal)
      return page?.html ? engine.parse(page.html, limit * 2) : []
    }))
    const first = rankSearchResults(cleanQuery, batches.flat(), limit)
    if (first.length >= limit) return first
    // Only paginate engines that actually returned relevant material on page one.
    const more = await Promise.all(engines.map(async (engine, index) => {
      if (!engine.next || !rankSearchResults(cleanQuery, batches[index]!, 1).length) return []
      const page = await this.fetchHtml(engine.url + engine.next, SEARCH_TIMEOUT_MS, signal)
      return page?.html ? engine.parse(page.html, limit * 2) : []
    }))
    return rankSearchResults(cleanQuery, [...batches.flat(), ...more.flat()], limit)
  }

  async readSearchPages(results: readonly WebSearchResult[]): Promise<WebPageSnapshot[]> {
    const pages: WebPageSnapshot[] = []
    let offset = 0
    while (offset < results.length && pages.length < TARGET_PAGE_COUNT) {
      const count = Math.min(4, TARGET_PAGE_COUNT - pages.length)
      const batch = results.slice(offset, offset + count)
      const fetched = await Promise.all(batch.map(result => this.fetchPage(result.url, 2400)))
      pages.push(...fetched.filter((page): page is WebPageSnapshot => Boolean(page?.text)))
      offset += batch.length
    }
    return pages
  }

  async currentWeather(now: number) {
    const { enabled, weatherCity } = this.settings
    if (!enabled) throw new Error('请先开启实时联网搜索。')
    if (!weatherCity) throw new Error('请先在日程页设置天气城市。')
    return fetchCurrentWeather(weatherCity, now, this.fetcher)
  }

  async weather(query: string, now: number): Promise<string | undefined> {
    if (!this.settings.enabled) return undefined
    const live = /^(?:现在|当前|实时)(?:的)?([\u3400-\u9fff]{2,16}?)?的?天气$|^([\u3400-\u9fff]{2,16}?)(?:现在|当前|实时)的?天气$/.exec(query)
    if (live || /^(?:本地|这里|今天)?的?天气(?:如何|怎么样)?$/.test(query)) {
      const city = live?.[1] ?? live?.[2]
      try {
        const w = city && !['本地', '这里', '当地'].includes(city)
          ? await fetchCurrentWeather(city, now, this.fetcher) : await this.currentWeather(now)
        const risk = w.severe && w.severe !== w.condition ? '，' + w.severe : ''
        return `${w.city}现在${w.condition}，${w.temperature}°C${risk}。\n来源：Open-Meteo`
      } catch (err) {
        return err instanceof Error ? err.message : '暂时无法获取天气。'
      }
    }
    return lookupWeather(query, now, this.fetcher)
  }

  async fetchPage(rawUrl: string, maxChars = 2800, signal?: AbortSignal): Promise<WebPageSnapshot | undefined> {
    if (!this.settings.enabled) return undefined
    const safe = isSafeFetchUrl(rawUrl)
    if (!safe) return undefined
    const page = await this.fetchHtml(safe, PAGE_TIMEOUT_MS, signal)
    if (!page?.html) return undefined
    return extractReadableHtmlText(page.html, page.url, maxChars)
  }

  private async fetchHtml(
    url: string,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<{ html: string; url: string } | undefined> {
    try {
      const timeout = AbortSignal.timeout(timeoutMs)
      const page = await fetchPublicUrl(url, {
        headers: BROWSER_HEADERS,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      }, this.fetcher)
      const { response } = page
      const contentType = response.headers.get('content-type') ?? ''
      if (!response.ok || (contentType && !/(text\/html|text\/plain|application\/xhtml)/i.test(contentType))) {
        await response.body?.cancel()
        return undefined
      }
      const maxBytes = new URL(page.url).hostname === 'so.toutiao.com' ? 2_500_000 : MAX_HTML_BYTES
      return { html: await readLimitedText(response, maxBytes, true), url: page.url }
    } catch {
      signal?.throwIfAborted()
      return undefined
    }
  }
}
