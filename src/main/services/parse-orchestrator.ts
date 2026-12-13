import { existsSync } from 'node:fs'
import { containsSensitiveText } from '@shared/privacy'
import type { InputModality, PendingIntent } from '@shared/domain/types'
import type { ChannelSourceTrace, SubmitEnvelope } from '@shared/ipc-contracts'
import { messageKeyOf } from '@shared/error-catalog'
import { normalizeGoalDraft, type GoalDraft } from '@shared/goals/schedule'
import { LIMITS } from '@shared/schemas'
import type { ConversationContext, ParsedGoal } from '@shared/parse/types'
import { DEFAULT_IMAGE_PROMPT, parseImageInput } from '@shared/parse/image'
import { isLocalCalendarQuestion } from '@shared/parse/local-parser'
import {
  fail,
  ok,
  type FailureCategory,
  type FailureMeta,
  type FailureStage,
  type Result
} from '@shared/result'
import { MEDIA_RETENTION_MS, budgetFor } from '@shared/ai/timeout-policy'
import { failureClassOfCategory } from '@shared/ai/failure'
import { sourceDisplayNameOf } from '@shared/ai/failure-text'
import type { AiFailureClass } from '@shared/ai/access-config'
import type { AiChannelKind, PresetId } from '@shared/ai/preset-catalog'
import {
  isDeadlineExpression,
  normalizeExpression,
  resolveDateOnlyFallback,
  resolveDeadlineAt,
  truncateToMinute
} from '@shared/time-kit'
import { detectEndTimeNeed, hasExplicitEndClue } from '@shared/conversation/end-time'
import { CLOCK_ONLY_SOURCE, EXTRACT_TIME_SOURCE } from '@shared/import/time-clues'
import { stripImportHeader, type ImportHeaderMeta } from '@shared/import/header'
import type { ImportFailureKind } from '@shared/import/limits'
import { translate } from '@shared/message-catalog'
import type {
  IImageToTextProvider,
  ISpeechToTextProvider,
  ITextUnderstandingProvider,
  OcrResult,
  ParseResult,
  Transcript
} from '../providers/types'
import type { ResolvedAccess, ResolvedChannel } from '../ai/provider-resolver'
import { isVolcArkEndpoint } from '../providers/ark-helpers'
import { withAutoRetry } from '../providers/request-runner'
import type { TempFileManager, TempKind } from '../temp-file-manager'
import type { Logger } from '../observability/logger'
import type { AiFailureDiagnosticsSink } from '../observability/ai-diagnostics'
import type { FailureTracker } from '../ai/failure-tracker'

export interface ParsedCandidateResolved {
  readonly intent: PendingIntent
}

export interface ParseOutcome {
  readonly images?: readonly OcrResult[]
  readonly imageIndices?: readonly (number | undefined)[]
  readonly extractedText?: string
  readonly usedLocalRules?: boolean
  readonly description: string
  readonly intentKind: 'schedule' | 'modify' | 'cancel' | 'goal' | 'chitchat' | 'unknown'
  readonly replyText: string
  readonly companionReply?: string
  readonly quoteText?: string
  readonly confidence: number
  readonly candidates: readonly PendingIntent[]
  readonly goals: readonly GoalDraft[]
  readonly sourceTrace?: readonly ChannelSourceTrace[]
  readonly importSource?: {
    readonly label: string
    readonly ext: string
    readonly bytes: number
    readonly chars: number
    readonly clipped: boolean
  }
}

export interface ParseContext {
  /** Only evaluated for an explicit question on the local text channel. */
  readonly readLocalSchedule?: () => ConversationContext['schedule']
  readonly fromScreen?: boolean
  readonly referenceTime: number
  readonly timeZone: string
  readonly contextHints?: readonly string[]
  readonly conversationContext?: ConversationContext
  readonly onProgress?: (stage: string) => void
  readonly onReplyDelta?: (text: string) => void
}

export interface ParseOrchestratorOptions {
  readonly diagnostics?: AiFailureDiagnosticsSink
  readonly failureTracker?: FailureTracker
  readonly monotonic?: () => number
}

export interface ParseLastFailure {
  readonly channel: AiChannelKind
  readonly boundPresetId: PresetId
  readonly boundPresetName: string
  readonly sourcePresetId: PresetId
  readonly sourceName: string
  readonly failureClass: AiFailureClass
  readonly stage: FailureStage
  readonly durationMs: number
  readonly autoRetried: boolean
  readonly retryCount: number
  readonly consecutiveFailures: number
  readonly compositeMediaFailed: boolean
  readonly totalWaitMs: number
  readonly mediaRetentionMs: number
}

interface FailureNote {
  readonly channel: AiChannelKind
  readonly presetId: PresetId
  readonly presetName?: string
  readonly category: FailureCategory
  readonly stage: FailureStage
  readonly autoRetried: boolean
  readonly retryCount: number
  readonly compositeMediaFailed: boolean
  readonly durationMs: number
  readonly totalWaitMs: number
}

export class ParseOrchestrator {
  private lastTrace: readonly ChannelSourceTrace[] = []
  private lastFailureInfo: ParseLastFailure | undefined = undefined
  private lastImportMeta: ImportHeaderMeta | undefined = undefined

  private readonly monotonic: () => number

  constructor(
    private readonly accessProvider: () => ResolvedAccess,
    private readonly tempFiles: TempFileManager,
    private readonly logger: Logger,
    private readonly options: ParseOrchestratorOptions = {}
  ) {
    this.monotonic = options.monotonic ?? (() => performance.now())
  }

  lastSourceTrace(): readonly ChannelSourceTrace[] {
    return this.lastTrace
  }

  lastFailure(): ParseLastFailure | undefined {
    return this.lastFailureInfo
  }

  lastImportSource(): { readonly label: string } | undefined {
    return this.lastImportMeta
      ? { label: translate('import.sourceLabel', { name: this.lastImportMeta.fileName }) }
      : undefined
  }

