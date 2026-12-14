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
  const matchWebsite = vi.fn(async (_keywords: string[], _titles: string[]) => [1])
  const summarizeWebsite = vi.fn(async (_text: string) => ({ summary: '准备参赛材料。', important: false }))
  const assistant = vi.fn(() => ({ matchWebsite, summarizeWebsite }))
  let saved: unknown
  const vault = {
    read: vi.fn(() => structuredClone(saved)),
    write: vi.fn((_key: string, value: unknown) => { saved = structuredClone(value); return true })
  }
  const ingest = vi.fn()
  const notify = vi.fn()
  function start() {
    const service = new ConnectorService({ userDataDir: dir, website: { browser, vault, summarize, assistant }, ingest, onStationUpdate: notify })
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
  return { add, service, site, browser, list, details, notify, ingest, summarize, assistant, matchWebsite, summarizeWebsite, vault, restart: start, dir }
}

it('同网址复用登录与轮询，每个主题有自己的预览，正文和附件重叠命中只读取、摘要和提醒一次', async () => {
  const { service, site, browser, list, details, summarize, notify, restart } = setup()
  list.links = Array.from({ length: 5 }, (_, i) => ({ ...old, title: '竞赛通知' + i, href: '/info/c' + i }))
  list.links.push({ ...old, title: '考试安排' })
  const campus = { ...fixture, url: BUPT_NOTICES, confirmCampusHttp: true, keywords: '竞赛' }
  expect(service.website(campus).ok).toBe(true)
  await vi.waitFor(() => expect(site().session).toBe('saved'))
  const { id, topics: [contest] } = site()
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  const second = { ...campus, name: '教务', keywords: '考试，选课', intervalMinutes: 15, details: false }
  expect(service.website(second).ok).toBe(true)
  await vi.waitFor(() => expect(site().checking).toBe(false))
  expect(service.view().websites).toHaveLength(1)
  expect(site()).toMatchObject({ id, session: 'saved', intervalMinutes: 5, details: true, name: fixture.name })
  const exam = site().topics[1]
  expect(exam).toMatchObject({ name: '教务', keywords: ['考试', '选课'] })
  expect(site().updates.map(item => item.title)).toEqual(['竞赛通知0', '竞赛通知1', '竞赛通知2', '考试安排'])
  expect(service.website({ ...second, keywords: ' 选课、考试 ' }).ok).toBe(false)
  expect(service.website({ action: 'setTopic', id, name: '教务', keywords: '校园活动' }).ok).toBe(false)
  expect(browser.open).toHaveBeenCalledTimes(1)
  expect(notify).not.toHaveBeenCalled()

  browser.read.mockClear()
  list.links.unshift(fresh)
  details.body = '本次竞赛说明'
  details.links.push({ title: '附件.pdf', href: '/files/a.pdf' })
  browser.attachment.mockResolvedValue('考试时间公布')
  await service.checkFeeds(id)
  expect(browser.read).toHaveBeenCalledTimes(2)
  expect(browser.attachment).toHaveBeenCalledTimes(1)
  expect(summarize).toHaveBeenCalledTimes(1)
  expect(site().updates[0]).toMatchObject({ title: fresh.title, matches: [{ topicId: contest.id }, { topicId: exam.id }] })
  expect(notify).toHaveBeenCalledWith('app', '网站有 1 条新通知')
  service.stop()
  const again = restart()
  await again.checkFeeds(id)
  expect(again.view().websites![0].updates).toEqual(site().updates)
  expect(notify).toHaveBeenCalledTimes(1)
  expect(again.website({ action: 'removeTopic', id, topicId: contest.id }).ok).toBe(true)
  const kept = again.view().websites![0]
  expect(kept).toMatchObject({ id, topics: [exam], session: 'saved' })
  expect(kept.updates.map(row => row.title)).toEqual([fresh.title, '考试安排'])
  expect(kept.updates[0].matches).toEqual([{ topicId: exam.id }])
  expect(again.website({ action: 'removeTopic', id, topicId: exam.id }).ok).toBe(false)
  expect(browser.clear).not.toHaveBeenCalled()
})

