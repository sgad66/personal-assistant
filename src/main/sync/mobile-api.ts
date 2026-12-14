import { hostname } from 'node:os'
import type { InputPart, MessageQuote, SubmitEnvelope } from '@shared/ipc-contracts'
import { errorText } from '@shared/message-catalog'
import {
  LIMITS,
  goalCreateInputSchema,
  goalIdSchema,
  goalStatusActionSchema,
  goalStepRequestSchema,
  memoryCreateInputSchema,
  memoryIdSchema,
  memoryUpdateInputSchema,
  messageQuoteSchema,
  proactiveSettingsPatchSchema,
  resolutionCommandSchema,
  scheduleCancelInputSchema,
  scheduleCreateInputSchema,
  scheduleUpdateInputSchema,
  submitEnvelopeSchema
} from '@shared/schemas'
import { repoEvent, repositoryFeed } from '@shared/monitor-source'
import { DAY_MS } from '@shared/time-kit'
import { z } from 'zod'
import type { AppContext } from '../app-context'
import type { SyncHttpRequest, SyncHttpResponse } from './server'
import { parseMobileCapture } from './mobile-capture'

const inboxMessageSchema = z.object({
  source: z.enum(['微信', 'QQ', '钉钉', '飞书', '邮件']),
  sender: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(16000),
  messageId: z.string().trim().min(1).max(180),
  group: z.boolean().default(false)
})

const mobileAttachmentSchema = z.object({
  kind: z.enum(['image', 'voice']),
  mimeType: z.string().min(1).max(100),
  fileName: z.string().min(1).max(200),
  base64: z.string().min(1),
  durationMs: z.number().int().positive().max(LIMITS.voiceMs).optional()
})

const mobileSubmitBodySchema = z.object({
  clientMessageId: z.string().min(8).max(128),
  text: z.string().trim().max(LIMITS.textChars).optional(),
  attachments: z.array(mobileAttachmentSchema).max(4).optional(),
  quotes: z.array(messageQuoteSchema).max(5).optional()
})

const mobileDeleteMessageSchema = z.object({
  messageId: z.string().trim().min(1).max(80)
})

const monitorCheckSchema = z.object({
  id: z.string().trim().max(120).optional()
})

const monitorFeedAddSchema = z.object({
  kind: z.enum(['github', 'rss']),
  address: z.string().trim().min(1).max(2048),
  event: z.enum(['commits', 'releases', 'issues', 'pulls']).optional(),
  name: z.string().trim().max(100).optional(),
  keywords: z.string().trim().max(500).optional(),
  wechat: z.boolean().optional()
})

const monitorFeedRemoveSchema = z.object({
  id: z.string().trim().min(1).max(120)
})

const monitorPullReadSchema = z.object({
  id: z.string().trim().min(1).max(120),
  link: z.string().trim().min(1).max(2048),
  time: z.number().optional()
})

const monitorWechatQuerySchema = z.object({
  id: z.string().trim().max(120).optional(),
  name: z.string().trim().max(100).optional()
})

