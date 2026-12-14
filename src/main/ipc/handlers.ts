import { prepareAnyPlugin } from '../connectors/extensions'
import { extractDocument } from '../providers/local-media'
import { modelExcerpt } from '@shared/privacy'
import { registerTravelHandlers } from './travel'
import { deliveryExcerpts } from '../providers/delivery-model'
import { dialog, ipcMain, Notification, shell } from 'electron'
import type {

  AgentStreamEvent,
  BootstrapRequest,
  ConversationTurn,
  DeleteConversationRequest,
  DeleteMessageRequest,
  EventDetailQuery,
  HistoryQuery,
  PresenceState,
  ReminderResponse,
  StageTempFileRequest,
  SubmitEnvelope,
  SwitchConversationRequest,
  WeekQuery
} from '@shared/ipc-contracts'
import { CONTRACT_VERSION, IPC_CHANNELS } from '@shared/ipc-contracts'
import {
  LIMITS,
  aiAccessConfigInputSchema,
  aiConfigSchema,
  aiConnectionTestRequestSchema,
  careKindSchema,
  careSettingsPatchSchema,
  conversationIdSchema,
  eventDetailQuerySchema,
  goalCreateInputSchema,
  goalPlanInputSchema,
  goalStepRequestSchema,
  goalIdSchema,
  goalStatusActionSchema,
  memoryCreateInputSchema,
  memoryIdSchema,
  memoryImportLegacySchema,
  memoryUpdateInputSchema,
  mindDropSchema,
  mindSettingsPatchSchema,
  monitorSettingsPatchSchema,
  openExternalSchema,
  proactiveSettingsPatchSchema,
  webSettingsPatchSchema,
  reminderResponseSchema,
  resolutionCommandSchema,
  scheduleCancelInputSchema,
  scheduleCreateInputSchema,
  scheduleFeedbackSchema,
  scheduleUpdateInputSchema,
  stageTempFileSchema,
  submitEnvelopeSchema,
  weekQuerySchema
} from '@shared/schemas'
import { errorText } from '@shared/message-catalog'
import { z } from 'zod'
import { FOCUS_WINDOW_MS } from '@shared/focus-words'
import { keywordSchema } from '@shared/forum'
import { dailyReviewRequestSchema } from '@shared/daily-review'
import type { ISpeechToTextProvider, ITextUnderstandingProvider } from '../providers/types'
import { getWeekStart } from '@shared/time-kit'
import type { AppContext } from '../app-context'
import { resetLocalRecords } from '../services/reset-local-records'
import { readCompletions } from '../services/completions'
import { generateDailyReview } from '../services/daily-review'

const focusThoughtsSchema = z.array(z.object({
  text: z.string().trim().min(1).max(400),
  updatedAt: z.number().finite()
})).max(24)

function throwWith(message: string): never {
  throw new Error(message)
}