  usesNativeWebSearch(): boolean {
    const access = this.accessProvider()
    return access.text.kind === 'ready' && isVolcArkEndpoint(access.text.endpoint, access.text.presetId)
  }

  hasManagedMedia(envelope: SubmitEnvelope): boolean {
    return envelope.parts.every((part) => part.kind === 'text' || this.tempFiles.isManagedPath(part.tempFilePath))
  }

  async parse(envelope: SubmitEnvelope, context: ParseContext): Promise<Result<ParseOutcome>> {
    this.lastFailureInfo = undefined
    this.lastImportMeta = undefined
    this.lastTrace = []

    if (!this.hasManagedMedia(envelope)) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }

    const access = this.accessProvider()
    const startedAt = this.monotonic()
    const mediaParts = envelope.parts.filter((part) => part.kind !== 'text')
    const mediaPaths = mediaParts.map((part) => part.tempFilePath)
    this.tempFiles.purgeRetainedExcept(mediaPaths)

    for (const part of mediaParts) {
      if (existsSync(part.tempFilePath)) continue
      const channel: AiChannelKind = part.kind === 'voice' ? 'asr' : 'vision'
      const resolved = access[channel]
      const failed = fail('E_PENDING_EXPIRED', 'ai.fail.mediaExpired', false, {
        failureCategory: 'serviceError',
        failureMeta: { stage: 'local_check', receivedFirstByte: false, elapsedMs: 0 }
      })
      this.noteFailure({
        channel,
        presetId: resolved.presetId ?? 'custom',
        ...(resolved.kind === 'unsupported' ? { presetName: resolved.presetName } : {}),
        category: 'serviceError',
        stage: 'local_check',
        autoRetried: false,
        retryCount: 0,
        compositeMediaFailed: hasTextPart(envelope),
        durationMs: 0,
        totalWaitMs: budgetFor(channel, access.timeouts).totalWaitMs
      })
      return failed
    }

