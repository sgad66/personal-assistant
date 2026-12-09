import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { fail, ok, type Result } from '@shared/result'
import { messageKeyOf } from '@shared/error-catalog'
import { parseResultSchema } from '@shared/schemas'
import { extractStreamingReplyText } from '@shared/ai/stream-json'
import { budgetFor, type ChannelBudget } from '@shared/ai/timeout-policy'
import { classifyUnsupportedModality, httpsJson, httpsStreamChat, joinUrl, type HttpResult } from './http-client'
import { extractArkOutputText, isVolcArkEndpoint, shouldRetryArkResponsesFallback } from './ark-helpers'
import { buildParseInput, extractJson, SYSTEM_PROMPT } from './llm-provider'
import type { IImageToTextProvider, OcrResult, ParseCallOptions, ParseRequest, ParseResult, ProviderConfig } from './types'
import { failFromCategory, notConfiguredFailure } from './error-mapping'
import type { Logger } from '../observability/logger'

const OCR_PROMPT =
  '请提取这张图片中的全部文字，保持原有分行结构，只输出提取到的文字，不要添加解释。若图片中没有任何文字，输出空字符串。'

const imageUnderstandSchema = parseResultSchema.extend({
  extractedText: z.string().trim().max(4000).optional()
})

export function extractChatMessageText(content: unknown): string {
  return extractArkOutputText({ choices: [{ message: { content } }] })
}

export class OcrProvider implements IImageToTextProvider {
  private preferResponses = false

  constructor(
    private readonly config: ProviderConfig,
    private readonly logger: Logger,
    private readonly budget: ChannelBudget = budgetFor('vision'),
    private readonly clock: () => number = () => Date.now()
  ) {}

