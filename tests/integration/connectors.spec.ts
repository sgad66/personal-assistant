import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectorService } from '@main/connectors/connector-service'

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  logout: vi.fn(),
  closeEmail: vi.fn(),
  search: vi.fn(),
  fetchOne: vi.fn(),
  fetchAll: vi.fn(),
  uidNext: 1,
  register: vi.fn(),
  start: vi.fn(),
  closeFeishu: vi.fn(),
  sender: vi.fn()
}))

vi.mock('imapflow', () => ({
  ImapFlow: class {
    mailbox = { uidNext: mocks.uidNext }
    connect = async () => {}
    on = () => {}
    getMailboxLock = mocks.lock
    logout = mocks.logout
    close = mocks.closeEmail
    search = mocks.search
    fetchOne = mocks.fetchOne
    fetchAll = mocks.fetchAll
  }
}))

vi.mock('mailparser', () => ({
  simpleParser: async (source: Buffer) => ({ text: '正文', messageId: source.toString() })
}))

vi.mock('@larksuiteoapi/node-sdk', () => ({
  LoggerLevel: { warn: 1 },
  Client: class {
    contact = { v3: { user: { get: mocks.sender } } }
  },
  WSClient: class {
    start = mocks.start
    close = mocks.closeFeishu
  },
  EventDispatcher: class {
    register = mocks.register
  }
}))

