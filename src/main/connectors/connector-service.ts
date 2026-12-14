import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import * as Lark from '@larksuiteoapi/node-sdk'
import { ImapFlow, type MessageAddressObject } from 'imapflow'
import { friendlyImapError } from './email-errors'
import { htmlToText, prepareEmail, summarizeEmail, type EmailAssistant, type EmailCandidate } from './email-ai'
import { simpleParser } from 'mailparser'
import {
  CONNECTOR_NAMES,
  STATION_INTERVALS,
  STATION_NOTIFICATIONS,
  emailSearchInput,
  emailSenders,
  stationSourceEdit,
  WE_READ_ACCOUNTS,
  EMAIL_PRESETS,
  type ConnectorActionResult,
  type ConnectorId,
  type ConnectorState,
  type ConnectorStatusView,
  type ConnectorsView,
  type EmailConnectInput,
  type EmailProviderId,
  type EmailProviderPreset,
  type EmailSearchResult,
  type EmailUpdate,
  type FeishuConnectInput,
  type FeedStatusView
} from '@shared/connectors'
import { isGithubSource, repoEvent, type RepoEvent } from '@shared/monitor-source'
import type { FeedUpdate, StationSettings, WechatArticle, WechatLatest, WeReadAccount } from '@shared/connectors'
import { WeRead, isWeReadAccount } from './weread'
import { WeReadSessionStore } from './weread-session'
import { WebsiteMonitor, type WebsiteRuntime } from './website-monitor'
import { queryPlugin, restorePlugins, type InstalledPlugin } from './monitor-plugin'
import { collectSuggestions, prepareAnyPlugin, putExtension, restoreExtensions, runExtension, type InstalledExtension } from './extensions'
import type { MonitorChange } from '@shared/plugins'
import { isSafeFetchUrl } from '@shared/web/rules'
import type { Incoming } from '../concierge/inbox'
import { fetchPublicUrl, readLimitedText } from '../web/public-fetch'

const EMAIL_POLL_MS = 2 * 60_000
const DEFAULT_STATION: StationSettings = { intervalMinutes: 0, notification: 'station' }
const SEEN_LIMIT = 400
const BODY_LIMIT = 4000
const EMAIL_BATCH_SIZE = 20
const EMAIL_HEADER_BATCH = 100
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
  stationOnly?: boolean
  senders?: readonly string[]
  useAssistant?: boolean
  updates?: EmailUpdate[]
  lastUid: number
  /** 监控站累计命中数。消息接入另计实际入箱数，旧记录两者相同。 */
  received: number
  inboxReceived?: number
  lastSyncAt?: number
  lastError?: string
  seen: string[]
}

function matchesSender(config: EmailConfig, update: EmailUpdate): boolean {
  return !config.senders?.length || config.senders.includes(update.senderAddress?.toLowerCase() ?? '')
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
  pullSnapshot?: boolean
  updates?: FeedUpdate[]
  wechat?: boolean
  id: string
  url: string
  name: string
  keywords: string[]
  received: number
  lastSyncAt?: number
  lastError?: string
  seen: string[]
}

function stationSettings(input: unknown): StationSettings | undefined {
  if (!input || typeof input !== 'object') return
  const { intervalMinutes, notification } = input as StationSettings
  if (typeof intervalMinutes === 'number' && Object.hasOwn(STATION_INTERVALS, intervalMinutes) &&
      typeof notification === 'string' && Object.hasOwn(STATION_NOTIFICATIONS, notification)) {
    return { intervalMinutes, notification }
  }
  return undefined
}

interface StoredState {
  version: 1
  station?: StationSettings
  stationUnread?: string
  lastStationCheck?: number
  articles?: Record<string, WechatArticle>
  weReadAccounts?: WeReadAccount[]
  email?: EmailConfig
  feishu?: FeishuConfig
  feeds?: FeedConfig[]
  plugins?: InstalledPlugin[]
  extensions?: InstalledExtension[]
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
  readonly githubFetch?: (url: string, init: RequestInit) => Promise<Response>
  readonly emailAssistant?: EmailAssistant
  readonly website?: WebsiteRuntime
  readonly userDataDir: string
  readonly ingest: (message: Incoming, receiptId: string) => void
  readonly clock?: () => number
  readonly secretBox?: SecretBox
  readonly onChanged?: () => void
  readonly onStationUpdate?: (channel: 'desktop' | 'app', message: string) => void
  readonly emailPollMs?: number
}

export class ConnectorService {
  readonly weRead: WeRead
  private readonly websites?: WebsiteMonitor
  private readonly filePath: string
  private readonly secretBox: SecretBox
  private readonly clock: () => number
  private readonly pollMs: number
  private state: StoredState
  private emailState: ConnectorState = 'off'
  private feishuState: ConnectorState = 'off'
  private emailTimer: NodeJS.Timeout | null = null
  private emailSync?: { config: EmailConfig; task: Promise<void> }
  private emailQueue = Promise.resolve()
  private readonly summarizing = new WeakMap<EmailUpdate, EmailConfig>()
  private renewingEmail = false
  private feedTimer: NodeJS.Timeout | null = null
  private stationChanges?: string[]
  private feishuClient: Lark.WSClient | null = null
  private feishuApi: Lark.Client | null = null
  private readonly pendingFeishuMessages = new Set<string>()
  private readonly nameCache = new Map<string, string>()
  private disposed = false
  private started = false

  constructor(private readonly options: ConnectorServiceOptions) {
    this.filePath = `${options.userDataDir}/connectors.json`
    this.secretBox = options.secretBox ?? base64Box
    this.weRead = new WeRead(new WeReadSessionStore(options.userDataDir, this.secretBox), account => {
      if (this.disposed || this.accounts.some(item => item.biz === account.biz || item.name === account.name)) return false
      return this.persist({ ...this.state, weReadAccounts: [account, ...this.accounts] })
    }, (account, article) => {
      if (this.accounts.some(item => item.id === account.id)) this.rememberArticle(account, article)
    })
    this.clock = options.clock ?? (() => Date.now())
    if (options.website) {
      this.websites = new WebsiteMonitor(options.website, {
        clock: this.clock,
        changed: () => options.onChanged?.(),
        publish: changes => {
          if (this.stationChanges) this.stationChanges.push(...changes)
          else this.publishChanges(changes)
        }
      })
    }
    this.pollMs = options.emailPollMs ?? EMAIL_POLL_MS
    this.state = this.load()
    this.emailState = this.state.email?.lastError ? 'error' : this.state.email ? 'on' : 'off'
    this.feishuState = this.state.feishu ? 'on' : 'off'
  }

