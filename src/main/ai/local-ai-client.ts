import { readFileSync } from 'node:fs'
import { extractStreamingReplyText } from '@shared/ai/stream-json'

export type LocalFetchFn = (input: string, init?: RequestInit) => Promise<Response>

export type LocalImageResizeFn = (
  filePath: string,
  maxEdgePx: number
) => { readonly bytes: Buffer; readonly mimeType: string } | null

export interface LocalCompletionResult {
  readonly ok: boolean
  readonly content: string
  readonly error?: string
}

function loopbackUrl(port: number, path: string): string {
  const safePort = Math.max(1, Math.min(65535, Math.floor(port)))
  const suffix = path.startsWith('/') ? path : `/${path}`
  return `http://127.0.0.1:${safePort}${suffix}`
}

export async function localHealthCheck(
  port: number,
  timeoutMs = 1500,
  fetchFn: LocalFetchFn = (u, i) => fetch(u, i)
): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchFn(loopbackUrl(port, '/health'), {
      method: 'GET',
      signal: controller.signal
    })
    if (res.ok) return true
    if (res.status === 404) {
      const modelsRes = await fetchFn(loopbackUrl(port, '/v1/models'), {
        method: 'GET',
        signal: controller.signal
      })
      return modelsRes.ok
    }
    return false
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function localChatCompletion(
  port: number,
  body: Record<string, unknown>,
  options: {
    readonly timeoutMs?: number
    readonly onDelta?: (partialReplyText: string) => void
    readonly fetchFn?: LocalFetchFn
    readonly signal?: AbortSignal
  } = {}
): Promise<LocalCompletionResult> {
  const fetchFn = options.fetchFn ?? ((u: string, i?: RequestInit) => fetch(u, i))
  const timeoutMs = options.timeoutMs ?? 60_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const wantsStream = Boolean(options.onDelta)

  try {
    const res = await fetchFn(loopbackUrl(port, '/v1/chat/completions'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...body,
        stream: wantsStream
      }),
      signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      return {
        ok: false,
        content: '',
        error: `HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`
      }
    }

    const contentType = res.headers.get('content-type') ?? ''
    if (wantsStream && contentType.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let accumulated = ''
      let lastEmitted = ''

      const processLine = (line: string): void => {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith('data:')) return
        const payload = trimmed.slice(5).trim()
        if (!payload || payload === '[DONE]') return
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: unknown } }>
          }
          const delta = parsed.choices?.[0]?.delta?.content
          if (typeof delta === 'string' && delta.length > 0) {
            accumulated += delta
            const partial = extractStreamingReplyText(accumulated)
            if (partial && partial !== lastEmitted) {
              lastEmitted = partial
              options.onDelta?.(partial)
            }
          }
        } catch {
          // 忽略单个不完整的 SSE 行
        }
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let nl = buffer.indexOf('\n')
        while (nl !== -1) {
          processLine(buffer.slice(0, nl))
          buffer = buffer.slice(nl + 1)
          nl = buffer.indexOf('\n')
        }
      }
      buffer += decoder.decode()
      if (buffer.trim()) processLine(buffer)
      return { ok: true, content: accumulated }
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>
    }
    const content = json.choices?.[0]?.message?.content
    if (typeof content !== 'string' || content.trim().length === 0) {
      return { ok: false, content: '', error: 'Empty local model response' }
    }
    if (wantsStream) {
      const partial = extractStreamingReplyText(content)
      if (partial) options.onDelta?.(partial)
    }
    return { ok: true, content }
  } catch (err) {
    return {
      ok: false,
      content: '',
      error: err instanceof Error ? err.message : 'Local request failed'
    }
  } finally {
    clearTimeout(timer)
  }
}

export function buildLocalImageDataUrl(
  filePath: string,
  mimeType: string,
  maxEdgePx: number,
  resizeImage?: LocalImageResizeFn
): string {
  if (resizeImage) {
    try {
      const resized = resizeImage(filePath, maxEdgePx)
      if (resized && resized.bytes.byteLength > 0) {
        return `data:${resized.mimeType};base64,${resized.bytes.toString('base64')}`
      }
    } catch {
      // 图片压缩失败时回退读取原图
    }
  }
  const bytes = readFileSync(filePath)
  return `data:${mimeType};base64,${bytes.toString('base64')}`
}
