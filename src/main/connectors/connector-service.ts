import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import * as Lark from '@larksuiteoapi/node-sdk'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import {
  CONNECTOR_NAMES,
  EMAIL_PRESETS,
  type ConnectorActionResult,
  type ConnectorId,
  type ConnectorState,
  type ConnectorStatusView,
  type ConnectorsView,
  type EmailConnectInput,
  type EmailProviderId,
  type EmailProviderPreset,
  type FeishuConnectInput,
  type FeedStatusView
} from '@shared/connectors'
import { isSafeFetchUrl } from '@shared/web/rules'
import type { Incoming } from '../concierge/inbox'
import { fetchPublicUrl, readLimitedText } from '../web/public-fetch'

const EMAIL_POLL_MS = 2 * 60_000
const FEED_POLL_MS = 15 * 60_000
const SEEN_LIMIT = 400
const BODY_LIMIT = 4000
const EMAIL_BATCH_SIZE = 20
const FEED_MAX_BYTES = 5_000_000

export interface SecretBox {
  seal(plain: string): string
  open(sealed: string): string | undefined
}

const base64Box: SecretBox = {
  seal: (plain) => 'b64:' + Buffer.from(plain, 'utf-8').toString('base64'),
  open: (sealed) => {
    try {
      return Buffer.from(sealed.replace(/^b64:/, ''), 'base64').toString('utf-8')
    } catch {
      return undefined
    }
  }
}

interface EmailConfig {
  provider: EmailProviderId
  email: string
  host: string
  port: number
  secret: string
  lastUid: number
  received: number
  lastSyncAt?: number
  lastError?: string
  seen: string[]
}

interface FeishuConfig {
  appId: string
  secret: string
  received: number
  lastSyncAt?: number
  lastError?: string
  seen: string[]
}

interface FeedConfig {
  id: string
  url: string
  name: string
  keywords: string[]
  received: number
  lastSyncAt?: number
  lastError?: string
  seen: string[]
}

interface StoredState {
  version: 1
  email?: EmailConfig
  feishu?: FeishuConfig
  feeds?: FeedConfig[]
}

interface FeishuSender {
  sender_id?: { open_id?: string; user_id?: string; union_id?: string }
  sender_type?: string
}

interface FeishuMessage {
  message_id?: string
  chat_id?: string
  chat_type?: string
  message_type?: string
  content?: string
  create_time?: string
}

interface FeishuEvent {
  sender?: FeishuSender
  message?: FeishuMessage
}

export interface ConnectorServiceOptions {
  readonly userDataDir: string
  readonly ingest: (message: Incoming, receiptId: string) => void
  readonly clock?: () => number
  readonly secretBox?: SecretBox
  readonly onChanged?: () => void
  readonly emailPollMs?: number
}

export class ConnectorService {
  private readonly filePath: string
  private readonly secretBox: SecretBox
  private readonly clock: () => number
  private readonly pollMs: number
  private state: StoredState
  private emailState: ConnectorState = 'off'
  private feishuState: ConnectorState = 'off'
  private emailTimer: NodeJS.Timeout | null = null
  private emailSyncing = false
  private feedTimer: NodeJS.Timeout | null = null
  private feedsSyncing = false
  private feishuClient: Lark.WSClient | null = null
  private feishuApi: Lark.Client | null = null
  private readonly pendingFeishuMessages = new Set<string>()
  private readonly nameCache = new Map<string, string>()
  private disposed = false
  private started = false

  constructor(private readonly options: ConnectorServiceOptions) {
    this.filePath = `${options.userDataDir}/connectors.json`
    this.secretBox = options.secretBox ?? base64Box
    this.clock = options.clock ?? (() => Date.now())
    this.pollMs = options.emailPollMs ?? EMAIL_POLL_MS
    this.state = this.load()
    this.emailState = this.state.email ? 'on' : 'off'
    this.feishuState = this.state.feishu ? 'on' : 'off'
  }