it('旧加密记录保留会话、摘要、已读及 AI 缓存，新增和修改主题只重筛对应的标题', async () => {
  const { service, site, add, browser, vault, matchWebsite, notify, restart } = setup()
  const id = await add('竞赛')
  const itemId = site().recent!.notices[0].id
  service.stop()
  vault.read.mockReturnValueOnce([{
    ...fixture, id, session: 'saved', seen: [itemId], lastSyncAt: Date.now(), lastAttempt: Date.now(),
    keywords: ['竞赛'], screened: { [itemId]: true }, useAssistant: true,
    updates: [{ id: itemId, link: new URL(old.href, fixture.url).href, title: old.title, baseline: true, semantic: true, summary: '已有摘要' }]
  }])
  const again = restart()
  const current = () => again.view().websites![0]
  expect(current().topics[0].keywords).toEqual(['竞赛'])
  expect(current().topics[0]).not.toHaveProperty('screened')
  const addTopic = { action: 'setTopic', id, name: '教务', keywords: '考试' }
  matchWebsite.mockResolvedValue([])
  expect(again.website(addTopic).ok).toBe(true)
  await vi.waitFor(() => expect(current().checking).toBe(false))
  expect(matchWebsite.mock.calls).toEqual([[['考试'], [old.title]]])
  expect(current().updates[0]).toMatchObject({ id: itemId, semantic: true, summary: '已有摘要' })
  expect(current().updates[0].matches).toHaveLength(1)
  const topicId = current().topics[1].id
  browser.read.mockClear()
  expect(again.website({ ...addTopic, topicId, name: '教务处' }).ok).toBe(true)
  expect(browser.read).not.toHaveBeenCalled()
  expect(again.website({ ...addTopic, topicId, keywords: '报名' }).ok).toBe(true)
  await vi.waitFor(() => expect(current().checking).toBe(false))
  expect(current().updates[0].matches).toEqual([{ topicId: id, semantic: true, baseline: true }, { topicId, baseline: true }])
  expect(matchWebsite).toHaveBeenCalledTimes(1)
  expect(current().session).toBe('saved')
  expect(browser.open).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()
})

it('不同主题各保留 20 条，不让高频更新挤掉低频主题', async () => {
  const { service, site, list, browser } = setup()
  service.website({ ...fixture, details: false, keywords: '报名' })
  await vi.waitFor(() => expect(site().checking).toBe(false))
  const { id } = site()
  service.website({ action: 'setTopic', id, name: '', keywords: '讲座' })
  await vi.waitFor(() => expect(site().checking).toBe(false))
  list.links.unshift(...Array.from({ length: 25 }, (_, i) => ({ ...old, title: '讲座通知' + i, href: '/info/t' + i })))
  await service.checkFeeds(id)
  expect(site().updates).toHaveLength(21)
  expect(site().updates.at(-1)?.title).toBe(old.title)
  expect(browser.read).toHaveBeenCalledTimes(3)
})

it('其他主题已推送的通知在新主题中只作为已有预览，重复检查不扩大预览或重复提醒', async () => {
  const { service, site, list, notify } = setup()
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  service.website({ ...fixture, details: false, keywords: '竞赛' })
  await vi.waitFor(() => expect(site().checking).toBe(false))
  const { id, topics: [contest] } = site()
  list.links.unshift(...Array.from({ length: 6 }, (_, i) => ({ ...old, title: '竞赛报名' + i, href: '/info/c' + i })))
  await service.checkFeeds(id)
  expect(service.website({ action: 'setTopic', id, name: '报名', keywords: '竞赛报名' }).ok).toBe(true)
  await vi.waitFor(() => expect(site().checking).toBe(false))
  const overlap = () => site().updates.filter(item => item.matches?.length === 2)
  expect(overlap()).toHaveLength(3)
  await service.checkFeeds(id)
  expect(overlap()).toHaveLength(3)
  expect(service.website({ action: 'removeTopic', id, topicId: contest.id }).ok).toBe(true)
  expect(site().updates).toHaveLength(3)
  expect(site().updates.every(item => item.baseline)).toBe(true)
  expect(notify).toHaveBeenCalledTimes(1)
})

it('仅在主动开启后补充匹配，重启复用判断，新增才发提醒，关闭后停用助手', async () => {
  const { service, site, add, list, notify, restart, assistant, matchWebsite, summarizeWebsite, browser } = setup()
  list.links.unshift({ ...fresh, title: '挑战杯校内选拔赛' })
  const id = await add('竞赛')
  expect(assistant).not.toHaveBeenCalled()
  const edit = { ...fixture, action: 'edit', id, keywords: '竞赛', useAssistant: true, details: false }
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  expect(service.website(edit).ok).toBe(true)
  await vi.waitFor(() => expect(site().checking).toBe(false))
  expect(matchWebsite).toHaveBeenCalledWith(['竞赛'], ['挑战杯校内选拔赛', old.title])
  expect(site().updates).toEqual([expect.objectContaining({ title: '挑战杯校内选拔赛', semantic: true, baseline: true })])
  expect(service.website({ action: 'summarize', id, itemId: site().updates[0].id }).ok).toBe(false)
  expect(notify).not.toHaveBeenCalled()
  service.stop()
  const again = restart()
  await again.checkFeeds(id)
  expect(matchWebsite).toHaveBeenCalledTimes(1)
  list.links.unshift({ ...fresh, href: '/info/51.html', title: '创新大赛校内选拔' }, { ...fresh, href: '/info/52.html', title: '竞赛报名' })
  await again.checkFeeds(id)
  expect(matchWebsite).toHaveBeenLastCalledWith(['竞赛'], ['创新大赛校内选拔'])
  expect(notify).toHaveBeenCalledWith('app', '网站有 2 条新通知')
  expect(again.view().websites![0].updates.map(item => item.title)).toEqual(['创新大赛校内选拔', '竞赛报名', '挑战杯校内选拔赛'])
  expect(browser.read.mock.calls.every(([, link]) => !link)).toBe(true)
  expect(summarizeWebsite).not.toHaveBeenCalled()
  expect(again.website({ ...edit, useAssistant: false }).ok).toBe(true)
  await vi.waitFor(() => expect(again.view().websites![0].checking).toBe(false))
  expect(again.view().websites![0].updates.some(item => item.baseline)).toBe(false)
  expect(assistant).toHaveBeenCalledTimes(2)
  expect(notify).toHaveBeenCalledTimes(1)
})

