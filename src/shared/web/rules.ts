export interface WebSettings {
  readonly enabled: boolean
}

export interface WebSearchResult {
  readonly title: string
  readonly url: string
  readonly snippet: string
  readonly source: string
}

export interface WebPageSnapshot {
  readonly url: string
  readonly title: string
  readonly text: string
}

export interface OpenWebIntent {
  readonly url: string
  readonly label: string
  readonly isSearchPage: boolean
}

export const DEFAULT_WEB_SETTINGS: WebSettings = {
  enabled: true
}

const KNOWN_SITES: ReadonlyArray<{ readonly aliases: readonly string[]; readonly url: string; readonly label: string }> = [
  { aliases: ['b站', '哔哩哔哩', 'bilibili'], url: 'https://www.bilibili.com', label: '哔哩哔哩' },
  { aliases: ['百度', 'baidu'], url: 'https://www.baidu.com', label: '百度' },
  { aliases: ['必应', 'bing'], url: 'https://cn.bing.com', label: '必应' },
  { aliases: ['知乎', 'zhihu'], url: 'https://www.zhihu.com', label: '知乎' },
  { aliases: ['github'], url: 'https://github.com', label: 'GitHub' },
  { aliases: ['google', '谷歌'], url: 'https://www.google.com', label: 'Google' },
  { aliases: ['微博', 'weibo'], url: 'https://weibo.com', label: '微博' },
  { aliases: ['小红书', 'xiaohongshu'], url: 'https://www.xiaohongshu.com', label: '小红书' },
  { aliases: ['豆瓣', 'douban'], url: 'https://www.douban.com', label: '豆瓣' },
  { aliases: ['淘宝', 'taobao'], url: 'https://www.taobao.com', label: '淘宝' },
  { aliases: ['京东', 'jd'], url: 'https://www.jd.com', label: '京东' },
  { aliases: ['腾讯文档'], url: 'https://docs.qq.com', label: '腾讯文档' },
  { aliases: ['飞书'], url: 'https://www.feishu.cn', label: '飞书' },
  { aliases: ['notion'], url: 'https://www.notion.so', label: 'Notion' },
  { aliases: ['youtube', '油管'], url: 'https://www.youtube.com', label: 'YouTube' },
  { aliases: ['金铲铲', '金铲铲官网'], url: 'https://jcc.qq.com', label: '金铲铲之战官网' },
  { aliases: ['米游社'], url: 'https://www.miyoushe.com', label: '米游社' },
  { aliases: ['deepseek'], url: 'https://chat.deepseek.com', label: 'DeepSeek' }
]

const SCHEDULE_ONLY_PATTERN =
  /^(?:帮我|请帮我|麻烦)?(?:安排|创建|新建|修改|改期|取消|删除|提醒我(?:明天|今天|后天|下周|周|星期|[0-9一二三四五六七八九十]+[点时]))/
const SCHEDULE_TIME_ANCHOR =
  /(?:今天|明天|后天|大后天|本周|这周|下周|周[一二三四五六日天]|星期[一二三四五六日天]|\d{1,2}月\d{1,2}[日号])\s*(?:上午|早上|中午|下午|晚上)?\s*(?:\d{1,2}[:：]\d{2}|[0-9一二三四五六七八九十]{1,3}\s*[点时])/
const SCHEDULE_ACTION = /(?:开会|会议|日程|预约|上课|值班|安排|改到|取消|删除|移到|推迟)/

const READ_PAGE_VERB = /(?:看看|总结|摘要|概括|分析|读一下|读取|翻译|提取|解释).{0,12}(?:网页|页面|链接|网址|文章|正文|https?:\/\/)/i
const OPEN_TRIGGER = /(?:打开|跳转|访问|前往|浏览器打开|网页打开|进入)/
const SEARCH_OPEN_TRIGGER = /(?:打开网页搜索|打开浏览器搜索|去(?:网页|网上|必应|百度)搜(?:索)?|用浏览器搜(?:索)?)/

const WEB_SEARCH_CUE =
  /(?:查一下|查询|搜一下|搜索|网上搜|联网|实时|最新|最近|今日|今天天气|天气|新闻|热搜|股价|汇率|价格|多少钱|版本|更新|攻略|解锁|条件|机制|羁绊|出装|阵容|官网|排名|榜单|是谁|是什么|什么是|怎么样|怎么解|为什么|为何|哪里买|怎么去|区别|对比|教程|文档|报错|bug|S\d{1,2}|202[4-9])/i

