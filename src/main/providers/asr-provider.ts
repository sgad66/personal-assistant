import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { z } from 'zod'
import { fail, ok, type Result } from '@shared/result'
import { messageKeyOf } from '@shared/error-catalog'
import { parseResultSchema } from '@shared/schemas'
import { extractStreamingReplyText } from '@shared/ai/stream-json'
import type { PresetId } from '@shared/ai/preset-catalog'
import { budgetFor, type ChannelBudget } from '@shared/ai/timeout-policy'
import { classifyUnsupportedModality, httpsJson, httpsStreamChat, joinUrl, type HttpResult } from './http-client'
import { extractArkOutputText, shouldRetryArkResponsesFallback } from './ark-helpers'
import { buildParseInput, extractJson, SYSTEM_PROMPT } from './llm-provider'
import type {
  ISpeechToTextProvider,
  ParseCallOptions,
  ParseRequest,
  ParseResult,
  ProviderConfig,
  Transcript
} from './types'
import { failFromCategory, notConfiguredFailure } from './error-mapping'
import type { Logger } from '../observability/logger'

const ASR_PROMPT =
  '请将这段音频准确转写为纯文字，保留自然的标点符号，只输出转写结果，不要添加任何解释或前缀。若音频中没有清晰人声，输出空字符串。'

const audioUnderstandSchema = parseResultSchema.extend({
  transcript: z.string().trim().min(1).max(4000)
})

export type AsrProtocol = 'openai_whisper' | 'doubao_ark_audio' | 'volc_openspeech_flash'

interface TranscriptionResponse {
  text?: string
  choices?: Array<{ message?: { content?: unknown } }>
  result?: { text?: string }
}

export function detectAsrProtocol(baseUrl: string, presetId?: PresetId): AsrProtocol {
  try {
    const parsed = new URL(baseUrl)
    const host = parsed.hostname.toLowerCase()
    const path = parsed.pathname.toLowerCase()
    if (presetId === 'openspeech' || host === 'openspeech.bytedance.com' || path.includes('/auc/bigmodel/recognize')) {
      return 'volc_openspeech_flash'
    }
    if (presetId === 'doubao' || host.endsWith('.volces.com')) {
      return 'doubao_ark_audio'
    }
  } catch {
    if (presetId === 'doubao') return 'doubao_ark_audio'
  }
  return 'openai_whisper'
}

export function audioFormatInfo(filePath: string): {
  readonly format: string
  readonly mimeType: string
  readonly fileName: string
} {
  const base = basename(filePath)
  const ext = extname(filePath).toLowerCase()
  switch (ext) {
    case '.wav':
      return { format: 'wav', mimeType: 'audio/wav', fileName: base || 'audio.wav' }
    case '.mp3':
      return { format: 'mp3', mimeType: 'audio/mpeg', fileName: base || 'audio.mp3' }
    case '.m4a':
    case '.mp4':
      return { format: 'm4a', mimeType: 'audio/mp4', fileName: base || 'audio.m4a' }
    case '.ogg':
    case '.opus':
      return { format: 'ogg', mimeType: 'audio/ogg', fileName: base || 'audio.ogg' }
    case '.flac':
      return { format: 'flac', mimeType: 'audio/flac', fileName: base || 'audio.flac' }
    default:
      return { format: 'webm', mimeType: 'audio/webm', fileName: base || 'audio.webm' }
  }
}

export function parseVolcSpeechAuthHeaders(apiKey: string): Record<string, string> {
  const trimmed = apiKey.trim()
  const sepIndex = trimmed.search(/[:|]/)
  if (sepIndex > 0 && sepIndex < trimmed.length - 1) {
    const appKey = trimmed.slice(0, sepIndex).trim()
    const accessKey = trimmed.slice(sepIndex + 1).trim()
    if (appKey.length > 0 && accessKey.length > 0) {
      return {
        'X-Api-App-Key': appKey,
        'X-Api-Access-Key': accessKey
      }
    }
  }
  return { 'X-Api-Key': trimmed }
}

