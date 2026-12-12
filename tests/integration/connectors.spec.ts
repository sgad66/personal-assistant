import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
  register: vi.fn(),
  start: vi.fn(),
  closeFeishu: vi.fn(),
  sender: vi.fn()
}))

vi.mock('imapflow', () => ({
  ImapFlow: class {
    mailbox = { uidNext: 1 }
    connect = async () => {}
    on = () => {}
    getMailboxLock = mocks.lock
    logout = mocks.logout
    close = mocks.closeEmail
    search = mocks.search
    fetchOne = mocks.fetchOne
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
