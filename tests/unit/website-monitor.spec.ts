import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ConnectorService } from '@main/connectors/connector-service'
import { WebsiteError, type WebsitePage } from '@main/connectors/website-rules'
import { BUPT_NOTICES } from '@shared/website'

const fixture = { action: 'add', url: BUPT_NOTICES.replace('http:', 'https:'), name: '校园门户', keywords: '报名，选课', intervalMinutes: 5, details: true }
const old = { title: '上期报名通知', href: '/info/10.html', date: '2026-12-01' }
const fresh = { title: '新一期通知', href: '/info/11.html', date: '2026-12-12' }
const cleanup: Array<() => void> = []
afterEach(() => {
  while (cleanup.length) cleanup.pop()!()
  vi.useRealTimers()
})

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'pa-web-test-'))
  const list: WebsitePage = { links: [old], body: '', login: false }
  const details: WebsitePage = { links: [], body: '报名截止时间：2026年12月20日 16:30。参赛者请阅读附件。', login: false }
  const browser = {
    read: vi.fn(async (_site: unknown, link?: string) => link ? details : list),
    attachment: vi.fn(async () => '附件内容'),
    remember: vi.fn(async () => 'saved' as const),
    open: vi.fn(async () => undefined), clear: vi.fn(), stop: vi.fn()
  }
  const summarize = vi.fn(async (_text: string) => ({ summary: '本机摘要', important: true }))
  let saved: unknown
  const vault = {
    read: vi.fn(() => structuredClone(saved)),
    write: vi.fn((_key: string, value: unknown) => { saved = structuredClone(value); return true })
  }
  const ingest = vi.fn()
  const notify = vi.fn()
  function start() {
    const service = new ConnectorService({ userDataDir: dir, website: { browser, vault, summarize }, ingest, onStationUpdate: notify })
    cleanup.push(() => service.stop())
    service.start()
    return service
  }
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  const service = start()
  const site = () => service.view().websites![0]!
  async function add(keywords = fixture.keywords) {
    expect(service.website({ ...fixture, keywords }).ok).toBe(true)
    await vi.waitFor(() => expect(site().checking).toBe(false))
    return site().id
  }
  return { add, service, site, browser, list, details, notify, ingest, summarize, vault, restart: start, dir }
}

it('仅经用户确认修复旧版北邮地址，保留关键词、频率与编号，重启不自动打开登录窗', async () => {
  const { service, browser, add, site, restart } = setup()
  browser.read.mockRejectedValueOnce(new WebsiteError('portal'))
  const id = await add()
  expect(site().lastError).toContain('HTTPS')
  const edit = { ...fixture, action: 'edit', url: BUPT_NOTICES, id }
  expect(service.website(edit).ok).toBe(false)
  expect(browser.open).not.toHaveBeenCalled()
  expect(browser.clear).not.toHaveBeenCalled()
  expect(service.website({ ...edit, confirmCampusHttp: true }).ok).toBe(true)
  await vi.waitFor(() => expect(site().session).toBe('saved'))
  expect(site()).toMatchObject({ id, name: fixture.name, intervalMinutes: 5, keywords: ['报名', '选课'], url: BUPT_NOTICES })
  expect(browser.clear).toHaveBeenCalledWith(id)
  expect(browser.open).toHaveBeenCalledTimes(1)
  expect(service.website({ ...edit, url: 'https://other.example/list' }).ok).toBe(false)
  expect(site().url).toBe(BUPT_NOTICES)
  service.stop()
  const again = restart()
  expect(again.view().websites?.[0]).toMatchObject({ id, session: 'saved', url: BUPT_NOTICES })
  await again.checkFeeds(id)
  expect(browser.open).toHaveBeenCalledTimes(1)
})

