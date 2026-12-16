import type {
  ConversationMessage,
  ConversationSession,
  ConversationState,
  InputModality,
  MessageMediaAttachment,
  MessageQuote,
  PendingIntent,
  ParsePreview,
  ScheduleEvent
} from '@shared/domain/types'
import type {
  ConversationListResponse,
  ConversationTurn,
  DeleteConversationOutcome,
  NewConversationOutcome,
  ResolutionCommand,
  SubmitEnvelope,
  SwitchConversationOutcome
} from '@shared/ipc-contracts'
import type {
  ChannelSourceTrace,
  ConversationMessageDto,
  FailurePresentationDto,
  RetryAffordance
} from '@shared/ipc-contracts'
import { messageKeyOf, type AppErrorCode } from '@shared/error-catalog'
import { containsSensitiveText, modelExcerpt } from '@shared/privacy'
import { errorText, translate } from '@shared/message-catalog'
import { goalCadenceLabel } from '@shared/goals/schedule'
import { fail, ok, type Result } from '@shared/result'
import {
  formatDateLabel, formatScheduleTime, formatTime, MINUTE_MS, normalizeExpression, overlapsWith,
  invalidCalendarDate, normalizeTimeText, REMINDER_LEAD_MS, truncateToMinute
} from '@shared/time-kit'
import { formatDeadlineIntervalLabel } from '@shared/reminder/deadline-reminder'
import { presentFailure } from '@shared/ai/failure-text'
import { judgeNextStep } from '@shared/conversation/rules'
import {
  buildEndTimeQuestion,
  detectEndTimeNeed,
  resolveEndTimeReply,
  type EndTimeReplyResolution
} from '@shared/conversation/end-time'
import { stripImportHeader } from '@shared/import/header'
import { imageScheduleText } from '@shared/parse/image'
import { quickTaskWindow } from '@shared/context/quick-task'
import type { ConversationRepository } from '../storage/conversation-repository'
import type { DataStore } from '../storage/data-store'
import type { ParseOrchestrator, ParseLastFailure, ParseOutcome } from './parse-orchestrator'
import { updatedEventInterval, type ConflictMove, type ScheduleService } from './schedule-service'
import { canMoveForConflict, findConflictSlot, hasConflictBuffer } from './conflict-slots'
import { sourceEvidence } from './source-evidence'
import type { GoalService } from './goal-service'
import type { ContextAssembler } from './context-assembler'
import type { ConversationSummaryService } from './conversation-summary-service'
import type { MemoryLearner } from './memory-learner'
import {
  detectOpenWebIntent,
  extractHttpUrls,
  shouldTriggerWebSearch,
  type WebPageSnapshot,
  type WebSearchResult
} from '@shared/web/rules'
import type { Logger } from '../observability/logger'
import type { TempFileManager } from '../temp-file-manager'
import type { ChatMediaStore } from './chat-media-store'
import type { ScreenshotArchiveService } from './screenshot-archive'
import type { WebAccessService } from '../web/web-service'
import type { ConflictItem } from '@shared/domain/types'

import type { ConciergeService } from '../concierge/service'

export interface ConversationDeps {
  readonly concierge?: ConciergeService
  readonly store: DataStore
  readonly conversation: ConversationRepository
  readonly schedule: ScheduleService
  readonly parser: ParseOrchestrator
  readonly goals?: GoalService
  readonly context?: ContextAssembler
  readonly summary?: ConversationSummaryService
  readonly memory?: MemoryLearner
  readonly web?: WebAccessService
  readonly logger: Logger
  readonly timeZone: string
  readonly clock: () => number
  readonly tempFiles?: TempFileManager
  readonly chatMedia?: ChatMediaStore
  readonly screenshots?: ScreenshotArchiveService
  readonly onUserTurnObserved?: (text: string, now: number) => void
}

const CONFIRM_THRESHOLD = 0.6

type PendingChange = NonNullable<ConversationSession['pendingModification']>
type ConflictPlan = NonNullable<ConversationSession['pendingConflictPlan']>
type ConflictPlanCommand = Extract<ResolutionCommand, { kind: 'plan_conflict' }>

function changeSnapshot(event: ScheduleEvent): string {
  return JSON.stringify([event.status, event.title, event.startAt, event.endAt, event.location, event.note,
    event.isDeadlineOnly, event.deadlineAt, event.updatedAt])
}

function reminderOnly(candidate: PendingIntent): boolean {
  return /付款|转账|支付|打款|扣款|下单|购买|缴费|汇款|发(?:送)?(?:消息|短信|邮件|微信)|发给|通知(?:他|她|对方)/.test(
    candidate.title + ' ' + candidate.originalText
  )
}

const CONTEXT_HINTS_MAX = 6
const CONTEXT_HINT_CHARS = 200

export type ScreenScanFn = (opts: {
  readonly force?: boolean
  readonly skipChatAppend?: boolean
}) => Promise<{
  readonly status: string
  readonly summary: string
  readonly createdCount: number
  readonly details?: string
  readonly screenshot?: MessageMediaAttachment
}>

export interface SubmitHooks {
  readonly onAccepted?: (userMessage: ConversationMessageDto) => void
  readonly onProgress?: (stage: string) => void
  readonly onDelta?: (text: string) => void
}

const SCREEN_SCAN_INTENT_RE =
  /(?:扫描|截屏识别|看一眼|看看)(?:一下)?(?:当前|左侧|左边|右侧|右边|电脑|手机|这个)?(?:页面|屏幕|桌面|窗口)/

function isScreenScanIntent(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed || extractHttpUrls(trimmed).length > 0) return false
  if (/扫描版|pdf/i.test(trimmed)) return false
  return SCREEN_SCAN_INTENT_RE.test(trimmed)
}

export class ConversationOrchestrator {
  private privateContext = false
  private activeTrace: readonly ChannelSourceTrace[] | undefined = undefined
  private activeImportLabel: string | undefined = undefined
  private activeSourceMediaId: string | undefined = undefined
  private activeQuotes: readonly MessageQuote[] | undefined = undefined
  private activeWebBundle:
    | { readonly results: readonly WebSearchResult[]; readonly pages: readonly WebPageSnapshot[] }
    | undefined = undefined
  private screenScanner: ScreenScanFn | undefined = undefined
  private chain: Promise<void> = Promise.resolve()
  private readonly pendingSubmissions = new Map<string, Promise<Result<ConversationTurn>>>()

  constructor(private readonly deps: ConversationDeps) {}

  setScreenScanner(fn: ScreenScanFn): void {
    this.screenScanner = fn
  }

  async submit(envelope: SubmitEnvelope, hooks?: SubmitHooks): Promise<Result<ConversationTurn>> {
    const now = this.deps.clock()
    if (envelope.parts.length === 0 || !this.deps.parser.hasManagedMedia(envelope)) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }

    const pending = this.pendingSubmissions.get(envelope.clientMessageId)
    if (pending) return pending
    if (this.pendingSubmissions.size === 0 && this.deps.conversation.lastClientMessageId() === envelope.clientMessageId) {
      const cached = this.lastTurnOf()
      if (cached) return ok(cached)
    }