it('已有未匹配通知可按需摘要，发送纯文本节选，保留同站附件与原文截止日期', async () => {
  const { service, site, details, matchWebsite, summarizeWebsite, summarize, notify, ingest, dir } = setup()
  matchWebsite.mockResolvedValue([])
  details.body += ' 联系邮箱 sample@example.org 详情 https://campus.example/path?ticket=fixture-only。' + '材料说明。'.repeat(1000)
  details.links.push({ title: '细则.pdf', href: '/files/full.pdf' })
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  service.website({ ...fixture, keywords: '竞赛', useAssistant: true })
  await vi.waitFor(() => expect(site().checking).toBe(false))
  expect(site().updates).toEqual([])
  expect(summarizeWebsite).not.toHaveBeenCalled()
  const id = site().id
  const action = { action: 'summarize', id, itemId: site().recent!.notices[0].id }
  expect(service.website({ ...action, itemId: 'e'.repeat(64) }).ok).toBe(false)
  expect(service.website({ ...action, text: '插入文字' }).ok).toBe(false)
  expect(service.website(action).ok).toBe(true)
  await vi.waitFor(() => expect(site().checking).toBe(false))
  expect(summarizeWebsite).toHaveBeenCalledTimes(1)
  const text = summarizeWebsite.mock.calls[0]![0]
  expect(text.length).toBeLessThanOrEqual(4500)
  expect(text).toContain('附件内容')
  expect(text).not.toMatch(/校园门户|sample|https?:|example|bupt|fixture-only|ticket|full\.pdf|\/info\//)
  expect(summarize).not.toHaveBeenCalled()
  await service.checkFeeds(id)
  expect(site().recent!.notices[0]).toMatchObject({
    assistantSummary: true, summary: '准备参赛材料。', deadline: '2026年12月20日 16:30', attachments: ['细则.pdf']
  })
  expect(notify).not.toHaveBeenCalled()
  expect(ingest).not.toHaveBeenCalled()
  expect(readFileSync(join(dir, 'connectors.json'), 'utf8')).not.toMatch(/参赛材料|校园门户|竞赛/)
})

it('新通知按语义命中后自动摘要，模型异常不影响本机关键词命中，敏感材料不传给助手', async () => {
  const { service, site, list, details, summarizeWebsite, matchWebsite, summarize, notify } = setup()
  service.website({ ...fixture, useAssistant: true })
  await vi.waitFor(() => expect(site().checking).toBe(false))
  const id = site().id
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  details.body = '课程开放申请，请先提交资料。'
  list.links.unshift(fresh)
  await service.checkFeeds(id)
  expect(site().updates[0]).toMatchObject({ semantic: true, assistantSummary: true, summary: '准备参赛材料。' })
  expect(summarizeWebsite).toHaveBeenCalledTimes(1)
  list.links.unshift({ ...fresh, title: '选课细则' }, { ...old, title: '其他公告' })
  matchWebsite.mockResolvedValueOnce([9])
  summarizeWebsite.mockRejectedValueOnce(new Error('never-display'))
  await service.checkFeeds(id)
  expect(site().updates[0]).toMatchObject({ title: '选课细则', summary: '本机摘要' })
  expect(site().updates.some(n => n.title === '其他公告')).toBe(false)
  expect(site().lastError).toBeUndefined()
  expect(site().aiWarning).toContain('本机处理')
  expect(JSON.stringify(site())).not.toContain('never-display')
  details.body = '调整说明 Cookie: secret-fixture。验证码 ABCDE。'
  list.links.unshift({ ...fresh, title: '选课调整' }, { ...old, title: '提醒 token=secret-fixture' })
  matchWebsite.mockResolvedValue([])
  await service.checkFeeds(id)
  expect(site().aiWarning).toContain('登录信息')
  expect(JSON.stringify(matchWebsite.mock.calls)).not.toContain('secret-fixture')
  expect(summarizeWebsite).toHaveBeenCalledTimes(2)
  expect(summarize).toHaveBeenCalledTimes(2)
  expect(notify).toHaveBeenCalledTimes(3)
})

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
