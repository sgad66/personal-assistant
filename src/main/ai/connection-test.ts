import type { AiModelListResult } from '@shared/ipc-contracts'
import { mapFailure, type AiErrorDto } from '@shared/ai/failure'
import type { AiChannelKind } from '@shared/ai/preset-catalog'
import { budgetFor, type TimeoutPreferences } from '@shared/ai/timeout-policy'
import type { AppError } from '@shared/result'
import { silentLogger } from '../observability/logger'
import { AsrProvider } from '../providers/asr-provider'
import { httpsJson, joinUrl } from '../providers/http-client'
import { LlmProvider } from '../providers/llm-provider'
import { modelHeaders } from '../providers/model-chat'
import { OcrProvider } from '../providers/ocr-provider'
import type { ProviderConfig } from '../providers/types'
import samples from './connection-samples.json'

export async function fetchModelList(config: ProviderConfig, channel: AiChannelKind): Promise<AiModelListResult> {
  if (config.presetId === 'openspeech') return { ok: false, error: mapFailure({ category: 'modelUnavailable' }, channel) }
  const response = await httpsJson(joinUrl(config.baseUrl, '/models'), {
    method: 'GET', headers: config.apiKey ? modelHeaders(config) : {}
  }, { firstByteMs: 8000, overallMs: 12000 })
  if (!response.ok) return { ok: false, error: mapFailure({ category: response.failureCategory }, channel) }
  const body = response.body as { data?: unknown; models?: unknown } | null
  const entries = Array.isArray(body) ? body : body?.data ?? body?.models
  const ids = new Set<string>()
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      const raw = typeof entry === 'string' ? entry : entry?.id ?? entry?.name
      if (typeof raw !== 'string') continue
      const id = raw.trim().replace(/^models\//, '')
      if (id && id.length <= 150 && !/[\s<>"\\]/.test(id) && (!config.apiKey || !id.includes(config.apiKey))) ids.add(id)
      if (ids.size === 2000) break
    }
  }
  if (!ids.size) return { ok: false, error: mapFailure({ category: 'unparsable' }, channel) }
  return { ok: true, models: [...ids].sort() }
}

function modelError(error: AppError, channel: AiChannelKind): AiErrorDto {
  if (error.code === 'E_OCR_UNSUPPORTED' || error.code === 'E_ASR_UNSUPPORTED') {
    return { code: error.code, messageKey: error.messageKey, retryable: false }
  }
  return mapFailure({ category: error.failureCategory }, channel)
}

// No user data, chat context, files or microphone. Exercise the actual provider, without
// publishing a configuration, adding a conversation or permitting a local fallback.
export async function probeModel(
  config: ProviderConfig, channel: AiChannelKind, timeouts?: TimeoutPreferences
): Promise<AiErrorDto | undefined> {
  const budget = budgetFor(channel, timeouts)
  if (channel === 'text') {
    const result = await new LlmProvider(config, silentLogger, budget).checkConnection()
    return result.ok ? undefined : modelError(result.error, channel)
  }
  // Generated fixtures: black digits 2026 on white, and a synthesized Mandarin count from 1 to 6.
  const result = channel === 'vision'
    ? await new OcrProvider(config, silentLogger, budget).extractBase64(samples.digitsPng, 'image/png')
    : await new AsrProvider(config, silentLogger, budget).transcribeBytes(Buffer.from(samples.countingMp3, 'base64'), 'sample.mp3')
  if (!result.ok) return modelError(result.error, channel)
  const digits = result.data.text.normalize('NFKC').replace(/[零一二三四五六]/g, v => String('零一二三四五六'.indexOf(v))).replace(/\D/g, '')
  if (!digits.includes(channel === 'vision' ? '2026' : '123456')) return mapFailure({ category: 'unparsable' }, channel)
  return undefined
}