function parseJsonBody(body: Buffer): Record<string, unknown> | undefined {
  if (body.length === 0) return {}
  try {
    const value: unknown = JSON.parse(body.toString('utf-8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

function apiError(status: number, error: string): SyncHttpResponse {
  return { status, body: { error } }
}

function normalizeImageMime(mimeType: string): 'image/png' | 'image/jpeg' | 'image/webp' | undefined {
  const lower = mimeType.toLowerCase().trim()
  if (lower === 'image/png') return 'image/png'
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg'
  if (lower === 'image/webp') return 'image/webp'
  return undefined
}

export class MobileApi {
  constructor(private readonly ctx: AppContext) {}

  async dispatch(req: SyncHttpRequest, deviceId: string): Promise<SyncHttpResponse> {
    const path = req.path
    const method = req.method.toUpperCase()

    if (method === 'GET' && path === '/api/v1/revision') {
      return {
        status: 200,
        body: {
          revision: this.ctx.store.revision,
          serverTime: this.ctx.clock()
        }
      }
    }

    if (method === 'GET' && path === '/api/v1/snapshot') {
      return this.snapshot()
    }

    if (method === 'GET' && path === '/api/v1/monitor/view') {
      return { status: 200, body: this.monitorStationView() }
    }

    if (method !== 'POST') {
      return apiError(404, '接口不存在')
    }

    const body = parseJsonBody(req.body)
    if (!body) {
      return apiError(400, '请求体不是有效的 JSON')
    }

    switch (path) {
      case '/api/v1/agent/capture':
        return parseMobileCapture(this.ctx, body)
      case '/api/v1/inbox/receive': {
        const parsed = inboxMessageSchema.safeParse(body)
        if (!parsed.success) return apiError(400, '消息格式有误')
        const m = parsed.data
        this.ctx.concierge.ingest(m, JSON.stringify([deviceId, m.source, m.messageId]))
        return { status: 200, body: { received: true } }
      }
      case '/api/v1/agent/submit':
        return this.agentSubmit(body)
      case '/api/v1/agent/resolve':
        return this.agentResolve(body)
      case '/api/v1/agent/delete':
        return this.agentDelete(body)
      case '/api/v1/events/create':
        return this.eventCreate(body)
      case '/api/v1/events/update':
        return this.eventUpdate(body)
      case '/api/v1/events/cancel':
        return this.eventCancel(body)
      case '/api/v1/goals/create':
        return this.goalCreate(body)
      case '/api/v1/goals/status':
        return this.goalStatus(body)
      case '/api/v1/goals/step':
        return this.goalStep(body)
      case '/api/v1/goals/delete':
        return this.goalDelete(body)
      case '/api/v1/goals/run':
        return this.goalRun(body)
      case '/api/v1/memories/create':
        return this.memoryCreate(body)
      case '/api/v1/memories/update':
        return this.memoryUpdate(body)
      case '/api/v1/memories/delete':
        return this.memoryDelete(body)
      case '/api/v1/proactive/update':
        return this.proactiveUpdate(body)
      case '/api/v1/monitor/check':
        return this.monitorCheck(body)
      case '/api/v1/monitor/feed/add':
        return this.monitorFeedAdd(body)
      case '/api/v1/monitor/feed/remove':
        return this.monitorFeedRemove(body)
      case '/api/v1/monitor/pull/read':
        return this.monitorPullRead(body)
      case '/api/v1/monitor/wechat/query':
        return this.monitorWechatQuery(body)
      default:
        return apiError(404, '接口不存在')
    }
  }

  private snapshot(): SyncHttpResponse {
    const now = this.ctx.clock()
    const minEnd = now - 14 * DAY_MS
    const maxStart = now + 90 * DAY_MS
    const events = this.ctx.store
      .snapshot()
      .events.filter((event) => event.status === 'active' && event.endAt >= minEnd && event.startAt <= maxStart)
      .sort((a, b) => a.startAt - b.startAt)

    return {
      status: 200,
      body: {
        revision: this.ctx.store.revision,
        serverTime: now,
        timeZone: this.ctx.timeZone,
        aiStatus: this.ctx.aiStatus(),
        desktopName: hostname(),
        events,
        messages: this.ctx.conversation.history(200),
        goals: this.ctx.goals.list(),
        memories: this.ctx.memories.list(),
        proactiveSettings: this.ctx.proactive.settings()
      }
    }
  }

  private emitConversationChanged(): void {
    this.ctx.events.emit('conversation-changed', { revision: this.ctx.store.revision })
  }

  private async agentSubmit(body: Record<string, unknown>): Promise<SyncHttpResponse> {
    const parsed = mobileSubmitBodySchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '对话请求参数有误')
    }

    const parts: InputPart[] = []
    const text = parsed.data.text
    if (text) {
      parts.push({ kind: 'text', text })
    }

    let envelope: SubmitEnvelope | undefined
    try {
      for (const attachment of parsed.data.attachments ?? []) {
        const encoded = attachment.base64.replace(/\s/g, '')
        const payload = encoded.replace(/={1,2}$/, '')
        if (/[^a-z0-9+/_-]/i.test(payload) || payload.length % 4 === 1 ||
            (encoded.length !== payload.length && encoded.length % 4 !== 0)) {
          return apiError(400, '附件编码无效')
        }
        const bytes = Buffer.from(payload, 'base64')
        if (bytes.byteLength === 0) {
          return apiError(400, '附件内容为空')
        }
        if (attachment.kind === 'image') {
          const mimeType = normalizeImageMime(attachment.mimeType)
          if (!mimeType) return apiError(400, '不支持的图片格式')
          if (bytes.byteLength > LIMITS.imageBytes) return apiError(413, '图片大小超出 10 MB 限制')
          const tempFilePath = this.ctx.tempFiles.stageBytes(attachment.fileName, bytes, 'image')
          parts.push({
            kind: 'image',
            tempFilePath,
            byteSize: bytes.byteLength,
            mimeType
          })
        } else {
          if (!attachment.mimeType.trim().toLowerCase().startsWith('audio/')) return apiError(400, '不支持的语音格式')
          if (bytes.byteLength > LIMITS.voiceBytes) return apiError(413, '语音大小超出 10 MB 限制')
          const tempFilePath = this.ctx.tempFiles.stageBytes(attachment.fileName, bytes, 'voice')
          parts.push({
            kind: 'voice',
            tempFilePath,
            durationMs: Math.max(1000, Math.min(LIMITS.voiceMs, attachment.durationMs ?? 5000))
          })
        }
      }

      if (parts.length === 0) {
        return apiError(400, '请输入内容或附带图片、语音')
      }

      const kinds = new Set(parts.map((part) => part.kind))
      const modality: SubmitEnvelope['modality'] =
        kinds.size >= 2 ? 'composite' : (parts[0]?.kind ?? 'text')

      const envelopeCandidate: SubmitEnvelope = {
        clientMessageId: parsed.data.clientMessageId,
        modality,
        parts,
        ...(parsed.data.quotes && parsed.data.quotes.length > 0
          ? { quotes: parsed.data.quotes as readonly MessageQuote[] }
          : {})
      }
      const validated = submitEnvelopeSchema.safeParse(envelopeCandidate)
      if (!validated.success) {
        return apiError(400, validated.error.issues[0]?.message ?? '输入格式有误')
      }

      envelope = validated.data
    } finally {
      if (!envelope) {
        for (const part of parts) {
          if (part.kind !== 'text') this.ctx.tempFiles.release(part.tempFilePath)
        }
      }
    }

    const result = await this.ctx.conversation.submit(envelope, {})
    this.emitConversationChanged()
    if (!result.ok) {
      return apiError(400, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private async agentResolve(body: Record<string, unknown>): Promise<SyncHttpResponse> {
    const parsed = resolutionCommandSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '确认操作参数有误')
    }
    const result = await this.ctx.conversation.resolve(parsed.data)
    this.emitConversationChanged()
    if (!result.ok) {
      return apiError(400, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private agentDelete(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = mobileDeleteMessageSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '消息编号无效')
    }
    const result = this.ctx.conversation.removeMessage(parsed.data.messageId)
    if (!result.ok) {
      return apiError(404, '该对话已不存在，可能已被删除')
    }
    this.emitConversationChanged()
    return { status: 200, body: result.data }
  }

  private eventCreate(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = scheduleCreateInputSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, parsed.error.issues[0]?.message ?? '日程信息填写有误')
    }
    const result = this.ctx.scheduleService.createEvent(
      {
        title: parsed.data.title,
        startAt: parsed.data.startAt,
        endAt: parsed.data.endAt,
        ...(parsed.data.location ? { location: parsed.data.location } : {}),
        ...(parsed.data.note ? { note: parsed.data.note } : {}),
        ...(parsed.data.isDeadlineOnly !== undefined ? { isDeadlineOnly: parsed.data.isDeadlineOnly } : {}),
        ...(parsed.data.deadlineAt !== undefined ? { deadlineAt: parsed.data.deadlineAt } : {}),
        ...(parsed.data.deadlineReminderIntervalHours !== undefined
          ? { deadlineReminderIntervalHours: parsed.data.deadlineReminderIntervalHours }
          : {}),
        sourceModality: 'text'
      },
      { allowConflict: true, allowPast: true }
    )
    if (!result.ok) {
      return apiError(400, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private eventUpdate(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = scheduleUpdateInputSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, parsed.error.issues[0]?.message ?? '日程信息填写有误')
    }
    const result = this.ctx.scheduleService.updateEvent(
      parsed.data.eventId,
      {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.startAt !== undefined ? { startAt: parsed.data.startAt } : {}),
        ...(parsed.data.endAt !== undefined ? { endAt: parsed.data.endAt } : {}),
        ...(parsed.data.location !== undefined ? { location: parsed.data.location } : {}),
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
        ...(parsed.data.isDeadlineOnly !== undefined ? { isDeadlineOnly: parsed.data.isDeadlineOnly } : {}),
        ...(parsed.data.deadlineAt !== undefined ? { deadlineAt: parsed.data.deadlineAt } : {}),
        ...(parsed.data.deadlineReminderIntervalHours !== undefined
          ? { deadlineReminderIntervalHours: parsed.data.deadlineReminderIntervalHours }
          : {})
      },
      { allowConflict: true }
    )
    if (!result.ok) {
      return apiError(404, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private eventCancel(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = scheduleCancelInputSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '日程编号无效')
    }
    const result = this.ctx.scheduleService.cancelEvent(parsed.data.eventId)
    if (!result.ok) {
      return apiError(404, errorText(result.error.code))
    }
    return { status: 200, body: { eventId: parsed.data.eventId } }
  }

  private goalCreate(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = goalCreateInputSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '目标参数有误')
    }
    const result = this.ctx.goals.create(parsed.data)
    if (!result.ok) {
      return apiError(400, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private goalStatus(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = goalStatusActionSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '目标状态参数有误')
    }
    const result = this.ctx.goals.setStatus(parsed.data)
    if (!result.ok) {
      return apiError(404, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private goalStep(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = goalStepRequestSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '目标步骤参数有误')
    }
    const result = this.ctx.goals.setStep(parsed.data)
    if (!result.ok) {
      return apiError(400, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private goalDelete(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = goalIdSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '目标编号无效')
    }
    const result = this.ctx.goals.remove(parsed.data.goalId)
    if (!result.ok) {
      return apiError(404, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private async goalRun(body: Record<string, unknown>): Promise<SyncHttpResponse> {
    const parsed = goalIdSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '目标编号无效')
    }
    const result = await this.ctx.goals.run(parsed.data.goalId)
    if (!result.ok) {
      return apiError(404, errorText(result.error.code))
    }
    this.emitConversationChanged()
    return { status: 200, body: result.data }
  }

  private memoryCreate(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = memoryCreateInputSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '记忆内容有误')
    }
    const result = this.ctx.memories.add(parsed.data.content, parsed.data.kind ?? 'fact', 'user')
    if (!result.ok) {
      return apiError(400, errorText(result.error.code))
    }
    if (parsed.data.pinned === true) {
      const updated = this.ctx.memories.update(result.data.memoryId, { pinned: true })
      if (updated.ok) return { status: 200, body: updated.data }
    }
    return { status: 200, body: result.data }
  }

  private memoryUpdate(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = memoryUpdateInputSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '记忆参数有误')
    }
    const result = this.ctx.memories.update(parsed.data.memoryId, {
      ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
      ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
      ...(parsed.data.pinned !== undefined ? { pinned: parsed.data.pinned } : {})
    })
    if (!result.ok) {
      return apiError(404, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private memoryDelete(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = memoryIdSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '记忆编号无效')
    }
    const result = this.ctx.memories.remove(parsed.data.memoryId)
    if (!result.ok) {
      return apiError(404, errorText(result.error.code))
    }
    return { status: 200, body: result.data }
  }

  private proactiveUpdate(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = proactiveSettingsPatchSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(400, '提醒设置参数有误')
    }
    const view = this.ctx.proactive.updateSettings(parsed.data)
    if (
      parsed.data.deadlineReminderIntervalHours !== undefined ||
      parsed.data.deadlineReminderTime !== undefined
    ) {
      this.ctx.scheduleService.rescheduleDeadlineReminders()
    }
    return { status: 200, body: view }
  }

  private monitorStationView() {
    const view = this.ctx.connectors.view()
    const emailConnector = view.items.find((item) => item.id === 'email')
    return {
      station: view.station,
      stationUnread: view.stationUnread,
      feeds: view.feeds.map((feed) => {
        const event = repoEvent(feed.url)
        const recent = feed.updates ?? []
        return {
          id: feed.id,
          name: feed.name,
          url: feed.url,
          repoEvent: event,
          keywords: feed.keywords,
          received: feed.received,
          lastSyncAt: feed.lastSyncAt,
          lastError: feed.lastError,
          updates:
            event === 'pulls'
              ? recent.filter((item) => !item.read).slice(0, 20)
              : event === 'commits'
                ? recent.slice(0, 1)
                : recent.slice(0, 20)
        }
      }),
      wechatAccounts: view.weReadAccounts.map((acc) => ({
        id: acc.id,
        name: acc.name,
        alias: acc.alias,
        article: view.articles[acc.id]
      })),
      email: {
        account: emailConnector?.account,
        senders: view.emailSenders ?? [],
        updates: (view.emailUpdates ?? []).slice(0, 20)
      },
      websites: (view.websites ?? []).map((site) => {
        const notices = site.recent?.notices?.length ? site.recent.notices : site.updates
        return {
          id: site.id,
          name: site.name,
          url: site.url,
          lastSyncAt: site.lastSyncAt,
          lastError: site.lastError,
          recentTitles: notices.slice(0, 5).map((item) => item.title)
        }
      }),
      plugins: view.plugins.map((plugin) => ({
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        enabled: plugin.enabled,
        lastSyncAt: plugin.lastSyncAt,
        lastError: plugin.lastError,
        items: plugin.items.slice(0, 10)
      }))
    }
  }

  private async monitorCheck(body: Record<string, unknown>): Promise<SyncHttpResponse> {
    const parsed = monitorCheckSchema.safeParse(body)
    if (!parsed.success) return apiError(400, '监测参数有误')
    const result = await this.ctx.connectors.checkFeeds(parsed.data.id || undefined)
    return {
      status: 200,
      body: {
        ok: result.ok,
        message: result.message,
        view: this.monitorStationView()
      }
    }
  }

  private monitorFeedAdd(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = monitorFeedAddSchema.safeParse(body)
    if (!parsed.success) return apiError(400, '订阅参数有误')
    const { kind, address, event, name, keywords, wechat } = parsed.data
    let input: { url: string; name?: string; keywords?: string; wechat?: boolean }
    try {
      if (kind === 'github') {
        const repo = repositoryFeed(address, event ?? 'commits')
        input = {
          url: repo.url,
          name: name || repo.name,
          ...(keywords ? { keywords } : {})
        }
      } else {
        input = {
          url: address,
          ...(name ? { name } : {}),
          ...(keywords ? { keywords } : {}),
          ...(wechat !== undefined ? { wechat } : {})
        }
      }
    } catch (error) {
      return apiError(400, error instanceof Error ? error.message : '来源地址无效')
    }
    const result = this.ctx.connectors.addFeed(input)
    if (!result.ok) {
      return apiError(400, result.message)
    }
    return {
      status: 200,
      body: {
        ok: result.ok,
        message: result.message,
        view: this.monitorStationView()
      }
    }
  }

  private monitorFeedRemove(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = monitorFeedRemoveSchema.safeParse(body)
    if (!parsed.success) return apiError(400, '订阅编号无效')
    const result = this.ctx.connectors.removeFeed(parsed.data.id)
    if (!result.ok) {
      return apiError(404, result.message)
    }
    return {
      status: 200,
      body: {
        ok: result.ok,
        message: result.message,
        view: this.monitorStationView()
      }
    }
  }

  private monitorPullRead(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = monitorPullReadSchema.safeParse(body)
    if (!parsed.success) return apiError(400, '已读参数有误')
    const result = this.ctx.connectors.readPull(parsed.data.id, parsed.data.link, parsed.data.time)
    if (!result.ok) {
      return apiError(400, result.message)
    }
    return {
      status: 200,
      body: {
        ok: result.ok,
        message: result.message,
        view: this.monitorStationView()
      }
    }
  }

  private async monitorWechatQuery(body: Record<string, unknown>): Promise<SyncHttpResponse> {
    const parsed = monitorWechatQuerySchema.safeParse(body)
    if (!parsed.success) return apiError(400, '公众号查询参数有误')
    const target = parsed.data.id?.trim()
      ? parsed.data.id.trim()
      : parsed.data.name?.trim()
        ? { name: parsed.data.name.trim() }
        : undefined
    if (!target) return apiError(400, '请提供公众号编号或全称')
    const latest = await this.ctx.connectors.latestWechat(target)
    if (!latest.ok) {
      return {
        status: 200,
        body: {
          ok: false,
          needsQr: Boolean(latest.qr),
          message: latest.qr ? '请在电脑端扫码登录微信读书后再试' : latest.message,
          view: this.monitorStationView()
        }
      }
    }
    return {
      status: 200,
      body: {
        ok: true,
        message: '已获取最新推文',
        latest,
        view: this.monitorStationView()
      }
    }
  }
}