    const privateInput = context.fromScreen || mediaParts.length > 0 ||
      envelope.parts.some(part => part.kind === 'text' && containsSensitiveText(part.text)) ||
      containsSensitiveText(envelope.attachment?.question ?? '')
    const effective = privateInput && access.privateText ? { ...access, text: access.privateText } : access
    const outcome = await this.execute(envelope, context, effective, startedAt)
    if (outcome.ok) {
      for (const path of mediaPaths) this.tempFiles.release(path)
    } else if (mediaPaths.length > 0) {
      const kind: TempKind = mediaParts[0]?.kind === 'voice' ? 'voice' : 'image'
      this.tempFiles.retain(mediaPaths, { ttlMs: MEDIA_RETENTION_MS, kind })
    }
    return outcome
  }

  private async execute(
    envelope: SubmitEnvelope,
    context: ParseContext,
    access: ResolvedAccess,
    parseStartedAt: number
  ): Promise<Result<ParseOutcome>> {
    const started = Date.now()
    const modalities: InputModality[] = []
    const descriptionParts: string[] = []
    const images: OcrResult[] = []
    const trace: ChannelSourceTrace[] = []
    let ocrText: string | undefined
    let importMeta: ImportHeaderMeta | undefined

    const importSource = (): ParseOutcome['importSource'] | undefined =>
      importMeta
        ? {
            label: translate('import.sourceLabel', { name: importMeta.fileName }),
            ext: importMeta.ext,
            bytes: importMeta.bytes,
            chars: importMeta.chars,
            clipped: importMeta.clipped
          }
        : undefined

    try {
      const imageParts = envelope.parts.filter(
        (part): part is Extract<SubmitEnvelope['parts'][number], { kind: 'image' }> => part.kind === 'image'
      )
      const voiceParts = envelope.parts.filter(
        (part): part is Extract<SubmitEnvelope['parts'][number], { kind: 'voice' }> => part.kind === 'voice'
      )
      const textParts = envelope.parts.filter(
        (part): part is Extract<SubmitEnvelope['parts'][number], { kind: 'text' }> => part.kind === 'text'
      )
      const hasImportHeader =
        !envelope.attachment && textParts.some((part) => Boolean(stripImportHeader(part.text).header))

      // Single-hop multimodal path for single image (with optional question)
      if (
        imageParts.length === 1 &&
        voiceParts.length === 0 &&
        !hasImportHeader &&
        access.vision.kind === 'ready'
      ) {
        const imgPart = imageParts[0]!
        if (imgPart.byteSize > 10 * 1024 * 1024) {
          return fail('E_INPUT_TOO_LARGE', messageKeyOf('E_INPUT_TOO_LARGE'))
        }
        const visionProvider = (access.vision as Extract<ResolvedChannel, { kind: 'ready' }>)
          .provider as IImageToTextProvider
        if (typeof visionProvider.understandImage === 'function') {
          const questionText = [
            ...textParts.map((part) => part.text.trim()),
            envelope.attachment?.question?.trim() ?? ''
          ]
            .filter((s) => s.length > 0)
            .join('\n')
          const promptDesc = questionText || DEFAULT_IMAGE_PROMPT
          context.onProgress?.('正在识别图片并生成回复…')
          const budget = budgetFor('vision', access.timeouts)
          const singleHop = await withAutoRetry<ParseResult & { readonly extractedText?: string; readonly regions?: OcrResult['regions'] }>(
            () =>
              visionProvider.understandImage!(
                imgPart.tempFilePath,
                imgPart.mimeType,
                {
                  description: promptDesc,
                  ...(envelope.attachment ? { attachment: envelope.attachment } : {}),
                  referenceTime: context.referenceTime,
                  timeZone: context.timeZone,
                  ...(context.contextHints ? { contextHints: context.contextHints } : {}),
                  ...(context.conversationContext ? { conversationContext: context.conversationContext } : {})
                },
                { onReplyDelta: context.onReplyDelta }
              ),
            {
              channel: 'vision',
              budget,
              snapshotRevision: access.revision,
              currentRevision: () => this.accessProvider().revision,
              idempotent: true,
              startedAt: parseStartedAt,
              onBeforeRetry: (attempt) => this.logRetried('vision', access.vision, attempt, budget.tier)
            }
          )
          const singleRes = singleHop.result
          const elapsedSingle = Math.max(0, this.monotonic() - parseStartedAt)
          if (singleRes.ok) {
            const singleTrace: ChannelSourceTrace[] = [traceOf('vision', access.vision, 'success')]
            this.lastTrace = singleTrace
            const extracted = singleRes.data.extractedText?.trim()
            const descOut =
              questionText.length > 0 ? questionText : extracted && extracted.length > 0 ? extracted : promptDesc
            const singleModality: InputModality = textParts.length > 0 ? 'composite' : 'image'
            this.logger.success('parse.completed', elapsedSingle, {
              channel: 'vision',
              presetId: access.vision.presetId,
              sourcePresetId: actualPresetIdOf(access.vision),
              resolution: 'success'
            })
            return ok({
              ...this.buildSuccessOutcome(
                singleRes.data,
                descOut,
                singleModality,
                extracted,
                context,
                !!envelope.attachment,
                importSource(),
                singleTrace
              ),
              ...(extracted ? { images: [{ text: extracted, regions: singleRes.data.regions }] } : {})
            })
          }
          if (singleRes.error.failureCategory !== 'unparsable' || access.vision.actualPresetId === 'local') {
            trace.push(traceOf('vision', access.vision, 'failed'))
            this.lastTrace = trace
            this.noteFailure({
              channel: 'vision',
              presetId: access.vision.presetId ?? 'custom',
              category: singleRes.error.failureCategory ?? 'serviceError',
              stage: singleRes.error.failureMeta?.stage ?? 'connect_first_byte',
              autoRetried: singleHop.autoRetried,
              retryCount: singleHop.retryCount,
              compositeMediaFailed: hasTextPart(envelope),
              durationMs: elapsedSingle,
              totalWaitMs: budget.totalWaitMs
            })
            this.logFailure(
              'vision',
              access.vision,
              elapsedSingle,
              singleRes.error.failureMeta?.stage ?? 'connect_first_byte',
              singleHop.autoRetried,
              singleHop.retryCount,
              singleRes.error.failureCategory
            )
            return fail(singleRes.error.code, singleRes.error.messageKey, singleRes.error.retryable, {
              failureCategory: singleRes.error.failureCategory ?? 'serviceError',
              ...(singleRes.error.failureMeta ? { failureMeta: singleRes.error.failureMeta } : {})
            })
          }
        }
      }

      // Single-hop audio path for Doubao Ark multimodal ASR
      if (
        voiceParts.length === 1 &&
        imageParts.length === 0 &&
        textParts.length === 0 &&
        !envelope.attachment &&
        access.asr.kind === 'ready' &&
        isVolcArkEndpoint(access.asr.endpoint, access.asr.presetId)
      ) {
        const vPart = voiceParts[0]!
        if (vPart.durationMs > 60_000) {
          return fail('E_INPUT_TOO_LARGE', messageKeyOf('E_INPUT_TOO_LARGE'))
        }
        const asrProvider = (access.asr as Extract<ResolvedChannel, { kind: 'ready' }>)
          .provider as ISpeechToTextProvider
        if (typeof asrProvider.understandAudio === 'function') {
          context.onProgress?.('正在聆听语音并生成回复…')
          const budget = budgetFor('asr', access.timeouts)
          const singleHop = await withAutoRetry<ParseResult & { readonly transcript: string }>(
            () =>
              asrProvider.understandAudio!(
                vPart.tempFilePath,
                vPart.durationMs,
                {
                  description: '请根据语音转写内容理解并回复',
                  referenceTime: context.referenceTime,
                  timeZone: context.timeZone,
                  ...(context.contextHints ? { contextHints: context.contextHints } : {}),
                  ...(context.conversationContext ? { conversationContext: context.conversationContext } : {})
                },
                { onReplyDelta: context.onReplyDelta }
              ),
            {
              channel: 'asr',
              budget,
              snapshotRevision: access.revision,
              currentRevision: () => this.accessProvider().revision,
              idempotent: true,
              startedAt: parseStartedAt,
              onBeforeRetry: (attempt) => this.logRetried('asr', access.asr, attempt, budget.tier)
            }
          )
          const singleRes = singleHop.result
          const elapsedSingle = Math.max(0, this.monotonic() - parseStartedAt)
          if (singleRes.ok) {
            const singleTrace: ChannelSourceTrace[] = [traceOf('asr', access.asr, 'success')]
            this.lastTrace = singleTrace
            this.logger.success('parse.completed', elapsedSingle, {
              channel: 'asr',
              presetId: access.asr.presetId,
              sourcePresetId: actualPresetIdOf(access.asr),
              resolution: 'success'
            })
            return ok(
              this.buildSuccessOutcome(
                singleRes.data,
                singleRes.data.transcript,
                'voice',
                undefined,
                context,
                false,
                importSource(),
                singleTrace
              )
            )
          }
          if (singleRes.error.failureCategory !== 'unparsable') {
            trace.push(traceOf('asr', access.asr, 'failed'))
            this.lastTrace = trace
            this.noteFailure({
              channel: 'asr',
              presetId: access.asr.presetId ?? 'custom',
              category: singleRes.error.failureCategory ?? 'serviceError',
              stage: singleRes.error.failureMeta?.stage ?? 'connect_first_byte',
              autoRetried: singleHop.autoRetried,
              retryCount: singleHop.retryCount,
              compositeMediaFailed: false,
              durationMs: elapsedSingle,
              totalWaitMs: budget.totalWaitMs
            })
            this.logFailure(
              'asr',
              access.asr,
              elapsedSingle,
              singleRes.error.failureMeta?.stage ?? 'connect_first_byte',
              singleHop.autoRetried,
              singleHop.retryCount,
              singleRes.error.failureCategory
            )
            return fail(singleRes.error.code, singleRes.error.messageKey, singleRes.error.retryable, {
              failureCategory: singleRes.error.failureCategory ?? 'serviceError',
              ...(singleRes.error.failureMeta ? { failureMeta: singleRes.error.failureMeta } : {})
            })
          }
        }
      }

      for (const part of envelope.parts) {
        if (part.kind === 'text') {
          modalities.push('text')
          const stripped = envelope.attachment ? { body: part.text, header: undefined } : stripImportHeader(part.text)
          if (stripped.header) {
            importMeta = stripped.header
            this.lastImportMeta = stripped.header
          }
          descriptionParts.push(stripped.body.trim())
          continue
        }

        if (part.kind === 'voice') {
          modalities.push('voice')
          if (part.durationMs > 60_000) {
            return fail('E_INPUT_TOO_LARGE', messageKeyOf('E_INPUT_TOO_LARGE'))
          }
          if (access.asr.kind !== 'ready') {
            trace.push(traceOf('asr', access.asr, gapResultOf(access.asr)))
            this.lastTrace = trace
            this.noteFailure({
              channel: 'asr',
              presetId: access.asr.presetId ?? 'custom',
              ...(access.asr.kind === 'unsupported' ? { presetName: access.asr.presetName } : {}),
              category: access.asr.kind === 'unsupported' ? 'modelUnavailable' : 'serviceError',
              stage: 'local_check',
              autoRetried: false,
              retryCount: 0,
              compositeMediaFailed: hasTextPart(envelope),
              durationMs: 0,
              totalWaitMs: budgetFor('asr', access.timeouts).totalWaitMs
            })
            this.logFailure('asr', access.asr, 0, 'local_check', false, 0)
            return unresolvedFailure(access.asr)
          }
          const budget = budgetFor('asr', access.timeouts)
          const asrProvider = (access.asr as Extract<ResolvedChannel, { kind: 'ready' }>)
            .provider as ISpeechToTextProvider
          const run = await withAutoRetry<Transcript>(
            () => asrProvider.transcribe(part.tempFilePath, part.durationMs),
            {
              channel: 'asr',
              budget,
              snapshotRevision: access.revision,
              currentRevision: () => this.accessProvider().revision,
              idempotent: true,
              startedAt: parseStartedAt,
              onBeforeRetry: (attempt) => this.logRetried('asr', access.asr, attempt, budget.tier)
            }
          )
          const transcript = run.result
          const elapsed = Math.max(0, this.monotonic() - parseStartedAt)
          if (!transcript.ok) {
            trace.push(traceOf('asr', access.asr, 'failed'))
            this.lastTrace = trace
            this.noteFailure({
              channel: 'asr',
              presetId: access.asr.presetId ?? 'custom',
              category: transcript.error.failureCategory ?? 'serviceError',
              stage: transcript.error.failureMeta?.stage ?? 'connect_first_byte',
              autoRetried: run.autoRetried,
              retryCount: run.retryCount,
              compositeMediaFailed: hasTextPart(envelope),
              durationMs: elapsed,
              totalWaitMs: budget.totalWaitMs
            })
            this.logFailure(
              'asr',
              access.asr,
              elapsed,
              transcript.error.failureMeta?.stage ?? 'connect_first_byte',
              run.autoRetried,
              run.retryCount,
              transcript.error.failureCategory
            )
            return fail(transcript.error.code, transcript.error.messageKey, transcript.error.retryable, {
              failureCategory: transcript.error.failureCategory ?? 'serviceError',
              ...(transcript.error.failureMeta ? { failureMeta: transcript.error.failureMeta } : {})
            })
          }
          trace.push(traceOf('asr', access.asr, 'success'))
          this.logger.success('asr.completed', elapsed, {
            channel: 'asr',
            presetId: access.asr.presetId,
            sourcePresetId: actualPresetIdOf(access.asr),
            resolution: 'success'
          })
          descriptionParts.push(transcript.data.text.trim())
          continue
        }

        modalities.push('image')
        if (part.byteSize > 10 * 1024 * 1024) {
          return fail('E_INPUT_TOO_LARGE', messageKeyOf('E_INPUT_TOO_LARGE'))
        }
        if (access.vision.kind !== 'ready') {
          trace.push(traceOf('vision', access.vision, gapResultOf(access.vision)))
          this.lastTrace = trace
          this.noteFailure({
            channel: 'vision',
            presetId: access.vision.presetId ?? 'custom',
            ...(access.vision.kind === 'unsupported' ? { presetName: access.vision.presetName } : {}),
            category: access.vision.kind === 'unsupported' ? 'modelUnavailable' : 'serviceError',
            stage: 'local_check',
            autoRetried: false,
            retryCount: 0,
            compositeMediaFailed: hasTextPart(envelope),
            durationMs: 0,
            totalWaitMs: budgetFor('vision', access.timeouts).totalWaitMs
          })
          this.logFailure('vision', access.vision, 0, 'local_check', false, 0)
          return unresolvedFailure(access.vision)
        }
        const budget = budgetFor('vision', access.timeouts)
        const visionProvider = (access.vision as Extract<ResolvedChannel, { kind: 'ready' }>)
          .provider as IImageToTextProvider
        const run = await withAutoRetry<OcrResult>(
          () => visionProvider.extract(part.tempFilePath, part.mimeType),
          {
            channel: 'vision',
            budget,
            snapshotRevision: access.revision,
            currentRevision: () => this.accessProvider().revision,
            idempotent: true,
            startedAt: parseStartedAt,
            onBeforeRetry: (attempt) => this.logRetried('vision', access.vision, attempt, budget.tier)
          }
        )
        const ocr = run.result
        const elapsed = Math.max(0, this.monotonic() - parseStartedAt)
        if (!ocr.ok) {
          trace.push(traceOf('vision', access.vision, 'failed'))
          this.lastTrace = trace
          this.noteFailure({
            channel: 'vision',
            presetId: access.vision.presetId ?? 'custom',
            category: ocr.error.failureCategory ?? 'serviceError',
            stage: ocr.error.failureMeta?.stage ?? 'connect_first_byte',
            autoRetried: run.autoRetried,
            retryCount: run.retryCount,
            compositeMediaFailed: hasTextPart(envelope),
            durationMs: elapsed,
            totalWaitMs: budget.totalWaitMs
          })
          this.logFailure(
            'vision',
            access.vision,
            elapsed,
            ocr.error.failureMeta?.stage ?? 'connect_first_byte',
            run.autoRetried,
            run.retryCount,
            ocr.error.failureCategory
          )
          return fail(ocr.error.code, ocr.error.messageKey, ocr.error.retryable, {
            failureCategory: ocr.error.failureCategory ?? 'serviceError',
            ...(ocr.error.details ? { details: ocr.error.details } : {}),
            ...(ocr.error.failureMeta ? { failureMeta: ocr.error.failureMeta } : {})
          })
        }
        trace.push(traceOf('vision', access.vision, 'success'))
        this.logger.success('ocr.completed', elapsed, {
          channel: 'vision',
          presetId: access.vision.presetId,
          sourcePresetId: actualPresetIdOf(access.vision),
          resolution: 'success'
        })
        images.push(ocr.data)
        descriptionParts.push(ocr.data.text)
      }

      if (images.length) ocrText = images.map(image => image.text).join('\n\n')
      const description = descriptionParts.filter((part) => part.length > 0).join('\n').trim()
      if (description.length === 0) {
        this.lastTrace = trace
        return ok({
          description,
          intentKind: 'unknown',
          replyText: envelope.parts.some(part => part.kind === 'image')
            ? '图片中没有识别到可读文字。可以上传更清晰的截图，或在对话里描述图片后提问。'
            : '没有识别到内容，请换一种方式再试一次。',
          confidence: 0.1,
          candidates: [],
          goals: [],
          ...(importSource() ? { importSource: importSource() } : {}),
          ...(trace.length > 0 ? { sourceTrace: trace } : {})
        })
      }

      const modality = resolveModality(modalities, envelope.modality)
      if (access.text.kind !== 'ready') {
        trace.push(traceOf('text', access.text, gapResultOf(access.text)))
        this.lastTrace = trace
        this.logImportOutcome(importMeta, 0, 'failed', 0, access.text.code, 'parse')
        this.noteFailure({
          channel: 'text',
          presetId: access.text.presetId ?? 'custom',
          category: access.text.kind === 'unsupported' ? 'modelUnavailable' : 'serviceError',
          stage: 'local_check',
          autoRetried: false,
          retryCount: 0,
          compositeMediaFailed: false,
          durationMs: 0,
          totalWaitMs: budgetFor('text', access.timeouts).totalWaitMs
        })
        return unresolvedFailure(access.text)
      }
      const textBudget = budgetFor('text', access.timeouts)
      const textProvider = (access.text as Extract<ResolvedChannel, { kind: 'ready' }>)
        .provider as ITextUnderstandingProvider
      const localText = access.text.actualPresetId === 'local' || access.text.endpoint === 'local'
      const localImages = localText && images.length && !voiceParts.length && !hasImportHeader
      const imageInput = localImages ? {
        texts: images.map(image => image.text),
        question: [...textParts.map(part => part.text), envelope.attachment?.question].filter(Boolean).join('\n').trim()
      } : undefined
      // The six-event preview is suitable for general conversation, but not for
      // answering "am I free?" or "what's on next week?".
      const calendar = localText && !images.length && !hasImportHeader && !envelope.attachment &&
        isLocalCalendarQuestion(description) ? context.readLocalSchedule?.() : undefined
      const conversationContext = calendar
        ? { recent: [], goals: [], memories: [], ...context.conversationContext, schedule: calendar }
        : context.conversationContext
      if (voicePartsCount(envelope) > 0) {
        context.onProgress?.('已听清语音，正在生成回复…')
      } else if (ocrText !== undefined) {
        context.onProgress?.('图片文字已识别，正在生成回复…')
      }
      const run = await withAutoRetry<ParseResult>(
        () =>
          textProvider.parse(
            {
              description,
              attachment: envelope.attachment,
              ...(imageInput ? { imageInput } : {}),
              referenceTime: context.referenceTime,
              timeZone: context.timeZone,
              ...(context.contextHints ? { contextHints: context.contextHints } : {}),
              ...(conversationContext ? { conversationContext } : {})
            },
            { onReplyDelta: context.onReplyDelta }
          ),
        {
          channel: 'text',
          budget: textBudget,
          snapshotRevision: access.revision,
          currentRevision: () => this.accessProvider().revision,
          idempotent: true,
          startedAt: parseStartedAt,
          onBeforeRetry: (attempt) => this.logRetried('text', access.text, attempt, textBudget.tier)
        }
      )
      const parsed = run.result
      const elapsed = Math.max(0, this.monotonic() - parseStartedAt)

      if (!parsed.ok) {
        trace.push(traceOf('text', access.text, 'failed'))
        this.lastTrace = trace
        this.logImportOutcome(importMeta, elapsed, 'failed', 0, parsed.error.code, 'parse')
        this.noteFailure({
          channel: 'text',
          presetId: access.text.presetId ?? 'custom',
          category: parsed.error.failureCategory ?? 'serviceError',
          stage: parsed.error.failureMeta?.stage ?? 'connect_first_byte',
          autoRetried: run.autoRetried,
          retryCount: run.retryCount,
          compositeMediaFailed: false,
          durationMs: elapsed,
          totalWaitMs: textBudget.totalWaitMs
        })
        this.logFailure(
          'text',
          access.text,
          elapsed,
          parsed.error.failureMeta?.stage ?? 'connect_first_byte',
          run.autoRetried,
          run.retryCount,
          parsed.error.failureCategory
        )
        return fail(parsed.error.code, parsed.error.messageKey, parsed.error.retryable, {
          failureCategory: parsed.error.failureCategory ?? 'serviceError',
          ...(parsed.error.failureMeta ? { failureMeta: parsed.error.failureMeta } : {})
        })
      }

      const textTrace = traceOf('text', access.text, 'success')
      trace.push(parsed.data.usedLocalRules ? { ...textTrace, actualName: '本地解析' } : textTrace)
      this.lastTrace = trace
      const outcome = this.buildSuccessOutcome(
        parsed.data,
        description,
        modality,
        ocrText,
        context,
        !!envelope.attachment,
        importSource(),
        trace
      )
      this.logger.success('parse.completed', elapsed, {
        channel: 'text',
        presetId: access.text.presetId,
        sourcePresetId: actualPresetIdOf(access.text),
        resolution: 'success'
      })
      this.logImportOutcome(importMeta, elapsed, 'success', outcome.candidates.length)
      return ok({ ...outcome, usedLocalRules: parsed.data.usedLocalRules, ...(images.length ? { images } : {}) })
    } catch (error) {
      const elapsed = Math.max(0, this.monotonic() - parseStartedAt)
      this.logger.failure('parse.failed', 'E_AI_UNAVAILABLE', elapsed, 'serviceError')
      return fail('E_AI_UNAVAILABLE', messageKeyOf('E_AI_UNAVAILABLE'), true, {
        failureCategory: 'serviceError' as FailureCategory,
        failureMeta: { stage: 'result_parse', receivedFirstByte: false, elapsedMs: elapsed },
        details: { reason: error instanceof Error ? error.name : 'unknown' }
      })
    } finally {
      void started
    }
  }

  private logImportOutcome(
    meta: ImportHeaderMeta | undefined,
    elapsedMs: number,
    outcome: 'success' | 'failed',
    candidateCount: number,
    errorCode?: string,
    failureKind?: ImportFailureKind
  ): void {
    if (!meta) return
    const importSummary = {
      ext: meta.ext,
      bytes: meta.bytes,
      readableChars: meta.chars,
      clipped: meta.clipped,
      candidateCount,
      parseDurationMs: elapsedMs,
      outcome,
      ...(failureKind ? { failureKind } : {})
    }
    if (outcome === 'success') {
      this.logger.success('import.completed', elapsedMs, { importSummary })
      return
    }
    this.logger.failure('import.failed', errorCode ?? 'E_AI_UNAVAILABLE', elapsedMs, undefined, {
      importSummary
    })
  }

  private noteFailure(note: FailureNote): void {
    const sourceName = sourceDisplayNameOf(note.presetId, note.presetName)
    const boundPresetName = note.presetName ?? sourceName
    const consecutiveFailures = this.options.failureTracker?.record(note.channel) ?? 0
    const failureClass = failureClassOfCategory(note.category)
    this.lastFailureInfo = {
      channel: note.channel,
      boundPresetId: note.presetId,
      boundPresetName,
      sourcePresetId: note.presetId,
      sourceName,
      failureClass,
      stage: note.stage,
      durationMs: note.durationMs,
      autoRetried: note.autoRetried,
      retryCount: note.retryCount,
      consecutiveFailures,
      compositeMediaFailed: note.compositeMediaFailed,
      totalWaitMs: note.totalWaitMs,
      mediaRetentionMs: MEDIA_RETENTION_MS
    }
    this.options.diagnostics?.record({
      at: Date.now(),
      channel: note.channel,
      boundPresetName,
      sourceName,
      stage: note.stage,
      failureClass,
      durationMs: note.durationMs,
      autoRetried: note.autoRetried,
      retryCount: note.retryCount
    })
  }

  private logFailure(
    channel: AiChannelKind,
    resolved: ResolvedChannel,
    elapsedMs: number,
    stage: FailureStage,
    autoRetried: boolean,
    retryCount: number,
    category?: FailureCategory
  ): void {
    const eventType = channel === 'vision' ? 'ocr.failed' : channel === 'asr' ? 'asr.failed' : 'parse.failed'
    this.logger.failure(eventType, resolved.kind === 'ready' ? 'E_AI_UNAVAILABLE' : resolved.code, elapsedMs, category, {
      channel,
      ...(resolved.presetId ? { presetId: resolved.presetId, sourcePresetId: actualPresetIdOf(resolved) } : {}),
      resolution: 'failed',
      failureStage: stage,
      autoRetried,
      retryCount
    })
  }

  private logRetried(
    channel: AiChannelKind,
    resolved: ResolvedChannel,
    attempt: number,
    tier: string
  ): void {
    this.logger.log({
      eventType: 'ai.request.retried',
      resultStatus: 'success',
      durationMs: 0,
      channel,
      retryCount: attempt,
      autoRetried: true,
      tier
    })
    void resolved
  }

  private buildSuccessOutcome(
    result: ParseResult,
    description: string,
    modality: InputModality,
    ocrText: string | undefined,
    context: ParseContext,
    attachment: boolean,
    importMeta: ParseOutcome['importSource'] | undefined,
    trace: readonly ChannelSourceTrace[]
  ): ParseOutcome {
    const goals = buildGoals(result.goals, description, context)
    if (result.intentKind === 'chitchat' || result.intentKind === 'unknown' || result.intentKind === 'goal') {
      return {
        description,
        ...(ocrText ? { extractedText: ocrText } : {}),
        intentKind: result.intentKind,
        replyText: result.replyText,
        ...(result.companionReply ? { companionReply: result.companionReply } : {}),
        ...(result.quoteText ? { quoteText: result.quoteText } : {}),
        confidence: result.confidence,
        candidates: [],
        goals,
        ...(importMeta ? { importSource: importMeta } : {}),
        ...(trace.length > 0 ? { sourceTrace: trace } : {})
      }
    }
    // Providers that return only one item for a whole screenshot still need
    // the same row grouping as the local path. Never expand a user's question.
    let extracted = result.candidates
    if (ocrText && modality === 'image' && description === ocrText && result.intentKind === 'schedule' &&
        extracted.length === 1 && !extracted[0].sourceText) {
      const rows = parseImageInput({ texts: [ocrText], question: '' }, context.referenceTime)
      if (rows.candidates.length > 1) extracted = rows.candidates
    }
    const candidates = buildCandidates(
      extracted,
      description,
      modality,
      ocrText,
      context,
      attachment,
      result.intentKind
    )
    return {
      description,
      ...(ocrText ? { extractedText: ocrText } : {}),
      intentKind: result.intentKind,
      replyText: result.replyText,
      ...(result.companionReply ? { companionReply: result.companionReply } : {}),
      ...(result.quoteText ? { quoteText: result.quoteText } : {}),
      confidence: result.confidence,
      candidates,
      ...(ocrText ? { imageIndices: extracted.map(item => item.sourceImageIndex) } : {}),
      goals,
      ...(importMeta ? { importSource: importMeta } : {}),
      ...(trace.length > 0 ? { sourceTrace: trace } : {})
    }
  }
}