  async extract(tempFilePath: string, mimeType: string): Promise<Result<OcrResult>> {
    if (!this.config.apiKey) {
      return notConfiguredFailure()
    }
    const started = this.clock()
    let base64: string
    try {
      base64 = readFileSync(tempFilePath).toString('base64')
    } catch {
      return failFromCategory('serviceError', {
        stage: 'local_check',
        receivedFirstByte: false,
        elapsedMs: this.clock() - started
      })
    }

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.apiKey}`
    }
    const budget = { firstByteMs: this.budget.firstByteMs, overallMs: this.budget.overallMs }
    const dataUrl = `data:${mimeType};base64,${base64}`

    const isArk = isVolcArkEndpoint(this.config.baseUrl, this.config.presetId)
    let response: HttpResult | undefined

    if (!isArk || !this.preferResponses) {
      response = await httpsJson(
        joinUrl(this.config.baseUrl, '/chat/completions'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.visionModel,
            temperature: 0,
            max_tokens: 2048,
            ...(isArk ? { thinking: { type: 'disabled' } } : {}),
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: OCR_PROMPT },
                  { type: 'image_url', image_url: { url: dataUrl } }
                ]
              }
            ]
          })
        },
        budget
      )
    }

    if (
      isArk &&
      (!response || (!response.ok && shouldRetryArkResponsesFallback(response.status)))
    ) {
      response = await httpsJson(
        joinUrl(this.config.baseUrl, '/responses'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.visionModel,
            thinking: { type: 'disabled' },
            input: [
              {
                role: 'user',
                content: [
                  { type: 'input_text', text: OCR_PROMPT },
                  { type: 'input_image', image_url: dataUrl }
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
      if (classifyUnsupportedModality(errRes.status, errRes.text ?? '', 'vision')) {
        this.logger.failure('ocr.failed', 'E_OCR_UNSUPPORTED', elapsed, 'modelUnavailable', {
          channel: 'vision',
          resolution: 'capability_gap'
        })
        return fail('E_OCR_UNSUPPORTED', messageKeyOf('E_OCR_UNSUPPORTED'), false, {
          failureCategory: 'modelUnavailable',
          failureMeta: {
            stage: 'result_parse',
            receivedFirstByte: errRes.failureMeta?.receivedFirstByte ?? true,
            elapsedMs: elapsed,
            status: errRes.status
          }
        })
      }
      this.logger.failure('ocr.failed', 'E_OCR_NO_TEXT', elapsed, category, {
        channel: 'vision',
        resolution: 'failed'
      })
      return failFromCategory(category, errRes.failureMeta)
    }

    const text = extractArkOutputText(response.body)
    if (text.length === 0) {
      const elapsed = response.failureMeta?.elapsedMs ?? this.clock() - started
      this.logger.failure('ocr.failed', 'E_OCR_NO_TEXT', elapsed, 'unparsable', {
        channel: 'vision',
        resolution: 'failed'
      })
      return fail('E_OCR_NO_TEXT', messageKeyOf('E_OCR_NO_TEXT'), true, { failureCategory: 'unparsable' })
    }
    this.logger.success('ocr.completed', response.failureMeta?.elapsedMs ?? this.clock() - started, {
      channel: 'vision',
      resolution: 'success'
    })
    return ok({
      text,
      layoutHints: text.split(/\n+/).map((line) => line.trim()).filter((line) => line.length > 0)
    })
  }

  async understandImage(
    tempFilePath: string,
    mimeType: string,
    request: ParseRequest,
    options?: ParseCallOptions
  ): Promise<Result<ParseResult & { readonly extractedText?: string }>> {
    if (!this.config.apiKey) {
      return notConfiguredFailure()
    }
    const started = this.clock()
    let base64: string
    try {
      base64 = readFileSync(tempFilePath).toString('base64')
    } catch {
      return failFromCategory('serviceError', {
        stage: 'local_check',
        receivedFirstByte: false,
        elapsedMs: this.clock() - started
      })
    }

    const imageSystem = [
      SYSTEM_PROMPT,
      '本次任务包含一张用户发送的图片，请直接结合图片内容、可见文字与用户上下文给出回复或日程提取。',
      '补充字段 extractedText（可选，字符串）：如果图中有重要文字，请简要保留原文关键文字（最多 1500 字），无文字可省略。',
      '用户未填写附加文字问题时，请在 replyText 中直接清晰总结图片内容并回答（若含日程或待办则一并提取到 candidates / goals）。'
    ].join('\n')
    const userInput = buildParseInput(request)
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.apiKey}`
    }
    const budget = { firstByteMs: this.budget.firstByteMs, overallMs: this.budget.overallMs }
    const dataUrl = `data:${mimeType};base64,${base64}`
    const isArk = isVolcArkEndpoint(this.config.baseUrl, this.config.presetId)
    const wantsStream = Boolean(options?.onReplyDelta)

    let response: HttpResult | undefined
    if (!isArk || !this.preferResponses) {
      const init: RequestInit = {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.config.visionModel,
          temperature: 0.1,
          max_tokens: 1600,
          ...(isArk ? { thinking: { type: 'disabled' } } : {}),
          ...(wantsStream ? { stream: true } : {}),
          messages: [
            { role: 'system', content: imageSystem },
            {
              role: 'user',
              content: [
                { type: 'text', text: userInput },
                { type: 'image_url', image_url: { url: dataUrl } }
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

    if (
      isArk &&
      (!response || (!response.ok && shouldRetryArkResponsesFallback(response.status)))
    ) {
      response = await httpsJson(
        joinUrl(this.config.baseUrl, '/responses'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.visionModel,
            thinking: { type: 'disabled' },
            instructions: imageSystem,
            input: [
              {
                role: 'user',
                content: [
                  { type: 'input_text', text: userInput },
                  { type: 'input_image', image_url: dataUrl }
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
      if (classifyUnsupportedModality(errRes.status, errRes.text ?? '', 'vision')) {
        this.logger.failure('ocr.failed', 'E_OCR_UNSUPPORTED', elapsed, 'modelUnavailable', {
          channel: 'vision',
          resolution: 'capability_gap'
        })
        return fail('E_OCR_UNSUPPORTED', messageKeyOf('E_OCR_UNSUPPORTED'), false, {
          failureCategory: 'modelUnavailable',
          failureMeta: {
            stage: 'result_parse',
            receivedFirstByte: errRes.failureMeta?.receivedFirstByte ?? true,
            elapsedMs: elapsed,
            status: errRes.status
          }
        })
      }
      this.logger.failure('ocr.failed', 'E_OCR_NO_TEXT', elapsed, category, {
        channel: 'vision',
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
    const parsed = imageUnderstandSchema.safeParse(raw)
    if (!parsed.success) {
      return failFromCategory('unparsable', response.failureMeta)
    }
    this.logger.success('ocr.completed', response.failureMeta?.elapsedMs ?? this.clock() - started, {
      channel: 'vision',
      resolution: 'success'
    })
    return ok(parsed.data)
  }
}