export function registerIpcHandlers(ctx: AppContext, mainContents?: () => Electron.WebContents | undefined): void {
  registerTravelHandlers(ctx)
  const presence: { value: PresenceState } = { value: 'foreground' }

  ipcMain.handle(IPC_CHANNELS.generateDailyReview, (_event, request: unknown) => {
    const parsed = dailyReviewRequestSchema.safeParse(request)
    if (!parsed.success) return throwWith('复盘日期或记录无效，请重新打开日记书。')
    return generateDailyReview(ctx, parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.pickResource, async () => {
    const picked = await dialog.showOpenDialog({ properties: ['openFile'] })
    return picked.filePaths[0]
  })

  ipcMain.handle(IPC_CHANNELS.progressVoice, async (_event, bytes: unknown, duration: unknown) => {
    if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > LIMITS.voiceBytes ||
      typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return throwWith('录音无效或过长')
    const channel = ctx.aiRegistry.current().asr
    if (channel.kind !== 'ready') return throwWith('请先配置语音识别')
    const path = ctx.tempFiles.stageBytes('progress.wav', new Uint8Array(bytes), 'voice')
    try {
      const result = await (channel.provider as ISpeechToTextProvider).transcribe(path, duration)
      if (!result.ok) return throwWith(errorText(result.error.code))
      return result.data.text.trim()
    } finally {
      ctx.tempFiles.release(path)
    }
  })

  const documentText = z.string().max(LIMITS.attachmentChars)
  const deliveryInput = z.union([documentText, z.object({ source: documentText, draft: documentText })])
  ipcMain.handle(IPC_CHANNELS.deliveries, async (_event, request: unknown) => {
    const parsed = deliveryInput.safeParse(request)
    if (!parsed.success) return throwWith('要求原文或提交稿无效或过长')
    const review = typeof parsed.data === 'object' ? parsed.data : undefined
    const source = typeof parsed.data === 'string' ? parsed.data : parsed.data.source
    if (!source.trim()) return throwWith('要求文本无效或过长')
    const channel = ctx.aiRegistry.current().text
    if (channel.kind !== 'ready') return throwWith('请先配置文字 AI')
    const provider = channel.provider as ITextUnderstandingProvider
    if (!provider.extractDeliveries) return throwWith('当前文字模型不支持拆分清单。')
    const result = await provider.extractDeliveries(parsed.data)
    if (!result.ok) {
      const name = (channel.actualPresetId ?? channel.presetId) === 'deepseek' ? 'DeepSeek' : '文字模型'
      if (result.error.failureCategory === 'unparsable') {
        return throwWith(name + (review ? ' 未返回可用的查漏结果，请重试。' : ' 未返回可用清单。可重试或选中原文后点「添加选段」。'))
      }
      return throwWith(name + ' · ' + errorText(result.error.code))
    }
    return deliveryExcerpts(source, result.data, review?.draft)
  })

  ipcMain.handle(IPC_CHANNELS.generateFocusGraph, async (_event, request: unknown) => {
    const thoughts = focusThoughtsSchema.safeParse(request)
    if (!thoughts.success) return throwWith('随想数据无效，请重新打开首页。')
    const cutoff = ctx.clock() - FOCUS_WINDOW_MS
    const recent = ctx.store.read((db) => [...db.messages, ...(db.conversations ?? []).flatMap(({ messages }) => messages)]
      .filter((message) => message.createdAt >= cutoff && message.content.trim())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 32)
      .reverse()
      .map(message => ({ role: message.role, text: modelExcerpt(message, 320).trim() })))
    if (!recent.ok) return throwWith('读取近期对话失败，请重试。')
    const notes = thoughts.data.filter(({ updatedAt }) => updatedAt >= cutoff)
    if (!recent.data.length && !notes.length) return { nodes: [], links: [] }

    const channel = ctx.aiRegistry.current().text
    const provider = channel.kind === 'ready' ? channel.provider as ITextUnderstandingProvider : undefined
    if (!provider?.generateFocusGraph) return throwWith('请先在设置中配置可用的文字 AI。')
    const local = channel.kind === 'ready' && channel.actualPresetId === 'local'
    const result = await provider.generateFocusGraph(JSON.stringify({
      conversations: local ? recent.data.slice(-8).map(({ role, text }) => ({ role, text: text.slice(0, 140) })) : recent.data,
      thoughts: (local ? notes.slice(0, 6).map(({ text }) => text.slice(0, 140)) : notes.map(({ text }) => text))
    }))
    if (!result.ok) return throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.completions, () => {
    const db = ctx.store.snapshot()
    const openGoals = db.goals.filter(g => g.status === 'active' || g.status === 'paused')
      .map(g => ({ id: g.goalId, title: g.title }))
    return { rows: readCompletions(db), openGoals }
  })

  ipcMain.handle(IPC_CHANNELS.bootstrap, async (_event, request: BootstrapRequest) => {
    if (ctx.store.loadFailed) {
      throwWith('日程读取异常，请稍后重试')
    }
    const requested =
      typeof request === 'object' && request !== null ? Number(request.contractVersion) : CONTRACT_VERSION
    const active = ctx.scheduleService.getWeek(getWeekStart(ctx.clock()))
    const count = active.ok ? active.data.totalCount : 0
    const view = ctx.aiView()
    return {
      contractVersion: Math.min(requested || CONTRACT_VERSION, CONTRACT_VERSION),
      currentWeekStart: getWeekStart(ctx.clock()),
      timeZone: ctx.timeZone,
      activeEventCount: count,
      notificationPermission: Notification.isSupported() ? 'granted' : 'denied',
      aiConfigured: ctx.aiStatus() !== 'local',
      aiStatus: ctx.aiStatus(),
      privacySandbox: view.privacySandbox !== false,
      aiChannelStates: {
        text: view.channels.text.availability,
        vision: view.channels.vision.availability,
        asr: view.channels.asr.availability
      },
      aiBindings: {
        text: { presetId: view.channels.text.presetId, endpoint: view.channels.text.endpoint },
        vision: { presetId: view.channels.vision.presetId, endpoint: view.channels.vision.endpoint },
        asr: { presetId: view.channels.asr.presetId, endpoint: view.channels.asr.endpoint }
      }
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentSubmit, async (event, envelope: SubmitEnvelope): Promise<ConversationTurn> => {
    const parsed = submitEnvelopeSchema.safeParse(envelope)
    if (!parsed.success) throwWith('请求参数有误')
    const sender = event.sender
    const clientMessageId = parsed.data.clientMessageId
    const send = (payload: AgentStreamEvent): void => {
      if (!sender.isDestroyed()) sender.send(IPC_CHANNELS.agentStream, payload)
    }
    try {
      if (parsed.data.parts.some((part) => part.kind !== 'text' && !ctx.tempFiles.isManagedPath(part.tempFilePath))) {
        throwWith(errorText('E_VALIDATION_FAILED'))
      }
      const result = await ctx.conversation.submit(parsed.data, {
        onAccepted: (userMessage) => send({ kind: 'accepted', clientMessageId, userMessage }),
        onProgress: (stage) => send({ kind: 'progress', clientMessageId, stage }),
        onDelta: (text) => send({ kind: 'delta', clientMessageId, text })
      })
      if (!result.ok) throwWith('请求参数有误')
      send({ kind: 'turn', clientMessageId, turn: result.data })
      return result.data
    } catch (error) {
      send({
        kind: 'failed',
        clientMessageId,
        errorText: error instanceof Error && error.message.length > 0 ? error.message : '操作失败，请重试'
      })
      throw error
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentTaskSources, () => ctx.concierge.taskSources())

  ipcMain.handle(IPC_CHANNELS.agentResolve, async (_event, command: unknown): Promise<ConversationTurn> => {
    const parsed = resolutionCommandSchema.safeParse(command)
    if (!parsed.success) throwWith('请求参数有误')
    const result = await ctx.conversation.resolve(parsed.data)
    if (!result.ok) throwWith('请求参数有误')
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.agentHistory, async (_event, query: HistoryQuery) => {
    const limit = typeof query?.limit === 'number' ? Math.max(1, Math.min(500, query.limit)) : 200
    return ctx.conversation.history(limit)
  })

  ipcMain.handle(IPC_CHANNELS.agentDeleteMessage, async (_event, request: DeleteMessageRequest) => {
    const messageId = typeof request?.messageId === 'string' ? request.messageId.trim() : ''
    if (messageId.length === 0 || messageId.length > 80) throwWith('请求参数有误')
    const result = ctx.conversation.removeMessage(messageId)
    if (!result.ok) throwWith('该对话已不存在，可能已被删除')
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.agentListConversations, async () => {
    return ctx.conversation.listConversations()
  })

  ipcMain.handle(IPC_CHANNELS.agentNewConversation, async () => {
    const result = await ctx.conversation.startNewConversation()
    if (!result.ok) throwWith('开启新对话失败，请稍后重试')
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.agentSwitchConversation, async (_event, request: SwitchConversationRequest) => {
    const parsed = conversationIdSchema.safeParse(request)
    if (!parsed.success) throwWith('请求参数有误')
    const result = await ctx.conversation.switchConversation(parsed.data.conversationId)
    if (!result.ok) throwWith('该历史对话已不存在')
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.agentDeleteConversation, async (_event, request: DeleteConversationRequest) => {
    const parsed = conversationIdSchema.safeParse(request)
    if (!parsed.success) throwWith('请求参数有误')
    const result = await ctx.conversation.deleteConversation(parsed.data.conversationId)
    if (!result.ok) throwWith('该历史对话已不存在')
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.scheduleWeek, async (_event, query: WeekQuery) => {
    const parsed = weekQuerySchema.safeParse(query)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.scheduleService.getWeek(parsed.data.weekStart)
    if (!result.ok) throwWith('日程读取异常，请稍后重试')
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.scheduleDetail, async (_event, query: EventDetailQuery) => {
    const parsed = eventDetailQuerySchema.safeParse(query)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.scheduleService.getDetail(parsed.data.eventId)
    if (!result.ok) throwWith('该事项已不存在')
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.scheduleCreate, async (_event, input: unknown) => {
    const parsed = scheduleCreateInputSchema.safeParse(input)
    if (!parsed.success) throwWith('日程信息填写有误')
    const result = ctx.scheduleService.createEvent(
      {
        title: parsed.data.title,
        startAt: parsed.data.startAt,
        endAt: parsed.data.endAt,
        ...(parsed.data.location !== undefined && parsed.data.location.length > 0
          ? { location: parsed.data.location }
          : {}),
        ...(parsed.data.note !== undefined && parsed.data.note.length > 0 ? { note: parsed.data.note } : {}),
        ...(parsed.data.isDeadlineOnly !== undefined ? { isDeadlineOnly: parsed.data.isDeadlineOnly } : {}),
        ...(parsed.data.deadlineAt !== undefined ? { deadlineAt: parsed.data.deadlineAt } : {}),
        ...(parsed.data.deadlineReminderIntervalHours !== undefined
          ? { deadlineReminderIntervalHours: parsed.data.deadlineReminderIntervalHours }
          : {}),
        sourceModality: 'text'
      },
      { allowConflict: true, allowPast: true }
    )
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.scheduleUpdate, async (_event, input: unknown) => {
    const parsed = scheduleUpdateInputSchema.safeParse(input)
    if (!parsed.success) throwWith('日程信息填写有误')
    const result = ctx.scheduleService.updateEvent(
      parsed.data.eventId,
      {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.mobility !== undefined ? { mobility: parsed.data.mobility } : {}),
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
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.scheduleCancel, async (_event, query: unknown) => {
    const parsed = scheduleCancelInputSchema.safeParse(query)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.scheduleService.cancelEvent(parsed.data.eventId)
    if (!result.ok) throwWith(errorText(result.error.code))
    return { eventId: parsed.data.eventId }
  })

  ipcMain.handle(IPC_CHANNELS.scheduleFeedback, (_event, input: unknown) => {
    const parsed = scheduleFeedbackSchema.safeParse(input)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.scheduleService.setFeedback(parsed.data.eventId, parsed.data.feedback)
    if (!result.ok) throwWith(errorText(result.error.code))
  })

  ipcMain.handle(IPC_CHANNELS.scheduleRecommendations, () => ctx.recommendations.list())
  ipcMain.handle(IPC_CHANNELS.scheduleAddRecommendation, (_event, query: { id?: unknown } | null) => {
    if (typeof query?.id !== 'string') throwWith('建议参数无效')
    return ctx.recommendations.add(query.id)
  })

  ipcMain.handle(IPC_CHANNELS.reminderRespond, async (_event, response: ReminderResponse) => {
    const parsed = reminderResponseSchema.safeParse(response)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.scheduler.handleResponse(parsed.data)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.goalList, () => ctx.goals.list())

  ipcMain.handle(IPC_CHANNELS.goalPlan, (_event, input: unknown) => {
    const parsed = goalPlanInputSchema.safeParse(input)
    if (!parsed.success) throwWith('请填写目标名称和要求')
    return ctx.goals.plan(parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.goalSetStep, (_event, input: unknown) => {
    const parsed = goalStepRequestSchema.safeParse(input)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.goals.setStep(parsed.data)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.goalCreate, (_event, input: unknown) => {
    const parsed = goalCreateInputSchema.safeParse(input)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.goals.create(parsed.data)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.goalSetStatus, (_event, request: unknown) => {
    const parsed = goalStatusActionSchema.safeParse(request)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.goals.setStatus(parsed.data)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.goalDelete, (_event, query: unknown) => {
    const parsed = goalIdSchema.safeParse(query)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.goals.remove(parsed.data.goalId)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.goalRun, async (_event, query: unknown) => {
    const parsed = goalIdSchema.safeParse(query)
    if (!parsed.success) throwWith('请求参数有误')
    const result = await ctx.goals.run(parsed.data.goalId)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.memoryList, () => ctx.memories.list())

  ipcMain.handle(IPC_CHANNELS.memoryCreate, (_event, input: unknown) => {
    const parsed = memoryCreateInputSchema.safeParse(input)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.memories.add(
      parsed.data.content,
      parsed.data.kind ?? 'fact',
      'user',
      parsed.data.pinned
    )
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.memoryUpdate, (_event, input: unknown) => {
    const parsed = memoryUpdateInputSchema.safeParse(input)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.memories.update(parsed.data.memoryId, {
      ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
      ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
      ...(parsed.data.pinned !== undefined ? { pinned: parsed.data.pinned } : {})
    })
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.memoryDelete, (_event, query: unknown) => {
    const parsed = memoryIdSchema.safeParse(query)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.memories.remove(parsed.data.memoryId)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.memoryClear, () => {
    const result = ctx.memories.clear()
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.memoryImportLegacy, (_event, input: unknown) => {
    const parsed = memoryImportLegacySchema.safeParse(input)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.memories.importLegacy(parsed.data.memories)
    if (!result.ok) throwWith(errorText(result.error.code))
    return { imported: result.data }
  })

  ipcMain.handle(IPC_CHANNELS.careGetSettings, () => ctx.care.settings())

  ipcMain.handle(IPC_CHANNELS.careSetSettings, (_event, patch: unknown) => {
    const parsed = careSettingsPatchSchema.safeParse(patch)
    if (!parsed.success) throwWith('请求参数有误')
    const result = ctx.care.updateSettings(parsed.data)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  ipcMain.handle(IPC_CHANNELS.careRunNow, async (_event, kind: unknown) => {
    const parsed = careKindSchema.safeParse(kind)
    if (!parsed.success) throwWith('请求参数有误')
    return { ran: await ctx.care.run(parsed.data, ctx.clock()) }
  })

  ipcMain.handle(IPC_CHANNELS.desktopPresence, async (_event, state: PresenceState) => {
    presence.value = state === 'background' ? 'background' : 'foreground'
    if (presence.value === 'foreground') {
      ctx.monitor?.setBackground(false)
    } else {
      ctx.tempFiles.purgeRetainedExcept([])
    }
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.aiConfigGet, async () => ctx.loadAiConfig())

  ipcMain.handle(IPC_CHANNELS.communitySettings, () => ({
    keywords: ctx.concierge.keywords(), relaxed: ctx.aiView().timeouts.relaxed
  }))
  ipcMain.handle(IPC_CHANNELS.communityKeywords, (_event, value: unknown) => {
    ctx.concierge.mergeKeywords(keywordSchema.parse(value))
  })
  ipcMain.handle(IPC_CHANNELS.communityTimeout, (_event, value: unknown) =>
    ctx.aiConfig.setRelaxedTimeout(z.boolean().parse(value)))

  ipcMain.handle(IPC_CHANNELS.aiConfigSet, async (_event, input: unknown) => {
    const parsed = aiAccessConfigInputSchema.or(aiConfigSchema).safeParse(input)
    if (!parsed.success) throwWith('AI 配置参数有误')
    return ctx.saveAiConfig(parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.aiTestConnection, async (_event, request: unknown) => {
    const parsed = aiConnectionTestRequestSchema.safeParse(request)
    if (!parsed.success) throwWith('AI 连接测试参数有误')
    return ctx.testAiConnection(parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.extractDocument, (_event, format: unknown, bytes: unknown) => {
    if ((format !== 'docx' && format !== 'pdf') || !(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 10 * 1024 * 1024) {
      throw new Error('请选择 10 MB 以内的 PDF 或 Word 文档。')
    }
    return extractDocument(format, bytes)
  })
  ipcMain.handle(IPC_CHANNELS.stageTempFile, async (_event, request: StageTempFileRequest) => {
    const parsed = stageTempFileSchema.safeParse(request)
    if (!parsed.success) throwWith('请求参数有误')
    const isImage = parsed.data.mimeType.startsWith('image/')
    const isAudio = parsed.data.mimeType.startsWith('audio/')
    if (!isImage && !isAudio) throwWith('请求参数有误')
    const kind = isImage ? 'image' : 'voice'
    const bytes = new Uint8Array(parsed.data.bytes)
    if (bytes.byteLength > (isImage ? LIMITS.imageBytes : LIMITS.voiceBytes)) throwWith('输入超出限制')
    try {
      const tempFilePath = ctx.tempFiles.stageBytes(parsed.data.fileName, bytes, kind)
      return { tempFilePath }
    } catch {
      throwWith('保存失败，请检查存储空间后重试')
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentReadMedia, (_event, mediaId: unknown) => {
    if (typeof mediaId !== 'string' || !mediaId.trim()) return null
    const id = mediaId.trim()
    const loaded = ctx.screenshots.read(id) ?? ctx.chatMedia?.read(id)
    if (!loaded) return null
    const arrayBuffer = loaded.bytes.buffer.slice(
      loaded.bytes.byteOffset,
      loaded.bytes.byteOffset + loaded.bytes.byteLength
    )
    return { mimeType: loaded.mimeType, bytes: arrayBuffer }
  })

  ipcMain.handle(IPC_CHANNELS.syncGetState, () => {
    if (!ctx.sync) {
      return { enabled: false, port: 0, addresses: [], devices: [] }
    }
    return ctx.sync.state()
  })

  ipcMain.handle(IPC_CHANNELS.syncSetEnabled, async (_event, enabled: unknown) => {
    if (!ctx.sync) throwWith('互通服务未初始化')
    return ctx.sync.setEnabled(enabled === true)
  })

  ipcMain.handle(IPC_CHANNELS.syncBeginPairing, async () => {
    if (!ctx.sync) throwWith('互通服务未初始化')
    return ctx.sync.beginPairing()
  })

  ipcMain.handle(IPC_CHANNELS.syncRevokeDevice, (_event, request: { deviceId?: unknown } | null) => {
    if (!ctx.sync) throwWith('互通服务未初始化')
    const deviceId = typeof request?.deviceId === 'string' ? request.deviceId.trim() : ''
    if (!deviceId) throwWith('设备编号无效')
    return ctx.sync.revoke(deviceId)
  })

  ipcMain.handle(IPC_CHANNELS.syncSetWanEnabled, async (_event, enabled: unknown) => {
    if (!ctx.sync) throwWith('互通服务未初始化')
    return ctx.sync.setWanEnabled(enabled === true)
  })

  ipcMain.handle(IPC_CHANNELS.syncRotateWanCode, async () => {
    if (!ctx.sync) throwWith('互通服务未初始化')
    return ctx.sync.rotateWanCode()
  })

  ipcMain.handle(IPC_CHANNELS.syncSetWanCode, async (_event, request: { code?: unknown } | null) => {
    if (!ctx.sync) throwWith('互通服务未初始化')
    const code = typeof request?.code === 'string' ? request.code.trim() : ''
    if (!code) throwWith('配对码不能为空')
    try {
      return await ctx.sync.setWanCode(code)
    } catch (error) {
      throwWith(error instanceof Error ? error.message : '配对码格式有误')
    }
  })

  ipcMain.handle(IPC_CHANNELS.syncSendWanMessage, async (_event, request: { text?: unknown } | null) => {
    if (!ctx.sync) throwWith('互通服务未初始化')
    const text = typeof request?.text === 'string' ? request.text.trim() : ''
    if (!text || text.length > 2000) throwWith('消息内容需在 1 到 2000 字之间')
    try {
      return await ctx.sync.sendWanMessage(text)
    } catch (error) {
      throwWith(error instanceof Error ? error.message : '发送跨网消息失败')
    }
  })

  ipcMain.handle(IPC_CHANNELS.monitorGetState, () => {
    if (!ctx.monitor) throwWith('监听服务未初始化')
    return ctx.monitor.view()
  })

  ipcMain.handle(IPC_CHANNELS.monitorUpdateSettings, (_event, patch: unknown) => {
    if (!ctx.monitor) throwWith('监听服务未初始化')
    const parsed = monitorSettingsPatchSchema.safeParse(patch)
    if (!parsed.success) throwWith('监听设置参数有误')
    return ctx.monitor.updateSettings(parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.monitorScanNow, async () => {
    if (!ctx.monitor) throwWith('监听服务未初始化')
    return ctx.monitor.scanNow({ force: true })
  })

  ipcMain.handle(IPC_CHANNELS.monitorCheckinNow, async () => {
    if (!ctx.monitor) throwWith('监听服务未初始化')
    return ctx.monitor.runCheckinNow()
  })

  ipcMain.handle(IPC_CHANNELS.mindGetView, () => {
    return ctx.mind.view()
  })

  ipcMain.handle(IPC_CHANNELS.mindUpdateSettings, (_event, patch: unknown) => {
    const parsed = mindSettingsPatchSchema.safeParse(patch)
    if (!parsed.success) throwWith('灵感设置参数有误')
    return ctx.mind.updateSettings(parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.mindDropFragment, async (_event, input: unknown) => {
    const parsed = mindDropSchema.safeParse(input)
    if (!parsed.success) throwWith('碎片输入格式有误')
    const { tempFilePath } = parsed.data
    if (tempFilePath !== undefined && !ctx.tempFiles.isManagedPath(tempFilePath)) {
      throwWith(errorText('E_VALIDATION_FAILED'))
    }
    return ctx.mind.dropFragment(parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.mindDeleteFragment, (_event, fragmentId: unknown) => {
    if (typeof fragmentId !== 'string' || !fragmentId.trim()) throwWith('碎片编号无效')
    return ctx.mind.deleteFragment(fragmentId)
  })

  ipcMain.handle(IPC_CHANNELS.mindRunSweep, async () => {
    return ctx.mind.runCollisionSweep({ force: true })
  })

  ipcMain.handle(IPC_CHANNELS.mindGenerateKickoff, async () => {
    return ctx.mind.generateKickoffNow()
  })

  ipcMain.handle(IPC_CHANNELS.mindAcknowledgeKickoff, (_event, packId: unknown) => {
    if (typeof packId !== 'string' || !packId.trim()) throwWith('启动包编号无效')
    return ctx.mind.acknowledgeKickoff(packId)
  })

  ipcMain.handle(IPC_CHANNELS.mindArchiveCrystal, (_event, crystalId: unknown) => {
    if (typeof crystalId !== 'string' || !crystalId.trim()) throwWith('显影卡片编号无效')
    return ctx.mind.archiveCrystal(crystalId)
  })

  ipcMain.handle(IPC_CHANNELS.mindDismissSpark, (_event, sparkId: string) => {
    if (typeof sparkId !== 'string' || !sparkId.trim()) throwWith('关联编号无效')
    return ctx.mind.dismissSpark(sparkId)
  })

  ipcMain.handle(IPC_CHANNELS.mindDismissRescue, (_event, rescueId: string) => {
    if (typeof rescueId !== 'string' || !rescueId.trim()) throwWith('便签编号无效')
    return ctx.mind.dismissRescue(rescueId)
  })

  ipcMain.handle(IPC_CHANNELS.mindPreviewRescue, () => {
    return ctx.mind.previewRescueNow()
  })

  ipcMain.handle(IPC_CHANNELS.desktopOpenExternal, async (_event, payload: unknown) => {
    const parsed = openExternalSchema.safeParse(payload)
    if (!parsed.success) return { opened: false, error: '网址格式无效' }
    const outcome = await ctx.web.openUrl(parsed.data.url)
    return { opened: outcome.ok, url: outcome.url, error: outcome.error }
  })

  ipcMain.handle(IPC_CHANNELS.webCurrentWeather, () => ctx.web.currentWeather(ctx.clock()))

  ipcMain.handle(IPC_CHANNELS.webGetSettings, () => {
    return ctx.web.getSettings()
  })

  ipcMain.handle(IPC_CHANNELS.webSetSettings, (_event, patch: unknown) => {
    const parsed = webSettingsPatchSchema.safeParse(patch)
    if (!parsed.success) throwWith('联网设置参数有误')
    return ctx.web.setSettings(parsed.data)
  })

  ipcMain.handle(IPC_CHANNELS.proactiveGetView, () => {
    return ctx.proactive.view()
  })

  ipcMain.handle(IPC_CHANNELS.proactiveUpdateSettings, (_event, patch: unknown) => {
    const parsed = proactiveSettingsPatchSchema.safeParse(patch)
    if (!parsed.success) throwWith('消息频率参数有误')
    const view = ctx.proactive.updateSettings(parsed.data)
    if (
      parsed.data.deadlineReminderIntervalHours !== undefined ||
      parsed.data.deadlineReminderTime !== undefined
    ) {
      ctx.scheduleService.rescheduleDeadlineReminders()
    }
    return view
  })

  ipcMain.handle(IPC_CHANNELS.screenshotsList, () => {
    return ctx.screenshots.list(ctx.store.snapshot().events, ctx.clock())
  })

  ipcMain.handle(IPC_CHANNELS.screenshotsPrune, () => {
    const events = ctx.store.snapshot().events
    const now = ctx.clock()
    const result = ctx.screenshots.prune(events, now)
    const view = ctx.screenshots.list(events, now)
    return { view, result }
  })

  ipcMain.handle(IPC_CHANNELS.screenshotsDelete, (_event, screenshotId: unknown) => {
    if (typeof screenshotId === 'string' && screenshotId.trim()) {
      ctx.screenshots.delete(screenshotId.trim())
    }
    return ctx.screenshots.list(ctx.store.snapshot().events, ctx.clock())
  })

  ipcMain.handle(IPC_CHANNELS.screenshotsOpenFolder, (_event, screenshotId: unknown) => {
    if (typeof screenshotId !== 'string' || !screenshotId.trim()) return { opened: false }
    const filePath = ctx.screenshots.filePathOf(screenshotId.trim())
    if (!filePath || !ctx.openFileInFolder) return { opened: false }
    ctx.openFileInFolder(filePath)
    return { opened: true }
  })

  ipcMain.handle(IPC_CHANNELS.screenshotsOpenArchiveFolder, async () => {
    const dir = ctx.screenshots.dirPath()
    try {
      const error = await shell.openPath(dir)
      return { opened: !error }
    } catch {
      return { opened: false }
    }
  })

  ipcMain.handle(IPC_CHANNELS.connectorsGetView, () => ctx.connectors.view())
  ipcMain.handle(IPC_CHANNELS.connectorsExportPlugin, (_event, id: unknown) => ctx.connectors.exportPlugin(id))
  ipcMain.handle(IPC_CHANNELS.connectorsValidatePlugin, async (_event, source: unknown) => { await prepareAnyPlugin(source) })
  ipcMain.handle(IPC_CHANNELS.connectorsRunPlugin, (_event, id: unknown, input: unknown) => ctx.connectors.runPlugin(id, input))
  ipcMain.handle(IPC_CHANNELS.connectorsDismissSuggestion, (_event, id: unknown, suggestionId: unknown) =>
    ctx.connectors.dismissSuggestion(id, suggestionId))
  ipcMain.handle(IPC_CHANNELS.connectorsInstallPlugin, (_event, source: unknown, replace: unknown) =>
    ctx.connectors.installPlugin(source, replace))
  ipcMain.handle(IPC_CHANNELS.connectorsManagePlugin, (_event, id: unknown, action: unknown) =>
    ctx.connectors.managePlugin(id, action))

  ipcMain.handle(IPC_CHANNELS.connectorsConnectEmail, (_event, input: unknown) =>
    ctx.connectors.connectEmail(input)
  )
  ipcMain.handle(IPC_CHANNELS.connectorsSearchEmail, (_event, input: unknown) => ctx.connectors.searchEmail(input))

  ipcMain.handle(IPC_CHANNELS.connectorsConnectFeishu, (_event, input: unknown) =>
    ctx.connectors.connectFeishu(input)
  )

  ipcMain.handle(IPC_CHANNELS.connectorsAddFeed, (_event, input: unknown) => ctx.connectors.addFeed(input))
  ipcMain.handle(IPC_CHANNELS.connectorsEditSource, (_event, input: unknown) => ctx.connectors.editSource(input))

  ipcMain.handle(IPC_CHANNELS.connectorsWebsite, (event, input: unknown) => {
    if (event.sender !== mainContents?.() || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('请在主窗口管理网站监听。')
    }
    return ctx.connectors.website(input)
  })

  ipcMain.handle(IPC_CHANNELS.connectorsRemoveFeed, (_event, feedId: unknown) =>
    ctx.connectors.removeFeed(feedId)
  )

  ipcMain.handle(IPC_CHANNELS.connectorsReadPull, (_event, id, link, time) => ctx.connectors.readPull(id, link, time))
  ipcMain.handle(IPC_CHANNELS.connectorsLatestWechat, (_event, target: unknown) => ctx.connectors.latestWechat(target))
  ipcMain.handle(IPC_CHANNELS.connectorsWeRead, (_event, action: unknown) => ctx.connectors.weRead.action(action))
  ipcMain.handle(IPC_CHANNELS.connectorsCheckFeeds, (_event, id: unknown) => ctx.connectors.checkFeeds(id))
  ipcMain.handle(IPC_CHANNELS.connectorsSetStation, (_event, input: unknown) => ctx.connectors.setStation(input))
  ipcMain.handle(IPC_CHANNELS.connectorsSeen, (_event, id: unknown) => ctx.connectors.markStationSeen(id))

  ipcMain.handle(IPC_CHANNELS.connectorsDisconnect, (_event, id: unknown) => {
    if (typeof id !== 'string' || !['email', 'feishu', 'wechat', 'qq'].includes(id)) {
      throwWith('未知的连接类型')
    }
    return ctx.connectors.disconnect(id as 'email' | 'feishu' | 'wechat' | 'qq')
  })

  ipcMain.handle(IPC_CHANNELS.localAiGetStatus, () => ctx.localAi.getStatusView())

  ipcMain.handle(IPC_CHANNELS.localAiUpdateSettings, (_event, patch: unknown) => {
    const raw = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>
    return ctx.localAi.updateSettings(raw)
  })

  ipcMain.handle(IPC_CHANNELS.localAiDownloadModel, (_event, tier: unknown) => {
    return ctx.localAi.downloadModel(tier === 'vl' ? 'vl' : 'lite')
  })

  ipcMain.handle(IPC_CHANNELS.localAiCancelDownload, (_event, tier: unknown) => {
    return ctx.localAi.cancelDownload(tier === 'vl' ? 'vl' : 'lite')
  })

  ipcMain.handle(IPC_CHANNELS.localAiRemoveModel, (_event, tier: unknown) => {
    return ctx.localAi.removeModel(tier === 'vl' ? 'vl' : 'lite')
  })

  ipcMain.handle(IPC_CHANNELS.localAiUnload, () => ctx.localAi.unloadNow())

  ipcMain.handle(IPC_CHANNELS.localAiOpenModelsDir, () => ctx.localAi.openModelsDir())

  ipcMain.handle(IPC_CHANNELS.resetLocalRecords, () => {
    const result = resetLocalRecords(ctx)
    if (!result.ok) throwWith(errorText(result.error.code))
    return result.data
  })

  void presence
}