it('已有列表可重新匹配整句标题，未命中时仍可核对最近读取的通知', async () => {
  const { add, service, site, list, browser, notify, summarize, restart } = setup()
  const title = '关于印发《校园竞赛2028年工作方案》及任务分解的通知'
  list.links.unshift({ ...fresh, title })
  const keywords = '关于印发《校园竞赛2028工作方案》及任务分解通知'
  const id = await add('选课')
  expect(site().updates).toEqual([])
  expect(site().recent).toMatchObject({ count: 2, notices: [{ title }, { title: old.title }] })
  const preview = site().recent!.notices[0]!
  expect(preview).not.toHaveProperty('link')
  expect(service.website({ action: 'open', id, itemId: preview.id }).ok).toBe(true)
  await vi.waitFor(() => expect(site().browsing).toBe(false))
  expect(browser.open).toHaveBeenCalledWith(expect.objectContaining({ id }), 'https://my.bupt.edu.cn/info/11.html')

  service.stop()
  const again = restart()
  again.setStation({ intervalMinutes: 0, notification: 'app' })
  expect(again.website({ ...fixture, action: 'edit', id, keywords }).ok).toBe(true)
  await vi.waitFor(() => expect(again.view().websites![0].updates).toEqual([expect.objectContaining({ title, baseline: true })]))
  expect((await again.checkFeeds(id)).ok).toBe(true)
  expect(again.view().websites![0].updates).toHaveLength(1)
  expect(summarize).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()
})

it('建立基线、去重、按正文筛选、只分析新通知并合并提醒，重启和跨站安全', async () => {
  const { add, service, site, browser, list, details, notify, ingest, summarize, restart, dir } = setup()
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  const id = await add()
  expect(site().updates[0]).toMatchObject({ baseline: true, title: old.title })
  expect(summarize).not.toHaveBeenCalled()
  expect(service.view().stationUnread).toBeUndefined()
  list.links.unshift(fresh, fresh)
  details.links.push({ title: '比赛附件.pdf', href: '/files/notice.pdf' }, { title: '跨域.docx', href: 'https://other.example/skip.docx' })
  expect((await service.checkFeeds()).ok).toBe(true)
  expect(notify).toHaveBeenCalledWith('app', '网站有 1 条新通知')
  expect(ingest).not.toHaveBeenCalled()
  expect(summarize).toHaveBeenCalledWith(expect.stringContaining('附件内容'))
  expect(browser.attachment).toHaveBeenCalledTimes(1)
  const item = site().updates[0]!
  expect(item).toMatchObject({ deadline: '2026年12月20日 16:30', title: fresh.title, important: true, summary: '本机摘要', analyzed: true })
  expect(item).not.toHaveProperty('link')
  expect(service.website({ action: 'open', id, itemId: 'https://other.example' }).ok).toBe(false)
  expect(service.website({ action: 'open', id, itemId: item.id }).ok).toBe(true)
  await vi.waitFor(() => expect(site().browsing).toBe(false))
  expect(browser.open).toHaveBeenCalledWith(expect.objectContaining({ id }), 'https://my.bupt.edu.cn/info/11.html')
  await service.checkFeeds(id)
  expect(summarize).toHaveBeenCalledTimes(1)
  service.stop()
  const again = restart()
  await again.checkFeeds()
  expect(again.view().websites![0].updates).toEqual(site().updates)
  expect(notify).toHaveBeenCalledTimes(1)
  const stored = readFileSync(join(dir, 'connectors.json'), 'utf8')
  expect(stored).not.toMatch(/bupt|本机摘要|网站|报名|通知/)
  details.body = '其他事项'
  details.links = []
  list.links.unshift({ ...fresh, title: '更正说明' })
  await again.checkFeeds()
  expect(summarize).toHaveBeenCalledTimes(1)
})

