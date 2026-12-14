import { afterEach, describe, expect, it, vi } from 'vitest'
import { AI_CHANNELS, getPresetCatalog, supportsChannel } from '@shared/ai/preset-catalog'
import { apiBaseUrl } from '@shared/ai/endpoint-guard'
import { fetchModelList, probeModel } from '@main/ai/connection-test'
import { LlmProvider } from '@main/providers/llm-provider'
import { silentLogger } from '@main/observability/logger'

const presets = getPresetCatalog().entries
const supported = presets.flatMap(preset => AI_CHANNELS.filter(channel => supportsChannel(preset, channel))
  .map(channel => ({ id: preset.presetId, preset, channel })))
const key = 'synthetic-test-only'
const openai = { baseUrl: 'https://api.openai.com/v1', apiKey: key, model: 'gpt-4o-mini', visionModel: '', asrModel: '' }
afterEach(() => { vi.unstubAllGlobals() })

describe('连接设置使用真实 Provider 协议，仅替换 HTTP 响应', () => {
  it.each(supported)('$id / $channel', async ({ id, preset, channel }) => {
    const model = preset.models[channel]!
    const config = { baseUrl: preset.endpoint, apiKey: key, model, visionModel: model, asrModel: model, presetId: id }
    const speech = channel === 'asr' && id === 'openspeech'
    const multipart = channel === 'asr' && id !== 'doubao' && !speech
    const expected = channel === 'text' ? '{"ok":true}' : channel === 'vision' ? '2026' : '一二三，四五六。'
    const payload = id === 'anthropic' ? { content: [{ type: 'text', text: expected }] }
      : speech ? { result: { text: expected } } : multipart ? { text: expected }
        : { choices: [{ message: { content: expected } }] }
    const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json(payload))
    vi.stubGlobal('fetch', send)
    expect(await probeModel(config, channel)).toBeUndefined()
    expect(send).toHaveBeenCalledTimes(1)
    const [url, init] = send.mock.calls[0]!
    const path = speech ? '' : multipart ? '/audio/transcriptions' : id === 'anthropic' ? '/messages' : '/chat/completions'
    expect(url).toBe(preset.endpoint + path)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' })
    const headers = new Headers(init.headers)
    if (speech || id === 'anthropic') {
      expect(headers.get('x-api-key')).toBe(key)
      expect(headers.has('authorization')).toBe(false)
    } else expect(headers.get('authorization')).toBe('Bearer ' + key)
    if (multipart) {
      const form = init.body as FormData
      expect(form.get('model')).toBe(model)
      expect((form.get('file') as Blob).type).toBe('audio/mpeg')
    } else {
      const body = JSON.parse(String(init.body))
      if (speech) {
        expect(headers.get('x-api-resource-id')).toBe(model)
        expect(body.audio.format).toBe('mp3')
      } else expect(body.model).toBe(model)
      if (channel === 'vision') {
        const parts = body.messages[0].content
        if (id === 'anthropic') expect(parts[0].source).toMatchObject({ media_type: 'image/png', type: 'base64' })
        else expect(parts[1].image_url.url).toMatch(/^data:image\/png;base64,iVBOR/)
      }
    }
  })

  it.each(supported.filter(item => item.channel === 'text'))('$id 正式流式对话能解码结构化结果', async ({ id, preset }) => {
    const content = JSON.stringify({ replyText: '测试成功', intentKind: 'chitchat', candidates: [], confidence: 1 })
    const chunk = id === 'anthropic'
      ? { type: 'content_block_delta', delta: { type: 'text_delta', text: content } }
      : { choices: [{ delta: { content } }] }
    const send = vi.fn(async (_url: string, _init: RequestInit) => new Response('data: ' + JSON.stringify(chunk) + '\n\n', {
      headers: { 'content-type': 'text/event-stream' }
    }))
    vi.stubGlobal('fetch', send)
    const model = preset.models.text!
    const onReplyDelta = vi.fn()
    const result = await new LlmProvider({ ...openai, baseUrl: preset.endpoint, presetId: id, model }, silentLogger)
      .parse({ description: '合成样例', referenceTime: 1_800_000_000_000, timeZone: 'Asia/Shanghai' }, { onReplyDelta })
    expect(result).toMatchObject({ ok: true, data: { replyText: '测试成功' } })
    expect(onReplyDelta).toHaveBeenCalledWith('测试成功')
    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toMatchObject({ stream: true, model })
  })

  it.each([
    [401, 'unauthorized'], [403, 'unauthorized'], [402, 'rate_limited'], [429, 'rate_limited'],
    [404, 'model_unavailable'], [500, 'service_error'], [200, 'unparsable']
  ] as const)('HTTP %i 不泄露服务商响应和密钥', async (status, failureClass) => {
    vi.stubGlobal('fetch', async () => Response.json({ error: { message: 'model error: ' + key } }, { status }))
    const error = await probeModel(openai, 'text')
    expect(error?.failureClass).toBe(failureClass)
    expect(JSON.stringify(error)).not.toContain(key)
  })

  it.each(AI_CHANNELS)('%s 空、错误样例和网络失败不会误报成功', async channel => {
    const send = vi.fn().mockResolvedValueOnce(new Response('<html>sign in</html>'))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{"ok":false}' } }], text: 'wrong' }))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
    vi.stubGlobal('fetch', send)
    for (const failure of ['unparsable', 'unparsable', 'network', 'timeout']) {
      expect((await probeModel(openai, channel))?.failureClass).toBe(failure)
    }
  })

  it('模型列表只提取唯一且可显示的模型名，不透传元数据或密钥', async () => {
    const send = vi.fn().mockResolvedValueOnce(Response.json({
      data: [{ id: 'A' }, { id: 'A' }, { id: 'B', owner: key }, { id: key }, null, { id: 'x '.repeat(300) }]
    })).mockResolvedValueOnce(Response.json({ models: [{ name: 'models/gemini-test' }] }))
      .mockResolvedValueOnce(Response.json({ data: [] }))
    vi.stubGlobal('fetch', send)
    expect(await fetchModelList(openai, 'text')).toEqual({ ok: true, models: ['A', 'B'] })
    expect(await fetchModelList(openai, 'text')).toEqual({ ok: true, models: ['gemini-test'] })
    expect(await fetchModelList(openai, 'text')).toMatchObject({ ok: false })
    expect(send.mock.calls[0][0]).toBe(openai.baseUrl + '/models')
  })

  it('接受完整接口地址，拒绝用户信息、查询参数和非 HTTPS 协议', () => {
    for (const suffix of ['', '/', '///', '/chat/completions', '/messages/', '/audio/transcriptions/', '/models']) {
      expect(apiBaseUrl('  https://Example.org/v1' + suffix + '  ')).toBe('https://example.org/v1')
    }
    for (const value of ['local', 'http://test.example', 'https://', 'https://test.example?token=x', 'https://x@a.test', 'https://a.test/#x']) {
      expect(apiBaseUrl(value)).toBeUndefined()
    }
  })
})