describe('消息连接器', () => {
  let dir: string
  let service: ConnectorService
  const ingest = vi.fn()

  beforeEach(() => {
    vi.resetAllMocks()
    mocks.uidNext = 1
    dir = mkdtempSync(join(tmpdir(), 'pa-connectors-'))
    service = new ConnectorService({ userDataDir: dir, ingest, emailPollMs: 100 })
  })

  afterEach(() => {
    service.stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    rmSync(dir, { recursive: true, force: true })
  })

  const email = { provider: 'qq', email: 'test@example.com', password: 'test-token' }
  const feishu = { appId: 'cli_test', appSecret: 'test-token' }

  it('监控站新增邮箱从当前 UID 开始，单独和整站检查只读新邮件摘要，重启后不重复通知', async () => {
    vi.useFakeTimers()
    mocks.uidNext = 51
    mocks.lock.mockResolvedValue({ release: vi.fn() })
    mocks.search.mockResolvedValue([52, 50, 51])
    mocks.fetchAll.mockResolvedValue([
      { uid: 52, envelope: { subject: '会议安排', from: [{ name: '办公室' }] }, internalDate: new Date(23456) },
      { uid: 51, envelope: { from: [{ address: 'test@example.org' }] } }
    ])
    service.start()
    expect((await service.connectEmail({ ...email, stationOnly: true })).ok).toBe(true)
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect(mocks.search).not.toHaveBeenCalled()
    await service.checkFeeds('missing')
    expect(mocks.search).not.toHaveBeenCalled()
    const result = await service.checkFeeds('email')
    expect(result.ok).toBe(true)
    expect(mocks.search).toHaveBeenCalledWith({ uid: '51:*' }, { uid: true })
    expect(mocks.fetchAll).toHaveBeenCalledWith([51, 52], { uid: true, envelope: true, internalDate: true }, { uid: true })
    expect(mocks.fetchOne).not.toHaveBeenCalled()
    expect(ingest).not.toHaveBeenCalled()
    expect(result.view.stationUnread).toBeTruthy()
    expect(result.view.emailUpdates).toMatchObject([
      { subject: '会议安排', sender: '办公室', time: 23456 },
      { subject: '（无主题）', sender: 'test@example.org' }
    ])
    expect(JSON.stringify(result.view)).not.toContain(email.password)
    service.markStationSeen(result.view.stationUnread)
    service.stop()
    service = new ConnectorService({ userDataDir: dir, ingest })
    const next = await service.checkFeeds()
    expect(next.ok).toBe(true)
    expect(next.view.stationUnread).toBeUndefined()
    expect(next.view.emailUpdates).toEqual(result.view.emailUpdates)
    expect(mocks.fetchAll).toHaveBeenCalledTimes(1)
    expect(mocks.search).toHaveBeenLastCalledWith({ uid: '53:*' }, { uid: true })
  })

  it('邮箱授权码只在验证成功后替换，保留原有邮件摘要与 UID 进度', async () => {
    mocks.lock.mockResolvedValue({ release: vi.fn() })
    mocks.uidNext = 12
    await service.connectEmail({ ...email, stationOnly: true })
    mocks.search.mockResolvedValue([12])
    mocks.fetchAll.mockResolvedValue([{ uid: 12, envelope: { subject: '已收邮件' } }])
    const first = await service.checkFeeds('email')
    const stored = () => readFileSync(join(dir, 'connectors.json'), 'utf8')
    const before = stored()
    const edit = { kind: 'email', account: email.email, password: 'new-test-value' }
    expect((await service.editSource({ ...edit, host: 'other.example' })).ok).toBe(false)
    expect((await service.editSource({ ...edit, account: 'other@example.org' })).ok).toBe(false)
    mocks.lock.mockRejectedValueOnce(new Error('authentication failed ' + edit.password))
    const failed = await service.editSource(edit)
    expect(failed.ok).toBe(false)
    expect(JSON.stringify(failed)).not.toContain(edit.password)
    expect(stored()).toBe(before)
    mocks.uidNext = 40
    const saved = await service.editSource(edit)
    expect(saved.ok).toBe(true)
    expect(saved.view.emailUpdates).toEqual(first.view.emailUpdates)
    expect(JSON.stringify(saved)).not.toContain(edit.password)
    expect(stored()).not.toBe(before)
    service.stop()
    service = new ConnectorService({ userDataDir: dir, ingest })
    await service.checkFeeds('email')
    expect(mocks.search).toHaveBeenLastCalledWith({ uid: '13:*' }, { uid: true })
    expect(service.view().emailUpdates).toEqual(first.view.emailUpdates)
    expect(ingest).not.toHaveBeenCalled()
  })

  it('验证过程中断开邮箱，迟到的授权结果不会恢复连接', async () => {
    mocks.lock.mockResolvedValue({ release: vi.fn() })
    await service.connectEmail({ ...email, stationOnly: true })
    const saving = service.editSource({ kind: 'email', account: email.email, password: 'replacement' })
    await service.disconnect('email')
    expect((await saving).ok).toBe(false)
    expect(service.view().items.find(item => item.id === 'email')?.state).toBe('off')
  })

  it('定时检查失败可重试，批量新邮件只保留最近 20 封，合并提醒不带主题', async () => {
    vi.useFakeTimers()
    service.stop()
    const onStationUpdate = vi.fn()
    service = new ConnectorService({ userDataDir: dir, ingest, onStationUpdate })
    mocks.lock.mockResolvedValue({ release: vi.fn() })
    mocks.search.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(Array.from({ length: 25 }, (_, i) => i + 1))
    mocks.fetchAll.mockImplementation(async (uids: number[]) => uids.map(uid => ({ uid, envelope: { subject: '主题' + uid } })))
    await service.connectEmail({ ...email, stationOnly: true })
    service.setStation({ intervalMinutes: 15, notification: 'app' })
    service.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(service.view().items[0]).toMatchObject({ state: 'error', lastError: expect.stringContaining('服务器') })
    expect(onStationUpdate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect(service.view().items[0]).toMatchObject({ state: 'on', received: 25 })
    expect(service.view().emailUpdates).toHaveLength(20)
    expect(service.view().emailUpdates?.[0].subject).toBe('主题25')
    expect(onStationUpdate).toHaveBeenCalledOnce()
    expect(onStationUpdate).toHaveBeenCalledWith('app', '收到 25 封新邮件')
    expect(ingest).not.toHaveBeenCalled()
    await service.disconnect('email')
    expect(service.view().emailUpdates).toEqual([])
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect(mocks.search).toHaveBeenCalledTimes(2)
  })

  it('既有收件箱轮询可与整站查询共享，新邮件只接入一次，断开后丢弃在途结果', async () => {
    vi.useFakeTimers()
    mocks.lock.mockResolvedValue({ release: vi.fn() })
    mocks.search.mockResolvedValue([1])
    mocks.fetchOne.mockResolvedValue({ source: Buffer.from('1') })
    await service.connectEmail(email)
    const checked = await service.checkFeeds()
    expect(checked.view.emailUpdates).toHaveLength(1)
    expect(JSON.stringify(checked.view)).not.toContain('正文')
    expect(mocks.search).toHaveBeenCalledOnce()
    expect(ingest).toHaveBeenCalledOnce()
    service.markStationSeen(checked.view.stationUnread)
    mocks.search.mockResolvedValue([2])
    let finish!: (result: unknown) => void
    mocks.fetchOne.mockReturnValue(new Promise(resolve => { finish = resolve }))
    await vi.advanceTimersByTimeAsync(100)
    await service.disconnect('email')
    finish({ source: Buffer.from('2') })
    await vi.advanceTimersByTimeAsync(0)
    expect(service.view().stationUnread).toBeUndefined()
    expect(ingest).toHaveBeenCalledOnce()
    expect(service.view().emailUpdates).toEqual([])
  })

  it('从空邮箱的新邮件开始收取，UID 失败后从该封重试，分批按序收完', async () => {
    vi.useFakeTimers()
    mocks.lock.mockResolvedValue({ release: vi.fn() })
    mocks.search.mockResolvedValue(Array.from({ length: 30 }, (_, i) => 30 - i))
    let interrupted = false
    mocks.fetchOne.mockImplementation(async (uid: string) => {
      if (uid === '2' && !interrupted) {
        interrupted = true
        throw new Error('读取中断')
      }
      return { source: Buffer.from(uid) }
    })
    expect((await service.connectEmail(email)).ok).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(ingest.mock.calls.map(([, id]) => id)).toEqual(['email:1'])
    await vi.advanceTimersByTimeAsync(100)
    expect(ingest).toHaveBeenCalledTimes(21)
    expect(mocks.search).toHaveBeenLastCalledWith({ uid: '2:*' }, { uid: true })
    await vi.advanceTimersByTimeAsync(100)
    expect(ingest.mock.calls.map(([, id]) => id)).toEqual(
      Array.from({ length: 30 }, (_, i) => 'email:' + (i + 1))
    )
  })

  it('连接测试的邮箱锁和登出失败后强制关闭 IMAP 连接', async () => {
    mocks.lock.mockRejectedValue(new Error('邮箱不可用'))
    mocks.logout.mockRejectedValue(new Error('登出失败'))
    expect((await service.connectEmail(email)).ok).toBe(false)
    expect(mocks.logout).toHaveBeenCalledTimes(1)
    expect(mocks.closeEmail).toHaveBeenCalledTimes(1)
  })

  it('飞书启动失败时关闭客户端并释放连接引用', async () => {
    mocks.start.mockRejectedValue(new Error('启动失败'))
    expect((await service.connectFeishu(feishu)).ok).toBe(false)
    expect(mocks.closeFeishu).toHaveBeenCalledWith({ force: true })
    service.stop()
    expect(mocks.closeFeishu).toHaveBeenCalledTimes(1)
  })

  it('飞书联系人查询仍在进行时只处理一次相同消息', async () => {
    let finishLookup!: (value: unknown) => void
    mocks.sender.mockReturnValue(new Promise((resolve) => { finishLookup = resolve }))
    expect((await service.connectFeishu(feishu)).ok).toBe(true)
    const dispatch = mocks.register.mock.calls[0]?.[0]['im.message.receive_v1']
    const event = {
      sender: { sender_id: { open_id: 'test-sender' } },
      message: { message_id: 'test-message', message_type: 'text', content: '{"text":"会议通知"}' }
    }
    const first = dispatch(event)
    const duplicate = dispatch(event)
    finishLookup({ data: { user: { name: '同事' } } })
    await Promise.all([first, duplicate])
    await dispatch(event)
    expect(mocks.sender).toHaveBeenCalledTimes(1)
    expect(ingest).toHaveBeenCalledTimes(1)
    expect(ingest).toHaveBeenCalledWith(expect.objectContaining({ sender: '同事' }), 'feishu:test-message')
  })

  it('订阅源验证新地址及已保存地址，并限制流大小和跳转目标', async () => {
    expect(service.addFeed({ url: 'http://localhost./' }).ok).toBe(false)
    const addresses = ['http://localhost./', 'https://example.com/redirect', 'https://example.com/large']
    writeFileSync(join(dir, 'connectors.json'), JSON.stringify({
      version: 1,
      feeds: addresses.map((url, i) => ({ id: String(i), url, name: url }))
    }))
    const cancel = vi.fn()
    const fetcher = vi.fn(async (input: string, init: RequestInit) => {
      expect(init.redirect).toBe('manual')
      if (input.endsWith('/redirect')) {
        return new Response(null, { status: 302, headers: { location: 'http://localhost./' } })
      }
      return new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(5_000_001)) },
        cancel
      }))
    })
    vi.stubGlobal('fetch', fetcher)
    service = new ConnectorService({ userDataDir: dir, ingest })

    const checked = await service.checkFeeds()
    expect(checked.ok).toBe(false)
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(addresses.slice(1))
    expect(checked.view.feeds.map((feed) => feed.lastError)).toEqual([
      expect.stringContaining('公共网络'), expect.stringContaining('公共网络'), expect.stringContaining('过大')
    ])
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(ingest).not.toHaveBeenCalled()
  })
})
