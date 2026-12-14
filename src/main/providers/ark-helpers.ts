import type { PresetId } from '@shared/ai/preset-catalog'

export function isVolcArkEndpoint(baseUrl: string, presetId?: PresetId): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    if (host.includes('openspeech.bytedance.com')) return false
    if (host.endsWith('.volces.com')) return true
  } catch {
    // ignore invalid URL
  }
  return presetId === 'doubao'
}

export function shouldRetryArkResponsesFallback(status: number): boolean {
  return status === 400 || status === 404 || status === 422
}

function textFromContentParts(parts: unknown): string {
  if (typeof parts === 'string') return parts.trim()
  if (!Array.isArray(parts)) return ''
  return parts
    .map((item) => {
      if (typeof item === 'string') return item
      if (item && typeof item === 'object' && 'text' in item) {
        const text = (item as { text?: unknown }).text
        return typeof text === 'string' ? text : ''
      }
      return ''
    })
    .filter((chunk) => chunk.length > 0)
    .join('\n')
    .trim()
}

export function extractArkOutputText(body: unknown): string {
  if (!body || typeof body !== 'object') return ''
  const record = body as {
    content?: unknown
    output_text?: unknown
    output?: unknown
    choices?: Array<{ message?: { content?: unknown } }>
  }

  if (typeof record.output_text === 'string' && record.output_text.trim().length > 0) {
    return record.output_text.trim()
  }

  if (Array.isArray(record.output)) {
    const chunks: string[] = []
    for (const item of record.output) {
      if (!item || typeof item !== 'object') continue
      const obj = item as { type?: unknown; text?: unknown; content?: unknown }
      if (typeof obj.text === 'string' && obj.text.trim().length > 0) {
        chunks.push(obj.text.trim())
        continue
      }
      if (Array.isArray(obj.content)) {
        const fromParts = textFromContentParts(obj.content)
        if (fromParts.length > 0) chunks.push(fromParts)
      }
    }
    if (chunks.length > 0) return chunks.join('\n').trim()
  }

  return textFromContentParts(record.choices?.[0]?.message?.content ?? record.content)
}
