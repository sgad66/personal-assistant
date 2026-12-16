export interface CurrentWeather {
  readonly city: string
  readonly condition: string
  readonly temperature: number
  readonly at: number
  readonly severe?: string
}

export interface WebSettings {
  readonly enabled: boolean
  readonly weatherCity?: string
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
  /(?:查一下|查询|搜一下|搜索|网上搜|联网|实时|最新|今日|今天天气|天气|新闻|热搜|股价|汇率|价格|多少钱|版本|更新|攻略|解锁|条件|机制|羁绊|出装|阵容|官网|排名|榜单|哪里买|怎么去|S\d{1,2}|202[5-9])/i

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
  const host = hostname.trim().toLowerCase().replace(/\.+$/, '').replace(/^\[|\]$/g, '')
  if (!host) return true
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === 'local' ||
    host === 'internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true
  }
  if (host.includes(':')) {
    try {
      // Canonicalize both expanded IPv6 and embedded dotted IPv4.
      const ip = new URL('http://[' + host + ']').hostname.slice(1, -1)
      const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(ip)
      if (mapped) {
        const upper = Number.parseInt(mapped[1]!, 16)
        const lower = Number.parseInt(mapped[2]!, 16)
        return isPrivateOrLocalHostname([upper >> 8, upper & 255, lower >> 8, lower & 255].join('.'))
      }
      // Only global unicast. Exclude special-use space and 6to4.
      return !/^[23][\da-f]{3}:/.test(ip) ||
        /^2001:(?::|[\da-f]{1,2}:|1[\da-f]{2}:)/.test(ip) ||
        /^2001:db8:|^2002:|^3fff:/.test(ip)
    } catch {
      return true
    }
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!ipv4) return false
  const a = Number(ipv4[1])
  const b = Number(ipv4[2])
  const c = Number(ipv4[3])
  if (a === 127 || a === 10 || a === 0 || a >= 224) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && ((b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) return true
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true
  if (a === 203 && b === 0 && c === 113) return true
  return false
}

export function isSafeFetchUrl(raw: string): string | undefined {
  const safe = isSafeHttpUrl(raw)
  if (!safe) return undefined
  try {
    const parsed = new URL(safe)
    if (parsed.username || parsed.password || isPrivateOrLocalHostname(parsed.hostname)) return undefined
    return safe
  } catch {
    return undefined
  }
}

export function extractHttpUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"'`\])）}，。、；！？\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+/gi) ?? []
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
  if (SCHEDULE_ONLY_PATTERN.test(trimmed) && !/(?:联网|上网|搜一下|搜索)/.test(trimmed)) {
    return { shouldSearch: false, query: '' }
  }
  if (SCHEDULE_TIME_ANCHOR.test(trimmed) && SCHEDULE_ACTION.test(trimmed) && !/(?:联网|上网|搜一下|搜索)/.test(trimmed)) {
    return { shouldSearch: false, query: '' }
  }

  // A calendar year inside a complete date is not a request for current information.
  const withoutDates = trimmed.replace(/\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}[日号]?/g, ' ')
  if (withoutDates !== trimmed && !/(?:联网|上网|搜一下|搜索|查一下|查询|请问|怎么|哪些|什么|[?？])/.test(trimmed) &&
      /(?:参加|讨论|开.{0,10}会|复习|评审|培训|上课|值班|安排|提醒我)/.test(trimmed)) {
    return { shouldSearch: false, query: '' }
  }
  if (!WEB_SEARCH_CUE.test(withoutDates)) {
    return { shouldSearch: false, query: '' }
  }

  const query = trimmed
    .replace(/^(?:请问|麻烦|请)?(?:你)?(?:能不能|能否|可以|能)?(?:帮我)?(?:上网|联网|在线)?(?:查一下|查询一下|查询|搜一下|搜索一下|搜索|看看|查查|告诉我)\s*/i, '')
    .replace(/[？?。！!]+$/g, '')
    .replace(/(?:里面|之中|中)?(?:都)?(?:有哪些|有什么|包括哪些)/g, ' ')
    .replace(/(?:是什么|怎么样|吗|呢)$/g, '')
    .replace(/([sS]\d{1,2})(?:赛季)?/g, ' $1 ')
    .replace(/\s+/g, ' ')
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

