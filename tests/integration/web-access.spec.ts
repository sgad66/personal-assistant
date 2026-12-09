import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppContext } from '../../src/main/app-context'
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
})