export class AsrProvider implements ISpeechToTextProvider {
  private preferResponses = false

  constructor(
    private readonly config: ProviderConfig,
    private readonly logger: Logger,
    private readonly budget: ChannelBudget = budgetFor('asr'),
    private readonly clock: () => number = () => Date.now()
  ) {}

  async transcribe(tempFilePath: string, _durationMs: number): Promise<Result<Transcript>> {
    if (!this.config.apiKey) {
      return notConfiguredFailure()
    }
    const started = this.clock()
    let bytes: Uint8Array
    try {
      bytes = readFileSync(tempFilePath)
    } catch {
      return failFromCategory('serviceError', {
        stage: 'local_check',
        receivedFirstByte: false,
        elapsedMs: this.clock() - started
      })
    }

    return this.transcribeBytes(bytes, tempFilePath)
  }

  async transcribeBytes(bytes: Uint8Array, fileName: string): Promise<Result<Transcript>> {
    const started = this.clock()
    const protocol = detectAsrProtocol(this.config.baseUrl, this.config.presetId)
    const audio = audioFormatInfo(fileName)
    const response = await this.dispatchRequest(protocol, bytes, audio)

    if (!response.ok) {
      const category = response.failureCategory ?? 'serviceError'
      const elapsed = response.failureMeta?.elapsedMs ?? this.clock() - started
      if (classifyUnsupportedModality(response.status, response.text ?? '', 'asr')) {
        this.logger.failure('asr.failed', 'E_ASR_UNSUPPORTED', elapsed, 'modelUnavailable', {
          channel: 'asr',
          resolution: 'capability_gap'
        })
        return fail('E_ASR_UNSUPPORTED', messageKeyOf('E_ASR_UNSUPPORTED'), false, {
          failureCategory: 'modelUnavailable',
          failureMeta: {
            stage: 'result_parse',
            receivedFirstByte: response.failureMeta?.receivedFirstByte ?? true,
            elapsedMs: elapsed,
            status: response.status
          }
        })
      }
      this.logger.failure('asr.failed', 'E_ASR_FAIL', elapsed, category, {
        channel: 'asr',
        resolution: 'failed'
      })
      return failFromCategory(category, response.failureMeta)
    }

    const text = extractTranscriptionText(protocol, response.body as TranscriptionResponse)
    if (text.length === 0) {
      const elapsed = response.failureMeta?.elapsedMs ?? this.clock() - started
      this.logger.failure('asr.failed', 'E_ASR_FAIL', elapsed, 'unparsable', {
        channel: 'asr',
        resolution: 'failed'
      })
      return fail('E_ASR_FAIL', messageKeyOf('E_ASR_FAIL'), true, { failureCategory: 'unparsable' })
    }
    this.logger.success('asr.completed', response.failureMeta?.elapsedMs ?? this.clock() - started, {
      channel: 'asr',
      resolution: 'success'
    })
    return ok({ text })
  }