function voicePartsCount(envelope: SubmitEnvelope): number {
  return envelope.parts.filter((part) => part.kind === 'voice').length
}


function actualPresetIdOf(channel: ResolvedChannel): ChannelSourceTrace['actualPresetId'] {
  return channel.kind === 'ready' ? channel.actualPresetId ?? channel.presetId : channel.presetId ?? 'custom'
}

function traceOf(
  channel: AiChannelKind,
  resolved: ResolvedChannel,
  result: ChannelSourceTrace['result']
): ChannelSourceTrace {
  const presetId = resolved.presetId ?? 'custom'
  const presetName =
    resolved.kind === 'ready' || resolved.kind === 'unsupported' ? resolved.presetName : undefined
  return {
    channel,
    boundPresetId: presetId,
    actualPresetId: actualPresetIdOf(resolved),
    actualName: presetName ?? presetId,
    result
  }
}

function gapResultOf(resolved: ResolvedChannel): ChannelSourceTrace['result'] {
  if (resolved.kind === 'unsupported') return 'capability_gap'
  if (resolved.kind === 'not_configured') return 'not_configured'
  return 'failed'
}

function unresolvedFailure(resolved: ResolvedChannel): Result<never> {
  if (resolved.kind === 'ready') {
    return fail('E_AI_UNAVAILABLE', messageKeyOf('E_AI_UNAVAILABLE'), true)
  }
  const meta: FailureMeta = { stage: 'local_check', receivedFirstByte: false, elapsedMs: 0 }
  return fail(resolved.code, messageKeyOf(resolved.code), false, { failureMeta: meta })
}

