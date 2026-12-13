import { z } from 'zod'
import { fail, ok, type Result } from '@shared/result'
import { FOCUS_GRAPH_PROMPT, focusGraphSchema, type FocusGraph } from '@shared/focus-graph'
import { parseResultSchema } from '@shared/schemas'
import type { AiChannelKind, PresetCatalog, PresetId } from '@shared/ai/preset-catalog'
import { findPreset, supportsChannel } from '@shared/ai/preset-catalog'
import type { AiAccessConfig, AiFailureClass, ChannelBinding } from '@shared/ai/access-config'
import type { ChannelSourceTrace, DeliveryReview, GoalPlanInput } from '@shared/ipc-contracts'
import {
  budgetFor,
  effectiveTimeoutPreferences,
  type ChannelBudget,
  type TimeoutPreferences
} from '@shared/ai/timeout-policy'
import type {
  GoalCheckRequest,
  GoalCheckResult,
  IImageToTextProvider,
  ISpeechToTextProvider,
  ITextUnderstandingProvider,
  ParseCallOptions,
  ParseRequest,
  ParseResult,
  ProviderConfig
} from '../providers/types'
import { buildParseInput, extractJson, LlmProvider, SYSTEM_PROMPT } from '../providers/llm-provider'
import { GOAL_ADVICE_PROMPT, GOAL_PLAN_PROMPT, goalAdviceInput, goalAdviceSchema, goalPlanSchema } from '../providers/goal-model'
import { deliveryMessages, deliverySchema } from '../providers/delivery-model'
import { AsrProvider } from '../providers/asr-provider'
import { OcrProvider } from '../providers/ocr-provider'
import { localMedia } from '../providers/local-media'
import { localParse, parseLocalAttachment } from '../providers/local-parser'
import { buildLocalImageDataUrl, localChatCompletion } from './local-ai-client'
import type { LocalAiManager } from './local-ai-manager'
import type { Logger } from '../observability/logger'
import type { ICredentialVault } from './credential-vault'
import { protectedCloudText } from './privacy-sandbox'
import { localMediaBinding } from '@shared/ai/access-config'

export type ProviderInstance =
  | ITextUnderstandingProvider
  | ISpeechToTextProvider
  | IImageToTextProvider

export type ResolvedChannel =
  | {
      readonly kind: 'ready'
      readonly presetId: PresetId
      readonly actualPresetId?: ChannelSourceTrace['actualPresetId']
      readonly presetName?: string
      readonly endpoint: string
      readonly model: string
      readonly provider: ProviderInstance
    }
  | { readonly kind: 'disabled'; readonly code: 'E_AI_CHANNEL_DISABLED'; readonly presetId?: PresetId }
  | {
      readonly kind: 'unsupported'
      readonly code: 'E_ASR_UNSUPPORTED' | 'E_OCR_UNSUPPORTED'
      readonly presetId?: PresetId
      readonly presetName?: string
    }
  | {
      readonly kind: 'not_configured'
      readonly code: 'E_AI_PROVIDER_NOT_CONFIGURED'
      readonly presetId?: PresetId
    }
  | {
      readonly kind: 'invalid_endpoint'
      readonly code: 'E_AI_ENDPOINT_INVALID'
      readonly presetId?: PresetId
    }

export interface ResolvedAccess {
  /** Local-only handler for media, scans and detected sensitive text. */
  readonly privateText?: ResolvedChannel
  readonly revision: number
  readonly status: AiAccessConfig['status']
  readonly timeouts?: TimeoutPreferences
  readonly text: ResolvedChannel
  readonly vision: ResolvedChannel
  readonly asr: ResolvedChannel
}

const LOCAL_TEXT_PROMPT = [
  SYSTEM_PROMPT,
  '当前运行在本机离线轻量模型上，请严格只输出一段合法 JSON，不要输出任何额外说明或 Markdown 围栏。',
  '普通问答和“主题+教学/教程”等简短提问返回 chitchat，直接回答。拿不准游戏简称时，请询问游戏名称或模式。只有明确要求安排事项时才创建日程。'
].join('\n')

