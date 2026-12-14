import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createAppContext } from '@main/app-context'
import { protectedCloudText } from '@main/ai/privacy-sandbox'
import { ConnectorService } from '@main/connectors/connector-service'
import { silentLogger } from '@main/observability/logger'
import { LlmProvider } from '@main/providers/llm-provider'

const imap = vi.hoisted(() => ({
  lock: vi.fn(), release: vi.fn(), logout: vi.fn(), search: vi.fn(),
  fetchAll: vi.fn(), fetchOne: vi.fn(), download: vi.fn()
}))
vi.mock('imapflow', () => ({
  ImapFlow: class {
    mailbox = { uidNext: 1 }
    on() {}
    async connect() {}
    getMailboxLock = imap.lock
    logout = imap.logout
    search = imap.search
    fetchAll = imap.fetchAll
    fetchOne = imap.fetchOne
    download = imap.download
  }
}))

const email = { provider: 'qq', email: 'student@example.org', password: 'test-only', stationOnly: true }
const from = 'class@example.org'
const settings = { kind: 'emailMonitoring', account: email.email, senders: [from], useAssistant: false }
const digest = { category: '待办理' as const, summary: '课程作业需要上传。', actions: ['提交报告'], deadline: '周五中午' }
const row = (uid: number, address = from, subject = '课程通知') =>
  ({ uid, envelope: { subject, from: [{ name: '教学办', address }] } })
const ingest = vi.fn()
const notify = vi.fn()
const summarizeEmail = vi.fn()
let dir: string
let service: ConnectorService
const saved = () => readFileSync(join(dir, 'connectors.json'), 'utf8')
function start() {
  return new ConnectorService({ userDataDir: dir, ingest, onStationUpdate: notify, emailAssistant: () => ({ summarizeEmail }) })
}

beforeEach(() => {
  vi.resetAllMocks()
  dir = mkdtempSync(join(tmpdir(), 'pa-mail-test-'))
  service = start()
  imap.lock.mockResolvedValue({ release: imap.release })
  imap.search.mockResolvedValue([1])
  imap.fetchAll.mockImplementation(async (ids: number[]) => ids.map(uid => row(uid)))
  imap.fetchOne.mockImplementation(async (uid: string) => ({ uid: Number(uid), bodyStructure: { type: 'text/plain' } }))
  imap.download.mockImplementation(async () => ({ content: Readable.from(['请于周五中午前提交报告。']), meta: {} }))
  summarizeEmail.mockResolvedValue(digest)
})