export function isSafeHttpUrl(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    return parsed.toString()
  } catch {
    return undefined
  }
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true
  }
  if (/^fe80:/i.test(host) || /^f[cd][0-9a-f]{2}:/i.test(host)) return true

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!ipv4) return false
  const a = Number(ipv4[1])
  const b = Number(ipv4[2])
  if (a === 127 || a === 10 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  return false
}

export function isSafeFetchUrl(raw: string): string | undefined {
  const safe = isSafeHttpUrl(raw)
  if (!safe) return undefined
  try {
    const parsed = new URL(safe)
    if (isPrivateOrLocalHostname(parsed.hostname)) return undefined
    return safe
  } catch {
    return undefined
  }
}

export function extractHttpUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"'`\])）}，。、；；！？!?\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+/gi) ?? []
  const urls: string[] = []
  const seen = new Set<string>()
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?。，；：！？、）\])】》"'”’]+$/g, '')
    const safe = isSafeHttpUrl(cleaned)
    if (safe && !seen.has(safe)) {
      seen.add(safe)
      urls.push(safe)
    }
  }
  return urls
}

export function detectOpenWebIntent(text: string): OpenWebIntent | undefined {
  const trimmed = text.trim()
  if (!trimmed || READ_PAGE_VERB.test(trimmed)) return undefined

  // Explicit search-in-browser command: "打开网页搜索 金铲铲 S19 史密奇"
  const searchOpen = SEARCH_OPEN_TRIGGER.exec(trimmed)
  if (searchOpen) {
    const q = trimmed
      .slice(searchOpen.index + searchOpen[0].length)
      .replace(/^[：:\s]+/, '')
      .trim()
    if (q.length > 0) {
      return {
        url: `https://cn.bing.com/search?q=${encodeURIComponent(q)}&ensearch=0`,
        label: `网页搜索：${q}`,
        isSearchPage: true
      }
    }
  }

  if (!OPEN_TRIGGER.test(trimmed)) return undefined

  // Explicit http(s) URL in command
  const directUrls = extractHttpUrls(trimmed)
  if (directUrls.length > 0) {
    const url = directUrls[0]!
    return {
      url,
      label: new URL(url).hostname,
      isSearchPage: false
    }
  }

  // Bare domain like "打开 www.bilibili.com" or "打开 github.com"
  const domainMatch = /\b((?:www\.)?[a-z0-9-]+\.(?:com|cn|org|net|io|dev|ai|tv|cc|edu|gov)(?:\/[^\s，。！？]*)?)\b/i.exec(
    trimmed
  )
  if (domainMatch?.[1]) {
    const candidate = isSafeHttpUrl(`https://${domainMatch[1]}`)
    if (candidate) {
      return {
        url: candidate,
        label: new URL(candidate).hostname,
        isSearchPage: false
      }
    }
  }

  // Well-known site names (e.g. "帮我打开 B 站" / "打开知乎")
  const compactLower = trimmed.replace(/\s+/g, '').toLowerCase()
  for (const site of KNOWN_SITES) {
    if (site.aliases.some((alias) => compactLower.includes(alias.replace(/\s+/g, '').toLowerCase()))) {
      return {
        url: site.url,
        label: site.label,
        isSearchPage: false
      }
    }
  }

  return undefined
}

