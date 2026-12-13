import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { ConnectorService } from '../../src/main/connectors/connector-service'
import { WeRead } from '../../src/main/connectors/weread'
import { WE_READ_ACCOUNTS } from '../../src/shared/connectors'

vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }))
afterEach(() => vi.unstubAllGlobals())

const biz = 'MjM5OTg4ODIxNA=='
const link = (mid: number) => 'https://mp.weixin.qq.com/s?__biz=' + biz + '&mid=' + mid + '&idx=1'
const published = 'var biz = "" || "' + biz + '"; const create_time = 1700000099000;'

async function start(reader = new WeRead(), query = () => reader.latest()) {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const reply = (value: unknown) => fetch.mockResolvedValueOnce(Response.json(value))
  reply({ signature: 'test', timeStamp: 100 })
  reply({ uuid: 'test', qrcode: { qrcodebase64: 'YQ==' } })
  expect(await query()).toMatchObject({ ok: false, qr: expect.any(String) })
  reply({ wx_errcode: 405, wx_code: 'test' })
  reply({ vid: 100, accessToken: 'test' })
  reply({ errcode: 0 })
  function directory(mid: number, time = 1700000000) {
    const reviewId = 'MP_WXS_2399888214_' + mid
    reply({ data: [{ reviewId, createTime: time }] })
    reply({ reviewId, review: { mpInfo: { mp_name: '北京邮电大学', title: '推文' + mid, doc_url: link(mid) } } })
  }
  return { reader, fetch, directory, reply }
}

function setup() {
  const userDataDir = mkdtempSync(join(tmpdir(), 'pa-weread-'))
  let plain = ''
  const secretBox = {
    seal(value: string) { plain = value; return 'sys:example' },
    open(value: string) { return value === 'sys:example' ? plain : undefined }
  }
  const service = () => new ConnectorService({ userDataDir, ingest: vi.fn(), secretBox })
  return { service, secretBox, file: join(userDataDir, 'weread-session.enc'),
    clean: () => rmSync(userDataDir, { recursive: true, force: true }) }
}

it('首次从北邮青年扫码，取消、退出、目录报错不清除加密登录，重启后其他号共用', async () => {
  const { service, file, clean } = setup()
  const first = service()
  const youth = WE_READ_ACCOUNTS[1]
  try {
    const { reader, fetch, reply, directory } = await start(first.weRead, () => first.latestWechat(youth.id))
    const reviewId = 'MP_WXS_2399512050_1'
    reply({ data: [{ reviewId, createTime: 1700000000 }] })
    reply({ reviewId, review: { mpInfo: { mp_name: youth.name, title: '青年', doc_url: 'https://mp.weixin.qq.com/s/youth' } } })
    fetch.mockResolvedValueOnce(new Response(published.replace(biz, youth.biz)))
    expect(await reader.action('confirm')).toMatchObject({ ok: true, title: '青年', time: 1700000099000 })
    expect(fetch.mock.calls[5][0]).toContain('bookId=MP_WXS_2399512050&')
    expect(await reader.action('cancel')).toBe(true)
    first.stop()
    expect(readFileSync(file, 'utf8')).toBe('sys:example')
    const next = service()
    expect(await next.weRead.action('saved')).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(8)
    reply({ errcode: 0 })
    directory(3)
    fetch.mockResolvedValueOnce(new Response(published))
    expect(await next.latestWechat()).toMatchObject({ ok: true, title: '推文3' })
    for (const status of [499, 403]) {
      fetch.mockResolvedValueOnce(Response.json({}, { status }))
      expect(await next.latestWechat()).toMatchObject({ ok: false })
      expect(await next.weRead.action('saved')).toBe(true)
    }
    directory(5)
    expect(await next.latestWechat(youth.id)).toMatchObject({ ok: false, message: expect.stringContaining('不匹配') })
    await next.weRead.action('disconnect')
    expect(existsSync(file)).toBe(false)
    expect(await service().weRead.action('status')).toBe(false)
    next.stop()
  } finally { first.stop(); clean() }
})

