import { z } from 'zod'

/**
 * 消息接入（连接中心）的共享契约：渲染层与主进程共用。
 * 目标是把「自己去写脚本、POST Webhook」变成应用内的「点连接 → 按提示授权 → 自动收消息」。
 */

export type ConnectorId = 'email' | 'feishu' | 'feed' | 'wechat' | 'qq'

export type ConnectorState = 'off' | 'connecting' | 'on' | 'error'

export interface ConnectorStatusView {
  readonly id: ConnectorId
  readonly name: string
  readonly state: ConnectorState
  readonly account?: string
  readonly detail: string
  readonly lastSyncAt?: number
  readonly lastError?: string
  /** 本次连接后收到的消息数 */
  readonly received: number
  /** 是否由应用内授权流程直连（false 表示只能借助桌面监听等本机能力） */
  readonly canConnect: boolean
}

export type EmailProviderId = 'qq' | '163' | '126' | 'gmail' | 'custom'

export interface EmailProviderPreset {
  readonly id: EmailProviderId
  readonly name: string
  readonly host: string
  readonly port: number
  /** 授权码从哪里拿 */
  readonly hint: string
  readonly custom?: boolean
}

export const EMAIL_PRESETS: readonly EmailProviderPreset[] = [
  {
    id: 'qq',
    name: 'QQ 邮箱',
    host: 'imap.qq.com',
    port: 993,
    hint: 'QQ 邮箱 → 设置 → 账号与安全 → 开启 IMAP，并生成「授权码」，这里填授权码而不是 QQ 密码。'
  },
  {
    id: '163',
    name: '网易 163 邮箱',
    host: 'imap.163.com',
    port: 993,
    hint: '163 邮箱 → 设置 → POP3/SMTP/IMAP → 开启 IMAP，新增「授权码」，这里填授权码。'
  },
  {
    id: '126',
    name: '网易 126 邮箱',
    host: 'imap.126.com',
    port: 993,
    hint: '126 邮箱 → 设置 → POP3/SMTP/IMAP → 开启 IMAP，新增「授权码」，这里填授权码。'
  },
  {
    id: 'gmail',
    name: 'Gmail',
    host: 'imap.gmail.com',
    port: 993,
    hint: '先开启两步验证，再在「应用专用密码」里生成 16 位密码填到这里；普通密码无法登录。'
  },
  {
    id: 'custom',
    name: '自定义 / 学校邮箱',
    host: '',
    port: 993,
    hint: '填写学校或公司邮箱的 IMAP 服务器地址与端口（一般 993 为加密端口），密码按学校说明填写。',
    custom: true
  }
]

export interface EmailConnectInput {
  readonly provider: EmailProviderId
  readonly email: string
  readonly password: string
  readonly host?: string
  readonly port?: number
  /** 监控站默认只取信封，AI 整理可读取命中的正文文本。 */
  readonly stationOnly?: boolean
  readonly senders?: readonly string[]
  readonly useAssistant?: boolean
}

export const emailSender = z.string().trim().max(254).email().toLowerCase()
export const emailSenders = z.array(emailSender).max(50).transform(list => [...new Set(list)])

export function splitEmailSenders(text: string): string[] {
  return text.split(/[,，;；、\s]+/u).filter(Boolean)
}

export const emailDigest = z.object({
  category: z.enum(['待办理', '待回复', '日程', '通知', '其他']),
  summary: z.string().trim().min(1).max(240),
  actions: z.array(z.string().trim().min(1).max(100)).max(3),
  deadline: z.string().trim().max(60)
}).strict()
export type EmailDigest = z.infer<typeof emailDigest>

export interface EmailUpdate {
  readonly subject: string
  readonly sender: string
  readonly senderAddress?: string
  readonly time: number
  readonly digest?: EmailDigest
  readonly summarizing?: boolean
  readonly aiIssue?: 'private' | 'noText' | 'failed' | 'unavailable'
}