function hasTextPart(envelope: SubmitEnvelope): boolean {
  return envelope.parts.some((part) => part.kind === 'text')
}

function resolveModality(modalities: InputModality[], declared: InputModality): InputModality {
  const unique = Array.from(new Set(modalities))
  if (unique.length >= 2) return 'composite'
  const single = unique[0]
  if (single === 'text' || single === 'voice' || single === 'image') return single
  return declared
}

function buildCandidates(
  rawCandidates: readonly {
    sourceText?: string
    title?: string
    startExpression?: string
    endExpression?: string
    location?: string
    note?: string
  }[],
  description: string,
  modality: InputModality,
  ocrText: string | undefined,
  context: ParseContext,
  attachment: boolean,
  intentKind: ParseOutcome['intentKind'] = 'schedule'
): PendingIntent[] {
  const source = rawCandidates.length > 0 ? rawCandidates : [{}]
  const items: PendingIntent[] = []
  for (const candidate of source) {
    const single = source.length === 1
    const localText = candidate.sourceText ?? (single ? description : '')
    const hasEndClue = attachment || hasExplicitEndClue(localText)
    const descNormalized = (!attachment || candidate.sourceText) && localText ? normalizeExpression(localText, context.referenceTime) : undefined
    const startExpression = candidate.startExpression ??
      (!attachment && single && !candidate.sourceText ? extractTimeFromDescription(description) : undefined)
    const trustedEndExpression =
      candidate.endExpression && (hasEndClue || !single) ? candidate.endExpression : undefined
    const normalized = startExpression
      ? normalizeExpression(
          trustedEndExpression && !startExpression.includes(trustedEndExpression)
            ? `${startExpression}到${trustedEndExpression}`
            : startExpression,
          context.referenceTime
        )
      : normalizeExpression(attachment ? '' : localText, context.referenceTime)

    let startAt = normalized.startAt
    let endAt = normalized.endAt
    let explicitEnd = normalized.explicitEnd
    let durationFound = normalized.durationFound

    if (startAt !== undefined && !explicitEnd && !durationFound && descNormalized) {
      if (descNormalized.explicitEnd && descNormalized.endAt !== undefined && descNormalized.endAt > startAt) {
        endAt = descNormalized.endAt
        explicitEnd = true
      } else if (descNormalized.durationFound && descNormalized.startAt !== undefined && descNormalized.endAt !== undefined) {
        const parsedDuration = descNormalized.endAt - descNormalized.startAt
        if (parsedDuration > 0) {
          endAt = startAt + parsedDuration
          durationFound = true
        }
      }
    }

    if (startAt === undefined && isDeadlineExpression(localText)) {
      if (startExpression && normalized.dateFound) {
        const retried = normalizeExpression(`${startExpression}前`, context.referenceTime)
        startAt = retried.startAt
        endAt = retried.endAt
      }
      if (startAt === undefined && descNormalized?.startAt !== undefined) {
        startAt = descNormalized.startAt
        endAt = descNormalized.endAt
      }
      if (startAt === undefined) {
        const fallback = resolveDateOnlyFallback(startExpression ?? localText, context.referenceTime, true)
        if (fallback) {
          startAt = fallback.startAt
          endAt = fallback.endAt
        }
      }
    }

    const title =
      (candidate.title ?? '').trim().length > 0
        ? (candidate.title as string).trim()
        : summarize(description)
    if (startAt === undefined && isDeadlineExpression(title)) {
      const fallback = resolveDateOnlyFallback(startExpression ?? title, context.referenceTime, true)
      if (fallback) {
        startAt = fallback.startAt
        endAt = fallback.endAt
      }
    }
    const isDeadlineOnly =
      !explicitEnd &&
      !durationFound &&
      (normalized.isDeadline === true ||
        (startExpression !== undefined && isDeadlineExpression(startExpression)) ||
        isDeadlineExpression(localText) ||
        isDeadlineExpression(title))
    const deadlineAt = isDeadlineOnly
      ? (normalized.deadlineAt ??
        (startExpression ? resolveDeadlineAt(startExpression, context.referenceTime) : undefined) ??
        resolveDeadlineAt(localText, context.referenceTime) ??
        resolveDeadlineAt(title, context.referenceTime) ??
        endAt ??
        startAt)
      : undefined
    const missingFields: string[] = []
    if (startAt === undefined) {
      missingFields.push('startAt')
      missingFields.push('duration')
    } else if (
      intentKind === 'schedule' &&
      !attachment &&
      source.length === 1 &&
      !explicitEnd &&
      !durationFound &&
      !isDeadlineOnly &&
      detectEndTimeNeed(title, description).needed
    ) {
      missingFields.push('endAt')
      endAt = undefined
    }
    const resolvedNote =
      candidate.note?.trim() ||
      (source.length === 1 && !attachment && !(ocrText && candidate.sourceText)
        ? deriveFallbackDetail(description, ocrText, title) : undefined)
    if (intentKind === 'modify' && !explicitEnd && !durationFound) endAt = undefined
    items.push({
      title: title.slice(0, 50),
      ...(startAt !== undefined ? { startAt: truncateToMinute(startAt) } : {}),
      ...(endAt !== undefined ? { endAt: truncateToMinute(endAt) } : {}),
      ...(candidate.location ? { location: candidate.location.slice(0, 100) } : {}),
      ...(resolvedNote ? { note: resolvedNote.slice(0, LIMITS.noteChars) } : {}),
      ...(isDeadlineOnly && startAt !== undefined ? { isDeadlineOnly: true } : {}),
      ...(isDeadlineOnly && deadlineAt !== undefined ? { deadlineAt: truncateToMinute(deadlineAt) } : {}),
      sourceModality: modality,
      originalText: attachment ? [candidate.title, startExpression].filter(Boolean).join('，') : localText || [candidate.title, startExpression].filter(Boolean).join('，'),
      missingFields,
      confidence: startAt !== undefined ? 0.9 : 0.5
    })
  }

  return items
}

