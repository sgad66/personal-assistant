import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractStreamingReplyText } from '@shared/ai/stream-json'
import { shouldTriggerWebSearch } from '@shared/web/rules'
import { budgetFor } from '@shared/ai/timeout-policy'
import { httpsStreamChat } from '@main/providers/http-client'
import { LlmProvider } from '@main/providers/llm-provider'
import { OcrProvider } from '@main/providers/ocr-provider'
import { AsrProvider } from '@main/providers/asr-provider'
import { WebAccessService } from '@main/web/web-service'
import { silentLogger } from '@main/observability/logger'
import { encodePcm16Wav } from '../../src/renderer/audio-wav'

function sseResponse(chunks: readonly string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    }
  })
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' }
  })
}

describe('streaming extraction, fast web search, and single-hop multimodal', () => {
  const dirs: string[] = []

  afterEach(() => {
    vi.unstubAllGlobals()
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('extracts incremental replyText from partial JSON cleanly', () => {
    expect(extractStreamingReplyText('{"intentKind":')).toBeUndefined()
    expect(extractStreamingReplyText('{"replyText":"你好')).toBe('你好')
    expect(extractStreamingReplyText('{"replyText":"第一行\\n第二\\"引\\"\\\\斜线\\u4f60')).toBe(
      '第一行\n第二"引"\\斜线你'
    )
    // Incomplete escape at buffer boundary does not emit raw backslash
    expect(extractStreamingReplyText('{"replyText":"进行中\\')).toBe('进行中')
    expect(extractStreamingReplyText('{"replyText":"进行中\\u4f')).toBe('进行中')
    // Lone high surrogate waits for low surrogate
    expect(extractStreamingReplyText('{"replyText":"A\\uD83D')).toBe('A')
    expect(extractStreamingReplyText('{"replyText":"A\\uD83D\\uDE00"}')).toBe('A😀')
    // Fenced markdown & replyText after another field
    expect(extractStreamingReplyText('```json\n{"intentKind":"chitchat","replyText":"完成啦","confidence":0.9}')).toBe(
      '完成啦'
    )
  })

  it('streams SSE chunks via httpsStreamChat and falls back on plain JSON responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"{\\"reply"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"Text\\":\\"你好世界\\"}"}}]}\n\n',
          'data: [DONE]\n\n'
        ])
      )
    )

    const deltas: string[] = []
    const res = await httpsStreamChat(
      'https://api.deepseek.com/v1/chat/completions',
      { method: 'POST', body: '{}' },
      budgetFor('text'),
      (acc) => deltas.push(acc)
    )
    expect(res.ok).toBe(true)
    expect(deltas).toEqual(['{"reply', '{"replyText":"你好世界"}'])

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"replyText":"直出"}' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    )
    const fallbackDeltas: string[] = []
    const jsonRes = await httpsStreamChat(
      'https://api.deepseek.com/v1/chat/completions',
      { method: 'POST', body: '{}' },
      budgetFor('text'),
      (acc) => fallbackDeltas.push(acc)
    )
    expect(jsonRes.ok).toBe(true)
    expect(fallbackDeltas).toEqual(['{"replyText":"直出"}'])
  })

  it('reserves the DeepSeek diary response budget for review text', async () => {
    const content = '当天回顾\n整周复盘'
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ message: { content: JSON.stringify({ content }) } }]
    }))
    vi.stubGlobal('fetch', request)
    const provider = new LlmProvider({
      baseUrl: 'https://api.deepseek.com/v1', apiKey: 'test', presetId: 'deepseek',
      model: 'deepseek-flash', visionModel: '', asrModel: ''
    }, silentLogger)
    expect(await provider.generateReview('复盘', '{}')).toEqual({ ok: true, data: content })
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toMatchObject({
      thinking: { type: 'disabled' }, response_format: { type: 'json_object' }, max_tokens: 2400
    })
  })

  it('streams DeepSeek JSON object responses and skips Doubao web_search for non-search prompts', async () => {
    const deepseekFetch = vi.fn<typeof fetch>().mockResolvedValue(
      sseResponse([
        'data: {"choices":[{"delta":{"content":"{\\"replyText\\":\\"已经"}}]}\n',
        'data: {"choices":[{"delta":{"content":"安排好啦\\",\\"intentKind\\":\\"chitchat\\",\\"candidates\\":[],\\"confidence\\":0.95}"}}]}\n',
        'data: [DONE]\n'
      ])
    )
    vi.stubGlobal('fetch', deepseekFetch)

    const deepseek = new LlmProvider(
      {
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'ds-key',
        model: 'deepseek-chat',
        visionModel: 'deepseek-chat',
        asrModel: 'deepseek-chat',
        presetId: 'deepseek'
      },
      silentLogger
    )
    const streamed: string[] = []
    const dsRes = await deepseek.parse(
      { description: '今天下午怎么安排？', referenceTime: Date.now(), timeZone: 'Asia/Shanghai' },
      { onReplyDelta: (text) => streamed.push(text) }
    )
    expect(dsRes.ok).toBe(true)
    if (!dsRes.ok) return
    expect(dsRes.data.replyText).toBe('已经安排好啦')
    expect(streamed).toEqual(['已经', '已经安排好啦'])

    const [dsUrl, dsInit] = deepseekFetch.mock.calls[0]!
    expect(String(dsUrl)).toBe('https://api.deepseek.com/v1/chat/completions')
    const dsPayload = JSON.parse(String(dsInit?.body)) as {
      stream?: boolean
      response_format?: { type: string }
    }
    expect(dsPayload.stream).toBe(true)
    expect(dsPayload.response_format).toEqual({ type: 'json_object' })
    expect(dsPayload).not.toHaveProperty('thinking')

    // Non-search Doubao turn should hit /chat/completions directly with thinking disabled
    const arkFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  replyText: '好的，我记下来了。',
                  intentKind: 'chitchat',
                  candidates: [],
                  confidence: 0.9
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    vi.stubGlobal('fetch', arkFetch)
    const doubao = new LlmProvider(
      {
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        apiKey: 'ark-key',
        model: 'doubao-seed-2-1-lite-260915',
        visionModel: 'doubao-seed-2-1-lite-260915',
        asrModel: 'doubao-seed-2-1-lite-260915',
        presetId: 'doubao'
      },
      silentLogger
    )
    const dbRes = await doubao.parse({
      description: '帮我总结一下工作计划怎么写？',
      referenceTime: Date.now(),
      timeZone: 'Asia/Shanghai'
    })
    expect(dbRes.ok).toBe(true)
    const [arkUrl, arkInit] = arkFetch.mock.calls[0]!
    expect(String(arkUrl)).toBe('https://ark.cn-beijing.volces.com/api/v3/chat/completions')
    expect(JSON.parse(String(arkInit?.body)).thinking).toEqual({ type: 'disabled' })
  })

  it('supports single-hop streaming and cached /responses fallback on OcrProvider & AsrProvider', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-single-hop-'))
    dirs.push(dir)
    const imgPath = join(dir, 'shot.png')
    const wavPath = join(dir, 'voice.wav')
    writeFileSync(imgPath, Buffer.from('fake-png'))
    writeFileSync(wavPath, Buffer.from(encodePcm16Wav(new Float32Array([0, 0.3, -0.3]), 16_000)))

    const ocrFetch = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('/chat/completions')) {
        return sseResponse([
          'data: {"choices":[{"delta":{"content":"{\\"replyText\\":\\"周五下午"}}]}\n',
          'data: {"choices":[{"delta":{"content":"三点开会\\",\\"intentKind\\":\\"schedule\\",\\"candidates\\":[{\\"title\\":\\"评审会\\",\\"startExpression\\":\\"周五下午三点\\"}],\\"confidence\\":0.92,\\"extractedText\\":\\"周五下午3点评审会\\"}"}}]}\n',
          'data: [DONE]\n'
        ])
      }
      return new Response('unexpected', { status: 500 })
    })
    vi.stubGlobal('fetch', ocrFetch)

    const cfg = {
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      apiKey: 'ark-key',
      model: 'doubao-seed-2-1-lite-260915',
      visionModel: 'doubao-seed-2-1-lite-260915',
      asrModel: 'doubao-seed-2-1-lite-260915',
      presetId: 'doubao' as const
    }

    const ocrDeltas: string[] = []
    const imgRes = await new OcrProvider(cfg, silentLogger).understandImage(
      imgPath,
      'image/png',
      { description: '这是什么安排？', referenceTime: Date.now(), timeZone: 'Asia/Shanghai' },
      { onReplyDelta: (t) => ocrDeltas.push(t) }
    )
    expect(imgRes.ok).toBe(true)
    if (!imgRes.ok) return
    expect(imgRes.data.intentKind).toBe('schedule')
    expect(imgRes.data.extractedText).toBe('周五下午3点评审会')
    expect(ocrDeltas).toEqual(['周五下午', '周五下午三点开会'])

    // Test AsrProvider single-hop fallback caching on 404 from /chat/completions
    let chatCalls = 0
    const asrFetch = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('/chat/completions')) {
        chatCalls += 1
        return new Response('not found', { status: 404 })
      }
      return new Response(
        JSON.stringify({
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    replyText: '已记下明天十点的日程。',
                    intentKind: 'schedule',
                    candidates: [{ title: '对方案', startExpression: '明天上午十点' }],
                    transcript: '明天上午十点对方案',
                    confidence: 0.9
                  })
                }
              ]
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })
    vi.stubGlobal('fetch', asrFetch)

    const asr = new AsrProvider(cfg, silentLogger)
    const firstAsr = await asr.understandAudio(wavPath, 2000, {
      description: '语音解析',
      referenceTime: Date.now(),
      timeZone: 'Asia/Shanghai'
    })
    expect(firstAsr.ok).toBe(true)
    if (firstAsr.ok) expect(firstAsr.data.transcript).toBe('明天上午十点对方案')
    expect(chatCalls).toBe(1)

    const respBody = JSON.parse(String(asrFetch.mock.calls[1]?.[1]?.body)) as { thinking?: { type: string } }
    expect(respBody.thinking).toEqual({ type: 'disabled' })

    // Second call skips /chat/completions completely thanks to preferResponses cache
    await asr.understandAudio(wavPath, 2000, {
      description: '语音解析',
      referenceTime: Date.now(),
      timeZone: 'Asia/Shanghai'
    })
    expect(chatCalls).toBe(1)
  })

  it('filters unrelated early hits and bounds the wait for a stalled engine', async () => {
    expect(shouldTriggerWebSearch('明天上午的会议怎么安排？').shouldSearch).toBe(false)
    expect(shouldTriggerWebSearch('我为什么最近老是忘记带钥匙？').shouldSearch).toBe(false)
    expect(shouldTriggerWebSearch('为什么不能这样写？').shouldSearch).toBe(false)
    expect(shouldTriggerWebSearch('《金铲铲之战》S19 史密奇的解锁条件是什么').shouldSearch).toBe(true)
    expect(shouldTriggerWebSearch('联网查一下今天北京天气').shouldSearch).toBe(true)

    const dir = mkdtempSync(join(tmpdir(), 'pa-web-race-'))
    dirs.push(dir)

    const slowSignalAborted: boolean[] = []
    const fetcher = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('cn.bing.com')) {
        // This engine never replies. Its own deadline must still abort it.
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            slowSignalAborted.push(true)
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      }
      if (url.includes('www.bing.com')) {
        return new Response('<li class="b_algo"><h2><a href="https://example.com/gold">金（化学元素）</a></h2></li>')
      }
      if (url.includes('duckduckgo.com')) {
        return new Response(
          '<a class="result__a" href="https://example.com/guide">金铲铲 S19 高能流行羁绊弈子一览</a>',
          { status: 200, headers: { 'content-type': 'text/html' } }
        )
      }
      return new Response('', { status: 404 })
    }) as typeof fetch

    const service = new WebAccessService({ userDataDir: dir, fetcher })
    const results = await service.search('金铲铲 S19 高能流行 羁绊 弈子', 3)
    expect(results).toHaveLength(1)
    expect(results[0]?.url).toBe('https://example.com/guide')
    expect(slowSignalAborted.length).toBeGreaterThan(0)
  })
})