it('每 5 分钟独立检查，网络故障保留基线，登录失效时只提醒一次并暂停，手动登录后恢复', async () => {
  vi.useFakeTimers()
  const { service, site, browser, notify, add, list } = setup()
  const id = await add()
  service.setStation({ intervalMinutes: 15, notification: 'desktop' })
  browser.read.mockRejectedValueOnce(new Error('must-not-leak'))
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(site().lastError).toContain('校园网')
  expect(site().updates[0].title).toBe(old.title)
  expect(notify).not.toHaveBeenCalled()
  list.login = true
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(site().requiresLogin).toBe(true)
  expect(notify).toHaveBeenCalledWith('desktop', '网站登录需要重新确认')
  await vi.advanceTimersByTimeAsync(15 * 60_000)
  expect(browser.read).toHaveBeenCalledTimes(3)
  expect(browser.open).not.toHaveBeenCalled()
  expect((await service.checkFeeds(id)).ok).toBe(false)
  expect(notify).toHaveBeenCalledTimes(1)
  list.login = false
  service.website({ action: 'login', id })
  await vi.advanceTimersByTimeAsync(0)
  expect(site().session).toBe('saved')
  expect(site().requiresLogin).toBeFalsy()
  const times = browser.read.mock.calls.length
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(browser.read.mock.calls.length).toBe(times + 1)
  expect(service.website({ action: 'clear', id }).ok).toBe(true)
  expect(browser.clear).toHaveBeenCalledWith(id)
  expect(site().session).toBe('none')
  expect(site().requiresLogin).toBe(true)
  expect(service.website({ action: 'remove', id }).ok).toBe(true)
  expect(service.view().websites).toEqual([])
})

it('登录中移除后忽略迟到结果，定时任务不重复开窗，IPC 拒绝额外秘密字段', async () => {
  const { service, browser, add } = setup()
  expect(service.website({ ...fixture, password: 'fixture-only' }).ok).toBe(false)
  expect(service.website({ ...fixture, url: 'https://portal.example/?ticket=not-saved' }).ok).toBe(false)
  const id = await add()
  let close!: () => void
  browser.open.mockImplementationOnce(() => new Promise<undefined>(resolve => { close = () => resolve(undefined) }))
  service.website({ action: 'login', id })
  expect(service.website({ action: 'login', id }).ok).toBe(false)
  service.website({ action: 'remove', id })
  close()
  await Promise.resolve()
  expect(browser.remember).not.toHaveBeenCalled()
  expect(service.view().websites).toHaveLength(0)
})

it('详情登录过期不吞掉更新，文档失败和本机模型离线仍可阅读摘录', async () => {
  const { service, site, list, browser, details, add, summarize } = setup()
  const id = await add()
  list.links.unshift(fresh)
  browser.read.mockResolvedValueOnce(list).mockRejectedValueOnce(new WebsiteError('login'))
  expect((await service.checkFeeds(id)).ok).toBe(false)
  expect(site().updates[0].title).toBe(old.title)
  details.links.push({ title: '细则.docx', href: '/files/notice.docx' })
  browser.attachment.mockRejectedValueOnce(new Error('failed'))
  summarize.mockRejectedValueOnce(new Error('offline'))
  expect((await service.checkFeeds(id)).ok).toBe(true)
  expect(site().updates[0]).toMatchObject({ partial: true, summary: details.body })
  expect(site().updates[0].analyzed).toBeFalsy()
})

it('手动模式不会随整站定时器访问，无法解密不覆盖旧配置', async () => {
  const { service, browser, vault, restart } = setup()
  vi.useFakeTimers()
  service.website({ ...fixture, details: false, intervalMinutes: 0 })
  service.setStation({ intervalMinutes: 15, notification: 'app' })
  await vi.advanceTimersByTimeAsync(31 * 60_000)
  expect(browser.read).toHaveBeenCalledTimes(1)
  service.stop()
  vault.read.mockImplementationOnce(() => { throw new Error('locked') })
  vault.write.mockClear()
  const again = restart()
  expect(again.view().websiteWarning).toContain('加密')
  expect(again.website(fixture).ok).toBe(false)
  expect(vault.write).not.toHaveBeenCalled()
})
