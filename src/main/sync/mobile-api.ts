import { mobileTools } from './mobile-tools'
import { syncLibrary } from './library'
import { hostname } from 'node:os'
import { recordRequest, type RecordExchange } from '@shared/record-sync'
import type { InputPart, MessageQuote, SubmitEnvelope } from '@shared/ipc-contracts'
import { errorText } from '@shared/message-catalog'
import {
  LIMITS,
  goalCreateInputSchema,
  goalIdSchema,
  goalStatusActionSchema,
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
import { DAY_MS, truncateToMinute } from '@shared/time-kit'
import { z } from 'zod'
import type { AppContext } from '../app-context'
import type { SyncHttpRequest, SyncHttpResponse } from './server'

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

const mobileEventChange = z.object({
  eventId: z.string().min(1).max(128),
  before: scheduleCreateInputSchema.optional(),
  after: scheduleCreateInputSchema.optional()
})

// Compare only the editable fields. Reminder delivery and conflict flags can change independently.
function sameEvent(a: z.infer<typeof scheduleCreateInputSchema>, b: z.infer<typeof scheduleCreateInputSchema>): boolean {
  return a.title === b.title && a.startAt === truncateToMinute(b.startAt) && a.endAt === truncateToMinute(b.endAt) &&
    (a.location ?? '') === (b.location ?? '') && (a.note ?? '') === (b.note ?? '') &&
    !!a.isDeadlineOnly === !!b.isDeadlineOnly && (!a.isDeadlineOnly ||
      (a.deadlineAt === truncateToMinute(b.deadlineAt ?? b.endAt) &&
       a.deadlineReminderIntervalHours === b.deadlineReminderIntervalHours))
}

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
  constructor(private readonly ctx: AppContext, private readonly records?: RecordExchange) {}

  async dispatch(req: SyncHttpRequest, deviceId: string): Promise<SyncHttpResponse> {
    const path = req.path
    const method = req.method.toUpperCase()

    if (method === 'GET' && path === '/api/v1/revision') {
      return {
        status: 200,
        body: {
          revision: this.ctx.store.revision,
          eventSync: true,
          recordSync: !!this.records,
          recordDetails: !!this.records,
          librarySync: true,
          serverTime: this.ctx.clock()
        }
      }
    }

    if (method === 'GET' && (path === '/api/v1/snapshot' || path === '/api/v1/snapshot/all-events')) {
      return this.snapshot(path.endsWith('/all-events'))
    }

    if (method === 'GET' && path === '/api/v1/snapshot/library') return this.snapshot(true, true)

    if (method !== 'POST') {
      return apiError(404, '接口不存在')
    }

    const body = parseJsonBody(req.body)
    if (!body) {
      return apiError(400, '请求体不是有效的 JSON')
    }

    switch (path) {
      case '/api/v1/tools':
        try {
          return { status: 200, body: await mobileTools(this.ctx, body, this.records) }
        } catch (error) {
          return apiError(400, error instanceof Error ? error.message : '操作失败')
        }
      case '/api/v1/library/sync':
        return { status: 200, body: { issue: syncLibrary(this.ctx, body), received: true } }
      case '/api/v1/records/sync': {
        if (!this.records) return apiError(503, '请打开桌面主窗口')
        const request = recordRequest.safeParse(body)
        if (!request.success) return apiError(400, '记录同步参数无效')
        try {
          return { status: 200, body: await this.records(request.data) }
        } catch {
          return apiError(503, '无法同步桌面记录，请检查主窗口和本机存储')
        }
      }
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
      case '/api/v1/events/sync':
        return this.syncEvent(body)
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
      default:
        return apiError(404, '接口不存在')
    }
  }

  private snapshot(allEvents: boolean, library = false): SyncHttpResponse {
    const now = this.ctx.clock()
    const minEnd = now - 14 * DAY_MS
    const maxStart = now + 90 * DAY_MS
    const events = this.ctx.store
      .snapshot()
      .events.filter((event) => event.status === 'active' && (allEvents || (event.endAt >= minEnd && event.startAt <= maxStart)))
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
        messages: this.ctx.conversation.history(library ? 500 : 200),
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

  private syncEvent(body: Record<string, unknown>): SyncHttpResponse {
    const parsed = mobileEventChange.safeParse(body)
    if (!parsed.success) return apiError(400, '请检查日程标题、时间和备注')
    const { eventId, before, after } = parsed.data
    if (!before && (!after || !/^evt_m_[0-9a-f]{32}$/.test(eventId))) return apiError(400, '新日程编号无效')
    const found = this.ctx.store.snapshot().events.find(event => event.eventId === eventId)
    const current = found?.status === 'active' ? found : undefined
    // Lost acknowledgements are safe to replay, including deletes. Never revive a cancelled ID.
    if (after ? current && sameEvent(current, after) : !current) {
      return { status: 200, body: { eventId } }
    }
    if (before ? !current || !sameEvent(current, before) : found) {
      return { status: 200, body: { eventId, conflict: true, current } }
    }
    if (!after) return this.eventCancel({ eventId })
    if (!before) return this.eventCreate(after, eventId)
    return this.eventUpdate({
      ...after, eventId,
      location: after.location ?? '', note: after.note ?? '',
      isDeadlineOnly: after.isDeadlineOnly ?? false,
      deadlineReminderIntervalHours: after.deadlineReminderIntervalHours ?? null
    })
  }

  private eventCreate(body: Record<string, unknown>, mobileEventId?: string): SyncHttpResponse {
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
      { allowConflict: true, allowPast: true, ...(mobileEventId ? { mobileEventId } : {}) }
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
}
