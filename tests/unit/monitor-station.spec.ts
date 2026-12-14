import { expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WeRead } from '../../src/main/connectors/weread'
import { ConnectorService, parseRepository } from '../../src/main/connectors/connector-service'
import { repositoryFeed, repoEvent } from '../../src/shared/monitor-source'
import { fetchPublicUrl } from '../../src/main/web/public-fetch'

vi.mock('../../src/main/web/public-fetch', () => ({
  fetchPublicUrl: vi.fn(),
  readLimitedText: (response: Response) => response.text()
}))

it('识别公开仓库和事件，Issue 排除 PR', () => {
  expect(() => repositoryFeed('https://example.com/x/y', 'issues')).toThrow()
  const feed = repositoryFeed('https://github.com/owner/repo.git', 'issues')
  expect(repoEvent(feed.url)).toBe('issues')
  const row = { html_url: 'https://github.com/owner/repo/issues/1', title: '更新', number: 1 }
  expect(parseRepository(JSON.stringify([row, { ...row, pull_request: {} }]), 'issues')).toHaveLength(1)
  expect(parseRepository(JSON.stringify([row]), 'pulls')[0].title).toBe('#1 更新')
  expect(parseRepository(JSON.stringify([{...row, tag_name: 'v1'}]), 'releases')[0].title).toBe('v1')
})

it('编辑订阅只在确认更换来源后重建记录，公众号备注独立于登录身份', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-edit-'))
  const service = new ConnectorService({ userDataDir, ingest: vi.fn() })
  try {
    const repo = repositoryFeed('dev/test', 'releases')
    const id = service.addFeed(repo).view.feeds[0].id
    const other = repositoryFeed('org/app', 'issues')
    service.addFeed(other)
    vi.mocked(fetchPublicUrl).mockResolvedValueOnce({ url: repo.url, response: Response.json([
      { tag_name: 'v1', html_url: 'https://github.com/dev/test/releases/tag/v1' }
    ]) })
    const initial = (await service.checkFeeds(id)).view.feeds[0]
    expect(initial.updates?.[0]?.title).toBe('v1')
    const edit = { kind: 'feed', id, ...repo, keywords: '公开，测试', reset: false }
    expect((await service.editSource(edit)).view.feeds[0]).toEqual({ ...initial, keywords: ['公开', '测试'] })
    const commits = repositoryFeed('dev/test', 'commits')
    expect((await service.editSource({ ...edit, ...commits })).ok).toBe(false)
    expect((await service.editSource({ ...edit, ...other, reset: true })).ok).toBe(false)
    expect((await service.editSource({ ...edit, url: 'file:///test', reset: true })).ok).toBe(false)
    expect(service.view().feeds[0].updates).toEqual(initial.updates)
    const changed = await service.editSource({ ...edit, ...commits, reset: true })
    expect(changed.ok).toBe(true)
    expect(changed.view.feeds[0]).toMatchObject({ ...commits, received: 0, keywords: [] })
    expect(changed.view.feeds[0].lastSyncAt).toBeUndefined()
    const account = service.view().weReadAccounts[0]
    const note = { kind: 'publisher', id: account.id, alias: '校内通知' }
    expect((await service.editSource({ ...note, name: '改名' })).ok).toBe(false)
    expect((await service.editSource(note)).ok).toBe(true)
    const restored = new ConnectorService({ userDataDir, ingest: vi.fn() })
    try {
      expect(restored.view().weReadAccounts[0]).toEqual({ ...account, alias: '校内通知' })
      expect(restored.view().feeds[0]).toMatchObject({ ...commits, received: 0, updates: [] })
      expect(restored.view().feeds).toHaveLength(2)
    } finally { restored.stop() }
  } finally {
    service.stop()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})

it('公众号 RSS 在整站检查时缓存最新一条，普通网页不返回旧结果', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-rss-'))
  const ingest = vi.fn()
  const service = new ConnectorService({ userDataDir, ingest })
  try {
    const url = 'https://example.org/feed'
    const rss = '<rss><channel><item><title>旧文章</title><pubDate>2025-01-01</pubDate><link>https://mp.weixin.qq.com/s/old</link></item><item><title>新文章</title><pubDate>2025-02-01</pubDate><link>https://mp.weixin.qq.com/s/test</link></item></channel></rss>'
    vi.mocked(fetchPublicUrl).mockClear()
    vi.mocked(fetchPublicUrl).mockResolvedValueOnce({ url, response: new Response(rss) })
    const id = service.addFeed({ url, wechat: true }).view.feeds[0].id
    expect(fetchPublicUrl).not.toHaveBeenCalled()
    const first = (await service.checkFeeds()).view
    expect(first.articles[id]).toEqual({ ok: true, title: '新文章', link: 'https://mp.weixin.qq.com/s/test', time: Date.parse('2025-02-01') })
    expect(first.stationUnread).toBeUndefined()
    vi.mocked(fetchPublicUrl).mockResolvedValueOnce({ url, response: new Response(rss.replace('/test', '/next')) })
    expect((await service.checkFeeds()).view.stationUnread).toBeTruthy()
    expect(ingest).not.toHaveBeenCalled()
    vi.mocked(fetchPublicUrl).mockResolvedValueOnce({ url, response: new Response('<html>登录</html>') })
    expect((await service.latestWechat(id)).ok).toBe(false)
  } finally {
    service.stop()
    rmSync(userDataDir, {recursive: true, force: true})
  }
})