const LOCAL_IMAGE_PROMPT = [
  SYSTEM_PROMPT,
  '本次任务包含一张用户发送的图片，请结合图片可见内容、文字与上下文只输出一段合法 JSON。',
  '补充字段 extractedText（可选，字符串）：如果图中有关键文字，请保留原文关键部分（最多 1200 字）。'
].join('\n')

const localImageUnderstandSchema = parseResultSchema.extend({
  extractedText: z.string().trim().max(4000).optional()
})

function fallbackLocalParse(request: ParseRequest): ParseResult {
  const result = request.attachment
    ? parseLocalAttachment(request)
    : localParse(request.description, request.referenceTime, request.conversationContext)
  return { ...result, usedLocalRules: true }
}

// llama.cpp constrains generation to these fields. json_object alone also accepts
// a lone replyText, which the scheduling validator must reject.
const localResponseSchema = {
  type: 'object',
  properties: {
    replyText: { type: 'string' },
    intentKind: { enum: parseResultSchema.shape.intentKind.options },
    candidates: { type: 'array', items: { type: 'object', additionalProperties: { type: 'string' } } },
    confidence: { type: 'number' },
    goals: { type: 'array', items: { type: 'object', additionalProperties: true } }
  },
  required: ['replyText', 'intentKind', 'candidates', 'confidence'],
  additionalProperties: false
}

export class LocalTextProvider implements ITextUnderstandingProvider {
  constructor(
    private readonly localAi?: LocalAiManager,
    private readonly logger?: Logger
  ) {}

  extractDeliveries(input: string | DeliveryReview) {
    return this.requestJson(...deliveryMessages(input), deliverySchema, 1600)
  }