export const emailSearchInput = z.object({
  account: z.string().min(1),
  field: z.enum(['all', 'from', 'subject']),
  query: z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f\u007f]+$/u)
}).strict()
export type EmailSearchInput = z.infer<typeof emailSearchInput>
export type EmailSearchResult =
  | { ok: true; updates: readonly EmailUpdate[]; total: number }
  | { ok: false; message: string }

export interface FeishuConnectInput {
  readonly appId: string
  readonly appSecret: string
}

export const STATION_INTERVALS = { 0: '手动监测', 15: '每 15 分钟', 60: '每 1 小时', 1440: '每 1 天' } as const
export const STATION_NOTIFICATIONS = { desktop: '电脑弹窗', app: '应用内弹窗', station: '仅监控站内更新' } as const

export interface StationSettings {
  readonly intervalMinutes: keyof typeof STATION_INTERVALS
  readonly notification: keyof typeof STATION_NOTIFICATIONS
}

export interface ConnectorsView {
  readonly websites?: readonly import('./website').WebsiteView[]
  readonly websiteWarning?: string
  readonly plugins: readonly import('./monitor-plugin').MonitorPluginView[]
  readonly extensions?: readonly import('./plugins').ExtensionView[]
  readonly station: StationSettings
  readonly stationUnread?: string
  readonly articles: Readonly<Record<string, WechatArticle>>
  readonly items: readonly ConnectorStatusView[]
  readonly emailPresets: readonly EmailProviderPreset[]
  readonly emailUpdates?: readonly EmailUpdate[]
  readonly emailSenders?: readonly string[]
  readonly emailUseAssistant?: boolean
  readonly emailStationReceived?: number
  readonly feeds: readonly FeedStatusView[]
  readonly weReadAccounts: readonly WeReadAccount[]
}

export interface WeReadAccount {
  readonly id: string
  readonly name: string
  readonly biz: string
  readonly alias?: string
}

export const WE_READ_ACCOUNTS = [
  { id: 'weread:bupt', name: '北京邮电大学', biz: 'MjM5OTg4ODIxNA==' },
  { id: 'weread:youth', name: '北邮青年', biz: 'MjM5OTUxMjA1MA==' }
] as const

export type WechatLatest =
  | { ok: true; title: string; link: string; accountId?: string; time: number | null; directoryTime?: number }
  | { ok: false; message: string; qr?: string }

export type WechatArticle = Extract<WechatLatest, { ok: true }>

export interface FeedUpdate {
  read?: boolean
  title: string
  link?: string
  time: number
}

export interface FeedStatusView {
  readonly updates?: readonly FeedUpdate[]
  readonly wechat?: boolean
  readonly id: string
  readonly url: string
  readonly name: string
  readonly keywords: readonly string[]
  readonly received: number
  readonly lastSyncAt?: number
  readonly lastError?: string
}

export interface FeedAddInput {
  readonly wechat?: boolean
  readonly url: string
  readonly name?: string
  readonly keywords?: string
}

const sourceLabel = z.string().trim().max(100).regex(/^[^\u0000-\u001f\u007f]*$/u)
export const stationSourceEdit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('feed'), id: z.string().min(1), url: z.string().max(2048),
    name: sourceLabel, keywords: z.string().max(1000), reset: z.boolean() }).strict(),
  z.object({ kind: z.literal('publisher'), id: z.string().min(1), alias: sourceLabel }).strict(),
  z.object({ kind: z.literal('emailMonitoring'), account: z.string().min(1), senders: emailSenders, useAssistant: z.boolean() }).strict(),
  z.object({ kind: z.literal('email'), account: z.string().min(1), password: z.string().trim().min(1).max(1024) }).strict()
])
export type StationSourceEdit = z.infer<typeof stationSourceEdit>

export interface ConnectorActionResult {
  readonly ok: boolean
  readonly message: string
  readonly view: ConnectorsView
}

export const CONNECTOR_NAMES: Readonly<Record<ConnectorId, string>> = {
  email: '邮件',
  feishu: '飞书',
  feed: '订阅源',
  wechat: '微信',
  qq: 'QQ'
}