afterEach(() => {
  service.stop()
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

it('按真实地址筛选整批新邮件，未命中也推进 UID，改名单和重启不会重发提醒', async () => {
  expect((await service.connectEmail({ ...email, senders: ['错误'] })).ok).toBe(false)
  expect(imap.lock).not.toHaveBeenCalled()
  const other = 'office@example.org'
  await service.connectEmail({ ...email, senders: [from.toUpperCase(), ' ' + from, other] })
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  imap.search.mockResolvedValueOnce(Array.from({ length: 121 }, (_, i) => 121 - i))
  imap.fetchAll.mockImplementation(async (ids: number[]) => ids.map(uid =>
    row(uid, uid === 2 ? from.toUpperCase() : uid === 100 ? other : 'prefix-' + from, '通知' + uid)))
  const first = await service.checkFeeds('email')
  expect(first.view.emailSenders).toEqual([from, other])
  expect(first.view.emailUpdates?.map(m => m.subject)).toEqual(['通知100', '通知2'])
  expect(first.view.items[0].received).toBe(2)
  expect(notify).toHaveBeenCalledWith('app', '收到 2 封新邮件')
  expect(imap.fetchOne).not.toHaveBeenCalled()
  service.markStationSeen(first.view.stationUnread)
  const before = saved()
  for (const invalid of [{ account: 'old@example.org' }, { senders: ['@example.org'] }, { useAssistant: 'true' }, { host: 'other' }]) {
    expect((await service.editSource({ ...settings, ...invalid })).ok).toBe(false)
  }
  expect(saved()).toEqual(before)
  expect((await service.editSource(settings)).view.emailUpdates).toHaveLength(1)
  service.stop()
  service = start()
  expect(service.view().emailSenders).toEqual([from])
  imap.search.mockResolvedValue([122])
  expect((await service.checkFeeds()).view.stationUnread).toBeUndefined()
  expect(imap.search).toHaveBeenLastCalledWith({ uid: '122:*' }, { uid: true })
  expect((await service.editSource({ ...settings, senders: [] })).view.emailUpdates).toHaveLength(2)
  await service.checkFeeds('email')
  expect(imap.search).toHaveBeenLastCalledWith({ uid: '123:*' }, { uid: true })
  expect(notify).toHaveBeenCalledOnce()
})

it('只读检索包括未监测的历史发件人，限制结果且不动监测状态或调用模型', async () => {
  await service.connectEmail({ ...email, senders: ['other@example.org'], useAssistant: true })
  const before = saved()
  const request = { field: 'all', account: email.email, query: ' 教学办 ' }
  for (const invalid of [{ query: '' }, { query: 'a\r\nb' }, { account: 'other' }, { field: 'body' }]) {
    expect((await service.searchEmail({ ...request, ...invalid })).ok).toBe(false)
  }
  expect(imap.search).not.toHaveBeenCalled()
  imap.search.mockResolvedValueOnce(Array.from({ length: 30 }, (_, i) => 30 - i))
  const result = await service.searchEmail(request)
  expect(result.ok && result.total).toBe(30)
  expect(result.ok && result.updates).toHaveLength(20)
  expect(result.ok && result.updates[0]).toMatchObject({ sender: '教学办', senderAddress: from })
  expect(imap.lock).toHaveBeenLastCalledWith('INBOX', { readOnly: true })
  expect(imap.search).toHaveBeenCalledWith({ or: [{ from: '教学办' }, { subject: '教学办' }] }, { uid: true })
  expect(imap.fetchAll).toHaveBeenCalledWith(Array.from({ length: 20 }, (_, i) => i + 11),
    { uid: true, envelope: true, internalDate: true }, { uid: true })
  imap.search.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('secret-response'))
  expect(await service.searchEmail({ ...request, field: 'from' })).toEqual({ ok: true, updates: [], total: 0 })
  expect(imap.search).toHaveBeenLastCalledWith({ from: '教学办' }, { uid: true })
  const failed = await service.searchEmail({ ...request, field: 'subject' })
  expect(failed.ok).toBe(false)
  expect(JSON.stringify(failed)).not.toContain('secret-response')
  expect(imap.search).toHaveBeenLastCalledWith({ subject: '教学办' }, { uid: true })
  expect(imap.fetchOne).not.toHaveBeenCalled()
  expect(imap.release).toHaveBeenCalledTimes(4)
  expect(summarizeEmail).not.toHaveBeenCalled()
  expect(saved()).toBe(before)
})

it('当前云文字模型只收到匹配正文的脱敏节选，跳过附件和验证码，重启只保留整理结果', async () => {
  service.stop()
  const ctx = createAppContext({ userDataDir: dir })
  service = ctx.connectors
  const connect = (model: string) => ctx.aiRegistry.publish({
    ...ctx.aiRegistry.current(), text: {
      kind: 'ready', presetId: 'custom', endpoint: 'https://example.invalid', model,
      provider: protectedCloudText(new LlmProvider({
        baseUrl: 'https://example.invalid', apiKey: 'fixture', model, asrModel: '', visionModel: ''
      }, silentLogger))
    }
  })
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({
    choices: [{ message: { content: JSON.stringify(digest) } }]
  }))
  connect('one')
  await service.connectEmail({ ...email, senders: [from], useAssistant: true })
  imap.search.mockResolvedValueOnce([1, 2, 3, 4])
  imap.fetchAll.mockResolvedValueOnce([row(1), row(2, 'unmatched@example.org'), row(3, from, '登录验证码'), row(4)])
  imap.fetchOne.mockImplementation(async id => ({ uid: Number(id), bodyStructure: { type: 'multipart/mixed', childNodes: [
    { type: 'text/plain', disposition: 'attachment', part: '1' },
    { type: 'message/rfc822', part: '2', childNodes: [{ type: 'text/plain', part: '2.1' }] },
    { type: 'text/html', part: '3' }
  ] } }))
  imap.download.mockImplementation(async id => ({ meta: {}, content: Readable.from([id === '4' ? '您的验证码是 123456' :
    '<p>原文段落，请于周五中午前提交报告。</p><script>私有脚本</script><p>电话 13812345678，a@example.org https://example.org/?ticket=SECRET</p>']) }))
  await service.checkFeeds('email')
  await vi.waitFor(() => expect(service.view().emailUpdates?.[2].digest).toEqual(digest))
  expect(service.view().emailUpdates?.slice(0, 2).map(m => m.aiIssue)).toEqual(['private', 'private'])
  expect(imap.download).toHaveBeenCalledTimes(2)
  expect(imap.download).toHaveBeenCalledWith('1', '3', { uid: true, maxBytes: 65536 })
  expect(fetch).toHaveBeenCalledOnce()
  const request = JSON.parse(String(fetch.mock.calls[0][1]?.body))
  expect(request.model).toBe('one')
  expect(request.messages).toHaveLength(2)
  const input = request.messages[1].content
  expect(input).toContain('原文段落')
  expect(input).not.toMatch(/13812345678|example\.org|SECRET|私有脚本|教学办|123456/)
  expect(saved()).not.toMatch(/原文段落|13812345678|SECRET|私有脚本/)
  expect(ctx.store.snapshot().events).toHaveLength(0)
  expect(ctx.store.snapshot().messages).toHaveLength(0)
  connect('two')
  imap.search.mockResolvedValue([5])
  await service.checkFeeds('email')
  await vi.waitFor(() => expect(service.view().emailUpdates?.[0].digest).toEqual(digest))
  expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).model).toBe('two')
  service.stop()
  service = start()
  expect(service.view().emailUseAssistant).toBe(true)
  expect(service.view().emailUpdates?.[0].digest).toEqual(digest)
  await service.checkFeeds('email')
  expect(summarizeEmail).not.toHaveBeenCalled()
})