export function shouldTriggerWebSearch(text: string): { readonly shouldSearch: boolean; readonly query: string } {
  const trimmed = text.trim()
  if (trimmed.length < 4) return { shouldSearch: false, query: '' }
  if (detectOpenWebIntent(trimmed)) return { shouldSearch: false, query: '' }
  if (extractHttpUrls(trimmed).length > 0) return { shouldSearch: false, query: '' }

  // Pure scheduling requests should stay fast and local unless clearly asking external knowledge
  if (SCHEDULE_ONLY_PATTERN.test(trimmed) && !WEB_SEARCH_CUE.test(trimmed)) {
    return { shouldSearch: false, query: '' }
  }
  if (SCHEDULE_TIME_ANCHOR.test(trimmed) && SCHEDULE_ACTION.test(trimmed) && !WEB_SEARCH_CUE.test(trimmed)) {
    return { shouldSearch: false, query: '' }
  }

  const looksLikeQuestion = /[?？]$/.test(trimmed) && trimmed.length >= 6 && !SCHEDULE_TIME_ANCHOR.test(trimmed)
  if (!WEB_SEARCH_CUE.test(trimmed) && !looksLikeQuestion) {
    return { shouldSearch: false, query: '' }
  }

  const query = trimmed
    .replace(/^(?:请|麻烦)?(?:帮我)?(?:上网|联网|在线)?(?:查一下|查询一下|查询|搜一下|搜索一下|搜索|看看|查查|告诉我)\s*/i, '')
    .replace(/[？?。！!]+$/g, '')
    .trim()

  return {
    shouldSearch: query.length >= 2,
    query
  }
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '
    })
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function resolveBingRedirectUrl(rawHref: string): string | undefined {
  const decodedHref = decodeHtmlEntities(rawHref).trim()
  const direct = isSafeHttpUrl(decodedHref)
  if (direct && !/^https?:\/\/(?:www\.|cn\.)?bing\.com\/ck\/a/i.test(direct)) {
    return direct
  }
  const uMatch = /[?&]u=a1([A-Za-z0-9_-]+)/.exec(decodedHref)
  if (uMatch?.[1]) {
    try {
      const b64 = uMatch[1].replace(/-/g, '+').replace(/_/g, '/')
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
      const binary = atob(padded)
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
      const target = new TextDecoder('utf-8').decode(bytes)
      const safe = isSafeHttpUrl(target)
      if (safe) return safe
    } catch {
      // fall through
    }
  }
  return direct
}

export function parseBingHtml(html: string, limit = 5): WebSearchResult[] {
  const results: WebSearchResult[] = []
  const seenUrls = new Set<string>()
  const blocks = html.match(/<li\b[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>[\s\S]*?<\/li>/gi) ?? []

  for (const block of blocks) {
    const linkMatch = /<h2[^>]*>[\s\S]*?<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block)
    if (!linkMatch) continue
    const url = resolveBingRedirectUrl(linkMatch[1] ?? '')
    const title = stripTags(linkMatch[2] ?? '')
    if (!url || !title || seenUrls.has(url)) continue

    const pMatches = Array.from(block.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
    const snippet = pMatches
      .map((m) => stripTags(m[1] ?? ''))
      .filter((s) => s.length > 0)
      .join(' ')
      .slice(0, 260)

    seenUrls.add(url)
    results.push({
      title: title.slice(0, 120),
      url,
      snippet,
      source: 'Bing'
    })
    if (results.length >= limit) break
  }

  return results
}

export function parseDuckDuckGoHtml(html: string, limit = 5): WebSearchResult[] {
  const results: WebSearchResult[] = []
  const seenUrls = new Set<string>()
  const linkMatches = Array.from(
    html.matchAll(/<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)
  )
  const snippetMatches = Array.from(
    html.matchAll(/<(?:a|div)\b[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi)
  )

  for (let i = 0; i < linkMatches.length; i += 1) {
    const match = linkMatches[i]!
    const rawHref = decodeHtmlEntities(match[1] ?? '')
    let resolved: string | undefined
    const uddg = /[?&]uddg=([^&]+)/.exec(rawHref)
    if (uddg?.[1]) {
      try {
        resolved = isSafeHttpUrl(decodeURIComponent(uddg[1]))
      } catch {
        resolved = undefined
      }
    }
    if (!resolved) {
      resolved = isSafeHttpUrl(rawHref)
    }
    const title = stripTags(match[2] ?? '')
    if (!resolved || !title || seenUrls.has(resolved)) continue

    seenUrls.add(resolved)
    const snippet = stripTags(snippetMatches[i]?.[1] ?? '').slice(0, 260)
    results.push({
      title: title.slice(0, 120),
      url: resolved,
      snippet,
      source: 'DuckDuckGo'
    })
    if (results.length >= limit) break
  }

  return results
}

export function extractReadableHtmlText(html: string, url: string, maxChars = 3200): WebPageSnapshot {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const title = stripTags(titleMatch?.[1] ?? '') || url
  const bodyHtml = html
    .replace(/<(script|style|noscript|svg|template|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
  const cleaned = decodeHtmlEntities(bodyHtml.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars)

  return {
    url,
    title: title.slice(0, 160),
    text: cleaned
  }
}