function extractTimeFromDescription(description: string): string | undefined {
  const match = new RegExp(EXTRACT_TIME_SOURCE).exec(description)
  if (match) return match[0]
  const clockOnly = new RegExp(CLOCK_ONLY_SOURCE).exec(description)
  return clockOnly?.[0]
}

function summarize(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > 20 ? compact.slice(0, 20) : compact
}

const DETAIL_CUE_REGEX = /(?:议题|议程|要求|详情|详细内容|备注|内容|会议号|密码|链接|步骤|材料|注意事项|https?:\/\/)/i

function deriveFallbackDetail(description: string, ocrText: string | undefined, title: string): string | undefined {
  const trimmedDesc = description.trim()
  const descLines = trimmedDesc
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (descLines.length >= 2) {
    const rest = descLines.slice(1).join('\n')
    return (rest.length >= 4 ? rest : trimmedDesc).slice(0, LIMITS.noteChars)
  }
  const compactDesc = trimmedDesc.replace(/\s+/g, ' ')
  const cleanTitle = title.trim()
  if (
    DETAIL_CUE_REGEX.test(compactDesc) ||
    (compactDesc.length >= cleanTitle.length + 24 && compactDesc.length >= 36)
  ) {
    return trimmedDesc.slice(0, LIMITS.noteChars)
  }
  const trimmedOcr = ocrText?.trim()
  if (trimmedOcr && trimmedOcr.length > cleanTitle.length + 12) {
    return trimmedOcr.slice(0, LIMITS.noteChars)
  }
  return undefined
}
function buildGoals(
  rawGoals: readonly ParsedGoal[] | undefined,
  description: string,
  context: ParseContext
): GoalDraft[] {
  if (!rawGoals || rawGoals.length === 0) return []
  return rawGoals.slice(0, 2).map((raw) => {
    const atExpression = raw.atExpression?.trim()
    const cadence = raw.cadence ?? (atExpression ? 'once' : 'daily')
    const onceAt = atExpression
      ? normalizeExpression(atExpression, context.referenceTime).startAt
      : undefined
    return normalizeGoalDraft(
      {
        ...(raw.title ? { title: raw.title } : {}),
        ...(raw.instruction ? { instruction: raw.instruction } : {}),
        cadence,
        ...(raw.hour !== undefined ? { hour: raw.hour } : {}),
        ...(raw.minute !== undefined ? { minute: raw.minute } : {}),
        ...(raw.weekday !== undefined ? { weekday: raw.weekday } : {}),
        ...(raw.intervalMinutes !== undefined ? { intervalMinutes: raw.intervalMinutes } : {}),
        ...(onceAt !== undefined ? { onceAt } : {})
      },
      context.referenceTime,
      summarize(description)
    )
  })
}
