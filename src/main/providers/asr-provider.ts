import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { fail, ok, type Result } from '@shared/result'
import { messageKeyOf } from '@shared/error-catalog'
import type { PresetId } from '@shared/ai/preset-catalog'
import { budgetFor, type ChannelBudget } from '@shared/ai/timeout-policy'
import { classifyUnsupportedModality, httpsJson, joinUrl, type HttpResult } from './http-client'
import { extractArkOutputText, shouldRetryArkResponsesFallback } from './ark-helpers'
import type { ISpeechToTextProvider, ProviderConfig, Transcript } from './types'
import { failFromCategory, notConfiguredFailure } from './error-mapping'
import type { Logger } from '../observability/logger'

const ASR_PROMPT =
  '请将这段音频准确转写为纯文字，保留自然的标点符号，只输出转写结果，不要添加任何解释或前缀。若音频中没有清晰人声，输出空字符串。'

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
    if (host.includes('openspeech.bytedance.com') || path.includes('/auc/bigmodel/recognize')) {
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

    const protocol = detectAsrProtocol(this.config.baseUrl, this.config.presetId)
    const audio = audioFormatInfo(tempFilePath)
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
      const chatRes = await httpsJson(
        joinUrl(this.config.baseUrl, '/chat/completions'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.asrModel,
            temperature: 0,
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
      return httpsJson(
        joinUrl(this.config.baseUrl, '/responses'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.asrModel,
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
    return (body.result?.text ?? body.text ?? '').trim()
  }
  return (body.text ?? '').trim()
}