  async understandAudio(
    tempFilePath: string,
    _durationMs: number,
    request: ParseRequest,
    options?: ParseCallOptions
  ): Promise<Result<ParseResult & { readonly transcript: string }>> {
    if (!this.config.apiKey) {
      return notConfiguredFailure()
    }
    const protocol = detectAsrProtocol(this.config.baseUrl, this.config.presetId)
    if (protocol !== 'doubao_ark_audio') {
      return failFromCategory('unparsable')
    }
    const started = this.clock()
    let bytes: Uint8Array
    try {
      bytes = readFileSync(tempFilePath)
    } catch {
      return failFromCategory('serviceError', {
        stage: 'local_check',
        receivedFirstByte: false,
        elapsedMs: this.clock() - started
      })
    }

    const audio = audioFormatInfo(tempFilePath)
    const audioSystem = [
      SYSTEM_PROMPT,
      '本次任务包含一段用户语音，请先准确听写用户的原话放进 transcript 字段（必填，保留标点），同时直接在 replyText（务必放 JSON 第一个字段以便流式展示）给出自然中文回复，并按规则提取 candidates / goals。',
      '返回 JSON 示例增加字段："transcript":"用户语音转写全文"'
    ].join('\n')
    const userContext = buildParseInput(request)
    const base64 = Buffer.from(bytes).toString('base64')
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.apiKey}`
    }
    const budget = { firstByteMs: this.budget.firstByteMs, overallMs: this.budget.overallMs }
    const wantsStream = Boolean(options?.onReplyDelta)

    let response: HttpResult | undefined
    if (!this.preferResponses) {
      const init: RequestInit = {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.config.asrModel,
          temperature: 0.1,
          max_tokens: 1600,
          thinking: { type: 'disabled' },
          ...(wantsStream ? { stream: true } : {}),
          messages: [
            { role: 'system', content: audioSystem },
            {
              role: 'user',
              content: [
                {
                  type: 'input_audio',
                  input_audio: {
                    data: base64,
                    format: audio.format
                  }
                },
                { type: 'text', text: userContext }
              ]
            }
          ]
        })
      }
      if (wantsStream && options?.onReplyDelta) {
        let lastEmitted = ''
        const onDelta = options.onReplyDelta
        response = await httpsStreamChat(
          joinUrl(this.config.baseUrl, '/chat/completions'),
          init,
          budget,
          (accumulated) => {
            const partial = extractStreamingReplyText(accumulated)
            if (partial && partial !== lastEmitted) {
              lastEmitted = partial
              onDelta(partial)
            }
          }
        )
      } else {
        response = await httpsJson(joinUrl(this.config.baseUrl, '/chat/completions'), init, budget)
      }
    }

    if (!response || (!response.ok && shouldRetryArkResponsesFallback(response.status))) {
      response = await httpsJson(
        joinUrl(this.config.baseUrl, '/responses'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.asrModel,
            thinking: { type: 'disabled' },
            instructions: audioSystem,
            input: [
              {
                role: 'user',
                content: [
                  {
                    type: 'input_audio',
                    audio_url: `data:${audio.mimeType};base64,${base64}`
                  },
                  { type: 'input_text', text: userContext }
                ]
              }
            ]
          })
        },
        budget
      )
      if (response.ok) this.preferResponses = true
    }

    if (!response || !response.ok) {
      const errRes = response ?? { ok: false as const, status: 0, failureCategory: 'serviceError' as const }
      const category = errRes.failureCategory ?? 'serviceError'
      const elapsed = errRes.failureMeta?.elapsedMs ?? this.clock() - started
      if (classifyUnsupportedModality(errRes.status, errRes.text ?? '', 'asr')) {
        this.logger.failure('asr.failed', 'E_ASR_UNSUPPORTED', elapsed, 'modelUnavailable', {
          channel: 'asr',
          resolution: 'capability_gap'
        })
        return fail('E_ASR_UNSUPPORTED', messageKeyOf('E_ASR_UNSUPPORTED'), false, {
          failureCategory: 'modelUnavailable',
          failureMeta: {
            stage: 'result_parse',
            receivedFirstByte: errRes.failureMeta?.receivedFirstByte ?? true,
            elapsedMs: elapsed,
            status: errRes.status
          }
        })
      }
      this.logger.failure('asr.failed', 'E_ASR_FAIL', elapsed, category, {
        channel: 'asr',
        resolution: 'failed'
      })
      return failFromCategory(category, errRes.failureMeta)
    }

    const content = extractArkOutputText(response.body)
    const jsonText = extractJson(content)
    if (!jsonText) return failFromCategory('unparsable', response.failureMeta)
    let raw: unknown
    try {
      raw = JSON.parse(jsonText)
    } catch {
      return failFromCategory('unparsable', response.failureMeta)
    }
    const parsed = audioUnderstandSchema.safeParse(raw)
    if (!parsed.success) {
      return failFromCategory('unparsable', response.failureMeta)
    }
    this.logger.success('asr.completed', response.failureMeta?.elapsedMs ?? this.clock() - started, {
      channel: 'asr',
      resolution: 'success'
    })
    return ok(parsed.data)
  }

  private async dispatchRequest(
    protocol: AsrProtocol,
    bytes: Uint8Array,
    audio: ReturnType<typeof audioFormatInfo>
  ): Promise<HttpResult> {
    const budget = { firstByteMs: this.budget.firstByteMs, overallMs: this.budget.overallMs }
    if (protocol === 'doubao_ark_audio') {
      const base64 = Buffer.from(bytes).toString('base64')
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`
      }
      let chatRes: HttpResult | undefined
      if (!this.preferResponses) {
        chatRes = await httpsJson(
          joinUrl(this.config.baseUrl, '/chat/completions'),
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: this.config.asrModel,
              temperature: 0,
              max_tokens: 1024,
              thinking: { type: 'disabled' },
              messages: [
                {
                  role: 'user',
                  content: [
                    {
                      type: 'input_audio',
                      input_audio: {
                        data: base64,
                        format: audio.format
                      }
                    },
                    { type: 'text', text: ASR_PROMPT }
                  ]
                }
              ]
            })
          },
          budget
        )
        if (chatRes.ok || !shouldRetryArkResponsesFallback(chatRes.status)) {
          return chatRes
        }
      }
      const respRes = await httpsJson(
        joinUrl(this.config.baseUrl, '/responses'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.asrModel,
            thinking: { type: 'disabled' },
            input: [
              {
                role: 'user',
                content: [
                  {
                    type: 'input_audio',
                    audio_url: `data:${audio.mimeType};base64,${base64}`
                  },
                  { type: 'input_text', text: ASR_PROMPT }
                ]
              }
            ]
          })
        },
        budget
      )
      if (respRes.ok) this.preferResponses = true
      return respRes
    }

    if (protocol === 'volc_openspeech_flash') {
      const base64 = Buffer.from(bytes).toString('base64')
      const trimmedUrl = this.config.baseUrl.replace(/\/+$/, '')
      const url = /\/recognize\/flash$/i.test(trimmedUrl)
        ? trimmedUrl
        : joinUrl(this.config.baseUrl, '/auc/bigmodel/recognize/flash')
      return httpsJson(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...parseVolcSpeechAuthHeaders(this.config.apiKey),
            'X-Api-Resource-Id': this.config.asrModel.trim() || 'volc.bigasr.auc_turbo',
            'X-Api-Request-Id': randomUUID(),
            'X-Api-Sequence': '-1'
          },
          body: JSON.stringify({
            user: { uid: 'personal-assistant' },
            audio: {
              format: audio.format,
              data: base64
            },
            request: {
              model_name: 'bigmodel',
              enable_itn: true,
              enable_punc: true
            }
          })
        },
        budget
      )
    }

    const form = new FormData()
    form.append('model', this.config.asrModel)
    form.append('file', new Blob([bytes], { type: audio.mimeType }), audio.fileName)
    return httpsJson(
      joinUrl(this.config.baseUrl, '/audio/transcriptions'),
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
        body: form
      },
      budget
    )
  }
}

function extractTranscriptionText(protocol: AsrProtocol, body: TranscriptionResponse | undefined): string {
  if (!body) return ''
  if (protocol === 'doubao_ark_audio') {
    return extractArkOutputText(body)
  }
  if (protocol === 'volc_openspeech_flash') {
    const text = body.result?.text ?? body.text
    return typeof text === 'string' ? text.trim() : ''
  }
  return typeof body.text === 'string' ? body.text.trim() : ''
}