it('每次按北邮目录取最新一篇，拒绝其他账号，断开后需重新扫码', async () => {
  const reader = new WeRead()
  const api = vi.fn()
  vi.stubGlobal('fetch', api)
  vi.mocked(fetchPublicUrl).mockImplementation(async url => ({
    url, response: new Response('var biz = "MjM5OTg4ODIxNA=="; var ct = "1700000089";')
  }))
  const reply = (value: unknown) => api.mockResolvedValueOnce(Response.json(value))
  function list(n: number, name = '北京邮电大学') {
    const reviewId = 'MP_WXS_2399888214_' + n
    reply({ data: [{reviewId: 'MP_WXS_2399888214_old', createTime: 1}, {reviewId, createTime: n}] })
    reply({ reviewId, review: { mpInfo: { mp_name: name, doc_url: 'https://mp.weixin.qq.com/s/item' + n,
      title: '文章' + n, time: 1700000000 + n } } })
  }
  try {
    reply({ signature: 'test', timeStamp: 100 })
    reply({ uuid: 'example', qrcode: { qrcodebase64: 'YQ==' } })
    expect(await reader.latest()).toMatchObject({ ok: false, qr: expect.any(String) })
    reply({ wx_errcode: 405, wx_code: 'example' })
    reply({ vid: 42, accessToken: 'example' })
    reply({ errcode: 0 })
    list(2)
    expect(await reader.action('confirm')).toEqual({ ok: true, title: '文章2', link: 'https://mp.weixin.qq.com/s/item2', time: 1700000089000 })
    list(3)
    expect(await reader.latest()).toMatchObject({ ok: true, title: '文章3' })
    list(4, '其他账号')
    expect(await reader.latest()).toMatchObject({ ok: false })
    api.mockResolvedValueOnce(Response.json({ errcode: -2041 }, { status: 499 }))
    expect(await reader.latest()).toMatchObject({ ok: false, message: expect.stringContaining('-2041') })
    await reader.action('disconnect')
    expect(await reader.action('status')).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
}, 15000)

it('手动模式不自动轮询，添加普通源只检查一次，点击只检查指定来源', async () => {
  vi.useFakeTimers()
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-manual-'))
  const options = { userDataDir, ingest: vi.fn() }
  const initial = new ConnectorService(options)
  const repo = repositoryFeed('a/b', 'pulls')
  const id = initial.addFeed(repo).view.feeds[0].id
  initial.addFeed({ url: 'https://github.com/a/b/releases.atom' })
  initial.stop()
  const service = new ConnectorService(options)
  try {
    const fetch = vi.mocked(fetchPublicUrl).mockClear()
    fetch.mockImplementation(async url => ({ response: Response.json([]), url }))
    service.start()
    await vi.advanceTimersByTimeAsync(910000)
    expect(fetch).not.toHaveBeenCalled()
    const rss = 'https://example.org/feed'
    service.addFeed({ url: rss })
    await vi.advanceTimersByTimeAsync(910000)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([rss])
    await service.checkFeeds(id)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([rss, 'https://api.github.com/repos/a/b/pulls?state=open&per_page=30&page=1'])
  } finally {
    service.stop()
    vi.useRealTimers()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})

it('按设置轮询，重启沿用上次检查时间，切回手动清除定时器，未登录不启动扫码', async () => {
  vi.useFakeTimers()
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-poll-'))
  const options = { userDataDir, ingest: vi.fn() }
  let service = new ConnectorService(options)
  try {
    const fetch = vi.mocked(fetchPublicUrl).mockClear()
    fetch.mockImplementation(async url => ({ response: Response.json([]), url }))
    const qr = vi.spyOn(service.weRead, 'latest')
    service.addFeed(repositoryFeed('a/b', 'commits'))
    service.start()
    const set = (intervalMinutes: number) => service.setStation({ intervalMinutes, notification: 'app' }).ok
    expect(set(1)).toBe(false)
    expect(service.setStation({ intervalMinutes: 15, notification: 'invalid' }).ok).toBe(false)
    expect(set(15)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(qr).not.toHaveBeenCalled()
    let count = 1
    for (const minutes of [15, 60, 1440]) {
      expect(set(minutes)).toBe(true)
      await vi.advanceTimersByTimeAsync(minutes * 60_000 - 1)
      expect(fetch).toHaveBeenCalledTimes(count)
      if (minutes === 1440) {
        service.stop()
        service = new ConnectorService(options)
        expect(service.view().station).toEqual({ intervalMinutes: 1440, notification: 'app' })
        service.start()
      }
      await vi.advanceTimersByTimeAsync(1)
      expect(fetch).toHaveBeenCalledTimes(++count)
    }
    expect(set(0)).toBe(true)
    await vi.advanceTimersByTimeAsync(2 * 86400_000)
    expect(fetch).toHaveBeenCalledTimes(count)
  } finally {
    service.stop()
    vi.useRealTimers()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})

it('首次同步、未变化、请求失败都不弹窗，合并通知且旧页面不能清掉较新的未读', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-notify-'))
  const options = { userDataDir, ingest: vi.fn(), onStationUpdate: vi.fn() }
  let service = new ConnectorService(options)
  try {
    let n = 0
    vi.mocked(fetchPublicUrl).mockImplementation(async url => ({
      url, response: Response.json([{ html_url: 'https://github.com/a/b/commit/' + n, commit: { message: '提交 ' + n } }])
    }))
    service.addFeed(repositoryFeed('a/b', 'commits'))
    expect(service.addFeed(repositoryFeed('A/B', 'commits')).view.feeds).toHaveLength(1)
    service.addFeed(repositoryFeed('a/c', 'commits'))
    service.setStation({ intervalMinutes: 0, notification: 'app' })
    expect((await service.checkFeeds()).view.stationUnread).toBeUndefined()
    vi.mocked(fetchPublicUrl).mockRejectedValueOnce(new Error('offline'))
    expect((await service.checkFeeds()).ok).toBe(false)
    expect(options.onStationUpdate).not.toHaveBeenCalled()
    n++
    const old = (await service.checkFeeds()).view.stationUnread
    expect(old).toBeTruthy()
    expect(options.onStationUpdate).toHaveBeenCalledWith('app', expect.stringContaining('2 条更新'))
    service.stop()
    service = new ConnectorService(options)
    expect((await service.checkFeeds()).view.stationUnread).toBe(old)
    expect(options.onStationUpdate).toHaveBeenCalledOnce()
    service.setStation({ intervalMinutes: 0, notification: 'desktop' })
    n++
    const next = (await service.checkFeeds()).view.stationUnread
    expect(options.onStationUpdate).toHaveBeenLastCalledWith('desktop', expect.stringContaining('提交 2'))
    service.markStationSeen(old)
    expect(service.view().stationUnread).toBe(next)
    service.markStationSeen(next)
    expect(service.view().stationUnread).toBeUndefined()
    service.setStation({ intervalMinutes: 0, notification: 'station' })
    n++
    expect((await service.checkFeeds()).view.stationUnread).toBeTruthy()
    expect(options.onStationUpdate).toHaveBeenCalledTimes(2)
  } finally {
    service.stop()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})

it('仓库直连失败后匿名走系统网络，失败保留最新提交，恢复后清除错误', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-github-'))
  const githubFetch = vi.fn()
  const service = new ConnectorService({ userDataDir, ingest: vi.fn(), githubFetch })
  try {
    const repo = repositoryFeed('a/b', 'commits')
    const id = service.addFeed(repo).view.feeds[0].id
    const direct = vi.mocked(fetchPublicUrl)
    const commit = { html_url: 'https://github.com/a/b/commit/1', commit: { message: '首次提交' } }
    direct.mockRejectedValueOnce(new TypeError('fetch failed'))
    githubFetch.mockResolvedValueOnce(Response.json([commit]))
    const first = await service.checkFeeds(id)
    expect(first.ok).toBe(true)
    expect(first.view.feeds[0].updates?.[0].title).toBe('首次提交')
    expect(githubFetch).toHaveBeenCalledWith(repo.url + '?per_page=1', expect.objectContaining({
      credentials: 'omit', redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal)
    }))
    direct.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
    githubFetch.mockRejectedValueOnce(new Error('net::ERR_NAME_NOT_RESOLVED'))
    const failed = await service.checkFeeds(id)
    expect(failed.ok).toBe(false)
    expect(failed.view.feeds[0].lastError).toContain('DNS')
    expect(failed.view.feeds[0].updates).toEqual(first.view.feeds[0].updates)
    expect(failed.view.feeds[0].lastSyncAt).toBe(first.view.feeds[0].lastSyncAt)
    direct.mockResolvedValueOnce({ url: repo.url, response: Response.json([commit]) })
    expect((await service.checkFeeds(id)).view.feeds[0].lastError).toBeUndefined()
    expect(githubFetch).toHaveBeenCalledTimes(2)
  } finally {
    service.stop()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})

it('GitHub 限流和仓库不存在不重复请求，普通订阅不走系统网络', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-github-'))
  const githubFetch = vi.fn()
  const service = new ConnectorService({ userDataDir, ingest: vi.fn(), githubFetch })
  try {
    const repo = repositoryFeed('a/b', 'pulls')
    const id = service.addFeed(repo).view.feeds[0].id
    const direct = vi.mocked(fetchPublicUrl)
    for (const [status, hint] of [[403, '上限'], [429, '上限'], [404, '公开仓库']] as const) {
      direct.mockResolvedValueOnce({ url: repo.url, response: new Response(null, {
        status, headers: { 'x-ratelimit-remaining': '0' }
      }) })
      expect((await service.checkFeeds(id)).view.feeds[0].lastError).toContain(hint)
    }
    const rss = 'https://github.com/a/b/releases.atom'
    const feed = service.addFeed({ url: rss }).view.feeds.find(item => item.url === rss)!
    direct.mockRejectedValueOnce(new TypeError('fetch failed'))
    expect((await service.checkFeeds(feed.id)).ok).toBe(false)
    expect(githubFetch).not.toHaveBeenCalled()
  } finally {
    service.stop()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})

it('PR 读完全部页，已读在重启后保留，更新恢复未读，关闭移出', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-pulls-'))
  const options = { userDataDir, ingest: vi.fn() }
  let service = new ConnectorService(options)
  try {
    const rows = Array.from({length: 34}, (_, i) => ({
      number: i + 1, title: 'PR', updated_at: '2025-01-01', html_url: 'https://github.com/a/b/pull/' + (i + 1)
    }))
    vi.mocked(fetchPublicUrl).mockImplementation(async url => ({
      response: Response.json(url.endsWith('page=1') ? rows.slice(0, 30) : rows.slice(30)), url
    }))
    const id = service.addFeed(repositoryFeed('a/b', 'pulls')).view.feeds[0].id
    const page = async () => (await service.checkFeeds(id)).view.feeds[0].updates!
    const updates = await page()
    expect(updates).toHaveLength(34)
    expect(service.readPull(id, updates[0].link, updates[0].time).ok).toBe(true)
    service.stop()
    service = new ConnectorService(options)
    expect(await page()).toHaveLength(33)
    rows[0].updated_at = '2025-01-02'
    expect(await page()).toHaveLength(34)
    expect(service.readPull(id, updates[0].link, updates[0].time).ok).toBe(false)
    rows.length = 0
    expect(await page()).toHaveLength(0)
  } finally {
    service.stop()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})

it('Commit 仅请求最新一条，刷新替换，重启保留并可移除', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'station-'))
  const ingest = vi.fn()
  const service = new ConnectorService({ userDataDir, ingest })
  try {
    expect(service.addFeed({url: 'https://mp.weixin.qq.com/s/abc'}).ok).toBe(false)
    const rows = ['fix ui', 'add test'].map((message, id) => ({
      id, html_url: 'https://github.com/a/b/commit/' + id, commit: { message }
    }))
    vi.mocked(fetchPublicUrl).mockImplementation(async url => ({ response: Response.json(rows), url }))
    service.addFeed({ ...repositoryFeed('a/b', 'commits'), keywords: 'FIX' })
    expect(ingest).not.toHaveBeenCalled()
    expect((await service.checkFeeds()).view.feeds[0].updates?.map(item => item.title)).toEqual(['fix ui'])
    expect(vi.mocked(fetchPublicUrl).mock.calls.at(-1)?.[0]).toMatch(/commits\?per_page=1$/)
    rows.reverse()
    await service.checkFeeds()
    expect(ingest).not.toHaveBeenCalled()
    const restored = new ConnectorService({ userDataDir, ingest })
    const feed = restored.view().feeds[0]
    expect(feed.updates?.map(item => item.title)).toEqual(['add test'])
    expect(restored.removeFeed(feed.id).view.feeds).toHaveLength(0)
    restored.stop()
  } finally {
    service.stop()
    rmSync(userDataDir, {recursive: true, force: true})
  }
})
