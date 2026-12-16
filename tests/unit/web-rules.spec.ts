import { describe, expect, it } from 'vitest'
import {
  detectOpenWebIntent,
  extractHttpUrls,
  extractReadableHtmlText,
  isPrivateOrLocalHostname,
  isSafeFetchUrl,
  isSafeHttpUrl,
  parseBingHtml,
  parseDuckDuckGoHtml,
  parseToutiaoHtml,
  rankSearchResults,
  shouldTriggerWebSearch
} from '../../src/shared/web/rules'

describe('web rules', () => {
  it('keeps dated plans local without blocking explicit queries', () => {
    for (const text of [
      '2027年2月28日上午十点在图书馆参加读书会',
      '2028年2月29日上午十点在图书馆开项目复盘会',
      '2027年2月29日上午十点在图书馆参加读书会',
      '2027-02-28 10:00 参加读书会',
      '2027年2月28日上午九点讨论最新版本'
    ]) expect(shouldTriggerWebSearch(text).shouldSearch, text).toBe(false)
    for (const text of [
      '联网搜索2027年2月28日上午十点在图书馆参加读书会',
      '查一下2027年2月28日上午十点在图书馆参加读书会的条件',
      '2027年北京有哪些展会'
    ]) expect(shouldTriggerWebSearch(text).shouldSearch, text).toBe(true)
  })

  it('validates safe HTTP(S) URLs and blocks private/local SSRF targets', () => {
    expect(isSafeHttpUrl('https://www.bilibili.com')).toBe('https://www.bilibili.com/')
    expect(isSafeHttpUrl('javascript:alert(1)')).toBeUndefined()
    expect(isSafeHttpUrl('file:///C:/Windows/win.ini')).toBeUndefined()

    expect(isPrivateOrLocalHostname('localhost')).toBe(true)
    expect(isPrivateOrLocalHostname('127.0.0.1')).toBe(true)
    expect(isPrivateOrLocalHostname('192.168.1.10')).toBe(true)
    expect(isPrivateOrLocalHostname('10.0.0.5')).toBe(true)
    expect(isPrivateOrLocalHostname('169.254.169.254')).toBe(true)
    expect(isPrivateOrLocalHostname('172.16.4.2')).toBe(true)
    expect(isPrivateOrLocalHostname('www.bing.com')).toBe(false)

    expect(isSafeFetchUrl('http://127.0.0.1:38517/snapshot')).toBeUndefined()
    expect(isSafeFetchUrl('https://github.com/openai')).toBe('https://github.com/openai')
    for (const host of ['localhost.', 'example.localhost.', '[::]', '[::ffff:192.168.1.10]', '[::ffff:7f00:1]', '100.127.255.255', '0.12.34.56']) {
      expect(isSafeFetchUrl('http://' + host)).toBeUndefined()
    }
    expect(isPrivateOrLocalHostname('::ffff:8.8.8.8')).toBe(false)
    expect(isPrivateOrLocalHostname('2606:4700::1111')).toBe(false)
  })

  it('extracts deduplicated HTTP(S) URLs cleanly without trailing punctuation', () => {
    const text = '请看 https://github.com/electron/electron，还有 https://jcc.qq.com/。重复 https://github.com/electron/electron'
    expect(extractHttpUrls(text)).toEqual([
      'https://github.com/electron/electron',
      'https://jcc.qq.com/'
    ])
    expect(extractHttpUrls('预报 https://example.org/forecast?lat=40&lon=116。')).toEqual([
      'https://example.org/forecast?lat=40&lon=116'
    ])
  })

  it('detects direct open-website and search-in-browser commands', () => {
    const bili = detectOpenWebIntent('帮我打开 B 站')
    expect(bili).toMatchObject({ url: 'https://www.bilibili.com', label: '哔哩哔哩', isSearchPage: false })

    const explicit = detectOpenWebIntent('打开 https://github.com/trending')
    expect(explicit?.url).toBe('https://github.com/trending')

    const searchOpen = detectOpenWebIntent('打开网页搜索 金铲铲 S19 史密奇')
    expect(searchOpen?.isSearchPage).toBe(true)
    expect(searchOpen?.url).toContain('cn.bing.com/search?q=')

    expect(detectOpenWebIntent('帮我总结这个网页 https://example.com/post')).toBeUndefined()
  })

  it('reads original publisher URLs from Toutiao and gives other relevant sites room', () => {
    const wrapper = 'https://article.zlink.toutiao.com/J4dQM?h5_url=' + encodeURIComponent('https://publisher.example/guide')
    const href = '/search/jump?url=' + encodeURIComponent(wrapper)
    const card = `<a class="h3 l-card-title" href="${href}">海洋研究</a><a href="${href}">实地调查资料</a>`
    const parsed = parseToutiaoHtml(card, 3)
    expect(parsed[0]).toMatchObject({ url: 'https://publisher.example/guide', snippet: '实地调查资料' })
    const sameSite = ['a','b','c'].map(id => ({ ...parsed[0]!, url: 'https://same.example/' + id }))
    const ranked = rankSearchResults('海洋研究', [...sameSite, ...parsed], 3)
    expect(ranked.map(r => r.url)).toEqual([sameSite[0]!.url, sameSite[1]!.url, parsed[0]!.url])
  })

  it('triggers web search for live/game/external knowledge and skips pure schedules', () => {
    const gameQuery = shouldTriggerWebSearch('《金铲铲之战》S19 史密奇的解锁条件是什么')
    expect(gameQuery.shouldSearch).toBe(true)
    expect(gameQuery.query).toContain('史密奇')

    const explicitSearch = shouldTriggerWebSearch('联网查一下今天北京天气')
    expect(explicitSearch.shouldSearch).toBe(true)

    const pureSchedule = shouldTriggerWebSearch('提醒我明天下午三点开项目例会')
    expect(pureSchedule.shouldSearch).toBe(false)
  })

  it('parses Bing HTML, DuckDuckGo HTML, and readable page text', () => {
    const bingHtml = `
      <ol id="b_results">
        <li class="b_algo">
          <h2><a href="https://jcc.qq.com/guide/1">金铲铲 S19 史密奇解锁条件</a></h2>
          <div class="b_caption"><p>在 S19 赛季中需要登场 3 位炼金男爵并完成黑市交易即可解锁。</p></div>
        </li>
      </ol>
    `
    const bing = parseBingHtml(bingHtml)
    expect(bing).toHaveLength(1)
    expect(bing[0]).toMatchObject({
      title: '金铲铲 S19 史密奇解锁条件',
      url: 'https://jcc.qq.com/guide/1',
      source: 'Bing'
    })

    const ddgHtml = `
      <a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdoc">示例文档 &amp; 指南</a>
      <a class="result__snippet">这是正文摘要内容。</a>
    `
    const ddg = parseDuckDuckGoHtml(ddgHtml)
    expect(ddg).toHaveLength(1)
    expect(ddg[0]?.url).toBe('https://example.com/doc')
    expect(ddg[0]?.title).toBe('示例文档 & 指南')

    const page = extractReadableHtmlText(
      '<html><head><title>测试页面 - Wiki</title><script>alert(1)</script></head><body><h1>标题</h1><p>这里是正文内容。</p></body></html>',
      'https://example.com'
    )
    expect(page.title).toBe('测试页面 - Wiki')
    expect(page.text).toContain('这里是正文内容。')
    expect(page.text).not.toContain('alert(1)')
  })

  it('includes main content after the end of a nested article', () => {
    const page = extractReadableHtmlText(
      '<main><article><p>First paragraph of the story.</p></article><p>Rest of the main story.</p></main><footer>Site footer</footer>',
      'https://example.com'
    )
    expect(page.text).toContain('Rest of the main story.')
    expect(page.text).not.toContain('Site footer')
  })
})