  async generateReview(system: string, input: string): Promise<Result<string>> {
    if (!this.localAi?.isReadyFor('lite')) return fail('E_AI_PROVIDER_NOT_CONFIGURED', 'error.aiUnavailable')
    const completion = await this.localAi.withEngine('lite', port =>
      localChatCompletion(port, {
        temperature: 0.1,
        max_tokens: 700,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: input }
        ]
      })
    )
    return completion.ok ? ok(completion.content) : fail('E_AI_UNAVAILABLE', 'error.aiUnavailable', true)
  }

  planGoal(request: GoalPlanInput): Promise<Result<{ steps: string[] }>> {
    return this.requestJson(GOAL_PLAN_PROMPT, JSON.stringify(request), goalPlanSchema, 900)
  }

  async checkGoal(request: GoalCheckRequest): Promise<Result<GoalCheckResult>> {
    const advice = await this.requestJson(GOAL_ADVICE_PROMPT, goalAdviceInput(request), goalAdviceSchema, 500)
    return advice.ok ? ok({ ...advice.data, progress: request.goal.progress }) : advice
  }

  generateFocusGraph(input: string): Promise<Result<FocusGraph>> {
    return this.requestJson(FOCUS_GRAPH_PROMPT, input, focusGraphSchema, 1500)
  }

  private async requestJson<T>(system: string, input: string, schema: z.ZodType<T>, maxTokens: number): Promise<Result<T>> {
    if (!this.localAi?.isReadyFor('lite')) return fail('E_AI_PROVIDER_NOT_CONFIGURED', 'error.aiUnavailable')
    try {
      const completion = await this.localAi.withEngine('lite', (port) => localChatCompletion(port, {
        temperature: 0.1,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: input }
        ]
      }))
      if (!completion.ok) return fail('E_AI_UNAVAILABLE', 'error.aiUnavailable', true)
      const json = extractJson(completion.content)
      const parsed = schema.safeParse(json ? JSON.parse(json) : undefined)
      return parsed.success ? ok(parsed.data) : fail('E_AI_UNAVAILABLE', 'error.aiUnavailable', true)
    } catch {
      return fail('E_AI_UNAVAILABLE', 'error.aiUnavailable', true)
    }
  }

  async parse(request: ParseRequest, options?: ParseCallOptions): Promise<Result<ParseResult>> {
    if (!this.localAi || !this.localAi.isReadyFor('lite')) {
      return ok(fallbackLocalParse(request))
    }
    try {
      const tutorial = !request.attachment && !request.contextHints?.some(s => s.startsWith('【实时')) &&
        /^[^，。！？\n]{1,35}(?:教学|教程)[？?]?$/.test(request.description) &&
        !/(?:提醒|安排|预约|取消|删除|修改|每[天周]|[今明后]天|下周|上午|下午|晚上|周[一二三四五六日天]|[点时]|\d[:：]\d)/.test(request.description)
      if (tutorial) {
        const gameHint = /普坝/.test(request.description)
          ? '游戏术语参考：“普坝”常指《三角洲行动》的普通零号大坝，“跑刀”是低成本进图搜物资并撤离的玩法。不确定的刷新点和撤离条件以本局地图为准。'
          : ''
        const recent = request.conversationContext?.recent.slice(-2).map(m => ({
          role: m.role, content: m.content.slice(0, 300)
        })) ?? []
        const answer = await this.localAi.withEngine('lite', port => localChatCompletion(port, {
          temperature: 0,
          max_tokens: 450,
          messages: [
            { role: 'system', content: '你是中文教程助手。用中文直接回答。术语含义不明确时先问一个具体问题。' + gameHint },
            ...recent,
            { role: 'user', content: request.description }
          ]
        }))
        if (answer.ok && answer.content.trim()) {
          const replyText = answer.content.trim().slice(0, 2000)
          options?.onReplyDelta?.(replyText)
          return ok({ replyText, intentKind: 'chitchat', candidates: [], confidence: 0.9 })
        }
        return ok(fallbackLocalParse(request))
      }
      const webHints = request.contextHints?.filter(s => s.startsWith('【实时'))
      const userInput = webHints?.length
        ? buildParseInput({ ...request, conversationContext: undefined,
            contextHints: webHints.map(s => s.slice(0, Math.min(650, Math.floor(2400 / webHints.length)))) })
        : buildParseInput(request)
      const instructions = request.attachment
        ? LOCAL_TEXT_PROMPT +
          '\n优先回答用户明确提出的问题；没有提问时，若附件列出待办行程返回 schedule，否则返回 chitchat 并概括内容。'
        : LOCAL_TEXT_PROMPT
      const completion = await this.localAi.withEngine('lite', (port) =>
        localChatCompletion(
          port,
          {
            temperature: 0.1,
            max_tokens: 1024,
            response_format: { type: 'json_schema', json_schema: { name: 'local_reply', schema: localResponseSchema } },
            messages: [
              { role: 'system', content: instructions },
              { role: 'user', content: userInput }
            ]
          },
          {
            timeoutMs: 65_000,
            onDelta: options?.onReplyDelta
          }
        )
      )
      if (!completion.ok) {
        this.logger?.failure('parse.failed', 'E_AI_UNAVAILABLE', 0, 'serviceError', {
          channel: 'text',
          sourceName: completion.error ?? 'completion_failed'
        })
        return ok(fallbackLocalParse(request))
      }
      const jsonText = extractJson(completion.content)
      if (!jsonText) {
        return ok(fallbackLocalParse(request))
      }
      const parsed = parseResultSchema.safeParse(JSON.parse(jsonText) as unknown)
      if (!parsed.success) {
        return ok(fallbackLocalParse(request))
      }
      return ok(parsed.data)
    } catch (err) {
      this.logger?.failure('parse.failed', 'E_AI_UNAVAILABLE', 0, 'serviceError', {
        channel: 'text',
        sourceName: err instanceof Error ? err.message : 'exception'
      })
      return ok(fallbackLocalParse(request))
    }
  }
}

