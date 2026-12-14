import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppContext } from '../../src/main/app-context'
import { WebAccessService } from '../../src/main/web/web-service'
import { at } from '../helpers/harness'

describe('Desktop WebAccessService and Conversation integration', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('opens requested websites via desktop openExternalUrl and persists assistant record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-web-open-'))
    dirs.push(dir)
    const opened: string[] = []

    const ctx = createAppContext({
      userDataDir: dir,
      clock: () => at(2026, 4, 10, 10, 0),
      openExternalUrl: (url) => {
        opened.push(url)
      },
      webFetcher: (async () => new Response('', { status: 200 })) as unknown as typeof fetch
    })

    const res = await ctx.conversation.submit({
      clientMessageId: 'web-open-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '帮我打开 B 站' }]
    })

    expect(opened).toEqual(['https://www.bilibili.com/'])
    expect(res.ok).toBe(true)
    if (!res.ok) throw new Error('expected ok result')
    expect(res.data.state).toBe('idle')
    expect(res.data.assistantMessage.content).toContain('https://www.bilibili.com')
    expect(res.data.assistantMessage.sourceLabel).toBe('网页打开')
  })

  it('performs real-time web search and webpage reading in local mode cleanly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-web-search-'))
    dirs.push(dir)

    const fakeFetch = (async (input: string | URL) => {
      const url = String(input)
      if (url.includes('cn.bing.com/search')) {
        return new Response(
          `
          <ol id="b_results">
            <li class="b_algo">
              <h2><a href="https://jcc.qq.com/s19/smeech">金铲铲 S19 史密奇解锁条件全解</a></h2>
              <div class="b_caption"><p>史密奇需要在 3-5 前累计获得 150 点炼金能量即可解锁。</p></div>
            </li>
          </ol>
          `,
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
      }
      if (url === 'https://example.com/article') {
        return new Response(
          '<html><head><title>深度长文标题</title></head><body><main><p>文章核心结论：本地代理通过实时检索补全外部知识。</p></main></body></html>',
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
      }
      return new Response('not found', { status: 404 })
    }) as unknown as typeof fetch

    const ctx = createAppContext({
      userDataDir: dir,
      clock: () => at(2026, 4, 10, 11, 0),
      modelsDir: join(dir, 'models'),
      webFetcher: fakeFetch
    })

    const searchRes = await ctx.conversation.submit({
      clientMessageId: 'web-search-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '《金铲铲之战》S19 史密奇的解锁条件是什么？' }]
    })
    expect(searchRes.ok).toBe(true)
    if (!searchRes.ok) throw new Error('expected search ok result')
    expect(searchRes.data.assistantMessage.content).toContain('金铲铲 S19 史密奇解锁条件全解')
    expect(searchRes.data.assistantMessage.content).toContain('https://jcc.qq.com/s19/smeech')
    expect(searchRes.data.assistantMessage.sourceLabel).toBe('联网检索')

    const readRes = await ctx.conversation.submit({
      clientMessageId: 'web-read-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '帮我读取并总结 https://example.com/article' }]
    })
    expect(readRes.ok).toBe(true)
    if (!readRes.ok) throw new Error('expected read ok result')
    expect(readRes.data.assistantMessage.content).toContain('深度长文标题')
    expect(readRes.data.assistantMessage.content).toContain('实时检索补全外部知识')
    expect(readRes.data.assistantMessage.sourceLabel).toBe('网页读取')
  })

  it('paginates, removes tracking duplicates and replaces unreadable pages in desktop chat', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-web-depth-'))
    dirs.push(dir)
    const opened: string[] = []
    const ctx = createAppContext({
      userDataDir: dir, modelsDir: join(dir, 'models'),
      webFetcher: async input => {
        const url = new URL(String(input))
        if (url.hostname === 'cn.bing.com') {
          const start = url.searchParams.has('first') ? 8 : 0
          const html = Array.from({ length: 10 }, (_, i) => {
            const idx = i + start
            return `<li class="b_algo"><h2><a href="https://site${idx}.example/guide?utm_source=${start}">海洋研究报告 ${idx}</a></h2></li>`
          }).join('')
          return new Response(html)
        }
        if (!url.hostname.endsWith('.example')) return new Response('', { status: 503 })
        opened.push(url.hostname)
        if (url.hostname === 'site0.example') return new Response('', { status: 404 })
        return new Response(`<main>研究资料来自 ${url.hostname}</main>`)
      }
    })
    const turn = await ctx.conversation.submit({
      clientMessageId: 'web-depth', modality: 'text', parts: [{ kind: 'text', text: '搜索海洋研究报告' }]
    })
    expect(turn.ok && turn.data.assistantMessage.content).toContain('16. 海洋研究报告 15')
    expect(turn.ok && turn.data.assistantMessage.content).toContain('研究资料来自 site8.example')
    expect(opened).toHaveLength(9)
  })

  it('persists WebSettings toggle and blocks SSRF fetches against private networks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-web-settings-'))
    dirs.push(dir)

    const ctx = createAppContext({
      userDataDir: dir,
      webFetcher: (async () => new Response('<html />', { status: 200 })) as unknown as typeof fetch
    })

    expect(ctx.web.getSettings().enabled).toBe(true)
    const updated = ctx.web.setSettings({ enabled: false })
    expect(updated.enabled).toBe(false)
    expect(await ctx.web.search('今日新闻')).toEqual([])

    const reenabled = ctx.web.setSettings({ enabled: true })
    expect(reenabled.enabled).toBe(true)
    expect(await ctx.web.fetchPage('http://127.0.0.1:38517/health')).toBeUndefined()
  })

  it('resolves tomorrow in Beijing and ignores a same-name town outside the requested city', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-web-weather-'))
    dirs.push(dir)
    let forecastUrl: URL | undefined
    const ctx = createAppContext({
      userDataDir: dir,
      modelsDir: join(dir, 'models'),
      clock: () => Date.parse('2026-12-10T16:15:00Z'),
      webFetcher: async input => {
        const url = new URL(String(input))
        if (url.hostname === 'geocoding-api.open-meteo.com') {
          expect(url.searchParams.get('name')).toBe('沙河')
          const place = { name: '沙河', latitude: 40.12, longitude: 116.26, timezone: 'Asia/Shanghai' }
          return Response.json({ results: [{ ...place, admin1: '河北省', latitude: 36 }, { ...place, admin1: '北京市' }] })
        }
        forecastUrl = url
        return Response.json({ daily: { time: ['2026-12-12'], weather_code: [2], temperature_2m_min: [-7], temperature_2m_max: [1] } })
      }
    })
    const response = await ctx.conversation.submit({
      clientMessageId: 'weather-beijing', modality: 'text',
      parts: [{ kind: 'text', text: '你能告诉我明天北京沙河区的天气吗' }]
    })
    expect(response.ok && response.data.state).toBe('idle')
    expect(response.ok && response.data.assistantMessage.content).toContain('局部多云，最低 -7°C，最高 1°C')
    expect(forecastUrl?.searchParams.get('latitude')).toBe('40.12')
    expect(forecastUrl?.searchParams.get('start_date')).toBe('2026-12-12')
  })

  it('uses only the saved city for current weather, respects web opt-out and ignores stale or missing reports', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-weather-current-'))
    dirs.push(dir)
    const now = at(2026, 12, 14, 8, 10)
    const calls: URL[] = []
    const current = { time: now / 1000 - 600, weather_code: 95, temperature_2m: 12.5, wind_gusts_10m: 48 }
    const fetcher: typeof fetch = async input => {
      const url = new URL(String(input))
      calls.push(url)
      if (url.hostname.startsWith('geocoding-')) {
        const city = { name: '北京', latitude: 39.9, longitude: 116.4, timezone: 'Asia/Shanghai' }
        return Response.json({ results: [
          { ...city, feature_code: 'PPL', admin1: '四川', latitude: 30 },
          { ...city, feature_code: 'PPLC', admin1: '北京市' }
        ] })
      }
      return Response.json({ current })
    }
    const options = { userDataDir: dir, fetcher }
    const web = new WebAccessService(options)
    await expect(web.currentWeather(now)).rejects.toThrow('设置天气城市')
    expect(() => web.setSettings({ weatherCity: '北京;http://localhost' })).toThrow()
    web.setSettings({ weatherCity: '北京市' })
    web.setSettings({ enabled: false })
    await expect(web.currentWeather(now)).rejects.toThrow('开启')
    expect(calls).toHaveLength(0)
    const restored = new WebAccessService(options)
    expect(restored.getSettings()).toEqual({ enabled: false, weatherCity: '北京市' })
    restored.setSettings({ enabled: true })
    await expect(restored.currentWeather(now)).resolves.toMatchObject({ severe: '雷暴', temperature: 12.5 })
    expect(calls[0].searchParams.get('name')).toBe('北京')
    expect(calls[1].searchParams.get('latitude')).toBe('39.9')
    expect(calls[1].searchParams.get('current')).toContain('weather_code')
    expect(calls[1].searchParams.has('daily')).toBe(false)
    const ctx = createAppContext({ userDataDir: dir, webFetcher: fetcher, clock: () => now })
    const turn = await ctx.conversation.submit({
      clientMessageId: 'current', modality: 'text', parts: [{ kind: 'text', text: '现在天气怎么样？' }]
    })
    expect(turn.ok && turn.data.assistantMessage.content).toContain('北京市现在雷暴')
    await expect(restored.weather('北京现在的天气', now)).resolves.toContain('北京现在雷暴')
    current.weather_code = 0
    await expect(restored.currentWeather(now)).resolves.toMatchObject({ condition: '晴', severe: undefined })
    current.wind_gusts_10m = 80
    await expect(restored.currentWeather(now)).resolves.toMatchObject({ severe: '强阵风' })
    await expect(restored.currentWeather(now + 3600000)).rejects.toThrow('最新天气')
    current.weather_code = -1
    await expect(restored.currentWeather(now)).rejects.toThrow('最新天气')
    restored.setSettings({ weatherCity: '' })
    expect(new WebAccessService(options).getSettings()).toEqual({ enabled: true })
  })

  it('validates each redirect and stops after five hops', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-web-redirect-'))
    dirs.push(dir)
    const paths: string[] = []
    const web = new WebAccessService({
      userDataDir: dir,
      fetcher: async (input, init) => {
        expect(init?.redirect).toBe('manual')
        const path = new URL(String(input)).pathname
        paths.push(path)
        if (path === '/start') return new Response(null, { status: 302, headers: { location: '/stop' } })
        if (path === '/stop') return new Response(null, { status: 302, headers: { location: 'http://localhost./' } })
        return new Response(null, { status: 302, headers: { location: '/loop' } })
      }
    })
    expect(await web.fetchPage('https://example.com/start')).toBeUndefined()
    expect(paths).toEqual(['/start', '/stop'])
    paths.length = 0
    expect(await web.fetchPage('https://example.com/loop')).toBeUndefined()
    expect(paths).toHaveLength(6)
  })

  it('cancels an oversized HTML stream while keeping readable text from the start', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-web-stream-'))
    dirs.push(dir)
    let cancelled = false
    const web = new WebAccessService({
      userDataDir: dir,
      fetcher: async () => new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('<main>已保留的正文。</main>' + '字'.repeat(400_000)))
        },
        cancel() { cancelled = true }
      }), { headers: { 'content-type': 'text/html' } })
    })
    expect((await web.fetchPage('https://example.com'))?.text).toContain('已保留的正文')
    expect(cancelled).toBe(true)
  })
})