export function parseSoHtml(html: string, limit = 8): WebSearchResult[] {
  const results: WebSearchResult[] = []
  for (const card of html.split(/<div\b(?=[^>]*class=["'][^"']*\bg-card\b)/i).slice(1)) {
    const href = /\bdata-pcurl="([^"]+)"/i.exec(card.split('>', 1)[0]!)?.[1]
    const url = href && isSafeFetchUrl(decodeHtmlEntities(href))
    const heading = /<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(card)?.[1]
    if (!url || !heading) continue
    const title = stripTags(heading.replace(/<\/?em>/gi, ''))
    const summary = /<p\b[^>]*class="[^"]*\bsummary\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(card)?.[1] ?? ''
    if (!title || !summary) continue
    results.push({ title, url, snippet: stripTags(summary.replace(/<\/?b>/gi, '')).slice(0, 320), source: '360搜索' })
    if (results.length >= limit) return results
  }
  for (const match of html.matchAll(/<li\b[^>]*class="res-list\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi)) {
    const block = match[1]!
    const link = /<h3\b[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(block)
    if (!link) continue
    const href = /\bdata-mdurl="([^"]+)"/i.exec(link[1]!)?.[1]
    const url = href && isSafeFetchUrl(decodeHtmlEntities(href))
    const title = stripTags(link[2]!.replace(/<\/?em>/gi, ''))
    if (!url || !title) continue
    if (new URL(url).searchParams.has('q') && /视频大全|搜索结果/.test(title)) continue
    const desc = /<p\b[^>]*class="res-desc[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ?? ''
    results.push({ title, url, snippet: stripTags(desc.replace(/<\/?em>/gi, '')).slice(0, 320), source: '360搜索' })
    if (results.length >= limit) break
  }
  return results
}

export function parseToutiaoHtml(html: string, limit: number): WebSearchResult[] {
  const results: WebSearchResult[] = []
  const anchors = /<a\b([^>]*\bl-card-title\b[^>]*)>([\s\S]*?)<\/a>/gi
  for (const match of html.matchAll(anchors)) {
    const href = /\bhref="([^"]+)"/i.exec(match[1]!)?.[1]
    if (!href) continue
    try {
      const link = new URL(decodeHtmlEntities(href), 'https://so.toutiao.com')
      if (link.pathname !== '/search/jump') continue
      const target = new URL(link.searchParams.get('url') ?? '')
      const url = isSafeFetchUrl(target.hostname === 'article.zlink.toutiao.com'
        ? target.searchParams.get('h5_url') ?? '' : target.href)
      const title = stripTags(match[2]!)
      if (!url || !title) continue
      // The summary immediately follows the title and points to the same destination.
      const nextAnchor = /^\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(
        html.slice(match.index! + match[0].length, match.index! + match[0].length + 12000)
      )
      const snippet = nextAnchor?.[1] === href ? stripTags(nextAnchor[2]!).slice(0, 320) : ''
      results.push({ url, title: title.slice(0, 160), snippet, source: '头条搜索' })
      if (results.length >= limit) break
    } catch {
      continue
    }
  }
  return results
}

// Adjacent character pairs keep Chinese names meaningful even without word boundaries.
function searchTerms(text: string): string[] {
  const terms = new Set<string>()
  for (const word of text.toLowerCase().match(/[\u3400-\u9fff]+|[a-z0-9]+/g) ?? []) {
    if (/^[a-z0-9]/.test(word) || word.length === 1) terms.add(word)
    else for (let i = 1; i < word.length; i++) terms.add(word.slice(i - 1, i + 1))
  }
  return [...terms]
}

export function rankSearchResults(query: string, results: WebSearchResult[], limit: number): WebSearchResult[] {
  const terms = searchTerms(query)
  const season = /s\d{1,2}\b/i.exec(query)?.[0].toLowerCase()
  const ranked = results.map(item => {
    const title = item.title.toLowerCase().replace(/\s/g, '')
    const text = title + ' ' + item.snippet.toLowerCase().replace(/\s/g, '')
    const matches = terms.filter(term => text.includes(term))
    const otherSeason = season && /s\d{1,2}/.test(title) && !title.match(/s\d{1,2}/g)?.includes(season)
    const score = matches.length + matches.filter(term => title.includes(term)).length
    return { item, score: !otherSeason && matches.length >= Math.ceil(terms.length * 0.4) ? score : 0 }
  })
  const seenUrls = new Set<string>()
  const hosts = new Map<string, number>()
  const preferred: WebSearchResult[] = []
  const remaining: WebSearchResult[] = []
  for (const { item, score } of ranked.sort((a, b) => b.score - a.score)) {
    if (score <= 0 || !isSafeFetchUrl(item.url)) continue
    const key = new URL(item.url)
    key.hash = ''
    for (const name of [...key.searchParams.keys()]) {
      if (/^utm_|^(fbclid|gclid)$/i.test(name)) key.searchParams.delete(name)
    }
    if (seenUrls.has(key.href)) continue
    seenUrls.add(key.href)
    const host = key.hostname.replace(/^www\./, '')
    const count = hosts.get(host) ?? 0
    hosts.set(host, count + 1)
    if (count < 2) preferred.push(item)
    else remaining.push(item)
  }
  return [...preferred, ...remaining].slice(0, limit)
}

export function extractReadableHtmlText(html: string, url: string, maxChars = 3200): WebPageSnapshot {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const title = stripTags(titleMatch?.[1] ?? '') || url
  const bodyHtml = (/<(article|main)\b[^>]*>([\s\S]+?)<\/\1>/i.exec(html)?.[2] ?? html)
    .replace(/<(script|style|noscript|svg|template|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
  const cleaned = decodeHtmlEntities(bodyHtml.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, maxChars)

  return {
    url,
    title: title.slice(0, 160),
    text: cleaned
  }
}