function createLocalVisionProvider(
  localAi: LocalAiManager | undefined,
  textProvider: LocalTextProvider,
  logger: Logger
): IImageToTextProvider {
  const base: IImageToTextProvider = {
    extract: (tempFilePath: string) => localMedia.extract(tempFilePath, logger)
  }
  if (!localAi || !localAi.isReadyFor('vl') || localAi.getSettings().visionMode === 'ocr_then_lite') {
    return base
  }
  return {
    ...base,
    async understandImage(tempFilePath, mimeType, request, options) {
      const mode = localAi.getSettings().visionMode
      let ocrFallbackText = ''

      if (mode === 'auto_vl') {
        const ocr = await localMedia.extract(tempFilePath, logger)
        if (ocr.ok) {
          ocrFallbackText = ocr.data.text
          if (!localAi.shouldUseVlForImage(ocrFallbackText, request.description)) {
            const combined =
              request.description && !request.description.includes('请识别这张图片')
                ? `${request.description}\n${ocrFallbackText}`
                : ocrFallbackText
            const res = await textProvider.parse({ ...request, description: combined }, options)
            if (res.ok) {
              return ok({ ...res.data, extractedText: ocrFallbackText, regions: ocr.data.regions })
            }
          }
        }
      }

      try {
        const dataUrl = buildLocalImageDataUrl(
          tempFilePath,
          mimeType,
          localAi.getSettings().maxImageEdgePx,
          localAi.getImageResizer()
        )
        const userInput = buildParseInput(request)
        const completion = await localAi.withEngine('vl', (port) =>
          localChatCompletion(
            port,
            {
              temperature: 0.1,
              max_tokens: 1200,
              messages: [
                { role: 'system', content: LOCAL_IMAGE_PROMPT },
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: userInput },
                    { type: 'image_url', image_url: { url: dataUrl } }
                  ]
                }
              ]
            },
            {
              timeoutMs: 90_000,
              onDelta: options?.onReplyDelta
            }
          )
        )
        if (completion.ok) {
          const jsonText = extractJson(completion.content)
          if (jsonText) {
            const parsed = localImageUnderstandSchema.safeParse(JSON.parse(jsonText) as unknown)
            if (parsed.success) {
              return ok(parsed.data)
            }
          }
        }
      } catch (err) {
        logger.failure('ocr.failed', 'E_AI_UNAVAILABLE', 0, 'serviceError', {
          channel: 'vision',
          sourceName: err instanceof Error ? err.message : 'vl_failed'
        })
      }

      if (!ocrFallbackText) {
        const ocr = await localMedia.extract(tempFilePath, logger)
        if (!ocr.ok) return ocr
        ocrFallbackText = ocr.data.text
      }
      const ocrText = ocrFallbackText
      const fallbackInput = ocrText
        ? request.description && !request.description.includes('请识别这张图片')
          ? `${request.description}\n${ocrText}`
          : ocrText
        : request.description
      const fallback = await textProvider.parse({ ...request, description: fallbackInput }, options)
      if (!fallback.ok) return fallback
      return ok({
        ...fallback.data,
        ...(ocrText ? { extractedText: ocrText } : {})
      })
    }
  }
}

export interface ResolverDeps {
  readonly catalog: PresetCatalog
  readonly vault: ICredentialVault
  readonly logger: Logger
  readonly localAi?: LocalAiManager
  readonly providerFactory?: (channel: AiChannelKind, config: ProviderConfig) => ProviderInstance
}

export function resolveAccess(
  config: AiAccessConfig,
  revision: number,
  deps: ResolverDeps
): ResolvedAccess {
  const localText = new LocalTextProvider(deps.localAi, deps.logger)
  const sandbox = config.privacySandbox !== false
  const text = resolveChannel('text', config.channels.text, config, deps, localText)
  const media = (channel: 'vision' | 'asr'): ResolvedChannel => {
    const binding = config.channels[channel]
    if (sandbox && binding.enabled && binding.mode === 'ai') {
      return resolveChannel(channel, { ...localMediaBinding(channel), presetId: binding.presetId }, config, deps, localText)
    }
    return resolveChannel(channel, binding, config, deps, localText)
  }
  return {
    revision,
    status: config.status,
    timeouts: effectiveTimeoutPreferences(config.timeouts),
    ...(sandbox ? {
      privateText: resolveChannel('text', { ...config.channels.text, mode: 'local' }, config, deps, localText)
    } : {}),
    text: sandbox && text.kind === 'ready' && text.actualPresetId !== 'local'
      ? { ...text, provider: protectedCloudText(text.provider as ITextUnderstandingProvider) }
      : text,
    vision: media('vision'),
    asr: media('asr')
  }
}