it('整站检查复用已登录公众号，跟踪参数和核实时间变化不提醒，换篇才更新未读', async () => {
  const { service, clean } = setup()
  const station = service()
  const id = WE_READ_ACCOUNTS[0].id
  try {
    station.removeFeed(WE_READ_ACCOUNTS[1].id)
    const { reader, fetch, reply, directory } = await start(station.weRead)
    directory(1)
    fetch.mockResolvedValueOnce(new Response('请完成验证'))
    await reader.action('confirm')
    expect(station.view().articles[id]).toMatchObject({ link: link(1), time: null })
    const reviewId = 'MP_WXS_2399888214_1'
    reply({ data: [{ reviewId, createTime: 1700000000 }] })
    reply({ reviewId, review: { mpInfo: { mp_name: '北京邮电大学', title: '推文1', doc_url: link(1) + '&scene=1' } } })
    fetch.mockResolvedValueOnce(new Response(published))
    const first = await station.checkFeeds()
    expect(first.view.articles[id].time).toBe(1700000099000)
    expect(first.view.stationUnread).toBeUndefined()
    directory(2)
    fetch.mockResolvedValueOnce(new Response(published))
    const next = await station.checkFeeds()
    expect(next.view.stationUnread).toBeTruthy()
    expect(next.view.articles[id].title).toBe('推文2')
    expect(station.removeFeed(id).view.articles[id]).toBeUndefined()
  } finally { station.stop(); clean() }
})

it('加密不可用时只在内存保留登录，授权失效时清除本机凭据', async () => {
  const { service, file, clean, secretBox } = setup()
  try {
    for (const encrypted of [true, false]) {
      if (!encrypted) secretBox.seal = value => 'b64:' + value
      const { reader, reply } = await start(service().weRead)
      reply({ errcode: -2041 })
      expect(await reader.action('confirm')).toMatchObject({ ok: false })
      expect(await reader.action('status')).toBe(true)
      expect(await reader.action('saved')).toBe(encrypted)
      expect(existsSync(file)).toBe(encrypted)
      reply({ errcode: -2010 })
      await reader.latest()
      expect(await reader.action('status')).toBe(false)
      expect(existsSync(file)).toBe(false)
    }
  } finally { clean() }
})

it('全称添加一个未预置的号，扫码后精确匹配，重启只查最新目录，重复与移除不发请求', async () => {
  const { service, clean } = setup()
  const first = service()
  const name = '示例大学 & 青年'
  const customBiz = Buffer.from('1234567890').toString('base64')
  try {
    const { fetch, reader, reply } = await start(first.weRead, () => first.latestWechat({ name: ' ' + name + ' ' }))
    reply({ results: [{ books: [
      { bookInfo: { bookId: 'MP_WXS_1000', title: name + '社团' } },
      { bookInfo: { bookId: 'MP_WXS_1234567890', title: name } }
    ] }] })
    function article(n: number) {
      const reviewId = 'MP_WXS_1234567890_' + n
      reply({ data: [{ reviewId, createTime: 1700000000 + n }] })
      reply({ reviewId, review: { mpInfo: { mp_name: name, title: '新推文' + n, doc_url: link(n).replace(biz, customBiz) } } })
      fetch.mockResolvedValueOnce(new Response(published.replace(biz, customBiz)))
    }
    article(1)
    const id = 'weread:1234567890'
    expect(await reader.action('confirm')).toMatchObject({ ok: true, accountId: id, title: '新推文1' })
    expect(new URL(fetch.mock.calls[5][0]).searchParams.get('keyword')).toBe(name)
    first.stop()
    const next = service()
    expect(next.view().weReadAccounts[0]).toEqual({ id, name, biz: customBiz })
    fetch.mockClear()
    expect(await next.latestWechat({ name })).toMatchObject({ ok: false, message: expect.stringContaining('已在列表') })
    expect(fetch).not.toHaveBeenCalled()
    reply({ errcode: 0 })
    article(2)
    expect(await next.latestWechat(id)).toMatchObject({ ok: true, title: '新推文2' })
    expect(fetch.mock.calls[1][0]).toContain('/mp/chapters?bookId=MP_WXS_1234567890')
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(next.removeFeed(id).ok).toBe(true)
    next.stop()
    expect(service().view().weReadAccounts).toEqual(WE_READ_ACCOUNTS)
    expect(fetch).toHaveBeenCalledTimes(4)
  } finally { first.stop(); clean() }
})