    const placeholder = buildPlaceholder(envelope)
    const media = collectMessageMedia(envelope, this.deps.chatMedia, this.deps.screenshots, now)
    const userMessage = this.appendUserMessage(placeholder, envelope.modality, now, envelope.quotes, media)
    const turnImageMediaId = media.find((item) => item.kind === 'image')?.mediaId
    const run = this.chain.then(() => this.submitNow(envelope, userMessage, now, hooks, turnImageMediaId))
      .finally(() => { this.pendingSubmissions.delete(envelope.clientMessageId) })
    this.pendingSubmissions.set(envelope.clientMessageId, run)
    this.chain = run.then(() => undefined, () => undefined)
    this.deps.logger.log({ eventType: 'input.submitted', resultStatus: 'success', durationMs: 0 })
    hooks?.onAccepted?.(toDto(userMessage))
    return run
  }

  private async submitNow(
    envelope: SubmitEnvelope,
    userMessage: ConversationMessage,
    now: number,
    hooks?: SubmitHooks,
    turnImageMediaId?: string
  ): Promise<Result<ConversationTurn>> {
    const session = this.deps.store.session
    if (envelope.modality === 'text' && envelope.parts.length === 1 && !envelope.attachment) {
      const text = userMessage.content.trim().replace(/[。！？!?]+$/, '')
      const plan = session.state === 'conflict' ? session.pendingConflictPlan : undefined
      if (plan && session.pendingIntent) {
        const choice = readConflictReply(text, session.pendingIntent, plan, this.deps.schedule.findEvent(session.pendingConflictIds?.[0] ?? ''))
        if (choice) {
          this.setSession({ lastClientMessageId: envelope.clientMessageId }, now)
          return this.resolveConflictPlan({ kind: 'plan_conflict', token: plan.token, choice }, userMessage, now)
        }
      }
      if (/^(?:帮我)?(?:处理|解决|检查)(?:一下)?(?:已有的?)?日程冲突$/.test(text)) {
        this.setSession({ state: 'idle', lastClientMessageId: envelope.clientMessageId }, now)
        return this.reviewSavedConflict(text, userMessage, now)
      }
    }
    if (session.state === 'clarifying' && session.pendingConflictIds && session.pendingIntent &&
        envelope.modality === 'text' && !envelope.attachment && !quickTaskWindow(userMessage.content)) {
      this.setSession({ lastClientMessageId: envelope.clientMessageId }, now)
      return ok(this.rescheduleConflict(session, session.pendingIntent, userMessage.content, userMessage, now))
    }
    const pendingEnd = session.state === 'clarifying' && !session.pendingConflictIds &&
      session.pendingIntent?.missingFields.includes('endAt')
    this.setSession({
      state: 'parsing',
      lastClientMessageId: envelope.clientMessageId,
      pendingIntent: pendingEnd ? session.pendingIntent : undefined,
      pendingInput: undefined,
      pendingCandidates: undefined,
      pendingConflictIds: undefined,
      pendingConflictCandidates: undefined,
      pendingConflictPlan: undefined,
      pendingModification: undefined,
      importContext: pendingEnd ? session.importContext : undefined
    }, now)

    const result = await this.runSubmit(envelope, userMessage, now, hooks, turnImageMediaId)
    if (result.ok && result.data.assistantMessage.status !== 'failed') this.afterTurn(userMessage.content, now)
    return result
  }

  private async runSubmit(
    envelope: SubmitEnvelope,
    userMessage: ConversationMessage,
    now: number,
    hooks?: SubmitHooks,
    turnImageMediaId?: string,
    preserveUserText = false,
    inherited?: PendingIntent
  ): Promise<Result<ConversationTurn>> {
    this.activeQuotes = envelope.quotes
    this.activeWebBundle = undefined
    this.activeSourceMediaId = turnImageMediaId
    const quotedIds = new Set(envelope.quotes?.map(quote => quote.messageId))
    const quotedPrivate = quotedIds.size > 0 && this.deps.store.snapshot().messages.some(message =>
      quotedIds.has(message.messageId) && (message.privateContext || message.modality !== 'text' || message.media?.length))
    const inheritedMedia = !!inherited && inherited.sourceModality !== 'text'
    this.privateContext = inheritedMedia || quotedPrivate || envelope.parts.some(part => part.kind !== 'text' || containsSensitiveText(part.text))
    try {
      const plainText =
        envelope.modality === 'text' && !envelope.attachment
          ? envelope.parts
              .filter((part): part is { kind: 'text'; text: string } => part.kind === 'text')
              .map((part) => stripImportHeader(part.text).body)
              .join('\n')
              .trim()
          : ''

      if (plainText && this.deps.concierge) {
        const isImport = envelope.parts.some(p => p.kind === 'text' && stripImportHeader(p.text).header)
        const reply = isImport ? this.deps.concierge.receive(plainText, false) : this.deps.concierge.handle(plainText)
        if (reply !== undefined) return ok(this.conciergeTurn(reply, userMessage, now))
      }
      const taskWindow = plainText && !envelope.parts.some(p => p.kind === 'text' && stripImportHeader(p.text).header)
        ? quickTaskWindow(plainText) : undefined
      if (taskWindow) {
        this.privateContext = true
        const task = envelope.quickTask
        const device = taskWindow.phoneOnly ? '，用手机' : ''
        const content = task && task.minutes <= taskWindow.minutes
          ? '先推进待办「' + task.title + '」。\n' + task.step + '\n' + (taskWindow.phoneOnly ? '手机可做，' : '') + '预计约 ' + task.minutes + ' 分钟。'
          : '在当前未完成待办里，暂时没有找到可在 ' + taskWindow.minutes + ' 分钟内' + device + '完成的一步。'
        this.setSession({ state: 'idle', pendingIntent: undefined, importContext: undefined }, now)
        const assistant = this.appendAssistant(content, 'parsed', now, undefined, '本机待办')
        return ok(this.turn('idle', userMessage, assistant))
      }
      if (envelope.attachment && !envelope.attachment.question && envelope.parts.every(p => p.kind === 'text')) {
        const content = envelope.parts.map(p => p.kind === 'text' ? stripImportHeader(p.text).body : '').join('\n')
        const receipt = this.deps.concierge?.receive(content, false)
        if (receipt !== undefined) return ok(this.conciergeTurn(receipt, userMessage, now))
      }
      if (plainText) {
        const pendingSession = this.deps.store.session
        if (
          (pendingSession.state === 'clarifying' || pendingSession.state === 'parsing') &&
          pendingSession.pendingIntent &&
          pendingSession.pendingIntent.startAt !== undefined &&
          pendingSession.pendingIntent.missingFields.includes('endAt')
        ) {
          const endResolution = resolveEndTimeReply(plainText, pendingSession.pendingIntent.startAt)
          if (endResolution.kind !== 'unmatched') {
            return ok(this.completePendingEndTime(pendingSession.pendingIntent, endResolution, userMessage, now))
          }
          this.setSession({ pendingIntent: undefined }, now)
        }
      }

      const webSafe = plainText && !this.privateContext
      if (webSafe && this.deps.web) {
        const openIntent = detectOpenWebIntent(plainText)
        if (openIntent) {
          hooks?.onProgress?.('正在打开网页…')
          const outcome = await this.deps.web.openUrl(openIntent.url)
          this.setSession({ state: 'idle', pendingIntent: undefined }, now)
          const reply = outcome.ok
            ? `已为你打开「${openIntent.label}」：\n${openIntent.url}`
            : `${outcome.error ?? '已生成目标网址'}：\n${openIntent.url}`
          const assistant = this.appendAssistant(reply, 'parsed', now, undefined, '网页打开')
          return ok(this.turn('idle', userMessage, assistant))
        }
      }

      if (plainText && this.screenScanner && isScreenScanIntent(plainText)) {
        hooks?.onProgress?.('正在扫描当前桌面画面…')
        const scan = await this.screenScanner({ force: true, skipChatAppend: true })
        this.setSession({ state: 'idle', pendingIntent: undefined }, now)
        const reply =
          scan.details && scan.details.length > 0
            ? scan.status === 'scheduled'
              ? `已扫描当前桌面画面，并为你安排好以下日程：\n${scan.details}`
              : `已扫描当前桌面画面，发现以下待办事项：\n${scan.details}\n（当前未开启自动入库，可回复确认安排。）`
            : scan.summary
        const assistant = this.appendAssistant(
          reply,
          scan.status === 'error' || scan.status === 'need_vision' ? 'failed' : 'parsed',
          now,
          undefined,
          '桌面扫描',
          undefined,
          scan.screenshot ? [scan.screenshot] : undefined
        )
        return ok(this.turn('idle', userMessage, assistant))
      }

      const webHints: string[] = []
      if (webSafe && this.deps.web && this.deps.web.getSettings().enabled) {
        const urls = extractHttpUrls(plainText)
        if (urls.length > 0) {
          hooks?.onProgress?.('正在读取网页正文…')
          const fetched = await Promise.all(urls.slice(0, 2).map((url) => this.deps.web!.fetchPage(url, 2400)))
          const pages: WebPageSnapshot[] = []
          for (const snap of fetched) {
            if (snap) {
              pages.push(snap)
              webHints.push(`【实时网页正文】标题：${snap.title}\n链接：${snap.url}\n内容：${snap.text}`)
            }
          }
          if (pages.length > 0) {
            this.activeWebBundle = { results: [], pages }
          }
        } else if (!this.deps.parser.usesNativeWebSearch?.()) {
          const check = shouldTriggerWebSearch(plainText)
          if (check.shouldSearch) {
            hooks?.onProgress?.('正在联网检索最新资料…')
            const forecast = await this.deps.web.weather(check.query, now)
            if (forecast) {
              this.setSession({ state: 'idle', pendingIntent: undefined }, now)
              const assistant = this.appendAssistant(forecast, 'parsed', now, undefined, '天气查询')
              return ok(this.turn('idle', userMessage, assistant))
            }
            const results = await this.deps.web.search(check.query)
            if (results.length > 0) {
              hooks?.onProgress?.(`找到 ${results.length} 条相关结果，正在读取网页正文…`)
              const pages = await this.deps.web.readSearchPages(results)
              const formatted = results
                .map(
                  (item, index) =>
                    `${index + 1}. ${item.title}\n摘要：${item.snippet || '（见原文链接）'}\n链接：${item.url}`
                )
                .join('\n')
              webHints.push(`【实时联网检索结果（关键词：${check.query}）】\n${formatted}`)
              for (const page of pages) {
                webHints.push(`【实时网页正文】标题：${page.title}\n链接：${page.url}\n内容：${page.text}`)
              }
              this.activeWebBundle = { results, pages }
            } else {
              this.setSession({ state: 'idle', pendingIntent: undefined }, now)
              const assistant = this.appendAssistant(`未检索到与「${check.query}」相关的有效网页。`, 'parsed', now, undefined, '联网检索')
              return ok(this.turn('idle', userMessage, assistant))
            }
          }
        }
      }

      hooks?.onProgress?.('正在理解你的输入…')
      const quotedHints = (envelope.quotes ?? []).map((quote) => `引用原文：${quote.excerpt}`)
      const assembled = this.deps.context?.build(userMessage.messageId, userMessage.content)
      const memoryHints = assembled
        ? []
        : (envelope.memories ?? []).map((memory) => `用户记忆：${memory}`)
      const historyHints = assembled ? [] : this.contextHintsOf(userMessage.messageId)
      const contextHints = [...webHints, ...memoryHints, ...quotedHints, ...historyHints]
      if (this.deps.concierge) contextHints.push(this.deps.concierge.context(now))
      const parsed = await this.deps.parser.parse(envelope, {
        fromScreen: inheritedMedia || quotedPrivate,
        readLocalSchedule: () => this.deps.store.snapshot().events
          .filter(event => event.status === 'active')
          .map(({ title, startAt, endAt, location, isDeadlineOnly, deadlineAt }) =>
            ({ title, startAt, endAt, location, isDeadlineOnly, deadlineAt })),
        referenceTime: now,
        timeZone: this.deps.timeZone,
        ...(contextHints.length > 0 ? { contextHints } : {}),
        ...(assembled ? { conversationContext: assembled } : {}),
        ...(hooks?.onProgress ? { onProgress: hooks.onProgress } : {}),
        ...(hooks?.onDelta ? { onReplyDelta: hooks.onDelta } : {})
      })

      const modality: InputModality = envelope.modality

      if (!parsed.ok) {
        const pendingInput = buildPlaceholder(envelope)
        this.updateMessage(userMessage.messageId, preserveUserText ? userMessage.content : pendingInput, 'failed', now)
        this.activeTrace = this.deps.parser.lastSourceTrace()
        this.activeImportLabel = this.deps.parser.lastImportSource()?.label
        const failureInfo = this.deps.parser.lastFailure()
        const retry = this.retryAffordanceOf(envelope)
        const failure = this.failurePresentationOf(failureInfo, parsed.error.code, retry)
        const assistant = this.appendAssistant(
          failure?.text ?? errorText(parsed.error.code),
          'failed',
          now,
          undefined,
          this.activeImportLabel ?? failure?.sourceLabel
        )
        this.setSession({ state: 'failed', pendingInput }, now)
        return ok(
          this.turn('failed', userMessage, assistant, {
            errorCode: parsed.error.code,
            ...(failure ? { failure } : {}),
            retry,
            retryState: failureInfo?.autoRetried ? 'auto_retry_failed' : 'idle'
          })
        )
      }

      const outcome = parsed.data
      const imageAttachments = userMessage.media?.filter(media => media.kind === 'image') ?? []
      if (this.activeSourceMediaId && this.deps.screenshots) {
        const enriched = this.deps.screenshots.enrich(this.activeSourceMediaId, {
          contentText: outcome.images?.[0]?.text || outcome.description || '',
          now
        })
        if (enriched.removedDuplicateId && enriched.canonicalId !== this.activeSourceMediaId) {
          const oldId = this.activeSourceMediaId
          this.activeSourceMediaId = enriched.canonicalId
          this.replaceMessageMediaId(userMessage.messageId, oldId, enriched.canonicalId)
        }
      }
      const occurrences = new Map<string, number>()
      for (const [position, item] of outcome.candidates.entries()) {
        const images = outcome.images ?? []
        const match = outcome.imageIndices?.[position] ?? images.findIndex(image => image.text.includes(item.title))
        const index = match < 0 ? 0 : match
        const source = images[index]
        const key = index + '\n' + item.title
        const occurrence = occurrences.get(key) ?? 0
        if (source) occurrences.set(key, occurrence + 1)
        const mediaId = index === 0 ? this.activeSourceMediaId : imageAttachments[index]?.mediaId
        if (mediaId) item.sourceMediaId = mediaId
        const label = source ? '截图识别' : envelope.attachment || outcome.importSource ? '导入文件' :
          envelope.modality === 'voice' ? '语音转写' : '对话原文'
        item.evidence = sourceEvidence(
          source?.text ?? outcome.description, label, item, userMessage.messageId,
          index === 0 && mediaId !== turnImageMediaId ? undefined : source?.regions, occurrence
        )
        if (inheritedMedia && inherited) {
          item.sourceModality = inherited.sourceModality
          item.sourceMediaId = inherited.sourceMediaId
          if (inherited.evidence) item.evidence = inherited.evidence
        }
      }
      const outcomeQuotes: MessageQuote[] = [
        ...(envelope.quotes ?? []),
        ...(outcome.quoteText
          ? [{ messageId: 'msg_quote_context', role: 'user' as const, excerpt: outcome.quoteText }]
          : [])
      ]
      this.activeQuotes = outcomeQuotes.length > 0 ? outcomeQuotes : undefined
      this.activeTrace = outcome.sourceTrace
      this.activeImportLabel = outcome.importSource?.label
      this.setSession(
        {
          importContext: outcome.importSource
            ? { label: outcome.importSource.label, keepRemainder: true }
            : undefined
        },
        now
      )
      if (!envelope.attachment && outcome.description.length > 0) {
        const content = preserveUserText ? userMessage.content : outcome.imageQuestion ?? outcome.description
        this.updateMessage(userMessage.messageId, content, 'parsed', now)
        // The accepted message still contains the recording placeholder. Send
        // the transcript back in this turn as well as persisting it for reload.
        if (envelope.parts.some(part => part.kind === 'voice')) {
          userMessage = { ...userMessage, content: content.slice(0, 1000), status: 'parsed' }
        }
      }
      if (this.deps.concierge && !envelope.attachment?.question) {
        const hasQuestion = envelope.parts.some(p => p.kind === 'voice' || (p.kind === 'text' && p.text.trim()))
        const hasImage = envelope.parts.some(p => p.kind === 'image')
        let reply: string | undefined
        if (hasImage && !hasQuestion && outcome.extractedText && outcome.images?.length === 1) {
          if (outcome.candidates.length <= 1) {
            const body = imageScheduleText(outcome.extractedText)
            if (body) reply = this.deps.concierge.receive(body, false, false, outcome.candidates[0], turnImageMediaId)
          }
        } else if (!hasImage && envelope.modality === 'voice' && outcome.description) {
          reply = this.deps.concierge.handle(outcome.description)
        }
        if (reply !== undefined) return ok(this.conciergeTurn(reply, userMessage, now))
      }
      if (envelope.attachment && (outcome.intentKind === 'modify' || outcome.intentKind === 'cancel')) {
        this.setSession({ state: 'idle' }, now)
        const assistant = this.appendAssistant('已读取附件。要修改或取消已有日程，请在对话中直接说明要调整的事项。', 'parsed', now)
        return ok(this.turn('idle', userMessage, assistant))
      }
      if (envelope.attachment && outcome.intentKind === 'schedule' && outcome.candidates.length > 1 &&
          !outcome.candidates.some(reminderOnly) &&
          outcome.confidence >= CONFIRM_THRESHOLD) {
        const remaining: PendingIntent[] = []
        const lines: string[] = []
        let lastEventId = this.deps.store.session.lastEventId
        for (const item of outcome.candidates) {
          if (item.startAt === undefined) {
            remaining.push(item)
            lines.push(`待补充时间：${item.title}`)
            continue
          }
          const result = this.writeCandidate(item, false, now)
          if (result.ok) {
            lines.push(`已安排：${describeIntent(item)}`)
            lastEventId = result.data.eventId
          } else if (result.error.code === 'E_DUPLICATE_EVENT') {
            lines.push(`已存在：${describeIntent(item)}`)
          } else {
            remaining.push(item)
            lines.push(`未写入：${describeIntent(item)}（${errorText(result.error.code)}）`)
          }
        }
        if (remaining.length === 1) {
          const item = remaining[0]!
          const conflicts = item.startAt === undefined ? [] : this.deps.schedule.detectConflict(intervalOf(item))
          if (conflicts.length) {
            this.setSession({ lastEventId, pendingCandidates: undefined }, now)
            return ok(this.offerConflict(item, conflicts, userMessage, now, lines.join('\n')))
          }
          if (item.startAt === undefined) {
            this.setSession({ state: 'clarifying', lastEventId, pendingIntent: item, pendingCandidates: undefined }, now)
            const assistant = this.appendAssistant(lines.join('\n'), 'clarifying', now)
            return ok(this.turn('clarifying', userMessage, assistant, { parsePreview: previewOf(item) }))
          }
        }
        const state = remaining.length ? 'candidate_select' : 'idle'
        this.setSession({ state, lastEventId, pendingCandidates: remaining, pendingIntent: undefined }, now)
        const assistant = this.appendAssistant(lines.join('\n'), 'parsed', now)
        return ok(this.turn(state, userMessage, assistant, { candidates: remaining.map(previewOf) }))
      }
      hooks?.onProgress?.(outcome.goals.length ? '正在拆解目标…' : '正在整理结果…')
      const goalNote = await this.createGoalsOf(outcome, now)
      return this.handleOutcome(outcome, userMessage, modality, now, goalNote)
    } finally {
      this.privateContext = false
      this.activeImportLabel = undefined
      this.activeTrace = undefined
      this.activeQuotes = undefined
      this.activeWebBundle = undefined
      this.activeSourceMediaId = undefined
    }
  }

  private conciergeTurn(content: string, userMessage: ConversationMessage, now: number): ConversationTurn {
    this.setSession({ state: 'idle', pendingIntent: undefined, pendingCandidates: undefined, importContext: undefined }, now)
    const assistant = this.appendAssistant(content, 'parsed', now, undefined, '日程管家')
    return this.turn('idle', userMessage, assistant)
  }

  async resolve(command: ResolutionCommand): Promise<Result<ConversationTurn>> {
    const run = this.chain.then(() => this.resolveNow(command))
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private async resolveNow(command: ResolutionCommand): Promise<Result<ConversationTurn>> {
    const now = this.deps.clock()
    this.activeTrace = undefined
    this.activeImportLabel = undefined
    this.activeQuotes = undefined
    const session = this.deps.store.session
    if (command.kind === 'plan_conflict' &&
        (session.state !== 'conflict' || session.pendingConflictPlan?.token !== command.token)) {
      return fail('E_SESSION_STATE_MISMATCH', messageKeyOf('E_SESSION_STATE_MISMATCH'))
    }
    const userMessage = this.appendUserMessage(describeCommand(command), 'text', now)

    if (command.kind === 'plan_conflict') return this.resolveConflictPlan(command, userMessage, now)

    if (command.kind === 'review_change') {
      const change = session.pendingModification
      const intent = session.pendingIntent
      if (!change || !intent || change.token !== command.token ||
          (session.state !== 'confirming' && session.state !== 'conflict')) {
        return this.stateMismatch(userMessage, now)
      }
      if (command.choice === 'discard') {
        this.setSession({ state: 'idle' }, now)
        return ok(this.turn('idle', userMessage, this.appendAssistant('已保留原日程和提醒。', 'parsed', now)))
      }
      const current = this.deps.schedule.findEvent(change.eventId)
      if (!current || changeSnapshot(current) !== change.snapshot) return this.staleChange(userMessage, now)
      if (command.choice === 'reschedule') {
        if (change.action !== 'modify') return this.stateMismatch(userMessage, now)
        this.setSession({ state: 'clarifying', pendingConflictIds: [], pendingConflictPlan: undefined }, now)
        return ok(this.turn('clarifying', userMessage, this.appendAssistant('请告诉我新的时间。', 'clarifying', now)))
      }
      if (change.action === 'cancel') return this.applyCancellation(change.eventId, userMessage, now)
      const conflicts = this.deps.schedule.detectConflict(updatedEventInterval(current, change.patch), change.eventId)
      if (conflicts.some(item => !session.pendingConflictIds?.includes(item.eventId))) {
        return ok(this.reviewModification(current, change.patch, intent, userMessage, now))
      }
      return ok(this.writeModification(change, userMessage, now, conflicts.length > 0))
    }

    if (session.pendingModification && command.kind !== 'supplement') return this.stateMismatch(userMessage, now)

    if (command.kind === 'supplement') {
      if (session.state !== 'clarifying' && session.state !== 'failed') {
        return this.stateMismatch(userMessage, now)
      }
      if (session.state === 'clarifying' && session.pendingConflictIds && session.pendingIntent) {
        return ok(this.rescheduleConflict(session, session.pendingIntent, command.text, userMessage, now))
      }
      if (
        session.state === 'clarifying' &&
        session.pendingIntent &&
        session.pendingIntent.startAt !== undefined &&
        session.pendingIntent.missingFields.includes('endAt')
      ) {
        const endResolution = resolveEndTimeReply(command.text, session.pendingIntent.startAt)
        if (endResolution.kind !== 'unmatched') {
          return ok(this.completePendingEndTime(session.pendingIntent, endResolution, userMessage, now))
        }
        const looksLikeNewTopic =
          /[?？]|^(?:你好|嗨|帮我|请问|查一下|搜索|打开|今天天气)/.test(command.text.trim()) ||
          /(?:明天|后天|下周|今天).{0,6}(?:点|[:：.]\d{2})/.test(command.text.trim())
        if (looksLikeNewTopic) {
          this.setSession({ state: 'idle', pendingIntent: undefined }, now)
          const resumedTopic = await this.resumeText(command.text.trim(), userMessage, now)
          if (!resumedTopic.ok) {
            const assistant = this.appendAssistant(errorText(resumedTopic.error.code), 'failed', now)
            this.setSession({ state: 'failed' }, now)
            return ok(this.turn('failed', userMessage, assistant, { errorCode: resumedTopic.error.code }))
          }
          return resumedTopic
        }
      }
      const base = session.pendingIntent?.originalText ?? session.pendingInput ?? ''
      const normalized = normalizeTimeText(base)
      const invalidDate = session.pendingIntent?.missingFields.includes('startAt')
        ? invalidCalendarDate(normalized, now) : undefined
      const correction = normalizeTimeText(command.text.trim()).replace(/^(?:改成|改到|改为)/, '')
      let merged = `${base}${base.length > 0 ? '，' : ''}${command.text}`.trim()
      if (invalidDate && /^(?:\d{4}[-/.年])?\d{1,2}[-/.月]\d{1,2}[日号]?$/.test(correction)) {
        const year = /^\d{4}[-/.年]/.exec(invalidDate)?.[0]
        const date = year && !/^\d{4}/.test(correction) ? year + correction : correction
        merged = normalized.replace(invalidDate, date)
      }
      const resumed = await this.resumeText(merged, userMessage, now, session.pendingIntent)
      if (!resumed.ok) {
        this.activeTrace = this.deps.parser.lastSourceTrace()
        const failureInfo = this.deps.parser.lastFailure()
        const retry = this.retryAffordanceOf({
          clientMessageId: 'resolve_supplement',
          modality: 'text',
          parts: [{ kind: 'text', text: command.text }]
        })
        const failure = this.failurePresentationOf(failureInfo, resumed.error.code, retry)
        const assistant = this.appendAssistant(
          failure?.text ?? errorText(resumed.error.code),
          'failed',
          now,
          undefined,
          failure?.sourceLabel
        )
        this.setSession({ state: 'failed' }, now)
        return ok(
          this.turn('failed', userMessage, assistant, {
            errorCode: resumed.error.code,
            ...(failure ? { failure } : {}),
            retry,
            retryState: failureInfo?.autoRetried ? 'auto_retry_failed' : 'idle'
          })
        )
      }
      return resumed
    }

    if (command.kind === 'confirm_candidates') {
      if (session.state !== 'candidate_select') return this.stateMismatch(userMessage, now)
      const candidates = session.pendingCandidates ?? []
      const selected = [...new Set(command.selectedIndexes)]
        .filter((index) => index >= 0 && index < candidates.length)
        .map((index) => candidates[index])
        .filter((item): item is PendingIntent => item !== undefined)
      if (selected.length === 0) {
        this.setSession({ state: 'idle', pendingCandidates: undefined }, now)
        const assistant = this.appendAssistant('已取消本次识别，未写入任何安排。', 'parsed', now)
        return ok(this.turn('idle', userMessage, assistant))
      }
      const createdItems: PendingIntent[] = []
      let lastEventId = session.lastEventId
      const conflictingCandidates: PendingIntent[] = []
      let duplicates = 0
      let lastError: AppErrorCode | undefined
      const lines: string[] = []
      const importContext = session.importContext

      for (const candidate of selected) {
        const result = this.writeCandidate(candidate, false, now)
        if (result.ok) {
          createdItems.push(candidate)
          lastEventId = result.data.eventId
          if (importContext) lines.push(`已安排：${describeIntent(candidate)}`)
        } else if (result.error.code === 'E_CONFLICT_EXISTS') {
          conflictingCandidates.push(candidate)
          if (importContext) lines.push(`时间冲突未决：${describeIntent(candidate)}`)
        } else if (result.error.code === 'E_DUPLICATE_EVENT') {
          duplicates++
          if (importContext) lines.push(`已存在：${describeIntent(candidate)}`)
        } else {
          lastError = result.error.code
          if (importContext) lines.push(`保存失败：${describeIntent(candidate)}`)
        }
      }
      const remaining = importContext?.keepRemainder
        ? candidates.filter((_candidate, index) => !command.selectedIndexes.includes(index))
        : []
      const [firstConflict, ...otherConflicts] = conflictingCandidates
      const failed = selected.length - createdItems.length - conflictingCandidates.length - duplicates
      const skipped = [
        duplicates ? `${duplicates} 项已存在，未重复写入。` : '',
        failed ? `${failed} 项未写入。${lastError ? errorText(lastError) : ''}` : ''
      ].filter(Boolean).join('\n')
      if (firstConflict) {
        this.setSession({ pendingCandidates: remaining, lastEventId }, now)
        const message = [`已安排 ${createdItems.length} 项，有 ${conflictingCandidates.length} 项时间冲突。`, skipped]
          .filter(Boolean).join('\n')
        return ok(this.nextConflictTurn(firstConflict, otherConflicts, userMessage, now, message))
      }

      if (remaining.length > 0) {
          this.setSession(
            {
              state: 'candidate_select',
              pendingCandidates: remaining,
              pendingIntent: undefined,
              lastEventId
            },
            now
          )
          const assistant = this.appendAssistant(
            `${lines.join('\n')}\n${translate('import.remainder', {
              ok: createdItems.length,
              missed: remaining.length
            })}`.trim(),
            lastError ? 'failed' : 'parsed',
            now
          )
          return ok(
            this.turn('candidate_select', userMessage, assistant, {
              candidates: remaining.map(previewOf),
              ...(lastError ? { errorCode: lastError } : {})
            })
          )
      }

      const contents = importContext
        ? [
            ...lines,
            translate('import.batchResult', {
              ok: createdItems.length,
              missed: selected.length - createdItems.length
            })
          ].join('\n')
        : [
            createdItems.length ? `已安排 ${createdItems.length} 项：` : '未写入任何安排。',
            ...createdItems.map(describeIntent),
            skipped
          ].filter(Boolean).join('\n')
      this.setSession(
        {
          state: lastError ? 'failed' : 'idle',
          pendingCandidates: undefined,
          importContext: undefined,
          lastEventId
        },
        now
      )
      const assistant = this.appendAssistant(contents, lastError ? 'failed' : 'parsed', now)
      return ok(
        this.turn(lastError ? 'failed' : 'idle', userMessage, assistant, {
          ...(lastError ? { errorCode: lastError } : {})
        })
      )
    }

    if (command.kind === 'reject_candidates') {
      if (session.state !== 'candidate_select') return this.stateMismatch(userMessage, now)
      this.setSession({ state: 'idle', pendingCandidates: undefined, importContext: undefined }, now)
      const assistant = this.appendAssistant('好的，已取消本次识别，没有写入任何安排。', 'parsed', now)
      return ok(this.turn('idle', userMessage, assistant))
    }

    if (command.kind === 'confirm_understanding') {
      if (session.state !== 'confirming' || !session.pendingIntent) return this.stateMismatch(userMessage, now)
      return ok(this.writeCandidateTurn(session.pendingIntent, userMessage, false, now))
    }

    if (command.kind === 'discard_understanding') {
      if (session.state !== 'confirming') return this.stateMismatch(userMessage, now)
      this.setSession({ state: 'idle' }, now)
      return ok(this.turn('idle', userMessage, this.appendAssistant('已放弃，未写入日程。', 'parsed', now)))
    }

    if (command.kind === 'reparse') {
      if (session.state !== 'confirming' && session.state !== 'failed') {
        return this.stateMismatch(userMessage, now)
      }
      const text = session.pendingIntent?.originalText ?? session.pendingInput ?? ''
      if (text.length === 0) {
        this.setSession({ state: 'idle' }, now)
        const assistant = this.appendAssistant('请重新描述要安排的事情。', 'parsed', now)
        return ok(this.turn('idle', userMessage, assistant))
      }
      const resumed = await this.resumeText(text, userMessage, now, session.pendingIntent)
      if (!resumed.ok) {
        const assistant = this.appendAssistant(errorText(resumed.error.code), 'failed', now)
        this.setSession({ state: 'failed', pendingInput: text }, now)
        return ok(this.turn('failed', userMessage, assistant, { errorCode: resumed.error.code }))
      }
      return resumed
    }

    if (command.kind === 'conflict_decision') {
      if (session.state !== 'conflict' || !session.pendingIntent) return this.stateMismatch(userMessage, now)
      if (command.choice === 'abandon') {
        const message = '好的，已放弃本次安排。'
        const next = this.continueCandidateReview(userMessage, now, message)
        if (next) return ok(next)
        this.setSession({ state: 'idle', pendingIntent: undefined, pendingConflictIds: undefined }, now)
        const assistant = this.appendAssistant('好的，已放弃本次安排，没有写入任何数据。', 'parsed', now)
        return ok(this.turn('idle', userMessage, assistant))
      }
      if (command.choice === 'reschedule') {
        this.setSession({ state: 'clarifying', pendingConflictIds: session.pendingConflictIds ?? [], pendingConflictPlan: undefined }, now)
        const assistant = this.appendAssistant('请告诉我新的时间，例如“改到明天下午四点”。', 'clarifying', now)
        return ok(this.turn('clarifying', userMessage, assistant))
      }
      return ok(this.writeCandidateTurn(session.pendingIntent, userMessage, true, now))
    }

    return this.stateMismatch(userMessage, now)
  }

  private afterTurn(text: string, now: number): void {
    if (this.deps.memory) void this.deps.memory.observe(text, now)
    if (this.deps.summary) void this.deps.summary.maybeUpdate()
    this.deps.onUserTurnObserved?.(text, now)
  }

  history(limit = 200): ConversationMessageDto[] {
    const result = this.deps.conversation.listMessages(limit)
    if (!result.ok) return []
    return result.data.map(toDto)
  }

  removeMessage(messageId: string): Result<{ messageId: string }> {
    return this.deps.conversation.deleteMessage(messageId, this.deps.clock())
  }

  listConversations(): ConversationListResponse {
    const result = this.deps.conversation.listConversations()
    if (!result.ok) {
      return { activeConversationId: 'conv_current', items: [] }
    }
    return { ...result.data, pendingConflict: this.pendingConflictView() }
  }

  async startNewConversation(): Promise<Result<NewConversationOutcome>> {
    const run = this.chain.then(() => {
      this.activeQuotes = undefined
      this.activeWebBundle = undefined
      this.activeSourceMediaId = undefined
      this.activeTrace = undefined
      this.activeImportLabel = undefined
      return this.deps.conversation.startNewConversation(this.deps.clock())
    })
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  async switchConversation(conversationId: string): Promise<Result<SwitchConversationOutcome>> {
    const run = this.chain.then(() => {
      const result = this.deps.conversation.switchConversation(conversationId, this.deps.clock())
      if (!result.ok) return result
      return ok({
        activeConversationId: result.data.activeConversationId,
        messages: result.data.messages.map(toDto),
        conversations: result.data.conversations
      })
    })
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  async deleteConversation(conversationId: string): Promise<Result<DeleteConversationOutcome>> {
    const run = this.chain.then(() => {
      const result = this.deps.conversation.deleteConversation(conversationId, this.deps.clock())
      if (!result.ok) return result
      return ok({
        conversationId: result.data.conversationId,
        activeConversationId: result.data.activeConversationId,
        messages: result.data.messages.map(toDto),
        conversations: result.data.conversations
      })
    })
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private async resumeText(text: string, userMessage: ConversationMessage, now: number, inherited?: PendingIntent): Promise<Result<ConversationTurn>> {
    const envelope: SubmitEnvelope = {
      clientMessageId: crypto.randomUUID(),
      modality: 'text',
      parts: [{ kind: 'text', text }]
    }
    return this.runSubmit(envelope, userMessage, now, undefined, inherited?.sourceMediaId, true, inherited)
  }

  private contextHintsOf(excludeMessageId: string): string[] {
    const result = this.deps.conversation.listMessages(CONTEXT_HINTS_MAX + 4)
    if (!result.ok) return []
    return result.data
      .filter((message) => message.messageId !== excludeMessageId && message.content.trim().length > 0)
      .slice(-CONTEXT_HINTS_MAX)
      .map((message) => {
        const who = message.role === 'user' ? '用户' : '助手'
        return `${who}：${modelExcerpt(message, CONTEXT_HINT_CHARS)}`
      })
      .filter((line) => line.length > 3)
  }

  private handleOutcome(
    outcome: ParseOutcome,
    userMessage: ConversationMessage,
    declaredModality: InputModality,
    now: number,
    goalNote: { text?: string; goalId?: string }
  ): Result<ConversationTurn> {
    const aiTextUsed =
      outcome.sourceTrace?.some(
        (item) => item.channel === 'text' && item.result === 'success' && !outcome.usedLocalRules
      ) ?? false
    const webBundle = this.activeWebBundle
    const localWebFallback =
      !aiTextUsed &&
      Boolean(webBundle && (webBundle.pages.length > 0 || webBundle.results.length > 0)) &&
      outcome.intentKind === 'schedule' &&
      outcome.candidates.every((candidate) => candidate.startAt === undefined)

    if (
      outcome.intentKind === 'chitchat' ||
      outcome.intentKind === 'unknown' ||
      outcome.intentKind === 'goal' ||
      localWebFallback
    ) {
      this.setSession({ state: 'idle', pendingIntent: undefined }, now)
      let replyText = outcome.replyText
      let sourceOverride: string | undefined

      if (!aiTextUsed && webBundle && (webBundle.pages.length > 0 || webBundle.results.length > 0)) {
        replyText = formatLocalWebReply(webBundle.results, webBundle.pages)
        sourceOverride =
          webBundle.pages.length > 0 && webBundle.results.length === 0 ? '网页读取' : '联网检索'
      } else if (webBundle && (webBundle.results.length > 0 || webBundle.pages.length > 0)) {
        const refUrl = webBundle.pages[0]?.url ?? webBundle.results[0]?.url
        if (refUrl && !replyText.includes('http')) {
          replyText = `${replyText}\n\n参考网页：${refUrl}`
        }
        sourceOverride = '已联网检索'
      }

      const content = [goalNote.text, outcome.intentKind === 'goal' && goalNote.text ? undefined : replyText]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
        .join('\n\n')
      const assistant = this.appendAssistant(
        content.length > 0 ? content : '好的，我记下了。',
        'parsed',
        now,
        undefined,
        sourceOverride,
        goalNote.goalId
      )
      return ok(this.turn('idle', userMessage, assistant))
    }

    if (outcome.intentKind === 'cancel') {
      return this.handleCancel(userMessage, now)
    }

    if (outcome.intentKind === 'modify') {
      return this.handleModify(outcome, userMessage, now)
    }

    const candidates = outcome.candidates
    if (candidates.length === 0) {
      this.setSession({ state: 'idle', pendingIntent: undefined }, now)
      const assistant = this.appendAssistant(outcome.replyText, 'parsed', now)
      return ok(this.turn('idle', userMessage, assistant))
    }

    if (candidates.length > 1) {
      const resolved = candidates.map((candidate) => ({ ...candidate, sourceModality: declaredModality }))
      this.setSession({ state: 'candidate_select', pendingCandidates: resolved }, now)
      const assistant = this.appendAssistant(
        `识别到 ${resolved.length} 项安排，请勾选需要写入的条目：\n${resolved
          .map((item, index) => `${index + 1}. ${describeIntent(item)}`)
          .join('\n')}`,
        'parsed',
        now
      )
      return ok(
        this.turn('candidate_select', userMessage, assistant, {
          candidates: resolved.map((item) => previewOf(item))
        })
      )
    }

    const candidate = candidates[0] as PendingIntent
    const leadingStep = judgeNextStep({
      missingFields: candidate.missingFields,
      ...(candidate.startAt !== undefined ? { startAt: candidate.startAt } : {}),
      ...(candidate.endAt !== undefined ? { endAt: candidate.endAt } : {}),
      now,
      conflicts: [],
      confidence: outcome.confidence,
      threshold: CONFIRM_THRESHOLD
    })

    if (leadingStep === 'ask_missing') {
      const invalidDate = candidate.missingFields.includes('startAt')
        ? invalidCalendarDate(normalizeTimeText(candidate.originalText), now) : undefined
      if (invalidDate) {
        this.setSession({ state: 'clarifying', pendingIntent: candidate }, now)
        const prompt = '「' + invalidDate + '」这个日期不存在，请补充正确的月、日或完整日期。'
        return ok(this.turn('clarifying', userMessage, this.appendAssistant(prompt, 'clarifying', now), {
          parsePreview: previewOf(candidate)
        }))
      }
      if (candidate.missingFields.includes('title')) {
        this.setSession({ state: 'clarifying', pendingIntent: candidate }, now)
        const prompt = candidate.startAt === undefined ? '要安排什么事，具体几点开始？' : '这个时间要安排什么事？'
        return ok(this.turn('clarifying', userMessage, this.appendAssistant(prompt, 'clarifying', now), {
          parsePreview: previewOf(candidate)
        }))
      }
      if (
        candidate.startAt !== undefined &&
        candidate.missingFields.includes('endAt') &&
        !candidate.missingFields.includes('startAt')
      ) {
        const need = detectEndTimeNeed(candidate.title, candidate.originalText)
        const endLabel = need.endLabel || '结束时间'
        this.setSession({ state: 'clarifying', pendingIntent: candidate }, now)
        const question = buildEndTimeQuestion(candidate.title, candidate.startAt, endLabel)
        const assistant = this.appendAssistant(
          outcome.companionReply ? `${outcome.companionReply}\n\n${question}` : question,
          'clarifying',
          now
        )
        return ok(
          this.turn('clarifying', userMessage, assistant, {
            parsePreview: previewOf(candidate)
          })
        )
      }
      this.setSession({ state: 'clarifying', pendingIntent: candidate }, now)
      const askMsg = '还差一点信息，请补充：\n1. 具体几点开始？\n2. 大概多长时间？'
      const assistant = this.appendAssistant(
        outcome.companionReply ? `${outcome.companionReply}\n\n${askMsg}` : askMsg,
        'clarifying',
        now
      )
      return ok(
        this.turn('clarifying', userMessage, assistant, {
          parsePreview: previewOf(candidate),
          errorCode: 'E_MISSING_START_TIME'
        })
      )
    }

    if (leadingStep === 'ask_inconsistent') {
      this.setSession({ state: 'clarifying', pendingIntent: candidate }, now)
      const assistant = this.appendAssistant(errorText('E_TIME_INCONSISTENT'), 'clarifying', now)
      return ok(
        this.turn('clarifying', userMessage, assistant, {
          parsePreview: previewOf(candidate),
          errorCode: 'E_TIME_INCONSISTENT'
        })
      )
    }

    if (leadingStep === 'ask_past') {
      this.setSession({ state: 'clarifying', pendingIntent: candidate }, now)
      const assistant = this.appendAssistant(errorText('E_TIME_IN_PAST'), 'clarifying', now)
      return ok(
        this.turn('clarifying', userMessage, assistant, {
          parsePreview: previewOf(candidate),
          errorCode: 'E_TIME_IN_PAST'
        })
      )
    }

    const startAt = candidate.startAt
    const duplicateHit =
      startAt === undefined ? undefined : this.deps.schedule.findDuplicate(candidate.title, startAt, now)
    const conflicts: ConflictItem[] =
      startAt === undefined || candidate.endAt === undefined
        ? []
        : this.deps.schedule.detectConflict({ startAt, endAt: candidate.endAt })
    const step = judgeNextStep({
      missingFields: candidate.missingFields,
      ...(startAt !== undefined ? { startAt } : {}),
      ...(candidate.endAt !== undefined ? { endAt: candidate.endAt } : {}),
      now,
      ...(duplicateHit ? { duplicateEventId: duplicateHit.eventId } : {}),
      conflicts,
      confidence: outcome.confidence,
      threshold: CONFIRM_THRESHOLD
    })

    if (step === 'ask_duplicate') {
      this.setSession({ state: 'duplicate', pendingIntent: undefined }, now)
      const assistant = this.appendAssistant(errorText('E_DUPLICATE_EVENT'), 'failed', now)
      return ok(
        this.turn('duplicate', userMessage, assistant, {
          parsePreview: previewOf(candidate),
          errorCode: 'E_DUPLICATE_EVENT'
        })
      )
    }

    if (step === 'ask_conflict') {
      return ok(this.offerConflict(candidate, conflicts, userMessage, now))
    }

    if (step === 'confirm_recap' || reminderOnly(candidate)) {
      this.setSession({ state: 'confirming', pendingIntent: candidate }, now)
      const assistant = this.appendAssistant(
        `我理解的是：${describeIntent(candidate)}，对吗？`,
        'clarifying',
        now
      )
      return ok(
        this.turn('confirming', userMessage, assistant, { parsePreview: previewOf(candidate) })
      )
    }

    return ok(this.writeCandidateTurn(candidate, userMessage, false, now, outcome.companionReply))
  }

  private async createGoalsOf(outcome: ParseOutcome, now: number): Promise<{ text?: string; goalId?: string }> {
    if (!this.deps.goals || outcome.goals.length === 0) return {}
    if (
      outcome.intentKind !== 'goal' &&
      outcome.intentKind !== 'chitchat' &&
      outcome.intentKind !== 'unknown'
    ) {
      return {}
    }
    const draft = outcome.goals[0]
    if (!draft) return {}
    const { view, created } = await this.deps.goals.createFromAi(draft, now)
    if (!view) return { text: '目标计划保存失败，请稍后再试。' }
    const { goalId, title, status, steps } = view
    if (status === 'draft') {
      const heading = created ? `「${title}」的计划待确认` : `「${title}」仍在等待确认`
      const list = steps?.slice(0, 6).map((step, i) => `${i + 1}. ${step.title}`).join('\n')
      const more = steps && steps.length > 6 ? `另有 ${steps.length - 6} 步。` : ''
      const tip = `请在「目标跟进」中修改并确认计划。确认后开始跟进（${goalCadenceLabel(view)}）。`
      return { goalId, text: [heading, list, more, tip].filter(Boolean).join('\n') }
    }
    return { goalId, text: status === 'paused'
      ? `「${title}」已暂停，可以在「目标跟进」中查看。`
      : `「${title}」已经在跟进中，我会按计划继续检查。` }
  }

  private handleCancel(userMessage: ConversationMessage, now: number): Result<ConversationTurn> {
    const lastEventId = this.deps.store.session.lastEventId
    const event = lastEventId ? this.deps.schedule.findEvent(lastEventId) : undefined
    if (!event || event.status !== 'active') {
      this.setSession({ state: 'idle' }, now)
      const assistant = this.appendAssistant('当前没有可以取消的安排。', 'parsed', now)
      return ok(this.turn('idle', userMessage, assistant))
    }
    const intent: PendingIntent = {
      title: event.title, startAt: event.startAt, endAt: event.endAt, location: event.location,
      sourceModality: userMessage.modality, originalText: userMessage.content, confidence: 1, missingFields: [],
      evidence: sourceEvidence(userMessage.content, '取消请求', { title: userMessage.content }, userMessage.messageId)
    }
    return ok(this.reviewModification(event, {}, intent, userMessage, now, 'cancel'))
  }

  private applyCancellation(eventId: string, userMessage: ConversationMessage, now: number): Result<ConversationTurn> {
    const cancelled = this.deps.schedule.cancelEvent(eventId, now)
    if (!cancelled.ok) {
      this.setSession({ state: 'failed' }, now)
      const assistant = this.appendAssistant(errorText(cancelled.error.code), 'failed', now)
      return ok(this.turn('failed', userMessage, assistant, { errorCode: cancelled.error.code }))
    }
    this.setSession({ state: 'idle', lastEventId: undefined, pendingIntent: undefined }, now)
    const assistant = this.appendAssistant('已取消最近一条安排，对应提醒也已作废。', 'parsed', now)
    return ok(this.turn('idle', userMessage, assistant))
  }

  private handleModify(
    outcome: ParseOutcome,
    userMessage: ConversationMessage,
    now: number
  ): Result<ConversationTurn> {
    const lastEventId = this.deps.store.session.lastEventId
    const candidate = outcome.candidates[0]
    if (!lastEventId) {
      this.setSession({ state: 'idle' }, now)
      const assistant = this.appendAssistant('还没有可以修改的安排，请先创建一条。', 'parsed', now)
      return ok(this.turn('idle', userMessage, assistant))
    }
    const title = candidate?.title.trim()
    const titlePatch = title && title !== outcome.description.trim().slice(0, 50) &&
      title !== userMessage.content.trim().slice(0, 50) ? title : undefined
    const patch = {
      ...(titlePatch ? { title: titlePatch } : {}),
      ...(candidate?.startAt !== undefined ? { startAt: candidate.startAt } : {}),
      ...(candidate?.endAt !== undefined ? { endAt: candidate.endAt } : {}),
      ...(candidate?.location?.trim() ? { location: candidate.location.trim() } : {}),
      ...(candidate?.note?.trim() ? { note: candidate.note.trim() } : {})
    }
    if (!candidate || Object.keys(patch).length === 0) {
      this.setSession({ state: 'clarifying', pendingIntent: undefined, pendingInput: outcome.description }, now)
      const assistant = this.appendAssistant('请告诉我需要调整的时间或备注内容，例如“改到明天下午四点”。', 'clarifying', now)
      return ok(this.turn('clarifying', userMessage, assistant))
    }
    const current = this.deps.schedule.findEvent(lastEventId)
    if (!current || current.status !== 'active') return this.staleChange(userMessage, now)
    return ok(this.reviewModification(current, patch, candidate, userMessage, now))
  }

  private staleChange(userMessage: ConversationMessage, now: number): Result<ConversationTurn> {
    this.setSession({ state: 'idle' }, now)
    const assistant = this.appendAssistant('原日程已经变动，这张确认卡已失效。请核对后重新提出调整。', 'parsed', now)
    return ok(this.turn('idle', userMessage, assistant))
  }

  private reviewModification(
    current: ScheduleEvent,
    patch: PendingChange['patch'],
    candidate: PendingIntent,
    userMessage: ConversationMessage,
    now: number,
    action: PendingChange['action'] = 'modify'
  ): ConversationTurn {
    const token = crypto.randomUUID()
    // A new clock for a deadline refers to the due time, not the start of its display slot.
    if (current.isDeadlineOnly && patch.startAt !== undefined && patch.endAt === undefined) {
      const deadlineAt = candidate.deadlineAt ?? patch.startAt
      patch = { ...patch, startAt: deadlineAt - (current.endAt - current.startAt), endAt: deadlineAt }
    }
    const interval = updatedEventInterval(current, patch)
    const intent: PendingIntent = {
      ...candidate, ...interval, title: patch.title ?? current.title, missingFields: [],
      isDeadlineOnly: current.isDeadlineOnly,
      deadlineAt: current.isDeadlineOnly
        ? (patch.endAt ?? current.deadlineAt ?? interval.endAt) : undefined,
      location: patch.location ?? current.location, note: patch.note ?? current.note
    }
    const conflicts = action === 'modify' ? this.deps.schedule.detectConflict(interval, current.eventId) : []
    const state = conflicts.length ? 'conflict' : 'confirming'
    this.setSession({
      state, pendingIntent: intent,
      pendingConflictIds: conflicts.map(item => item.eventId),
      pendingConflictPlan: undefined,
      pendingModification: { eventId: current.eventId, token, snapshot: changeSnapshot(current), action, patch }
    }, now)
    if (conflicts.length) return this.offerConflict(intent, conflicts, userMessage, now)
    const before = describeIntent(current)
    const assistant = this.appendAssistant(action === 'cancel'
      ? '取消后将同时停止这条日程的提醒。请核对后确认。'
      : '请核对要修改的日程，确认前不会更改原安排。', 'clarifying', now)
    return this.turn(state, userMessage, assistant, {
      parsePreview: { ...previewOf(intent), change: { action, before, token } }, conflicts
    })
  }

  private writeModification(
    modification: PendingChange,
    userMessage: ConversationMessage,
    now: number,
    allowConflict = false
  ): ConversationTurn {
    const { eventId, patch } = modification
    const updated = this.deps.schedule.updateEvent(eventId, patch, { now, allowConflict })
    if (!updated.ok) {
      this.setSession({ state: 'failed' }, now)
      const assistant = this.appendAssistant(errorText(updated.error.code), 'failed', now)
      return this.turn('failed', userMessage, assistant, { errorCode: updated.error.code })
    }
    this.setSession({ state: 'idle', lastEventId: eventId }, now)
    const assistant = this.appendAssistant(
      `已修改：${updated.data.event.title}，${formatScheduleTime(updated.data.event)}`,
      'parsed',
      now
    )
    return this.turn('idle', userMessage, assistant, { createdEventId: eventId })
  }

  private rescheduleConflict(
    session: ConversationSession,
    candidate: PendingIntent,
    text: string,
    userMessage: ConversationMessage,
    now: number
  ): ConversationTurn {
    const time = normalizeExpression(text, now)
    if (time.startAt === undefined) {
      const assistant = this.appendAssistant('请提供新的开始时间，例如“明天下午四点”。', 'clarifying', now)
      return this.turn('clarifying', userMessage, assistant)
    }
    const before = session.pendingModification?.patch ?? candidate
    const endAt = time.explicitEnd || time.durationFound
      ? time.endAt
      : before.endAt !== undefined && before.startAt !== undefined
        ? time.startAt + (before.endAt - before.startAt)
        : undefined
    const revised = { ...candidate, startAt: time.startAt, endAt,
      deadlineAt: candidate.isDeadlineOnly ? time.deadlineAt ?? time.startAt : undefined }
    if (session.pendingModification) {
      const current = this.deps.schedule.findEvent(session.pendingModification.eventId)
      if (!current || changeSnapshot(current) !== session.pendingModification.snapshot) {
        this.setSession({ state: 'idle' }, now)
        return this.turn('idle', userMessage, this.appendAssistant('原日程已变化，请重新提出调整。', 'parsed', now))
      }
      revised.evidence = sourceEvidence(text, '改期请求', { title: text }, userMessage.messageId)
      return this.reviewModification(current, { ...session.pendingModification.patch, startAt: time.startAt,
        endAt: current.isDeadlineOnly ? undefined : endAt },
        revised, userMessage, now)
    }
    return this.writeCandidateTurn(revised, userMessage, false, now)
  }

  private reviewSavedConflict(text: string, userMessage: ConversationMessage, now: number): Result<ConversationTurn> {
    const events = this.deps.store.snapshot().events
      .filter(event => event.status === 'active' && event.endAt > now && !event.isDeadlineOnly)
      .sort((a, b) => a.startAt - b.startAt)
    const current = events.find(event => event.startAt > now &&
      events.some(other => other !== event && overlapsWith(event, other)))
    if (!current) return ok(this.turn('idle', userMessage,
      this.appendAssistant('没有找到待处理的日程时间冲突。', 'parsed', now)))
    return ok(this.reviewModification(current, {}, {
      title: current.title, sourceModality: 'text', originalText: text, missingFields: [], confidence: 1
    }, userMessage, now))
  }

  private offerConflict(
    candidate: PendingIntent, conflicts: ConflictItem[], userMessage: ConversationMessage, now: number,
    note = '', createdEventId?: string, suggestion?: ConflictPlan['suggestion']
  ): ConversationTurn {
    const change = this.deps.store.session.pendingModification
    const context = conflictOptions(candidate, change, conflicts, this.deps.store.snapshot().events, now)
    const { keepExisting, keepProposed, other, snapshot } = context
    const plan = keepExisting || keepProposed ? { token: crypto.randomUUID(), snapshot, suggestion } : undefined
    this.setSession({
      state: 'conflict', pendingIntent: candidate,
      pendingConflictIds: conflicts.map(item => item.eventId), pendingConflictPlan: plan
    }, now)

    const proposed = { ...candidate, ...intervalOf(candidate) }
    const primary = suggestion?.keep === 'proposed' ? proposed : other
    const preview = conflictPreview(candidate, change, plan, context)
    const slotPreview = preview.conflictPlan?.suggestion

    const lines = [note]
    if (slotPreview) {
      const kept = primary ? `《${primary.title}》保留 ${formatScheduleTime(primary)}。` : '保留这些已有安排。'
      lines.push(`${kept}建议将《${slotPreview.title}》从 ${formatScheduleTime(slotPreview.before)} 移到 ${formatScheduleTime(slotPreview.slot)}。这个时间合适吗？可回复“合适”或“换个时间”。`)
    } else {
      const titles = conflicts.map(item => `《${item.title}》`).join('、')
      lines.push(`《${candidate.title}》与${titles}时间重叠。`)
      if (keepExisting && keepProposed) lines.push('你想优先保留哪一项的时段？可回复“已有”或“本次”，我会给另一项找空档。')
      else if (keepExisting) lines.push('可回复“已有”，我会为本次安排找空档。')
      else if (keepProposed) lines.push('可回复“本次”，我会为已有安排找空档。')
      else lines.push('你可以另选本次安排的时间。')
    }
    const assistant = this.appendAssistant(lines.filter(Boolean).join('\n'), 'clarifying', now, createdEventId)
    return this.turn('conflict', userMessage, assistant, { conflicts, parsePreview: preview, createdEventId })
  }

  private resolveConflictPlan(command: ConflictPlanCommand, userMessage: ConversationMessage, now: number): Result<ConversationTurn> {
    const { pendingIntent: candidate, pendingModification: change, pendingConflictPlan: plan } = this.deps.store.session
    if (!candidate || !plan || plan.token !== command.token) {
      return fail('E_SESSION_STATE_MISMATCH', messageKeyOf('E_SESSION_STATE_MISMATCH'))
    }
    const interval = intervalOf(candidate)
    const conflicts = this.deps.schedule.detectConflict(interval, change?.eventId)
    const events = this.deps.store.snapshot().events
    const { keepExisting, keepProposed, other, snapshot, current } = conflictOptions(candidate, change, conflicts, events, now)
    if (change && (!current || changeSnapshot(current) !== change.snapshot)) return this.staleChange(userMessage, now)
    if (!conflicts.length) {
      if (change && current) return ok(this.reviewModification(current, change.patch, candidate, userMessage, now))
      this.setSession({ state: 'confirming', pendingConflictIds: undefined, pendingConflictPlan: undefined }, now)
      return ok(this.turn('confirming', userMessage,
        this.appendAssistant('原时段已经空出。要按原时间安排吗？', 'clarifying', now), { parsePreview: previewOf(candidate) }))
    }
    if (snapshot !== plan.snapshot) {
      return ok(this.offerConflict(candidate, conflicts, userMessage, now, '冲突的日程有变化，请重新选择优先事项。'))
    }
    if (command.choice === 'back') return ok(this.offerConflict(candidate, conflicts, userMessage, now))

    const previous = plan.suggestion
    const keep = command.choice === 'apply' || command.choice === 'another' ? previous?.keep : command.choice
    if (!keep || (keep === 'existing' ? !keepExisting : !keepProposed || !other)) {
      return ok(this.offerConflict(candidate, conflicts, userMessage, now, '请选一个可用的优先安排。'))
    }
    const moving = keep === 'proposed' ? other! : interval
    const busy = events.filter(event => event.status === 'active' && event.eventId !== change?.eventId &&
      (keep !== 'proposed' || event.eventId !== other?.eventId)).map(event => ({ startAt: event.startAt, endAt: event.endAt }))
    if (keep === 'proposed') busy.push(interval)
    if (command.choice === 'apply' && previous && hasConflictBuffer(previous.slot, busy, now)) {
      const moveAside = keep === 'proposed' ? { eventId: other!.eventId, slot: previous.slot } : undefined
      const revised = moveAside ? candidate : { ...candidate, ...previous.slot }
      const result = change
        ? this.deps.schedule.updateEvent(change.eventId, { ...change.patch, ...intervalOf(revised) }, { now, moveAside })
        : this.writeCandidate(revised, false, now, moveAside)
      if (result.ok) {
        const event = result.data.event
        const message = moveAside
          ? `《${event.title}》安排在 ${formatScheduleTime(event)}。《${other!.title}》已改到 ${formatScheduleTime(previous.slot)}。`
          : `已将《${event.title}》安排在 ${formatScheduleTime(event)}。`
        this.setSession({ lastEventId: event.eventId }, now)
        const next = this.continueCandidateReview(userMessage, now, message, event.eventId)
        if (next) return ok(next)
        this.setSession({ state: 'idle' }, now)
        return ok(this.turn('idle', userMessage, this.appendAssistant(message, 'parsed', now, event.eventId), { createdEventId: event.eventId }))
      }
      return ok(this.offerConflict(candidate, conflicts, userMessage, now, errorText(result.error.code), undefined, previous))
    }

    const after = keep === 'proposed' ? interval.endAt : Math.max(interval.startAt, ...conflicts.map(item => item.endAt))
    const slot = findConflictSlot(moving.endAt - moving.startAt, busy, now, after,
      command.choice === 'another' ? previous?.slot.endAt : undefined)
    if (!slot) {
      const retry = command.choice === 'another' && previous && hasConflictBuffer(previous.slot, busy, now) ? previous : undefined
      const message = retry ? '接下来没有找到另一个合适的空档，仍可确认这条建议。'
        : '未来 7 个可排期日内没有找到能保留原时长和缓冲的空档。可以另选时间。'
      return ok(this.offerConflict(candidate, conflicts, userMessage, now, message, undefined, retry))
    }
    return ok(this.offerConflict(candidate, conflicts, userMessage, now,
      command.choice === 'apply' ? '刚才的空档已变化，我重新找了一个时间。' : '', undefined, { keep, slot }))
  }

  private nextConflictTurn(
    candidate: PendingIntent,
    remaining: readonly PendingIntent[],
    userMessage: ConversationMessage,
    now: number,
    message: string,
    createdEventId?: string
  ): ConversationTurn {
    const conflicts = this.deps.schedule.detectConflict(intervalOf(candidate))
    this.setSession({
      pendingConflictCandidates: [...remaining],
      pendingConflictPlan: undefined
    }, now)
    if (conflicts.length) return this.offerConflict(candidate, conflicts, userMessage, now, message, createdEventId)
    this.setSession({ state: 'confirming', pendingIntent: candidate, pendingConflictIds: undefined }, now)
    const assistant = this.appendAssistant(`${message}\n《${candidate.title}》的时段已空出。要按原时间安排吗？`, 'clarifying', now, createdEventId)
    return this.turn('confirming', userMessage, assistant, { parsePreview: previewOf(candidate), createdEventId })
  }

  private continueCandidateReview(
    userMessage: ConversationMessage,
    now: number,
    message: string,
    createdEventId?: string
  ): ConversationTurn | undefined {
    const session = this.deps.store.session
    const [next, ...remaining] = session.pendingConflictCandidates ?? []
    if (next) return this.nextConflictTurn(next, remaining, userMessage, now, message, createdEventId)
    const candidates = session.importContext?.keepRemainder ? session.pendingCandidates ?? [] : []
    if (candidates.length === 0) return undefined
    this.setSession({ state: 'candidate_select' }, now)
    const assistant = this.appendAssistant(`${message}\n还有 ${candidates.length} 项待确认。`, 'parsed', now, createdEventId)
    return this.turn('candidate_select', userMessage, assistant, { candidates: candidates.map(previewOf), createdEventId })
  }

  private completePendingEndTime(
    pending: PendingIntent,
    resolution: Exclude<EndTimeReplyResolution, { kind: 'unmatched' }>,
    userMessage: ConversationMessage,
    now: number
  ): ConversationTurn {
    const startAt = pending.startAt!
    const need = detectEndTimeNeed(pending.title, pending.originalText)
    const endLabel = need.endLabel || '结束时间'

    if (resolution.kind === 'cancel') {
      this.setSession({ state: 'idle', pendingIntent: undefined }, now)
      const assistant = this.appendAssistant('好的，已取消刚才的安排，没有写入日程。', 'parsed', now)
      return this.turn('idle', userMessage, assistant)
    }

    if (resolution.kind === 'before_start') {
      this.setSession({ state: 'clarifying', pendingIntent: pending }, now)
      const assistant = this.appendAssistant(
        `${endLabel}（${formatTime(resolution.endAt)}）不能早于开始时间（${formatTime(startAt)}），请重新告诉我${endLabel}或持续时长。`,
        'clarifying',
        now
      )
      return this.turn('clarifying', userMessage, assistant, {
        parsePreview: previewOf(pending),
        errorCode: 'E_TIME_INCONSISTENT'
      })
    }

    const completed: PendingIntent = {
      ...pending,
      endAt: resolution.endAt,
      missingFields: pending.missingFields.filter((field) => field !== 'endAt')
    }

    const duplicateHit = this.deps.schedule.findDuplicate(completed.title, startAt, now)
    const conflicts = this.deps.schedule.detectConflict({ startAt, endAt: resolution.endAt })
    const step = judgeNextStep({
      missingFields: completed.missingFields,
      startAt,
      endAt: resolution.endAt,
      now,
      ...(duplicateHit ? { duplicateEventId: duplicateHit.eventId } : {}),
      conflicts,
      confidence: completed.confidence,
      threshold: CONFIRM_THRESHOLD
    })

    if (step === 'ask_duplicate') {
      this.setSession({ state: 'duplicate', pendingIntent: undefined }, now)
      const assistant = this.appendAssistant(errorText('E_DUPLICATE_EVENT'), 'failed', now)
      return this.turn('duplicate', userMessage, assistant, {
        parsePreview: previewOf(completed),
        errorCode: 'E_DUPLICATE_EVENT'
      })
    }

    if (step === 'ask_conflict') {
      return this.offerConflict(completed, conflicts, userMessage, now)
    }

    if (step === 'confirm_recap' || reminderOnly(completed)) {
      this.setSession({ state: 'confirming', pendingIntent: completed }, now)
      const assistant = this.appendAssistant(
        `我理解的是：${describeIntent(completed)}，对吗？`,
        'clarifying',
        now
      )
      return this.turn('confirming', userMessage, assistant, {
        parsePreview: previewOf(completed)
      })
    }

    return this.writeCandidateTurn(completed, userMessage, false, now)
  }

  private writeCandidateTurn(
    candidate: PendingIntent,
    userMessage: ConversationMessage,
    allowConflict: boolean,
    now: number,
    companionReply?: string
  ): ConversationTurn {
    this.setSession({ state: 'writing' }, now)
    const result = this.writeCandidate(candidate, allowConflict, now)
    if (!result.ok) {
      if (result.error.code === 'E_CONFLICT_EXISTS') {
        const conflicts = this.deps.schedule.detectConflict(intervalOf(candidate))
        return this.offerConflict(candidate, conflicts, userMessage, now)
      }
      const next = this.continueCandidateReview(userMessage, now, errorText(result.error.code))
      if (next) return next
      this.setSession({ state: 'failed' }, now)
      const assistant = this.appendAssistant(errorText(result.error.code), 'failed', now)
      return this.turn('failed', userMessage, assistant, { errorCode: result.error.code })
    }
    const event = result.data.event
    const baseReply = event.isDeadlineOnly
      ? (() => {
          const cadenceLabel = formatDeadlineIntervalLabel(event.deadlineReminderIntervalHours)
          return `已安排截止事项：${event.title}，${formatScheduleTime(event)}，将${cadenceLabel}提醒你${
            event.location ? `，地点：${event.location}` : ''
          }`
        })()
      : `已安排：${event.title}，${formatScheduleTime(event)}${
          event.location ? `，地点：${event.location}` : ''
        }`
    const lead = event.startAt - REMINDER_LEAD_MS
    let replyBody = companionReply ? `${companionReply}\n\n${baseReply}` : baseReply
    if (!event.isDeadlineOnly && event.startAt > now && /提醒我|叫我/.test(userMessage.content)) {
      const timing = lead > now ? `计划在 ${formatDateLabel(lead)} ${formatTime(lead)} 提醒` : '现在已进入提醒时段'
      replyBody += `。日程默认提前 ${REMINDER_LEAD_MS / MINUTE_MS} 分钟提醒，${timing}。`
    }
    this.setSession({ lastEventId: event.eventId }, now)
    const next = this.continueCandidateReview(userMessage, now, replyBody, event.eventId)
    if (next) return next
    this.setSession({ state: 'idle' }, now)
    const assistant = this.appendAssistant(
      replyBody,
      'parsed',
      now,
      event.eventId
    )
    return this.turn('idle', userMessage, assistant, {
      createdEventId: event.eventId,
      parsePreview: previewOf(candidate)
    })
  }

  private writeCandidate(
    candidate: PendingIntent,
    allowConflict: boolean,
    now: number,
    moveAside?: ConflictMove
  ): Result<{ eventId: string; event: import('@shared/domain/types').ScheduleEvent }> {
    const sourceMediaId = candidate.sourceMediaId ?? this.activeSourceMediaId
    const res = this.deps.schedule.createEvent(
      {
        title: candidate.title,
        ...(candidate.startAt !== undefined ? { startAt: candidate.startAt } : {}),
        ...(candidate.endAt !== undefined ? { endAt: candidate.endAt } : {}),
        ...(candidate.location ? { location: candidate.location } : {}),
        ...(candidate.note ? { note: candidate.note } : {}),
        ...(candidate.isDeadlineOnly ? { isDeadlineOnly: true } : {}),
        ...(candidate.deadlineAt !== undefined ? { deadlineAt: candidate.deadlineAt } : {}),
        ...(candidate.deadlineReminderIntervalHours !== undefined
          ? { deadlineReminderIntervalHours: candidate.deadlineReminderIntervalHours }
          : {}),
        sourceModality: candidate.sourceModality,
        ...(candidate.evidence ? { evidence: candidate.evidence } : {}),
        ...(this.deps.store.session.importContext?.label
          ? { importSourceLabel: this.deps.store.session.importContext.label }
          : {}),
        ...(sourceMediaId ? { sourceMediaId } : {})
      },
      { allowConflict, now, moveAside }
    )
    if (res.ok && sourceMediaId && this.deps.screenshots) {
      this.deps.screenshots.enrich(sourceMediaId, {
        eventIds: [res.data.eventId],
        expiresAt: res.data.event.endAt,
        summary: res.data.event.title,
        now
      })
    }
    return res
  }

  private stateMismatch(userMessage: ConversationMessage, now: number): Result<ConversationTurn> {
    this.setSession({ state: 'failed' }, now)
    const assistant = this.appendAssistant(errorText('E_SESSION_STATE_MISMATCH'), 'failed', now)
    return ok(
      this.turn('failed', userMessage, assistant, { errorCode: 'E_SESSION_STATE_MISMATCH' })
    )
  }

  private appendUserMessage(
    content: string,
    modality: InputModality,
    now: number,
    quotes?: readonly MessageQuote[],
    media?: readonly MessageMediaAttachment[]
  ): ConversationMessage {
    const message: ConversationMessage = {
      messageId: `msg_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      role: 'user',
      content: content.slice(0, 1000),
      modality,
      createdAt: now,
      status: 'parsed',
      ...(quotes && quotes.length > 0 ? { quotes: quotes.map((quote) => ({ ...quote })) } : {}),
      ...(media && media.length > 0 ? { media: media.map((item) => ({ ...item })) } : {})
    }
    this.deps.conversation.appendMessage(message)
    return message
  }

  private appendAssistant(
    content: string,
    status: 'parsed' | 'clarifying' | 'failed',
    now: number,
    relatedEventId?: string,
    sourceLabel?: string,
    relatedGoalId?: string,
    media?: readonly MessageMediaAttachment[]
  ): ConversationMessage {
    const message: ConversationMessage = {
      messageId: `msg_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      role: 'assistant',
      ...(this.privateContext ? { privateContext: true } : {}),
      content: this.activeWebBundle ? content : content.slice(0, 1000),
      modality: media && media.length > 0 ? 'image' : 'text',
      createdAt: now,
      status,
      ...(relatedEventId ? { relatedEventId } : {}),
      ...(relatedGoalId ? { relatedGoalId } : {}),
      ...(sourceLabel ? { sourceLabel } : {}),
      ...(media && media.length > 0 ? { media: media.map((item) => ({ ...item })) } : {}),
      ...(this.activeQuotes && this.activeQuotes.length > 0
        ? { quotes: this.activeQuotes.map((quote) => ({ ...quote })) }
        : {})
    }
    this.deps.conversation.appendMessage(message)
    return message
  }

  private replaceMessageMediaId(messageId: string, oldId: string, newId: string): void {
    this.deps.store.write((draft) => {
      const msg = draft.messages.find((item) => item.messageId === messageId)
      if (!msg?.media) return
      msg.media = msg.media.map((item) =>
        item.mediaId === oldId ? { ...item, mediaId: newId } : item
      )
    })
  }

  private updateMessage(
    messageId: string,
    content: string,
    status: 'parsed' | 'clarifying' | 'failed',
    now: number,
    sourceLabel?: string
  ): void {
    this.deps.store.write((draft) => {
      const message = draft.messages.find((item) => item.messageId === messageId)
      if (message) {
        message.content = content.slice(0, 1000)
        message.status = status
        message.createdAt = message.createdAt
        if (sourceLabel !== undefined) message.sourceLabel = sourceLabel
      }
    })
    this.deps.store.write((draft) => {
      draft.session.updatedAt = now
    })
  }

  private setSession(patch: Partial<ConversationSession>, now: number): void {
    const { state } = patch
    const clearSelection = state === 'idle' || state === 'failed' || state === 'duplicate'
    const clearIntent = clearSelection || state === 'candidate_select'
    this.deps.conversation.saveSession({
      ...(clearSelection ? { pendingCandidates: undefined, importContext: undefined } : {}),
      ...(clearIntent ? {
        pendingIntent: undefined,
        pendingConflictIds: undefined,
        pendingConflictCandidates: undefined,
        pendingConflictPlan: undefined,
        pendingModification: undefined,
        pendingInput: undefined
      } : {}),
      ...patch
    }, now)
  }

  private turn(
    state: ConversationState,
    userMessage: ConversationMessage,
    assistantMessage: ConversationMessage,
    extras: {
      parsePreview?: import('@shared/domain/types').ParsePreview
      candidates?: import('@shared/domain/types').ParsePreview[]
      conflicts?: ConflictItem[]
      createdEventId?: string
      errorCode?: string
      failure?: FailurePresentationDto
      retry?: RetryAffordance
      retryState?: 'idle' | 'auto_retrying' | 'auto_retry_failed' | 'manual_retrying'
    } = {}
  ): ConversationTurn {
    const trace = this.activeTrace
    this.activeTrace = undefined
    const finalLabel = assistantMessage.sourceLabel ?? this.activeImportLabel ?? sourceLineOfTrace(trace ?? [])
    let assistant = assistantMessage
    if (finalLabel !== undefined && assistantMessage.sourceLabel !== finalLabel) {
      assistant = { ...assistantMessage, sourceLabel: finalLabel }
      this.updateMessage(assistant.messageId, assistant.content, assistant.status, assistant.createdAt, finalLabel)
    }
    return {
      userMessage: toDto(userMessage),
      assistantMessage: toDto(assistant),
      state,
      ...(extras.parsePreview ? { parsePreview: extras.parsePreview } : {}),
      ...(extras.candidates ? { candidates: extras.candidates } : {}),
      ...(extras.conflicts ? { conflicts: extras.conflicts } : {}),
      ...(extras.createdEventId ? { createdEventId: extras.createdEventId } : {}),
      ...(extras.errorCode ? { errorCode: extras.errorCode } : {}),
      ...(extras.errorCode ? { errorText: extras.failure?.text ?? errorText(extras.errorCode as never) } : {}),
      ...(extras.failure ? { failure: extras.failure } : {}),
      ...(extras.retry ? { retry: extras.retry } : {}),
      ...(extras.retryState ? { retryState: extras.retryState } : {}),
      ...(trace !== undefined && trace.length > 0 ? { sourceTrace: trace } : {})
    }
  }

  private retryAffordanceOf(envelope: SubmitEnvelope): RetryAffordance {
    if (envelope.parts.length === 0) return { available: false, kind: 'text', reason: 'no_input' }
    const media = envelope.parts.filter((part) => part.kind !== 'text')
    if (media.length === 0) return { available: true, kind: 'text' }
    const first = media[0]
    if (!first) return { available: false, kind: 'text', reason: 'no_input' }
    const mediaKind: 'image' | 'voice' = first.kind === 'voice' ? 'voice' : 'image'
    const expiresAt = this.deps.tempFiles?.retainedUntil(first.tempFilePath)
    if (expiresAt === undefined) {
      return { available: false, kind: 'media', mediaKind, reason: 'media_expired' }
    }
    return { available: true, kind: 'media', mediaKind, expiresAt }
  }

  private failurePresentationOf(
    info: ParseLastFailure | undefined,
    code: string,
    retry: RetryAffordance
  ): FailurePresentationDto | undefined {
    if (!info) return undefined
    const presentation = presentFailure({
      channel: info.channel,
      boundPresetId: info.boundPresetId,
      boundPresetName: info.boundPresetName,
      sourcePresetId: info.sourcePresetId,
      sourceName: info.sourceName,
      failureClass: info.failureClass,
      stage: info.stage,
      durationMs: info.durationMs,
      consecutiveFailures: info.consecutiveFailures,
      compositeMedia: info.compositeMediaFailed,
      mediaRetryable: info.channel === 'text' ? undefined : retry.available,
      unsupportedModality: code === 'E_OCR_UNSUPPORTED' || code === 'E_ASR_UNSUPPORTED'
    })
    return {
      messageKey: presentation.messageKey,
      text: presentation.text,
      sourceLabel: presentation.sourceLabel,
      actions: presentation.actions,
      retryableByClick: presentation.retryableByClick
    }
  }

  private lastTurnOf(): ConversationTurn | undefined {
    const messages = this.deps.conversation.listMessages(4)
    if (!messages.ok || messages.data.length < 2) return undefined
    const reversed = messages.data.slice().reverse()
    const assistant = reversed.find((message) => message.role === 'assistant')
    const user = reversed.find((message) => message.role === 'user')
    if (!assistant || !user) return undefined
    return {
      userMessage: toDto(user),
      assistantMessage: toDto(assistant),
      state: this.deps.store.session.state,
      ...this.pendingConflictView(),
      ...(assistant.relatedEventId ? { createdEventId: assistant.relatedEventId } : {})
    }
  }

  private pendingConflictView(): ConversationListResponse['pendingConflict'] {
    const { state, pendingIntent: candidate, pendingModification: change, pendingConflictPlan: plan } = this.deps.store.session
    if (state !== 'conflict' || !candidate || !plan) return undefined
    const conflicts = this.deps.schedule.detectConflict(intervalOf(candidate), change?.eventId)
    const context = conflictOptions(candidate, change, conflicts, this.deps.store.snapshot().events, this.deps.clock())
    const visiblePlan = context.snapshot === plan.snapshot ? plan : { ...plan, suggestion: undefined }
    return { conflicts, parsePreview: conflictPreview(candidate, change, visiblePlan, context) }
  }
}

function toDto(message: ConversationMessage): ConversationMessageDto {
  return {
    messageId: message.messageId,
    role: message.role,
    content: message.content,
    modality: message.modality,
    createdAt: message.createdAt,
    status: message.status,
    ...(message.relatedEventId ? { relatedEventId: message.relatedEventId } : {}),
    ...(message.relatedGoalId ? { relatedGoalId: message.relatedGoalId } : {}),
    ...(message.sourceLabel ? { sourceLabel: message.sourceLabel } : {}),
    ...(message.quotes && message.quotes.length > 0 ? { quotes: message.quotes } : {}),
    ...(message.media && message.media.length > 0 ? { media: message.media } : {})
  }
}

function collectMessageMedia(
  envelope: SubmitEnvelope,
  chatMedia?: ChatMediaStore,
  screenshots?: ScreenshotArchiveService,
  now?: number
): MessageMediaAttachment[] {
  if (!chatMedia && !screenshots) return []
  const saved: MessageMediaAttachment[] = []
  const imageSource = envelope.clientMessageId.startsWith('ufo_') ? 'ufo' : 'chat'
  for (const part of envelope.parts) {
    if (part.kind === 'image') {
      if (screenshots) {
        const archived = screenshots.saveFromFile(part.tempFilePath, {
          mimeType: part.mimeType,
          fileName: envelope.attachment?.name || 'screenshot.png',
          source: imageSource,
          now
        })
        if (archived) {
          saved.push(archived.attachment)
          continue
        }
      }
      const item = chatMedia?.saveFromFile(part.tempFilePath, 'image', part.mimeType, {
        fileName: envelope.attachment?.name
      })
      if (item) saved.push(item)
    } else if (part.kind === 'voice') {
      const item = chatMedia?.saveFromFile(part.tempFilePath, 'voice', 'audio/wav', {
        durationMs: part.durationMs
      })
      if (item) saved.push(item)
    }
  }
  return saved
}

function sourceLabelOf(trace: ChannelSourceTrace): string {
  if (trace.channel === 'text') {
    if (trace.actualPresetId === 'deepseek') return translate('ai.source.deepseekText')
    if (trace.actualPresetId === 'doubao') return translate('ai.source.doubaoText')
    return `文字理解：${trace.actualName}`
  }
  if (trace.channel === 'vision') {
    if (trace.actualPresetId === 'groq') return translate('ai.source.groqVision')
    if (trace.actualPresetId === 'doubao') return translate('ai.source.doubaoVision')
    return `图片识别：${trace.actualName}`
  }
  if (trace.actualPresetId === 'groq') return translate('ai.source.groqAsr')
  if (trace.actualPresetId === 'doubao') return translate('ai.source.doubaoAsr')
  return `语音转写：${trace.actualName}`
}

function sourceLineOfTrace(trace: readonly ChannelSourceTrace[]): string | undefined {
  const ordered = (['text', 'vision', 'asr'] as const)
    .map((channel) => trace.find((item) => item.channel === channel))
    .filter((item): item is ChannelSourceTrace => item !== undefined)
  const line = ordered.map(sourceLabelOf).join('；')
  return line.length > 0 ? line : undefined
}

function buildPlaceholder(envelope: SubmitEnvelope): string {
  if (envelope.attachment) {
    return [`【附件】${envelope.attachment.name}`, envelope.attachment.question].filter(Boolean).join('\n')
  }
  const parts: string[] = []
  for (const part of envelope.parts) {
    if (part.kind === 'text') parts.push(stripImportHeader(part.text).body)
    else if (part.kind === 'voice') parts.push(`【语音 ${Math.round(part.durationMs / 1000)} 秒】`)
    else parts.push('【图片】')
  }
  return parts.join(' ').slice(0, 1000)
}

function describeCommand(command: ResolutionCommand): string {
  switch (command.kind) {
    case 'supplement':
      return command.text
    case 'confirm_candidates':
      return `确认写入第 ${command.selectedIndexes.map((index) => index + 1).join('、')} 项`
    case 'reject_candidates':
      return '放弃本次识别的全部候选'
    case 'confirm_understanding':
      return '确认理解正确'
    case 'discard_understanding':
      return '放弃本次安排'
    case 'review_change':
      return command.choice === 'apply' ? '确认这次变更' : command.choice === 'discard' ? '保留原安排' : '另选时间'
    case 'plan_conflict':
      return {
        existing: '优先保留已有安排', proposed: '优先保留本次时段', apply: '确认这次排期',
        another: '换个空档', back: '重新选优先项'
      }[command.choice]
    case 'reparse':
      return '重新描述'
    case 'conflict_decision':
      return command.choice === 'create_anyway'
        ? '仍然创建'
        : command.choice === 'abandon'
          ? '放弃'
          : '改时间'
    default:
      return '继续'
  }
}

function describeIntent(intent: PendingIntent | ScheduleEvent): string {
  return `${intent.title}，${formatScheduleTime(intent)}${intent.location ? `，地点：${intent.location}` : ''}`
}

function previewOf(intent: PendingIntent): import('@shared/domain/types').ParsePreview {
  return {
    ...(reminderOnly(intent) ? { reminderOnly: true } : {}),
    ...(intent.evidence ? { evidence: intent.evidence } : {}),
    ...(intent.sourceMediaId ? { sourceMediaId: intent.sourceMediaId } : {}),
    title: intent.title,
    ...(intent.startAt !== undefined ? { startAt: intent.startAt } : {}),
    ...(intent.endAt !== undefined ? { endAt: intent.endAt } : {}),
    ...(intent.location ? { location: intent.location } : {}),
    ...(intent.note ? { note: intent.note } : {}),
    ...(intent.isDeadlineOnly ? { isDeadlineOnly: true } : {}),
    ...(intent.deadlineAt !== undefined ? { deadlineAt: intent.deadlineAt } : {}),
    missingFields: intent.missingFields
  }
}

function intervalOf(intent: PendingIntent): { startAt: number; endAt: number } {
  const startAt = intent.startAt ?? Date.now()
  const endAt = intent.endAt ?? startAt + 60 * 60 * 1000
  return { startAt: truncateToMinute(startAt), endAt: truncateToMinute(endAt) }
}

function conflictOptions(
  candidate: PendingIntent, change: PendingChange | undefined, conflicts: readonly ConflictItem[],
  events: readonly ScheduleEvent[], now: number
) {
  const byId = new Map(events.map(event => [event.eventId, event]))
  const current = change ? byId.get(change.eventId) : undefined
  const other = conflicts.length === 1 ? byId.get(conflicts[0]!.eventId) : undefined
  const { startAt, endAt } = intervalOf(candidate)
  const timed = conflicts.length > 0 && !candidate.isDeadlineOnly && endAt > startAt
  return {
    current, other,
    keepExisting: timed && (change ? !!current && canMoveForConflict(current, events, now) : true),
    keepProposed: timed && startAt > now && !!other && canMoveForConflict(other, events, now),
    snapshot: JSON.stringify(conflicts.map(item => {
      const event = byId.get(item.eventId)
      return [item.eventId, event && changeSnapshot(event)]
    }))
  }
}

function conflictPreview(
  candidate: PendingIntent, change: PendingChange | undefined, plan: ConflictPlan | undefined,
  { current, other, keepExisting, keepProposed }: ReturnType<typeof conflictOptions>
): ParsePreview {
  const proposed = { ...candidate, ...intervalOf(candidate) }
  const preview = previewOf(proposed)
  if (change && current) preview.change = { token: change.token, action: change.action, before: describeIntent(current) }
  if (plan) {
    const { token, suggestion } = plan
    const canShowSlot = suggestion?.keep === 'proposed' ? keepProposed : keepExisting
    const moving = suggestion?.keep === 'proposed' ? other : proposed
    preview.conflictPlan = {
      token, keepExisting, keepProposed,
      suggestion: suggestion && moving && canShowSlot ? {
        title: moving.title, before: { startAt: moving.startAt, endAt: moving.endAt }, slot: suggestion.slot
      } : undefined
    }
  }
  return preview
}

function readConflictReply(
  text: string, candidate: PendingIntent, plan: ConflictPlan, other?: ScheduleEvent
): ConflictPlanCommand['choice'] | undefined {
  if (plan.suggestion) {
    if (/^(?:好|好的|可以|合适|就这样|确认|确认改期|确认排期|就这个时间)$/.test(text)) return 'apply'
    if (/^(?:不合适|换个时间|换一个|换个空档|另找时间)$/.test(text)) return 'another'
    if (/^(?:重选|重新选择|重新选优先项)$/.test(text)) return 'back'
  }
  if (/^(?:已有|(?:优先)?保留已有安排|先处理已有安排)$/.test(text)) return 'existing'
  if (/^(?:本次|(?:优先)?保留本次时段|先处理本次安排)$/.test(text)) return 'proposed'
  const title = text.match(/^(?:先处理|先去|先做|优先|保留)\s*[「《“]?(.*?)[」》”]?$/)?.[1]
  if (candidate.title !== other?.title) {
    if (title === candidate.title) return 'proposed'
    if (other && title === other.title) return 'existing'
  }
  return undefined
}

function formatLocalWebReply(
  results: readonly WebSearchResult[],
  pages: readonly WebPageSnapshot[]
): string {
  const sections: string[] = []
  if (results.length === 0) {
    for (const page of pages) {
      sections.push(`已为你读取网页「${page.title}」：\n${page.text.slice(0, 600)}\n链接：${page.url}`)
    }
  }
  if (results.length > 0) {
    const lines = results.map((item, idx) => {
      const excerpt = item.snippet || pages.find(page => page.url === item.url)?.text.slice(0, 260)
      const snip = excerpt ? `\n   ${excerpt}` : ''
      return `${idx + 1}. ${item.title}${snip}\n   ${item.url}`
    })
    sections.push(`为你实时检索到以下参考结果（点击链接可直接打开网页）：\n${lines.join('\n\n')}`)
  }
  return sections.join('\n\n')
}