  private load(): StoredState {
    if (!existsSync(this.filePath)) return { version: 1, feeds: [] }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<StoredState>
      return {
        version: 1,
        ...(raw.email ? { email: raw.email } : {}),
        ...(raw.feishu ? { feishu: raw.feishu } : {}),
        feeds: Array.isArray(raw.feeds) ? raw.feeds.map((feed) => normalizeFeed(feed)) : []
      }
    } catch {
      return { version: 1 }
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf-8')
    } catch {
      // 写入失败不阻断收取
    }
    this.options.onChanged?.()
  }

  private preset(id: EmailProviderId): EmailProviderPreset {
    return EMAIL_PRESETS.find((item) => item.id === id) ?? EMAIL_PRESETS[0]!
  }

  private emailClient(config: EmailConfig): ImapFlow {
    const password = this.secretBox.open(config.secret)
    if (!password) throw new Error('授权信息已失效，请重新连接')
    const client = new ImapFlow({
      host: config.host,
      port: config.port,
      secure: config.port !== 143,
      auth: { user: config.email, pass: password },
      logger: false,
      // 网易/腾讯邮箱会校验客户端身份，带上 ID 信息避免被判为不安全登录。
      clientInfo: { name: 'PersonalAssistant', version: '1.0.0', vendor: 'PersonalAssistant' },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 60_000
    })
    // Unsolicited socket errors can arrive between IMAP commands.
    client.on('error', () => client.close())
    return client
  }

  private remember(list: string[], value: string): void {
    if (!value) return
    list.push(value)
    if (list.length > SEEN_LIMIT) list.splice(0, list.length - SEEN_LIMIT)
  }

  private deliverEmail(config: EmailConfig, from: string, subject: string, text: string, id: string): boolean {
    if (config.seen.includes(id)) return false
    const body = [subject ? `主题：${subject}` : '', text.trim()].filter(Boolean).join('\n').slice(0, BODY_LIMIT)
    if (!body) return false
    this.options.ingest({ source: '邮件', sender: from || '未知发件人', body, group: false }, `email:${id}`)
    this.remember(config.seen, id)
    config.received += 1
    config.lastSyncAt = this.clock()
    delete config.lastError
    return true
  }

  private async syncEmail(reason: 'poll' | 'connect'): Promise<void> {
    const config = this.state.email
    if (!config || this.emailSyncing || this.disposed) return
    this.emailSyncing = true
    if (reason === 'poll') this.emailState = this.emailState === 'error' ? 'connecting' : this.emailState
    let client: ImapFlow | null = null
    try {
      client = this.emailClient(config)
      await client.connect()
      const lock = await client.getMailboxLock('INBOX')
      try {
        const uids = await this.fetchUids(client, config)
        for (const uid of uids.slice(0, EMAIL_BATCH_SIZE)) {
          const message = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
          if (message) {
            if (!message.source) throw new Error('邮件正文读取失败')
            const parsed = await simpleParser(message.source)
            const senderValue = parsed.from?.value?.[0]
            const from = senderValue ? senderValue.name || senderValue.address || '' : ''
            const text = parsed.text ?? htmlToText(typeof parsed.html === 'string' ? parsed.html : '')
            const id = parsed.messageId?.replace(/[<>]/g, '') || `uid-${uid}`
            this.deliverEmail(config, from, parsed.subject ?? '', text, id)
          }
          config.lastUid = uid
        }
        config.lastSyncAt = this.clock()
      } finally {
        lock.release()
      }
      this.emailState = 'on'
      delete config.lastError
      this.persist()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      config.lastError = friendlyImapError(message)
      this.emailState = 'error'
      this.persist()
    } finally {
      if (client) await this.closeEmailClient(client)
      this.emailSyncing = false
    }
  }

  private async fetchUids(client: ImapFlow, config: EmailConfig): Promise<number[]> {
    const found = await client.search({ uid: `${config.lastUid + 1}:*` }, { uid: true })
    const list = Array.isArray(found) ? found.filter((uid) => uid > config.lastUid) : []
    return list.sort((a, b) => a - b)
  }

  private async closeEmailClient(client: ImapFlow): Promise<void> {
    try {
      await client.logout()
    } catch {
      client.close()
    }
  }

  private ensureEmailTimer(): void {
    if (this.emailTimer) return
    this.emailTimer = setInterval(() => {
      void this.syncEmail('poll')
    }, this.pollMs)
    // 首次启动时稍等界面加载完再收
    setTimeout(() => void this.syncEmail('poll'), 4_000)
  }

  private stopEmailTimer(): void {
    if (!this.emailTimer) return
    clearInterval(this.emailTimer)
    this.emailTimer = null
  }

  async connectEmail(input: unknown): Promise<ConnectorActionResult> {
    const parsed = parseEmailInput(input)
    if (!parsed.ok) return this.result(false, parsed.message)
    const preset = this.preset(parsed.value.provider)
    const host = parsed.value.host?.trim() || preset.host
    const port = parsed.value.port ?? preset.port
    if (!host) return this.result(false, '请填写 IMAP 服务器地址')
    if (!/^\d{2,5}$/.test(String(port))) return this.result(false, '端口格式不正确')

    this.emailState = 'connecting'
    this.options.onChanged?.()
    const probe: EmailConfig = {
      provider: parsed.value.provider,
      email: parsed.value.email,
      host,
      port,
      secret: this.secretBox.seal(parsed.value.password),
      lastUid: 0,
      received: 0,
      seen: []
    }
    let client: ImapFlow | undefined
    try {
      client = this.emailClient(probe)
      await client.connect()
      const lock = await client.getMailboxLock('INBOX')
      const mailbox = client.mailbox
      try {
        probe.lastUid = Math.max(0, Number(mailbox && 'uidNext' in mailbox ? mailbox.uidNext : 0) - 1)
      } finally {
        lock.release()
      }
    } catch (error) {
      this.emailState = this.state.email ? 'on' : 'off'
      const message = error instanceof Error ? error.message : String(error)
      return this.result(false, `连接失败：${friendlyImapError(message)}`)
    } finally {
      if (client) await this.closeEmailClient(client)
    }

    this.state.email = probe
    this.emailState = 'on'
    this.persist()
    this.stopEmailTimer()
    this.ensureEmailTimer()
    void this.syncEmail('connect')
    return this.result(true, '邮件已连接，之后收到的新邮件会自动进入助手收件箱')
  }

  async disconnect(id: ConnectorId): Promise<ConnectorActionResult> {
    if (id === 'email') {
      delete this.state.email
      this.emailState = 'off'
      this.stopEmailTimer()
      this.persist()
      return this.result(true, '邮件监听已断开')
    }
    if (id === 'feishu') {
      this.stopFeishu()
      delete this.state.feishu
      this.feishuState = 'off'
      this.persist()
      return this.result(true, '飞书连接已断开')
    }
    return this.result(false, '这个平台不支持应用内直接登录')
  }

  async connectFeishu(input: unknown): Promise<ConnectorActionResult> {
    const parsed = parseFeishuInput(input)
    if (!parsed.ok) return this.result(false, parsed.message)
    this.feishuState = 'connecting'
    this.options.onChanged?.()
    this.stopFeishu()
    const config: FeishuConfig = {
      appId: parsed.value.appId,
      secret: this.secretBox.seal(parsed.value.appSecret),
      received: this.state.feishu?.received ?? 0,
      seen: this.state.feishu?.seen ?? []
    }
    this.state.feishu = config
    const started = await this.startFeishu(config)
    if (this.state.feishu !== config) return this.result(false, '飞书连接已更改')
    if (!started) {
      delete this.state.feishu
      this.feishuState = 'error'
      this.persist()
      return this.result(false, config.lastError ?? '飞书连接失败，请检查 App ID / Secret 与长连接配置')
    }
    this.persist()
    return this.result(true, '飞书已连接，新消息会自动进入助手收件箱')
  }

  private async startFeishu(config: FeishuConfig): Promise<boolean> {
    const appSecret = this.secretBox.open(config.secret)
    if (!appSecret) {
      config.lastError = '授权信息已失效，请重新连接'
      return false
    }
    try {
      this.feishuApi = new Lark.Client({ appId: config.appId, appSecret })
      const dispatcher = new Lark.EventDispatcher({ loggerLevel: Lark.LoggerLevel.warn })
      const register = dispatcher.register.bind(dispatcher) as unknown as (handles: Record<string, unknown>) => unknown
      register({
        'im.message.receive_v1': (data: unknown) => this.onFeishuMessage(config, data as FeishuEvent)
      })
      const client = new Lark.WSClient({
        appId: config.appId,
        appSecret,
        loggerLevel: Lark.LoggerLevel.warn,
        autoReconnect: true,
        onReady: () => {
          if (this.feishuClient !== client) return
          this.feishuState = 'on'
          config.lastSyncAt = this.clock()
          delete config.lastError
          this.persist()
        },
        onError: (error) => {
          if (this.feishuClient !== client) return
          config.lastError = error.message || '飞书长连接失败'
          this.feishuState = 'error'
          this.persist()
        }
      })
      this.feishuClient = client
      await client.start({ eventDispatcher: dispatcher })
      return this.feishuClient === client
    } catch (error) {
      if (this.state.feishu === config) this.stopFeishu()
      config.lastError = error instanceof Error ? error.message : String(error)
      return false
    }
  }

  private stopFeishu(): void {
    const client = this.feishuClient
    this.feishuClient = null
    this.feishuApi = null
    if (client) {
      try {
        client.close({ force: true })
      } catch {
        // ignore
      }
    }
  }

  private async senderName(openId: string): Promise<string> {
    if (!openId) return '飞书联系人'
    const cached = this.nameCache.get(openId)
    if (cached) return cached
    const client = this.feishuApi
    if (!client) return '飞书联系人'
    try {
      const res = await client.contact.v3.user.get({
        path: { user_id: openId },
        params: { user_id_type: 'open_id' }
      })
      const name = res?.data?.user?.name
      if (name) {
        this.nameCache.set(openId, name)
        return name
      }
    } catch {
      // 没有通讯录权限时退回 open_id
    }
    return `飞书用户 ${openId.slice(-6)}`
  }

  private async onFeishuMessage(config: FeishuConfig, event: FeishuEvent): Promise<void> {
    const message = event.message
    const id = message?.message_id
    if (!message || !id || config.seen.includes(id) || this.pendingFeishuMessages.has(id)) return
    const text = feishuContentText(message)
    if (!text) return
    this.pendingFeishuMessages.add(id)
    try {
      const sender = await this.senderName(event.sender?.sender_id?.open_id ?? '')
      if (this.disposed || this.state.feishu !== config) return
      this.options.ingest(
        { source: '飞书', sender, body: text.slice(0, BODY_LIMIT), group: message.chat_type === 'group' },
        `feishu:${id}`
      )
      this.remember(config.seen, id)
      config.received += 1
      config.lastSyncAt = this.clock()
      this.persist()
    } finally {
      this.pendingFeishuMessages.delete(id)
    }
  }

  private result(ok: boolean, message: string): ConnectorActionResult {
    return { ok, message, view: this.view() }
  }

  view(): ConnectorsView {
    const email = this.state.email
    const feishu = this.state.feishu
    const feeds = this.state.feeds ?? []
    const feedReceived = feeds.reduce((sum, item) => sum + item.received, 0)
    const feedError = feeds.find((item) => item.lastError)
    const feedLastSync = feeds.reduce<number | undefined>(
      (latest, item) => (item.lastSyncAt && (!latest || item.lastSyncAt > latest) ? item.lastSyncAt : latest),
      undefined
    )
    const items: ConnectorStatusView[] = [
      {
        id: 'email',
        name: '邮件',
        state: email ? this.emailState : 'off',
        ...(email ? { account: email.email } : {}),
        detail: email
          ? `${email.host} · 每 ${Math.round(this.pollMs / 60_000)} 分钟检查新邮件`
          : '支持 QQ 邮箱、163、Gmail、学校邮箱，填授权码即可自动收信',
        ...(email?.lastSyncAt ? { lastSyncAt: email.lastSyncAt } : {}),
        ...(email?.lastError ? { lastError: email.lastError } : {}),
        received: email?.received ?? 0,
        canConnect: true
      },
      {
        id: 'feishu',
        name: '飞书',
        state: feishu ? this.feishuState : 'off',
        ...(feishu ? { account: `App ${feishu.appId.slice(0, 8)}…` } : {}),
        detail: feishu ? '长连接已建立，私聊与群消息实时进入收件箱' : '填 App ID / Secret，点连接即可实时接收飞书消息',
        ...(feishu?.lastSyncAt ? { lastSyncAt: feishu.lastSyncAt } : {}),
        ...(feishu?.lastError ? { lastError: feishu.lastError } : {}),
        received: feishu?.received ?? 0,
        canConnect: true
      },
      {
        id: 'feed',
        name: '订阅源',
        state: feeds.length > 0 ? (feedError ? 'error' : 'on') : 'off',
        detail:
          feeds.length > 0
            ? `${feeds.length} 个订阅 · 每 ${Math.round(FEED_POLL_MS / 60_000)} 分钟检查新推文`
            : '支持公众号 RSS 桥、博客 RSS / Atom；新推文进收件箱，可设关键词只看关心的',
        ...(feedLastSync ? { lastSyncAt: feedLastSync } : {}),
        ...(feedError?.lastError ? { lastError: feedError.lastError } : {}),
        received: feedReceived,
        canConnect: true
      }
    ]
    return { items, emailPresets: EMAIL_PRESETS, feeds: feeds.map(toFeedView) }
  }

  addFeed(input: unknown): ConnectorActionResult {
    const parsed = parseFeedInput(input)
    if (!parsed.ok) return this.result(false, parsed.message)
    const feeds = (this.state.feeds ??= [])
    const existing = feeds.find((item) => item.url === parsed.value.url)
    if (existing) {
      existing.keywords = parsed.value.keywords
      if (parsed.value.name) existing.name = parsed.value.name
      this.persist()
      return this.result(true, '这个订阅已经在列表里，已更新名称和关键词')
    }
    feeds.push({
      id: randomUUID().slice(0, 8),
      url: parsed.value.url,
      name: parsed.value.name,
      keywords: parsed.value.keywords,
      received: 0,
      seen: []
    })
    this.persist()
    this.ensureFeedTimer()
    void this.syncFeeds()
    return this.result(true, '订阅已添加，正在拉取最新推文')
  }

  removeFeed(feedId: unknown): ConnectorActionResult {
    const feeds = this.state.feeds ?? []
    if (typeof feedId !== 'string' || !feedId) return this.result(false, '订阅编号不正确')
    const next = feeds.filter((item) => item.id !== feedId)
    if (next.length === feeds.length) return this.result(false, '没有找到这个订阅')
    this.state.feeds = next
    if (!next.length) this.stopFeedTimer()
    this.persist()
    return this.result(true, '订阅已删除')
  }

  async checkFeeds(): Promise<ConnectorActionResult> {
    if (!(this.state.feeds ?? []).length) return this.result(false, '还没有添加订阅源')
    await this.syncFeeds()
    const failed = (this.state.feeds ?? []).filter((item) => item.lastError).length
    return this.result(
      failed === 0,
      failed === 0 ? '已检查完所有订阅' : `${failed} 个订阅拉取失败，请检查地址或关键词`
    )
  }

  private ensureFeedTimer(): void {
    if (!(this.state.feeds ?? []).length) return
    if (this.feedTimer) return
    this.feedTimer = setInterval(() => void this.syncFeeds(), FEED_POLL_MS)
    setTimeout(() => void this.syncFeeds(), 8_000)
  }

  private stopFeedTimer(): void {
    if (!this.feedTimer) return
    clearInterval(this.feedTimer)
    this.feedTimer = null
  }

  private async syncFeeds(): Promise<void> {
    if (this.feedsSyncing || this.disposed) return
    const feeds = this.state.feeds ?? []
    if (!feeds.length) return
    this.feedsSyncing = true
    try {
      for (const feed of feeds) {
        try {
          await this.syncFeed(feed)
          feed.lastSyncAt = this.clock()
          delete feed.lastError
        } catch (error) {
          feed.lastError = error instanceof Error ? error.message : String(error)
        }
      }
      this.persist()
    } finally {
      this.feedsSyncing = false
    }
  }

  private async syncFeed(feed: FeedConfig): Promise<void> {
    const { response } = await fetchPublicUrl(feed.url, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PersonalAssistant/1.0',
        accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/json, text/xml;q=0.9, */*;q=0.8'
      },
      signal: AbortSignal.timeout(20_000)
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`HTTP ${response.status}`)
    }
    const text = await readLimitedText(response, FEED_MAX_BYTES)
    const items = parseFeedText(text)
    if (!items.length) return
    const firstRun = !feed.lastSyncAt
    const now = this.clock()
    let fresh = 0
    for (const item of items.slice(0, 30)) {
      const key = (item.id || item.link || `${item.title}|${item.publishedAt ?? ''}`).slice(0, 300)
      if (feed.seen.includes(key)) continue
      this.remember(feed.seen, key)
      if (firstRun && item.publishedAt && now - item.publishedAt > 3 * 24 * 60 * 60 * 1000) continue
      if (firstRun && fresh >= 3) continue
      if (feed.keywords.length && !matchesKeywords(item, feed.keywords)) continue
      const body = buildFeedBody(item)
      if (!body) continue
      this.options.ingest({ source: '订阅源', sender: feed.name, body, group: false }, `feed:${feed.id}:${key}`)
      feed.received += 1
      fresh += 1
      if (fresh >= 5) break
    }
  }

  start(): void {
    if (this.started || this.disposed) return
    this.started = true
    if (this.state.email) this.ensureEmailTimer()
    if ((this.state.feeds ?? []).length) this.ensureFeedTimer()
    if (this.state.feishu) {
      this.feishuState = 'connecting'
      const config = this.state.feishu
      void this.startFeishu(config).then((started) => {
        if (!started && !this.disposed && this.state.feishu === config) {
          this.feishuState = 'error'
          this.persist()
        }
      })
    }
  }

  stop(): void {
    this.disposed = true
    this.stopEmailTimer()
    this.stopFeedTimer()
    this.stopFeishu()
  }
}

function parseEmailInput(
  input: unknown
): { ok: true; value: EmailConnectInput & { host?: string; port?: number } } | { ok: false; message: string } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const provider = String(raw.provider ?? '') as EmailProviderId
  if (!EMAIL_PRESETS.some((item) => item.id === provider)) return { ok: false, message: '请选择邮箱类型' }
  const email = String(raw.email ?? '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: '邮箱地址格式不正确' }
  const password = String(raw.password ?? '').trim()
  if (!password) return { ok: false, message: '请填写密码或授权码' }
  const host = typeof raw.host === 'string' ? raw.host.trim() : undefined
  const portRaw = raw.port
  const port = typeof portRaw === 'number' ? portRaw : typeof portRaw === 'string' ? Number(portRaw) : undefined
  return { ok: true, value: { provider, email, password, ...(host ? { host } : {}), ...(port ? { port } : {}) } }
}

function parseFeishuInput(input: unknown): { ok: true; value: FeishuConnectInput } | { ok: false; message: string } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const appId = String(raw.appId ?? '').trim()
  const appSecret = String(raw.appSecret ?? '').trim()
  if (!/^cli_[A-Za-z0-9]+$/.test(appId) && appId.length < 8) return { ok: false, message: 'App ID 格式不正确' }
  if (!appSecret) return { ok: false, message: '请填写 App Secret' }
  return { ok: true, value: { appId, appSecret } }
}

function friendlyImapError(message: string): string {
  const text = message.toLowerCase()
  if (/auth|login|invalid credentials|authenticationfailed/.test(text)) return '账号或授权码不正确（需要邮箱授权码，不是登录密码）'
  if (/certificate|self signed|ssl|tls/.test(text)) return 'SSL 证书或加密方式不匹配，请检查端口（一般是 993）'
  if (/timeout|etimedout|econnrefused|enotfound/.test(text)) return '连不上邮件服务器，请检查网络或服务器地址'
  return message
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function feishuContentText(message: FeishuMessage): string {
  const content = message.content ?? ''
  const type = message.message_type ?? 'text'
  if (type === 'text') {
    try {
      const parsed = JSON.parse(content) as { text?: string }
      return parsed.text ?? ''
    } catch {
      return content
    }
  }
  if (type === 'post') {
    try {
      const parsed = JSON.parse(content) as {
        title?: string
        content?: { tag?: string; text?: string }[][]
      }
      const lines = (parsed.content ?? [])
        .map((row) => row.map((node) => (node.tag === 'text' ? node.text ?? '' : '')).join(''))
        .filter(Boolean)
      return [parsed.title, ...lines].filter(Boolean).join('\n')
    } catch {
      return content
    }
  }
  if (type === 'image') return '[图片]'
  if (type === 'file') return '[文件]'
  if (type === 'audio') return '[语音]'
  if (type === 'media') return '[视频]'
  if (type === 'sticker') return '[表情]'
  return `[${CONNECTOR_NAMES.feishu}消息]`
}

interface FeedEntry {
  id: string
  title: string
  link?: string
  summary?: string
  publishedAt?: number
}

export function parseFeedText(text: string): FeedEntry[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return parseJsonFeed(trimmed)
  return parseXmlFeed(trimmed)
}

function parseXmlFeed(xml: string): FeedEntry[] {
  const items = matchBlocks(xml, 'item')
  const blocks = items.length > 0 ? items : matchBlocks(xml, 'entry')
  return blocks.map(parseXmlEntry).filter((entry) => entry.title.length > 0 || Boolean(entry.link))
}

function matchBlocks(xml: string, tag: string): string[] {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi')
  const result: string[] = []
  let match = pattern.exec(xml)
  while (match) {
    if (match[1]) result.push(match[1])
    match = pattern.exec(xml)
  }
  return result
}

function parseXmlEntry(block: string): FeedEntry {
  const title = cleanText(pickTag(block, ['title']))
  const link = pickLink(block)
  const summary = cleanText(
    stripHtml(pickTag(block, ['description', 'summary', 'content:encoded', 'content', 'media:description']))
  )
  const id = cleanText(pickTag(block, ['guid', 'id'])) || link || ''
  const publishedAt = parseDateValue(pickTag(block, ['pubDate', 'published', 'updated', 'dc:date']))
  return {
    id,
    title,
    ...(link ? { link } : {}),
    ...(summary ? { summary: summary.slice(0, 600) } : {}),
    ...(publishedAt ? { publishedAt } : {})
  }
}

function pickTag(block: string, tags: readonly string[]): string {
  for (const tag of tags) {
    const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i')
    const match = block.match(pattern)
    if (match?.[1] && match[1].trim()) return match[1]
  }
  return ''
}

function pickLink(block: string): string {
  const anchors = [...block.matchAll(/<link\b([^>]*)\/?>/gi)]
  let fallback = ''
  for (const anchor of anchors) {
    const attrs = anchor[1] ?? ''
    const href = attrs.match(/href\s*=\s*["']([^"']+)["']/i)?.[1]
    if (!href) continue
    if (/rel\s*=\s*["']alternate["']/i.test(attrs)) return decodeEntities(href.trim())
    if (!fallback) fallback = href.trim()
  }
  if (fallback) return decodeEntities(fallback)
  const textLink = block.match(/<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i)?.[1]
  return textLink ? decodeEntities(textLink.trim()) : ''
}

function parseJsonFeed(text: string): FeedEntry[] {
  try {
    const data = JSON.parse(text) as { items?: unknown } | unknown[] | null
    const items: unknown[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : []
    return items
      .filter((item): item is Record<string, unknown> =>
        item !== null && typeof item === 'object' && !Array.isArray(item)
      )
      .map((item) => {
        const title = cleanText(String(item.title ?? ''))
        const link = String(item.url ?? item.external_url ?? item.id ?? '')
        const summary = cleanText(String(item.summary ?? item.content_text ?? item.content_html ?? ''))
        const publishedAt = parseDateValue(String(item.date_published ?? item.date_modified ?? ''))
        return {
          id: String(item.id ?? link),
          title,
          ...(link ? { link } : {}),
          ...(summary ? { summary: summary.slice(0, 600) } : {}),
          ...(publishedAt ? { publishedAt } : {})
        }
      })
      .filter((entry) => entry.title.length > 0 || Boolean(entry.link))
  } catch {
    return []
  }
}

function cleanText(value: string): string {
  return decodeEntities(stripHtml(value)).replace(/\s+/g, ' ').trim()
}

function stripHtml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_, hex: string | undefined, dec: string) => {
      const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10)
      return code >= 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : '\ufffd'
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

function parseDateValue(value: string): number | undefined {
  const text = value.trim()
  if (!text) return undefined
  const stamp = Date.parse(text)
  return Number.isFinite(stamp) ? stamp : undefined
}

function matchesKeywords(entry: FeedEntry, keywords: readonly string[]): boolean {
  const haystack = `${entry.title} ${entry.summary ?? ''}`.toLowerCase()
  return keywords.some((keyword) => haystack.includes(keyword.toLowerCase()))
}

function buildFeedBody(entry: FeedEntry): string {
  const parts = [entry.title, entry.summary ?? '', entry.link ? `链接：${entry.link}` : ''].filter(Boolean)
  return parts.join('\n').slice(0, BODY_LIMIT).trim()
}

function parseFeedInput(
  input: unknown
): { ok: true; value: { url: string; name: string; keywords: string[] } } | { ok: false; message: string } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const address = String(raw.url ?? '')
    .trim()
    .replace(/^feed:\/\//i, 'https://')
  if (!/^https?:\/\/[^\s]+$/i.test(address)) return { ok: false, message: '请填写 http(s) 开头的订阅地址' }
  const url = isSafeFetchUrl(address)
  if (!url) return { ok: false, message: '请填写公共网络的订阅地址' }
  const host = new URL(url).hostname
  const name = String(raw.name ?? '').trim() || host
  const keywordsRaw = String(raw.keywords ?? '').trim()
  const keywords = keywordsRaw
    ? keywordsRaw
        .split(/[,，;；\n]+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 10)
    : []
  return { ok: true, value: { url, name: name.slice(0, 60), keywords } }
}

function toFeedView(feed: FeedConfig): FeedStatusView {
  return {
    id: feed.id,
    url: feed.url,
    name: feed.name,
    keywords: feed.keywords,
    received: feed.received,
    ...(feed.lastSyncAt ? { lastSyncAt: feed.lastSyncAt } : {}),
    ...(feed.lastError ? { lastError: feed.lastError } : {})
  }
}

function normalizeFeed(feed: FeedConfig): FeedConfig {
  return {
    id: feed.id || randomUUID().slice(0, 8),
    url: feed.url,
    name: feed.name || feed.url,
    keywords: Array.isArray(feed.keywords) ? feed.keywords : [],
    received: typeof feed.received === 'number' ? feed.received : 0,
    seen: Array.isArray(feed.seen) ? feed.seen : [],
    ...(feed.lastSyncAt ? { lastSyncAt: feed.lastSyncAt } : {}),
    ...(feed.lastError ? { lastError: feed.lastError } : {})
  }
}
