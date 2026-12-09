import { readFileSync } from 'node:fs'
import { fail, ok, type Result } from '@shared/result'
import { messageKeyOf } from '@shared/error-catalog'
import { budgetFor, type ChannelBudget } from '@shared/ai/timeout-policy'
import { classifyUnsupportedModality, httpsJson, joinUrl } from './http-client'
import { extractArkOutputText, isVolcArkEndpoint, shouldRetryArkResponsesFallback } from './ark-helpers'
import type { IImageToTextProvider, OcrResult, ProviderConfig } from './types'
import { failFromCategory, notConfiguredFailure } from './error-mapping'
import type { Logger } from '../observability/logger'

const OCR_PROMPT =
  '请提取这张图片中的全部文字，保持原有分行结构，只输出提取到的文字，不要添加解释。若图片中没有任何文字，输出空字符串。'

export function extractChatMessageText(content: unknown): string {
  return extractArkOutputText({ choices: [{ message: { content } }] })
}

export class OcrProvider implements IImageToTextProvider {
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
    let response = await httpsJson(
      joinUrl(this.config.baseUrl, '/chat/completions'),
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.config.visionModel,
          temperature: 0,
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

    if (
      !response.ok &&
      isArk &&
      shouldRetryArkResponsesFallback(response.status)
    ) {
      response = await httpsJson(
        joinUrl(this.config.baseUrl, '/responses'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.visionModel,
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
    }

    if (!response.ok) {
      const category = response.failureCategory ?? 'serviceError'
      const elapsed = response.failureMeta?.elapsedMs ?? this.clock() - started
      if (classifyUnsupportedModality(response.status, response.text ?? '', 'vision')) {
        this.logger.failure('ocr.failed', 'E_OCR_UNSUPPORTED', elapsed, 'modelUnavailable', {
          channel: 'vision',
          resolution: 'capability_gap'
        })
        return fail('E_OCR_UNSUPPORTED', messageKeyOf('E_OCR_UNSUPPORTED'), false, {
          failureCategory: 'modelUnavailable',
          failureMeta: {
            stage: 'result_parse',
            receivedFirstByte: response.failureMeta?.receivedFirstByte ?? true,
            elapsedMs: elapsed,
            status: response.status
          }
        })
      }
      this.logger.failure('ocr.failed', 'E_OCR_NO_TEXT', elapsed, category, {
        channel: 'vision',
        resolution: 'failed'
      })
      return failFromCategory(category, response.failureMeta)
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
}