  private load(): StoredState {
    if (!existsSync(this.filePath)) return { version: 1, feeds: [] }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<StoredState>
      const plugins = restorePlugins(raw.plugins)
      return {
        version: 1,
        station: stationSettings(raw.station),
        plugins,
        extensions: restoreExtensions(raw.extensions, plugins),
        stationUnread: typeof raw.stationUnread === 'string' ? raw.stationUnread : undefined,
        lastStationCheck: Number.isFinite(raw.lastStationCheck) ? raw.lastStationCheck : undefined,
        articles: Object.fromEntries(Object.entries(raw.articles ?? {}).filter(([, article]) =>
          article?.ok === true && typeof article.title === 'string' && typeof article.link === 'string' && isWechatArticle(article.link))),
        weReadAccounts: Array.isArray(raw.weReadAccounts) ? raw.weReadAccounts.filter(isWeReadAccount) : undefined,
        ...(raw.email ? { email: raw.email } : {}),
        ...(raw.feishu ? { feishu: raw.feishu } : {}),
        feeds: Array.isArray(raw.feeds) ? raw.feeds.map((feed) => normalizeFeed(feed)) : []
      }
    } catch {
      return { version: 1 }
    }
  }

  private persist(state = this.state): boolean {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      writeFileSync(this.filePath, JSON.stringify(state, null, 2), 'utf-8')
    } catch {
      if (state === this.state) this.options.onChanged?.()
      return false
    }
    this.state = state
    this.options.onChanged?.()
    return true
  }

  private get accounts(): readonly WeReadAccount[] {
    return this.state.weReadAccounts ?? WE_READ_ACCOUNTS
  }

  private get station(): StationSettings {
    return this.state.station ?? DEFAULT_STATION
  }

  setStation(input: unknown): ConnectorActionResult {
    const station = stationSettings(input)
    if (!station) return this.result(false, '请选择有效的监测频率和通知方式')
    const changed = station.intervalMinutes !== this.station.intervalMinutes
    if (!this.persist({ ...this.state, station })) return this.result(false, '保存监控站设置失败，请检查资料目录权限')
    if (changed) this.scheduleStation()
    return this.result(true, '监控站设置已保存')
  }

  markStationSeen(id: unknown): void {
    if (id && id === this.state.stationUnread) this.persist({ ...this.state, stationUnread: undefined })
  }

  private rememberArticle(source: { id: string; name: string }, article: WechatArticle): void {
    if (this.disposed) return
    const articles = (this.state.articles ??= {})
    const previous = articles[source.id]
    articles[source.id] = article
    const changes = this.stationChanges ?? []
    if (previous && articleKey(previous.link) !== articleKey(article.link)) changes.push(source.name + ' · ' + article.title)
    if (!this.stationChanges) this.publishChanges(changes)
  }

  private publishChanges(changes: string[]): void {
    if (changes.length) this.state.stationUnread = randomUUID()
    const { notification } = this.station
    if (!this.persist() || !changes.length || notification === 'station') return
    const summary = changes[0].slice(0, 100) + (changes.length > 1 ? ' 等 ' + changes.length + ' 条更新' : '')
    this.options.onStationUpdate?.(notification, summary)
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

  private emailSummary(from?: MessageAddressObject, subject?: string, date?: Date | string): EmailUpdate {
    const time = date ? new Date(date).getTime() : NaN
    const address = from?.address?.trim()
    return {
      sender: (from?.name?.trim() || address || '未知发件人').slice(0, 160),
      ...(address && address.length <= 254 ? { senderAddress: address } : {}),
      subject: subject?.trim().slice(0, 240) || '（无主题）',
      time: Number.isFinite(time) ? time : this.clock()
    }
  }

  private rememberEmail(config: EmailConfig, mail: EmailCandidate, jobs: EmailCandidate[]): void {
    const { update } = mail
    if (!matchesSender(config, update)) return
    config.updates = [update, ...(config.updates ?? [])].slice(0, EMAIL_BATCH_SIZE)
    config.received += 1
    if (config.useAssistant === true) {
      jobs.unshift(mail)
      if (jobs.length > EMAIL_BATCH_SIZE) jobs.pop()
    }
  }

  private async emailSummaries(client: ImapFlow, uids: number[]): Promise<EmailCandidate[]> {
    if (!uids.length) return []
    const messages = await client.fetchAll(uids, { uid: true, envelope: true, internalDate: true }, { uid: true })
    return messages.sort((a, b) => a.uid - b.uid).map(({ uid, envelope, internalDate }) => ({
      uid, update: this.emailSummary(envelope?.from?.[0], envelope?.subject, internalDate ?? envelope?.date)
    }))
  }

  private async readEmailUpdates(client: ImapFlow, config: EmailConfig, uids: number[], jobs: EmailCandidate[]): Promise<void> {
    // 限定发件人时先分批核对所有新信封，再截取摘要，不能漏掉较早的匹配项。
    const start = config.senders?.length ? 0 : Math.max(0, uids.length - EMAIL_BATCH_SIZE)
    for (let i = start; i < uids.length; i += EMAIL_HEADER_BATCH) {
      const batch = uids.slice(i, i + EMAIL_HEADER_BATCH)
      const updates = await this.emailSummaries(client, batch)
      if (this.disposed || this.state.email !== config) return
      if (i === start) config.received += start
      for (const mail of updates) this.rememberEmail(config, mail, jobs)
      config.lastUid = batch[batch.length - 1]!
    }
  }

  private async receiveInbox(client: ImapFlow, config: EmailConfig, uids: number[], jobs: EmailCandidate[]): Promise<void> {
    for (const uid of uids.slice(0, EMAIL_BATCH_SIZE)) {
      const message = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
      if (message) {
        if (!message.source) throw new Error('邮件正文读取失败')
        const parsed = await simpleParser(message.source)
        if (this.disposed || this.state.email !== config) return
        const from = parsed.from?.value?.[0]
        const sender = from?.name || from?.address || '未知发件人'
        const text = parsed.text ?? htmlToText(typeof parsed.html === 'string' ? parsed.html : '')
        const id = parsed.messageId?.replace(/[<>]/g, '') || `uid-${uid}`
        const body = [parsed.subject ? `主题：${parsed.subject}` : '', text.trim()].filter(Boolean).join('\n').slice(0, BODY_LIMIT)
        if (body && !config.seen.includes(id)) {
          this.options.ingest({ source: '邮件', sender, body, group: false }, `email:${id}`)
          this.remember(config.seen, id)
          config.inboxReceived = (config.inboxReceived ?? config.received) + 1
          this.rememberEmail(config, { uid, text, update: this.emailSummary(from, parsed.subject, parsed.date) }, jobs)
        }
      }
      config.lastUid = uid
    }
  }

  private async queueEmailSummaries(client: ImapFlow, config: EmailConfig, jobs: EmailCandidate[]): Promise<void> {
    for (const mail of jobs) {
      const { update } = mail
      if (this.disposed || this.state.email !== config) return
      try {
        if (!this.options.emailAssistant?.()?.summarizeEmail) {
          Object.assign(update, { aiIssue: 'unavailable' })
          continue
        }
        const prepared = await prepareEmail(client, mail)
        if ('aiIssue' in prepared) {
          Object.assign(update, prepared)
          continue
        }
        // Do not hold the mailbox lock waiting for inference. Only the masked excerpt is queued.
        this.summarizing.set(update, config)
        this.emailQueue = this.emailQueue.then(async () => {
          const active = () => !this.disposed && this.state.email === config && config.updates?.includes(update)
          try {
            if (!active()) return
            const result = await summarizeEmail(this.options.emailAssistant, prepared.input)
            if (active()) Object.assign(update, result)
          } finally {
            this.summarizing.delete(update)
            if (active()) this.persist()
          }
        })
      } catch {
        Object.assign(update, { aiIssue: 'failed' })
      }
    }
  }

  private syncEmail(config: EmailConfig): Promise<void> {
    // 手动检查可以等待收件箱正在进行的轮询，避免重复收取。
    if (this.emailSync?.config === config) return this.emailSync.task
    const task = this.fetchEmail(config).finally(() => {
      if (this.emailSync?.config === config) this.emailSync = undefined
    })
    this.emailSync = { config, task }
    return task
  }

  private async withInbox<T>(config: EmailConfig, read: (client: ImapFlow) => Promise<T>): Promise<T> {
    const client = this.emailClient(config)
    try {
      await client.connect()
      const lock = await client.getMailboxLock('INBOX', { readOnly: true })
      try {
        return await read(client)
      } finally {
        lock.release()
      }
    } finally {
      await this.closeEmailClient(client)
    }
  }

  async searchEmail(input: unknown): Promise<EmailSearchResult> {
    const parsed = emailSearchInput.safeParse(input)
    if (!parsed.success) return { ok: false, message: '请填写发件人或邮件主题，最多 120 个字符' }
    const { account, field, query } = parsed.data
    const config = this.state.email
    const changed = { ok: false, message: '邮箱已断开或变更，请重新检索' } as const
    if (this.disposed || !config || config.email !== account) return changed
    try {
      const result = await this.withInbox(config, async client => {
        const criteria = field === 'all' ? { or: [{ from: query }, { subject: query }] } : { [field]: query }
        const found = await client.search(criteria, { uid: true })
        if (!Array.isArray(found)) throw new Error('检索失败')
        if (this.disposed || this.state.email !== config) return changed
        const latest = found.sort((a, b) => a - b).slice(-EMAIL_BATCH_SIZE)
        const messages = await this.emailSummaries(client, latest)
        return { ok: true, updates: messages.reverse().map(mail => mail.update), total: found.length } as const
      })
      return this.disposed || this.state.email !== config ? changed : result
    } catch (error) {
      return { ok: false, message: '检索失败。' + friendlyImapError(error) }
    }
  }

  private async fetchEmail(config: EmailConfig): Promise<void> {
    const before = config.received
    try {
      await this.withInbox(config, async client => {
        const uids = await this.fetchUids(client, config)
        if (this.disposed || this.state.email !== config) return
        const jobs: EmailCandidate[] = []
        try {
          if (config.stationOnly) await this.readEmailUpdates(client, config, uids, jobs)
          else await this.receiveInbox(client, config, uids, jobs)
        } finally {
          await this.queueEmailSummaries(client, config, jobs)
        }
        config.lastSyncAt = this.clock()
        delete config.lastError
      })
    } catch (error) {
      config.lastError = friendlyImapError(error)
    }
    if (this.disposed || this.state.email !== config) return
    this.emailState = config.lastError ? 'error' : 'on'
    const changes = this.stationChanges ?? []
    if (config.received > before) changes.push(`收到 ${config.received - before} 封新邮件`)
    if (!this.stationChanges) this.publishChanges(changes)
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
    const config = this.state.email
    if (this.emailTimer || !config || config.stationOnly) return
    const poll = () => {
      if (!this.disposed && this.state.email === config) void this.syncEmail(config)
    }
    this.emailTimer = setInterval(poll, this.pollMs)
    // 首次启动时稍等界面加载完再收
    setTimeout(poll, 4_000)
  }

  private stopEmailTimer(): void {
    if (!this.emailTimer) return
    clearInterval(this.emailTimer)
    this.emailTimer = null
  }

  private async probeEmail(config: EmailConfig): Promise<number> {
    return this.withInbox(config, async client => {
      const mailbox = client.mailbox
      if (!mailbox || !Number.isSafeInteger(mailbox.uidNext) || mailbox.uidNext < 1) throw new Error('无法确定新邮件的起点，请重试')
      return mailbox.uidNext - 1
    })
  }

  private async renewEmail(account: string, password: string): Promise<ConnectorActionResult> {
    const current = this.state.email
    if (!current || current.email !== account) return this.result(false, '当前邮箱已变更，请重新打开设置')
    if (this.renewingEmail) return this.result(false, '正在验证邮箱，请稍候')
    this.renewingEmail = true
    try {
      // Only authenticate against the saved server. A failed probe must leave the existing connection intact.
      const secret = this.secretBox.seal(password)
      await this.probeEmail({ ...current, secret })
      if (this.emailSync?.config === current) await this.emailSync.task
      if (this.disposed || this.state.email !== current) return this.result(false, '邮箱已断开或变更，未保存授权码')
      const previous = this.emailState
      this.emailState = 'on'
      if (!this.persist({ ...this.state, email: { ...current, secret, lastError: undefined } })) {
        this.emailState = previous
        return this.result(false, '邮箱保存失败，请检查资料目录权限')
      }
      this.stopEmailTimer()
      this.ensureEmailTimer()
      return this.result(true, '授权码已更新，原有邮件记录已保留')
    } catch (error) {
      return this.result(false, '授权码未更新。' + friendlyImapError(error))
    } finally {
      this.renewingEmail = false
    }
  }

  async connectEmail(input: unknown): Promise<ConnectorActionResult> {
    const parsed = parseEmailInput(input)
    if (!parsed.ok) return this.result(false, parsed.message)
    if (this.emailState === 'connecting') return this.result(false, '正在连接邮箱，请稍候')
    if (this.state.email) return this.result(false, '请先断开当前邮箱，再连接其他邮箱')
    const preset = this.preset(parsed.value.provider)
    const host = parsed.value.host?.trim() || preset.host
    const port = parsed.value.port ?? preset.port
    if (!host) return this.result(false, '请填写 IMAP 服务器地址')
    if (!Number.isInteger(port) || port < 1 || port > 65535) return this.result(false, '端口格式不正确')

    this.emailState = 'connecting'
    this.options.onChanged?.()
    const probe: EmailConfig = {
      provider: parsed.value.provider,
      email: parsed.value.email,
      stationOnly: parsed.value.stationOnly,
      senders: parsed.value.senders,
      useAssistant: parsed.value.useAssistant,
      host,
      port,
      secret: this.secretBox.seal(parsed.value.password),
      lastUid: 0,
      received: 0,
      seen: []
    }
    try {
      probe.lastUid = await this.probeEmail(probe)
      probe.lastSyncAt = this.clock()
    } catch (error) {
      this.emailState = 'off'
      this.options.onChanged?.()
      return this.result(false, `连接失败：${friendlyImapError(error)}`)
    }

    this.emailState = 'on'
    if (!this.persist({ ...this.state, email: probe })) {
      this.emailState = 'off'
      return this.result(false, '邮箱保存失败，请检查资料目录权限')
    }
    if (probe.stationOnly) return this.result(true, '邮箱已连接，将按监控站设置检查新邮件')
    this.ensureEmailTimer()
    void this.syncEmail(probe)
    return this.result(true, '邮件已连接，之后收到的新邮件会自动进入助手收件箱')
  }

  async disconnect(id: ConnectorId): Promise<ConnectorActionResult> {
    if (id === 'email') {
      if (!this.persist({ ...this.state, email: undefined })) return this.result(false, '断开邮箱失败，请检查资料目录权限')
      this.emailState = 'off'
      this.stopEmailTimer()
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
        detail: !email ? '支持 QQ 邮箱、163、126、Gmail 和自定义 IMAP 邮箱'
          : email.stationOnly ? `监控站 · ${STATION_INTERVALS[this.station.intervalMinutes]} · ${email.useAssistant ? 'AI 整理新邮件' : '仅查看邮件摘要'}`
          : `消息接入 · 每 ${Math.round(this.pollMs / 60_000)} 分钟收取新邮件到助手收件箱`,
        ...(email?.lastSyncAt ? { lastSyncAt: email.lastSyncAt } : {}),
        ...(email?.lastError ? { lastError: email.lastError } : {}),
        received: email?.inboxReceived ?? email?.received ?? 0,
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
            ? `${feeds.length} 个订阅 · ${STATION_INTERVALS[this.station.intervalMinutes]}`
            : '支持公众号 RSS 桥、博客 RSS / Atom，在监控站查看最新动态',
        ...(feedLastSync ? { lastSyncAt: feedLastSync } : {}),
        ...(feedError?.lastError ? { lastError: feedError.lastError } : {}),
        received: feedReceived,
        canConnect: true
      }
    ]
    return {
      websites: this.websites?.view(), websiteWarning: this.websites?.warning,
      items, emailPresets: EMAIL_PRESETS, emailSenders: email?.senders ?? [], emailStationReceived: email?.received ?? 0,
      emailUseAssistant: email?.useAssistant === true,
      emailUpdates: email?.updates?.filter(update => matchesSender(email, update))
        .map(update => this.summarizing.get(update) === email ? { ...update, summarizing: true } : update) ?? [],
      feeds: feeds.map(toFeedView), weReadAccounts: this.accounts,
      plugins: (this.state.plugins ?? []).map(({ code: _code, ...view }) => view),
      extensions: (this.state.extensions ?? []).map(({ source: _source, ...view }) => view),
      station: this.station, stationUnread: this.state.stationUnread, articles: this.state.articles ?? {}
    }
  }

  website(input: unknown): ConnectorActionResult {
    if (!this.websites) return this.result(false, '请从系统托盘退出并重新启动助手，以启用网站监听。')
    const { ok, message } = this.websites.action(input)
    return this.result(ok, message)
  }

  exportPlugin(id: unknown): string {
    const extension = this.state.extensions?.find(item => item.id === id)
    if (extension) return extension.source
    const plugin = this.state.plugins?.find(item => item.id === id)
    if (!plugin) throw new Error('找不到此插件，请重新选择')
    const { apiVersion, name, version, description, url, code } = plugin
    const manifest = JSON.stringify({ apiVersion, id: plugin.id, name, version, description, url }).replaceAll('*/', '*\\/')
    return '/* @monitor\n' + manifest + '\n*/\n' + code
  }

  async installPlugin(source: unknown, replace: unknown = false): Promise<ConnectorActionResult> {
    let plugin: InstalledPlugin | InstalledExtension
    try {
      plugin = await prepareAnyPlugin(source)
    } catch (error) {
      return this.result(false, error instanceof Error ? error.message : '插件校验失败')
    }
    const plugins = this.state.plugins ?? []
    const extensions = this.state.extensions ?? []
    const previous = plugins.find(item => item.id === plugin.id) ?? extensions.find(item => item.id === plugin.id)
    if (previous && replace !== true) return this.result(false, '此 ID 的插件已存在，请确认是否替换')
    if (previous && ('type' in previous ? previous.type : 'monitor') !== ('type' in plugin ? plugin.type : 'monitor')) {
      return this.result(false, '相同 ID 对应不同类型，请更换 ID 或先卸载旧插件')
    }
    if (previous) plugin.enabled = previous.enabled
    if ('type' in plugin && previous && 'type' in previous && plugin.type === 'workflow') plugin.suggestions = previous.suggestions
    const next = 'type' in plugin ? { extensions: putExtension(extensions, plugin) }
      : { plugins: [plugin, ...plugins.filter(item => item !== previous)] }
    if (!this.persist({ ...this.state, ...next })) return this.result(false, '无法保存插件，请检查资料目录权限')
    return this.result(true, (previous ? '已替换插件 · ' : '已导入插件 · ') + plugin.name)
  }

  async runPlugin(id: unknown, input: unknown) {
    const plugin = this.state.extensions?.find(item => item.id === id)
    if (!plugin) throw new Error('找不到此插件')
    const result = await runExtension(plugin, input, this.clock())
    if (!this.state.extensions?.includes(plugin)) throw new Error('插件已更改，请重试')
    return result
  }

  dismissSuggestion(id: unknown, suggestionId: unknown): void {
    const extensions = this.state.extensions ?? []
    const plugin = extensions.find(item => item.id === id && item.type === 'workflow')
    if (!plugin?.suggestions?.some(s => s.id === suggestionId)) return
    // A station check may still be running against this same workflow instance.
    const previous = plugin.suggestions
    plugin.suggestions = previous.filter(s => s.id !== suggestionId)
    if (!this.persist({ ...this.state })) {
      plugin.suggestions = previous
      throw new Error('无法移除草稿，请检查资料目录权限')
    }
  }

  managePlugin(id: unknown, action: unknown): ConnectorActionResult {
    const plugins = this.state.plugins ?? []
    const extensions = this.state.extensions ?? []
    const current = plugins.find(item => item.id === id) ?? extensions.find(item => item.id === id)
    if (!current) return this.result(false, '找不到此插件')
    if (action !== 'pause' && action !== 'resume' && action !== 'remove') return this.result(false, '未知插件操作')
    const next = 'type' in current
      ? { extensions: action === 'remove' ? extensions.filter(p => p !== current) : putExtension(extensions, { ...current, enabled: action === 'resume' }) }
      : { plugins: action === 'remove' ? plugins.filter(item => item !== current)
        : plugins.map(item => item === current ? { ...item, enabled: action === 'resume' } : item) }
    if (!this.persist({ ...this.state, ...next })) return this.result(false, '无法保存更改，请检查资料目录权限')
    return this.result(true, { pause: '已暂停', resume: '已启用', remove: '已卸载' }[action] + ' · ' + current.name)
  }

  async editSource(input: unknown): Promise<ConnectorActionResult> {
    const parsed = stationSourceEdit.safeParse(input)
    if (!parsed.success) return this.result(false, '请检查要保存的监控设置')
    const change = parsed.data
    if (change.kind === 'email') return this.renewEmail(change.account, change.password)
    if (change.kind === 'emailMonitoring') {
      const current = this.state.email
      if (!current || current.email !== change.account) return this.result(false, '当前邮箱已变更，请重新打开设置')
      if (this.emailSync?.config === current) await this.emailSync.task
      if (this.disposed || this.state.email !== current) return this.result(false, '邮箱已断开或变更，未保存监测设置')
      if (!this.persist({ ...this.state, email: { ...current, senders: change.senders, useAssistant: change.useAssistant } })) {
        return this.result(false, '监测设置保存失败，请检查资料目录权限')
      }
      this.stopEmailTimer()
      this.ensureEmailTimer()
      return this.result(true, '邮件监测设置已保存')
    }
    if (change.kind === 'publisher') {
      const account = this.accounts.find(item => item.id === change.id)
      if (!account) return this.result(false, '未找到该公众号')
      const weReadAccounts = this.accounts.map(item => item === account ? { ...item, alias: change.alias || undefined } : item)
      if (!this.persist({ ...this.state, weReadAccounts })) return this.result(false, '公众号备注保存失败')
      return this.result(true, '公众号备注已保存')
    }
    const feeds = this.state.feeds ?? []
    const current = feeds.find(item => item.id === change.id)
    if (!current) return this.result(false, '未找到该订阅')
    const next = parseFeedInput(change)
    if (!next.ok) return this.result(false, next.message)
    const { name, url, keywords } = next.value
    const changed = !sameFeedUrl(current.url, url)
    if (changed && !change.reset) return this.result(false, '更换订阅地址或事件前，请确认清空旧记录')
    if (feeds.some(item => item !== current && sameFeedUrl(item.url, url))) return this.result(false, '目标订阅已存在，请直接编辑该来源')
    const event = repoEvent(url)
    const feed: FeedConfig = {
      ...(changed ? { id: randomUUID().slice(0, 8), url, wechat: current.wechat, received: 0, seen: [] } : current),
      name, keywords: event === 'commits' || event === 'pulls' ? [] : keywords
    }
    const articles = { ...this.state.articles }
    if (changed) delete articles[current.id]
    if (!this.persist({ ...this.state, articles, feeds: feeds.map(item => item === current ? feed : item) })) {
      return this.result(false, '订阅保存失败，请检查资料目录权限')
    }
    return this.result(true, changed ? '来源已更换，请查询最新内容' : '订阅设置已保存')
  }

  addFeed(input: unknown): ConnectorActionResult {
    const parsed = parseFeedInput(input)
    if (!parsed.ok) return this.result(false, parsed.message)
    const feeds = (this.state.feeds ??= [])
    const existing = feeds.find(item => sameFeedUrl(item.url, parsed.value.url))
    if (existing) {
      if (parsed.value.wechat) existing.wechat = true
      existing.keywords = parsed.value.keywords
      if (parsed.value.name) existing.name = parsed.value.name
      this.persist()
      return this.result(true, '这个订阅已经在列表里，已更新名称和关键词')
    }
    const feed = {
      id: randomUUID().slice(0, 8),
      url: parsed.value.url,
      wechat: parsed.value.wechat,
      name: parsed.value.name,
      keywords: parsed.value.keywords,
      received: 0,
      seen: []
    }
    if (!this.persist({ ...this.state, feeds: [...feeds, feed] })) return this.result(false, '订阅保存失败，请检查资料目录权限')
    if (parsed.value.wechat) return this.result(true, '公众号已保存，点击「查询最新推文」获取文章')
    if (isGithubSource(parsed.value.url)) return this.result(true, 'GitHub 仓库已加入监控站')
    void this.checkFeeds(feed.id)
    return this.result(true, '订阅已添加')
  }

  removeFeed(feedId: unknown): ConnectorActionResult {
    const feeds = this.state.feeds ?? []
    if (typeof feedId !== 'string' || !feedId) return this.result(false, '订阅编号不正确')
    const articles = { ...this.state.articles }
    delete articles[feedId]
    if (feedId.startsWith('weread:')) {
      const remaining = this.accounts.filter(item => item.id !== feedId)
      if (remaining.length === this.accounts.length) return this.result(false, '未找到该公众号')
      if (!this.persist({ ...this.state, articles, weReadAccounts: remaining })) return this.result(false, '无法保存公众号列表，请检查资料目录权限。')
      return this.result(true, '公众号已移除')
    }
    const next = feeds.filter((item) => item.id !== feedId)
    if (next.length === feeds.length) return this.result(false, '没有找到这个订阅')
    if (!this.persist({ ...this.state, articles, feeds: next })) return this.result(false, '移除订阅失败，请检查资料目录权限')
    return this.result(true, '订阅已删除')
  }

  async latestWechat(id?: unknown): Promise<WechatLatest> {
    try {
      if (id && typeof id === 'object' && 'name' in id) {
        const name = typeof id.name === 'string' ? id.name.trim().normalize() : ''
        if (!name || name.length > 100 || /[\x00-\x1f]|https?:\/\//i.test(name)) {
          return { ok: false, message: '请填写微信公众号全称。' }
        }
        if (this.accounts.some(item => item.name === name)) {
          return { ok: false, message: '「' + name + '」已在列表中，可直接查询。' }
        }
        return this.weRead.latest({ name })
      }
      const account = this.accounts.find(item => item.id === (id === undefined ? WE_READ_ACCOUNTS[0].id : id))
      if (account) return this.weRead.latest(account)
      const feed = this.state.feeds?.find(item => item.wechat && item.id === id)
      if (!feed) return { ok: false, message: '未找到该公众号订阅' }
      const { response } = await fetchPublicUrl(feed.url, { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('订阅源返回 HTTP ' + response.status)
      }
      const entries = parseFeedText(await readLimitedText(response, FEED_MAX_BYTES), true)
      const article = latestArticle(entries)
      if (article.ok && this.state.feeds?.includes(feed)) this.rememberArticle(feed, article)
      return article
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '查询失败，请稍后重试' }
    }
  }

  readPull(id: unknown, link: unknown, time: unknown): ConnectorActionResult {
    const feed = this.state.feeds?.find(item => item.id === id && repoEvent(item.url) === 'pulls')
    const item = feed?.updates?.find(row => row.link === link && row.time === time)
    if (!item) return this.result(false, 'PR 已变化，请重新查询')
    item.read = true
    this.persist()
    return this.result(true, '已标为已读')
  }

  async checkFeeds(id?: unknown, scheduled = false): Promise<ConnectorActionResult> {
    if (this.stationChanges || this.disposed) return this.result(false, '正在监测，请稍候')
    const feeds = (this.state.feeds ?? []).filter(feed => id === undefined || feed.id === id)
    const plugins = (this.state.plugins ?? []).filter(plugin => plugin.enabled && (id === undefined || id === 'plugin:' + plugin.id))
    const accounts = id === undefined && this.weRead.connected ? this.accounts : []
    const email = id === undefined || id === 'email' ? this.state.email : undefined
    // Websites have per-source timers. Only the manual full check includes them.
    const websites = !scheduled && this.websites?.has(id) ? this.websites : undefined
    if (!feeds.length && !accounts.length && !email && !websites && !plugins.length) {
      return this.result(false, id === undefined ? '请先添加监控源，或点击「查询最新推文」登录微信读书' : '未找到该监控源')
    }
    const changes: string[] = []
    this.stationChanges = changes
    let failed = 0
    try {
      const mailCheck = email && this.syncEmail(email)
      const webCheck = websites?.check(id, changes)
      const pluginChanges: MonitorChange[] = []
      const workflows = this.state.extensions?.filter(p => p.enabled && p.type === 'workflow') ?? []
      for (const plugin of plugins) {
        if (this.disposed || !this.state.plugins?.includes(plugin)) continue
        try {
          const items = await queryPlugin(plugin)
          if (this.disposed || !this.state.plugins?.includes(plugin)) continue
          if (plugin.lastSyncAt !== undefined) {
            for (const item of items) {
              const old = plugin.items.find(previous => previous.id === item.id)
              if (!old || old.title !== item.title || old.link !== item.link) {
                changes.push(plugin.name + ' · ' + item.title)
                pluginChanges.push({ source: plugin.name, title: item.title, link: item.link })
              }
            }
          }
          plugin.items = items
          plugin.lastSyncAt = this.clock()
          delete plugin.lastError
        } catch (error) {
          if (!this.state.plugins?.includes(plugin)) continue
          failed++
          plugin.lastError = error instanceof Error ? error.message : '插件监测失败'
        }
      }
      for (const workflow of workflows) {
        if (pluginChanges.length && !this.disposed && this.state.extensions?.includes(workflow)) {
          await collectSuggestions(workflow, pluginChanges, this.clock())
        }
      }
      for (const feed of feeds) {
        if (this.disposed || !this.state.feeds?.includes(feed)) continue
        try {
          if (feed.wechat) {
            const article = await this.latestWechat(feed.id)
            if (!article.ok) throw new Error(article.message)
          } else {
            await this.syncFeed(feed, changes)
          }
          feed.lastSyncAt = this.clock()
          delete feed.lastError
        } catch (error) {
          failed++
          feed.lastError = error instanceof Error ? error.message : String(error)
        }
      }
      // Never start a login flow from a scheduled or bulk check.
      for (const account of accounts) {
        if (this.disposed || !this.weRead.connected) break
        if (this.accounts.includes(account) && !(await this.weRead.latest(account)).ok) failed++
      }
      if (mailCheck) await mailCheck
      if (webCheck) failed += await webCheck
      if (email && email === this.state.email && email.lastError) failed++
      if (!this.disposed) {
        if (id === undefined) this.state.lastStationCheck = this.clock()
        this.publishChanges(changes)
      }
    } finally {
      this.stationChanges = undefined
    }
    if (failed) return this.result(false, failed + ' 个来源检查失败，请查看对应来源的连接状态')
    if (email && !feeds.length && !accounts.length && !websites && !plugins.length) {
      return this.result(true, changes[0] ?? (email.senders?.length ? '暂无指定发件人的新邮件' : '暂无新邮件'))
    }
    return this.result(true, changes.length ? '检测到 ' + changes.length + ' 条更新' : '监测完成')
  }

  private scheduleStation(): void {
    if (this.feedTimer) clearTimeout(this.feedTimer)
    const interval = this.station.intervalMinutes * 60_000
    if (!interval || !this.started || this.disposed) return
    // Use the last full check across restarts so a daily check doesn't require 24 hours of uptime.
    const elapsed = this.state.lastStationCheck === undefined ? interval : this.clock() - this.state.lastStationCheck
    const delay = Math.max(0, interval - Math.max(0, elapsed))
    const poll = () => {
      this.feedTimer = setTimeout(poll, interval)
      void this.checkFeeds(undefined, true)
    }
    this.feedTimer = setTimeout(poll, delay)
  }

  private async fetchFeedPage(url: string, event?: RepoEvent): Promise<string> {
    const headers = {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PersonalAssistant/1.0',
      accept: event ? 'application/vnd.github+json' : 'application/rss+xml, application/atom+xml, application/feed+json, application/json, text/xml;q=0.9, */*;q=0.8'
    }
    // Only repoEvent's fixed HTTPS API endpoints may use the desktop network stack.
    const retry = event && this.options.githubFetch
    const deadline = AbortSignal.timeout(20_000)
    const readPage = async (response: Response) => {
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error(event ? githubStatusError(response) : `HTTP ${response.status}`)
      }
      return readLimitedText(response, FEED_MAX_BYTES)
    }
    try {
      const signal = retry ? AbortSignal.timeout(7_000) : deadline
      const { response } = await fetchPublicUrl(url, { headers, signal })
      return await readPage(response)
    } catch (error) {
      if (!event || !isNetworkError(error)) throw error
      if (!retry) throw githubNetworkError(error)
    }
    const response = await retry(url, {
      headers: { ...headers, 'cache-control': 'no-cache' },
      signal: deadline, credentials: 'omit', redirect: 'error'
    }).catch(reason => { throw githubNetworkError(reason) })
    return readPage(response).catch(error => {
      if (isNetworkError(error)) throw githubNetworkError(error)
      throw error
    })
  }

  private async syncFeed(feed: FeedConfig, changes: string[]): Promise<void> {
    const event = repoEvent(feed.url)
    if (event === 'pulls' || event === 'commits') {
      const base = feed.url.split('?')[0]
      const updates = new Map<string, FeedUpdate>()
      for (let page = 1; ; page++) {
        const query = event === 'commits' ? '?per_page=1' : '?state=open&per_page=30&page=' + page
        const rows = parseRepository(await this.fetchFeedPage(base + query, event), event)
        if (this.disposed || !this.state.feeds?.includes(feed)) return
        const before = updates.size
        for (const row of rows) {
          const link = row.link && isSafeFetchUrl(row.link)
          if (link) updates.set(link, { link, title: row.title.slice(0, 240), time: row.publishedAt ?? 0 })
          if (event === 'commits') break
        }
        if (event === 'commits' || rows.length < 30) break
        if (before === updates.size) throw new Error('GitHub 分页重复，请稍后重试')
      }
      const previous = new Map(feed.updates?.map(item => [item.link, item]))
      for (const item of updates.values()) {
        const old = previous.get(item.link)
        if (old?.time === item.time && old.title === item.title) {
          if (old.read) item.read = true
        } else if (feed.lastSyncAt !== undefined) {
          changes.push(feed.name + ' · ' + item.title)
        }
      }
      feed.updates = [...updates.values()]
      feed.pullSnapshot = event === 'pulls'
      feed.received = feed.updates.length
      return
    }
    const text = await this.fetchFeedPage(feed.url, event)
    if (this.disposed || feed.wechat || !this.state.feeds?.includes(feed)) return
    const items = event ? parseRepository(text, event) : parseFeedText(text)
    if (!event && !items.length && !/<(?:rss|feed|rdf:RDF)\b/i.test(text) && !isEmptyJsonFeed(text)) {
      throw new Error('无法识别订阅内容，请使用 RSS、Atom 或 JSON Feed 地址')
    }
    if (!items.length) return
    const firstRun = feed.lastSyncAt === undefined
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
      if (this.station.notification !== 'station') {
        this.options.ingest({ source: '订阅源', sender: feed.name, body, group: false }, `feed:${feed.id}:${key}`)
      }
      if (!firstRun) changes.push(feed.name + ' · ' + (item.title || body))
      feed.received += 1
      const link = item.link && isSafeFetchUrl(item.link)
      const update = { title: (item.title || body).slice(0, 240), time: item.publishedAt || now, ...(link ? { link } : {}) }
      feed.updates = [update, ...(feed.updates ?? [])].sort((a, b) => b.time - a.time).slice(0, 20)
      fresh += 1
      if (fresh >= 5) break
    }
  }

  start(): void {
    if (this.started || this.disposed) return
    this.started = true
    this.websites?.start()
    if (this.state.email) this.ensureEmailTimer()
    this.scheduleStation()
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
    this.websites?.stop()
    this.weRead.stop()
    this.disposed = true
    this.stopEmailTimer()
    if (this.feedTimer) clearTimeout(this.feedTimer)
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
  if (provider === 'custom' && !host) return { ok: false, message: '请填写 IMAP 服务器地址' }
  const senders = emailSenders.optional().safeParse(raw.senders)
  if (!senders.success) return { ok: false, message: '请填写完整的发件人邮箱，最多 50 个' }
  return { ok: true, value: { provider, email, password, stationOnly: raw.stationOnly === true,
    senders: senders.data, useAssistant: raw.useAssistant === true,
    ...(provider === 'custom' ? { host, port } : {}) } }
}