it('AI 失败、空正文和不存在的期限不污染连接状态，不产生额外提醒', async () => {
  await service.connectEmail(email)
  await service.editSource({ ...settings, useAssistant: true })
  service.setStation({ intervalMinutes: 0, notification: 'app' })
  imap.search.mockResolvedValue([1, 2, 3])
  imap.fetchOne.mockResolvedValueOnce(false)
  summarizeEmail.mockRejectedValueOnce(new Error('private-error')).mockResolvedValueOnce({ ...digest, deadline: '后天' })
  const result = await service.checkFeeds('email')
  expect(result.ok).toBe(true)
  await vi.waitFor(() => expect(service.view().emailUpdates).toMatchObject([
    { aiIssue: 'noText' }, { aiIssue: 'failed' }, { digest: { ...digest, deadline: '' } }
  ]))
  expect(saved()).not.toContain('private-error')
  expect(notify).toHaveBeenCalledOnce()
  expect(notify).toHaveBeenCalledWith('app', '收到 3 封新邮件')
})

it('消息接入照常入箱，监控站只整理匹配项，断开后丢弃在途推理', async () => {
  imap.search.mockResolvedValue([1, 2])
  imap.fetchOne.mockImplementation(async id => ({ source: Buffer.from(
    'From: ' + (id === '1' ? from : 'other@example.org') + '\r\nSubject: Homework\r\nMessage-Id: <' + id + '>\r\n\r\nPlease submit report ' + id) }))
  let finish!: (result: unknown) => void
  summarizeEmail.mockReturnValue(new Promise(resolve => { finish = resolve }))
  await service.connectEmail({ ...email, stationOnly: false, senders: [from], useAssistant: true })
  await service.checkFeeds('email')
  expect(ingest).toHaveBeenCalledTimes(2)
  expect(service.view().items[0].received).toBe(2)
  expect(service.view().emailStationReceived).toBe(1)
  expect(service.view().emailUpdates).toMatchObject([{ summarizing: true }])
  expect(summarizeEmail).toHaveBeenCalledOnce()
  expect(summarizeEmail.mock.calls[0][0]).toContain('submit report 1')
  expect(imap.download).not.toHaveBeenCalled()
  await service.disconnect('email')
  finish(digest)
  await new Promise(resolve => setImmediate(resolve))
  expect(service.view().emailUpdates).toEqual([])
  expect(saved()).not.toContain(digest.summary)
})

it('关闭 AI 立即清除整理状态，忽略在途结果并停止后续排队和正文读取', async () => {
  await service.connectEmail({ ...email, useAssistant: true })
  imap.search.mockResolvedValueOnce([1, 2]).mockResolvedValue([3])
  let finish!: (result: unknown) => void
  summarizeEmail.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await service.checkFeeds('email')
  expect(service.view().emailUpdates?.every(item => item.summarizing)).toBe(true)
  const off = await service.editSource(settings)
  expect(off.view.emailUpdates?.some(item => item.summarizing)).toBe(false)
  finish(digest)
  await new Promise(resolve => setImmediate(resolve))
  await service.checkFeeds('email')
  expect(imap.download).toHaveBeenCalledTimes(2)
  expect(summarizeEmail).toHaveBeenCalledOnce()
  expect(service.view().emailUpdates).toHaveLength(3)
  expect(saved()).not.toContain(digest.summary)
})

it('未接入 AI 时不读取正文，检索中断开不返回历史邮件', async () => {
  service.stop()
  service = new ConnectorService({ userDataDir: dir, ingest })
  await service.connectEmail({ ...email, useAssistant: true })
  await service.checkFeeds('email')
  expect(service.view().emailUpdates?.[0].aiIssue).toBe('unavailable')
  expect(imap.fetchOne).not.toHaveBeenCalled()
  let finish!: (result: unknown) => void
  imap.fetchAll.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const search = service.searchEmail({ account: email.email, field: 'subject', query: '历史' })
  await vi.waitFor(() => expect(imap.fetchAll).toHaveBeenCalledTimes(2))
  await service.disconnect('email')
  finish([row(10, from, '历史邮件')])
  const result = await search
  expect(result.ok).toBe(false)
  expect(JSON.stringify(result)).not.toContain('历史邮件')
})