it('拒绝近似、同名、文章不符和无效输入，搜索失败可用同一次登录重试', async () => {
  const { service, clean } = setup()
  const s = service()
  const target = { name: '示例大学' }
  const query = () => s.latestWechat(target)
  try {
    for (const name of ['', 123, 'https://mp.weixin.qq.com/s/a']) {
      expect(await s.latestWechat({ name })).toMatchObject({ ok: false, message: expect.stringContaining('全称') })
    }
    const { reader, fetch, reply, directory } = await start(s.weRead, query)
    reply({ results: [{ mpInfo: { mp_name: '示例大学社团', mp_id: 123 } }] })
    reply({ results: [] })
    expect(await reader.action('confirm')).toMatchObject({ ok: false, message: expect.stringContaining('没有找到') })
    expect(fetch.mock.calls[6][0]).toContain('scope=4')
    reply({ results: [123, 456].map(mpId => ({ mpId, mpName: target.name })) })
    expect(await query()).toMatchObject({ ok: false, message: expect.stringContaining('同名') })
    reply({ results: [] })
    reply({ results: [{ mpInfo: { mp_name: target.name, doc_url: link(8) } }] })
    directory(8)
    expect(await query()).toMatchObject({ ok: false, message: expect.stringContaining('未能核实') })
    expect(s.view().weReadAccounts).toEqual(WE_READ_ACCOUNTS)
    expect(await reader.action('saved')).toBe(true)
  } finally { s.stop(); clean() }
})

it('微信验证页保留本次目录结果，重试可核实时间，只复用同一篇文章的时间', async () => {
  const { reader, fetch, directory } = await start()
  directory(1)
  fetch.mockResolvedValueOnce(new Response('<body>请完成验证</body>'))
  expect(await reader.action('confirm')).toEqual({
    ok: true, link: link(1), title: '推文1', time: null, directoryTime: 1700000000000
  })
  directory(1)
  fetch.mockResolvedValueOnce(new Response(published))
  expect(await reader.latest()).toEqual({ ok: true, link: link(1), title: '推文1', time: 1700000099000 })
  directory(1)
  expect(await reader.latest()).toMatchObject({ ok: true, time: 1700000099000 })
  directory(2)
  fetch.mockRejectedValueOnce(new Error('timeout'))
  expect(await reader.latest()).toEqual({
    ok: true, link: link(2), title: '推文2', time: null, directoryTime: 1700000000000
  })
  expect(fetch.mock.calls.filter(([url]) => url.startsWith('https://mp.weixin.qq.com/'))).toHaveLength(3)
  expect(fetch.mock.calls.filter(([url]) => url.includes('/mp/chapters?'))).toHaveLength(4)
})

it('原文无法访问或时间缺失时不生成发布时间', async () => {
  const { reader, fetch, directory } = await start()
  directory(1, 0)
  fetch.mockResolvedValueOnce(new Response(null, { status: 403 }))
  const first = await reader.action('confirm')
  expect(first).toMatchObject({ ok: true, link: link(1), title: '推文1', time: null })
  expect(first).toMatchObject({ directoryTime: undefined })
  directory(2)
  fetch.mockResolvedValueOnce(new Response('var biz = "' + biz + '"; var ct = 0;'))
  expect(await reader.latest()).toMatchObject({ ok: true, title: '推文2', time: null })
  directory(3)
  fetch.mockResolvedValueOnce(Response.redirect('https://mp.weixin.qq.com/mp/verify', 302))
  fetch.mockResolvedValueOnce(new Response(published))
  expect(await reader.latest()).toMatchObject({ ok: true, title: '推文3', time: null })
})

it('原文明确属于另一个账号或另一篇文章时阻止展示', async () => {
  const { reader, fetch, directory } = await start()
  directory(1)
  fetch.mockResolvedValueOnce(new Response('var biz = "other"; var ct = "1700000000";'))
  expect(await reader.action('confirm')).toMatchObject({ ok: false, message: expect.stringContaining('不匹配') })
  directory(2)
  fetch.mockResolvedValueOnce(new Response(published + 'var mid = "123";'))
  expect(await reader.latest()).toMatchObject({ ok: false, message: expect.stringContaining('不匹配') })
  directory(3)
  fetch.mockResolvedValueOnce(Response.redirect(link(4), 302))
  fetch.mockResolvedValueOnce(new Response(published))
  expect(await reader.latest()).toMatchObject({ ok: false, message: expect.stringContaining('跳转') })
})