function parseFeishuInput(input: unknown): { ok: true; value: FeishuConnectInput } | { ok: false; message: string } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const appId = String(raw.appId ?? '').trim()
  const appSecret = String(raw.appSecret ?? '').trim()
  if (!/^cli_[A-Za-z0-9]+$/.test(appId) && appId.length < 8) return { ok: false, message: 'App ID 格式不正确' }
  if (!appSecret) return { ok: false, message: '请填写 App Secret' }
  return { ok: true, value: { appId, appSecret } }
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

function isWechatArticle(link: string): boolean {
  return /^https?:\/\/mp\.weixin\.qq\.com\/s(?:\/[\w-]+|\?[^#\s]+)/i.test(link)
}

// The same article can be returned with different tracking parameters.
function articleKey(link: string): string {
  const { pathname, searchParams } = new URL(link)
  if (pathname.startsWith('/s/')) return pathname
  const mid = searchParams.get('mid')
  return mid ? [searchParams.get('__biz'), mid, searchParams.get('idx') ?? '1'].join(':') : link
}

function latestArticle(entries: FeedEntry[]): WechatLatest {
  const item = entries.filter(entry => entry.publishedAt && entry.publishedAt <= Date.now())
    .sort((a, b) => b.publishedAt! - a.publishedAt!)[0]
  if (!item?.title || !item.link || !isWechatArticle(item.link) || !item.publishedAt) {
    return { ok: false, message: '未能核实最新推文的标题、原文链接和发布时间。可重试或配置公众号 RSS 地址。' }
  }
  return { ok: true, title: item.title, link: item.link, time: item.publishedAt }
}

function isEmptyJsonFeed(text: string): boolean {
  try {
    const data = JSON.parse(text)
    const items = Array.isArray(data) ? data : data?.items
    return Array.isArray(items) && !items.length
  } catch {
    return false
  }
}

function githubStatusError({ status, headers }: Response): string {
  if (status === 429 || (status === 403 && (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')))) {
    return `GitHub 请求次数已达上限（HTTP ${status}），请稍后再试`
  }
  if (status === 404) return 'GitHub 找不到公开仓库（HTTP 404），请核对仓库全称和可见性'
  if (status === 401 || status === 403) return `GitHub 拒绝访问（HTTP ${status}），请确认仓库可公开访问`
  return `GitHub 请求失败（HTTP ${status}），请稍后再试`
}

function isNetworkError(error: unknown): boolean {
  return error instanceof Error && (error instanceof TypeError || error.message === 'fetch failed' ||
    error.name === 'TimeoutError' || error.name === 'AbortError')
}

function githubNetworkError(error: unknown): Error {
  const cause = error instanceof Error ? error.cause : undefined
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : ''
  const detail = error instanceof Error ? `${error.name} ${error.message} ${code}` : ''
  if (/NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/i.test(detail)) return new Error('无法解析 api.github.com，请检查 DNS 或系统代理')
  if (/timeout|timed_out|AbortError/i.test(detail)) return new Error('连接 GitHub 超时，请检查网络或系统代理')
  return new Error('无法连接 api.github.com，请检查网络或系统代理后重试')
}

export function parseRepository(text: string, event: RepoEvent): FeedEntry[] {
  let rows: unknown
  try {
    rows = JSON.parse(text)
  } catch {
    throw new Error('GitHub 返回内容异常，请检查网络或系统代理')
  }
  if (!Array.isArray(rows)) throw new Error('GitHub 返回内容异常')
  return rows.filter(row => row?.html_url && !(event === 'issues' && row.pull_request) && !(event === 'pulls' && row.state === 'closed')).map(row => {
    const message = String(row.commit?.message ?? '').split('\n')
    const title = event === 'commits' ? message.shift() : event === 'releases'
      ? row.name || row.tag_name : '#' + row.number + ' ' + row.title
    return {
      id: String(row.sha || row.id || row.html_url),
      title: String(title || row.html_url),
      link: row.html_url,
      summary: String(row.body || message.join('\n')).slice(0, 600),
      publishedAt: parseDateValue(row.commit?.committer?.date || row.published_at || (event === 'pulls' && row.updated_at) || row.created_at || '')
    }
  })
}

export function parseFeedText(text: string, publishedOnly = false): FeedEntry[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return parseJsonFeed(trimmed, publishedOnly)
  return parseXmlFeed(trimmed, publishedOnly)
}

function parseXmlFeed(xml: string, publishedOnly: boolean): FeedEntry[] {
  const items = matchBlocks(xml, 'item')
  const blocks = items.length > 0 ? items : matchBlocks(xml, 'entry')
  return blocks.map(block => parseXmlEntry(block, publishedOnly)).filter((entry) => entry.title.length > 0 || Boolean(entry.link))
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

function parseXmlEntry(block: string, publishedOnly: boolean): FeedEntry {
  const title = cleanText(pickTag(block, ['title']))
  const link = pickLink(block)
  const summary = cleanText(
    stripHtml(pickTag(block, ['description', 'summary', 'content:encoded', 'content', 'media:description']))
  )
  const id = cleanText(pickTag(block, ['guid', 'id'])) || link || ''
  const publishedAt = parseDateValue(pickTag(block, publishedOnly ? ['pubDate', 'published', 'dc:date'] : ['pubDate', 'published', 'updated', 'dc:date']))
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

function parseJsonFeed(text: string, publishedOnly: boolean): FeedEntry[] {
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
        const publishedAt = parseDateValue(String(item.date_published ?? (publishedOnly ? '' : item.date_modified ?? '')))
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

function sameFeedUrl(current: string, next: string): boolean {
  return current === next || (!!repoEvent(current) && current.toLowerCase() === next.toLowerCase())
}

function parseFeedInput(
  input: unknown
): { ok: true; value: { url: string; name: string; keywords: string[]; wechat?: boolean } } | { ok: false; message: string } {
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
  if (host === 'mp.weixin.qq.com') return { ok: false, message: '请使用公众号的 RSS 桥地址，文章链接无法持续跟踪' }
  return { ok: true, value: { url, name: name.slice(0, 100), keywords, wechat: typeof raw.wechat === 'boolean' ? raw.wechat : undefined } }
}

function toFeedView(feed: FeedConfig): FeedStatusView {
  return {
    updates: feed.updates?.filter(item => !item.read),
    wechat: feed.wechat,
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
  const event = repoEvent(feed.url)
  const saved = Array.isArray(feed.updates) ? feed.updates : []
  if (event === 'pulls' && !feed.pullSnapshot) {
    delete feed.lastSyncAt
    feed.received = 0
  }
  return {
    pullSnapshot: feed.pullSnapshot,
    updates: event === 'pulls' ? (feed.pullSnapshot ? saved : []) : saved.slice(0, event === 'commits' ? 1 : 20),
    wechat: feed.wechat === true,
    id: feed.id || randomUUID().slice(0, 8),
    url: feed.url,
    name: feed.name || feed.url,
    keywords: event !== 'pulls' && event !== 'commits' && Array.isArray(feed.keywords) ? feed.keywords : [],
    received: typeof feed.received === 'number' ? feed.received : 0,
    seen: Array.isArray(feed.seen) ? feed.seen : [],
    ...(feed.lastSyncAt ? { lastSyncAt: feed.lastSyncAt } : {}),
    ...(feed.lastError ? { lastError: feed.lastError } : {})
  }
}
