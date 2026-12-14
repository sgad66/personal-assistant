import { extractStreamingReplyText } from '@shared/ai/stream-json'
import { apiOrigin } from '@shared/ai/endpoint-guard'
import { isVolcArkEndpoint } from './ark-helpers'
import { httpsJson, httpsStreamChat, joinUrl, type HttpResult, type RequestBudget } from './http-client'
import type { ProviderConfig } from './types'

interface ChatInput {
  model: string
  system?: string
  input: string
  image?: { mimeType: string; base64: string }
  maxTokens?: number
  disableThinking?: boolean
  onReplyDelta?: (partial: string) => void
}

export function modelHeaders(config: ProviderConfig): Record<string, string> {
  return config.presetId === 'anthropic'
    ? { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' }
    : { Authorization: `Bearer ${config.apiKey}` }
}

// Keep the protocol for connection tests, conversations and background tasks identical.
export function requestChat(config: ProviderConfig, budget: RequestBudget, request: ChatInput): Promise<HttpResult> {
  const { model, system, input, image, maxTokens, disableThinking, onReplyDelta } = request
  const { baseUrl, presetId } = config
  const claude = presetId === 'anthropic'
  const deepseek = apiOrigin(baseUrl) === 'https://api.deepseek.com'
  const ark = isVolcArkEndpoint(baseUrl, presetId)
  const openaiReasoning = (presetId === 'openai' || apiOrigin(baseUrl) === 'https://api.openai.com') && /^(?:o\d|gpt-[5-9])/.test(model)
  const body = claude ? {
    model, system, max_tokens: maxTokens ?? 2048,
    messages: [{ role: 'user', content: image ? [
      { type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.base64 } },
      { type: 'text', text: input }
    ] : input }]
  } : {
    model,
    ...(!openaiReasoning && presetId !== 'gemini' ? { temperature: system ? 0.1 : 0 } : {}),
    ...(maxTokens ? { [openaiReasoning ? 'max_completion_tokens' : 'max_tokens']: maxTokens } : {}),
    ...(deepseek ? { response_format: { type: 'json_object' } } : {}),
    ...(ark || (deepseek && disableThinking) || (presetId === 'glm' && /^glm-4\.[567]/i.test(model))
      ? { thinking: { type: 'disabled' } } : {}),
    ...((presetId === 'qwen' || presetId === 'siliconflow') && /^(?:Qwen\/)?qwen3\./i.test(model)
      ? { enable_thinking: false } : {}),
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: image ? [
        { type: 'text', text: input },
        { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.base64}` } }
      ] : input }
    ]
  }
  const url = joinUrl(baseUrl, claude ? '/messages' : '/chat/completions')
  const init = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...modelHeaders(config) },
    body: JSON.stringify(onReplyDelta ? { ...body, stream: true } : body)
  }
  if (!onReplyDelta) return httpsJson(url, init, budget)
  let last = ''
  return httpsStreamChat(url, init, budget, accumulated => {
    const partial = extractStreamingReplyText(accumulated)
    if (partial && partial !== last) {
      last = partial
      onReplyDelta(partial)
    }
  })
}