function resolveChannel(
  channel: AiChannelKind,
  binding: ChannelBinding,
  config: AiAccessConfig,
  deps: ResolverDeps,
  localText: LocalTextProvider
): ResolvedChannel {
  if (binding.mode === 'local') {
    const localLiteReady = Boolean(deps.localAi?.isReadyFor('lite'))
    const localVlReady =
      Boolean(deps.localAi?.isReadyFor('vl')) && deps.localAi?.getSettings().visionMode !== 'ocr_then_lite'
    const presetName =
      channel === 'text'
        ? localLiteReady
          ? '本地 AI · Qwen2.5-1.5B'
          : '本地解析'
        : channel === 'vision' && localVlReady
          ? '本地 AI · OCR / VL-3B'
          : binding.model
    const provider: ProviderInstance =
      channel === 'text'
        ? localText
        : channel === 'vision'
          ? createLocalVisionProvider(deps.localAi, localText, deps.logger)
          : { transcribe: (file: string) => localMedia.transcribe(file, deps.logger) }
    return {
      kind: 'ready',
      presetId: binding.presetId,
      actualPresetId: 'local',
      presetName,
      endpoint: 'local',
      model: channel === 'text' ? (localLiteReady ? 'qwen2.5-1.5b' : 'local') : binding.model,
      provider
    }
  }
  if (!binding.endpoint.startsWith('https://')) {
    return { kind: 'invalid_endpoint', code: 'E_AI_ENDPOINT_INVALID', presetId: binding.presetId }
  }
  const entry = findPreset(binding.presetId, deps.catalog)
  if (entry && binding.presetId !== 'custom' && !supportsChannel(entry, channel)) {
    return {
      kind: 'unsupported',
      code: channel === 'asr' ? 'E_ASR_UNSUPPORTED' : 'E_OCR_UNSUPPORTED',
      presetId: binding.presetId,
      presetName: entry.displayName
    }
  }
  if (!binding.enabled) {
    return { kind: 'disabled', code: 'E_AI_CHANNEL_DISABLED', presetId: binding.presetId }
  }
  const keyRecord = config.keys.find((key) => key.presetId === binding.presetId)
  const secret = keyRecord ? deps.vault.open(keyRecord) : undefined
  if (!secret) {
    return { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED', presetId: binding.presetId }
  }

  const providerConfig: ProviderConfig = {
    baseUrl: binding.endpoint,
    apiKey: secret,
    model: binding.model,
    visionModel: binding.model,
    asrModel: binding.model,
    presetId: binding.presetId
  }
  return {
    kind: 'ready',
    presetId: binding.presetId,
    actualPresetId: binding.presetId,
    ...(entry ? { presetName: entry.displayName } : {}),
    endpoint: binding.endpoint,
    model: binding.model,
    provider: deps.providerFactory
      ? deps.providerFactory(channel, providerConfig)
      : buildDefaultProvider(channel, providerConfig, deps.logger, budgetFor(channel, config.timeouts))
  }
}

function buildDefaultProvider(
  channel: AiChannelKind,
  config: ProviderConfig,
  logger: Logger,
  budget: ChannelBudget
): ProviderInstance {
  if (channel === 'text') return new LlmProvider(config, logger, budget)
  if (channel === 'vision') return new OcrProvider(config, logger, budget)
  return new AsrProvider(config, logger, budget)
}

export function failureClassOfChannel(resolved: ResolvedChannel): AiFailureClass | undefined {
  if (resolved.kind === 'ready') return undefined
  if (resolved.kind === 'disabled') return 'not_configured'
  if (resolved.kind === 'not_configured') return 'not_configured'
  if (resolved.kind === 'unsupported') return 'model_unavailable'
  return 'service_error'
}
