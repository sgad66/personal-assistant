import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OcrProvider } from '@main/providers/ocr-provider'
import { LlmProvider } from '@main/providers/llm-provider'
import { extractArkOutputText, isVolcArkEndpoint } from '@main/providers/ark-helpers'
import {
  AsrProvider,
  audioFormatInfo,
  detectAsrProtocol,
  parseVolcSpeechAuthHeaders
} from '@main/providers/asr-provider'
import { silentLogger } from '@main/observability/logger'
import { createAppContext } from '@main/app-context'
import { createDraft, selectPreset, setChannelMode, stageKey, toConfigInput } from '@shared/ai/draft'
import { findPreset, getPresetCatalog } from '@shared/ai/preset-catalog'
import { encodePcm16Wav } from '../../src/renderer/audio-wav'

describe('豆包视觉与语音识别接入', () => {
  const dirs: string[] = []

  afterEach(() => {
    vi.unstubAllGlobals()
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('OcrProvider 兼容火山方舟豆包视觉接口（字符串与分片数组返回）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-doubao-ocr-'))
    dirs.push(dir)
    const imgPath = join(dir, 'shot.png')
    writeFileSync(imgPath, Buffer.from('fake-png-bytes'))

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: [
                  { type: 'text', text: '周五下午 3 点产品评审会' },
                  { type: 'text', text: '地点：3 号会议室' }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const provider = new OcrProvider(
      {
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        apiKey: 'ark-test-key',
        model: 'doubao-seed-1-6-250615',
        visionModel: 'ep-vision-test-001',
        asrModel: 'doubao-seed-1-6-250615',
        presetId: 'doubao'
      },
      silentLogger
    )

    const res = await provider.extract(imgPath, 'image/png')
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.text).toContain('周五下午 3 点产品评审会')
    expect(res.data.layoutHints).toEqual(['周五下午 3 点产品评审会', '地点：3 号会议室'])

    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe('https://ark.cn-beijing.volces.com/api/v3/chat/completions')
    const payload = JSON.parse(String(init?.body)) as {
      model: string
      thinking?: { type: string }
      messages: Array<{ content: Array<{ type: string; image_url?: { url: string } }> }>
    }
    expect(payload.model).toBe('ep-vision-test-001')
    expect(payload.thinking).toEqual({ type: 'disabled' })
    expect(payload.messages[0]?.content[1]?.image_url?.url).toMatch(/^data:image\/png;base64,/)
  })

  it('AsrProvider 通过火山方舟多模态 input_audio 识别豆包语音（wav/m4a）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-doubao-ark-asr-'))
    dirs.push(dir)
    const wavPath = join(dir, 'voice.wav')
    writeFileSync(wavPath, Buffer.from(encodePcm16Wav(new Float32Array([0, 0.2, -0.2]), 16_000)))

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '明天上午十点提醒我找张总对方案' } }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const provider = new AsrProvider(
      {
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        apiKey: 'ark-test-key',
        model: 'doubao-seed-1-6-250615',
        visionModel: 'doubao-1-5-vision-pro-32k-250115',
        asrModel: 'ep-asr-test-002',
        presetId: 'doubao'
      },
      silentLogger
    )

    const res = await provider.transcribe(wavPath, 3000)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.text).toBe('明天上午十点提醒我找张总对方案')

    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe('https://ark.cn-beijing.volces.com/api/v3/chat/completions')
    const payload = JSON.parse(String(init?.body)) as {
      model: string
      thinking?: { type: string }
      messages: Array<{ content: Array<{ type: string; input_audio?: { format: string; data: string } }> }>
    }
    expect(payload.model).toBe('ep-asr-test-002')
    expect(payload.thinking).toEqual({ type: 'disabled' })
    expect(payload.messages[0]?.content[0]?.type).toBe('input_audio')
    expect(payload.messages[0]?.content[0]?.input_audio?.format).toBe('wav')
  })

  it('AsrProvider 支持火山语音极速版 (OpenSpeech) 单 Key 与 AppID:AccessToken 鉴权', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-volc-openspeech-'))
    dirs.push(dir)
    const m4aPath = join(dir, 'clip.m4a')
    writeFileSync(m4aPath, Buffer.from('fake-m4a-audio'))

    expect(detectAsrProtocol('https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash')).toBe(
      'volc_openspeech_flash'
    )
    expect(detectAsrProtocol('https://ark.cn-beijing.volces.com/api/v3', 'doubao')).toBe('doubao_ark_audio')
    expect(detectAsrProtocol('https://api.groq.com/openai/v1', 'groq')).toBe('openai_whisper')
    expect(audioFormatInfo(m4aPath)).toMatchObject({ format: 'm4a', mimeType: 'audio/mp4' })
    expect(parseVolcSpeechAuthHeaders('123456:token-xyz')).toEqual({
      'X-Api-App-Key': '123456',
      'X-Api-Access-Key': 'token-xyz'
    })

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 1000,
          result: { text: '周三下午两点半开研发周会' }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const provider = new AsrProvider(
      {
        baseUrl: 'https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash',
        apiKey: 'app-id-123:access-token-456',
        model: 'gpt-4o-mini',
        visionModel: 'gpt-4o-mini',
        asrModel: 'volc.bigasr.auc_turbo',
        presetId: 'custom'
      },
      silentLogger
    )

    const res = await provider.transcribe(m4aPath, 4000)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.text).toBe('周三下午两点半开研发周会')

    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe('https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash')
    const headers = init?.headers as Record<string, string>
    expect(headers['X-Api-App-Key']).toBe('app-id-123')
    expect(headers['X-Api-Access-Key']).toBe('access-token-456')
    expect(headers['X-Api-Resource-Id']).toBe('volc.bigasr.auc_turbo')
  })

  it('支持 DeepSeek 文本搭配豆包视觉与豆包语音配置保存及切回本机', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-doubao-config-'))
    dirs.push(dir)
    const ctx = createAppContext({ userDataDir: dir })
    const loaded = ctx.loadAiConfig()
    expect(loaded.view).toBeDefined()
    if (!loaded.view) return

    const catalog = getPresetCatalog()
    let draft = createDraft(loaded.view)
    draft = selectPreset(draft, 'text', 'deepseek', catalog)
    draft = setChannelMode(draft, 'text', 'ai')
    draft = stageKey(draft, 'deepseek', 'sk-deepseek-test')

    draft = selectPreset(draft, 'vision', 'doubao', catalog)
    draft = setChannelMode(draft, 'vision', 'ai')
    draft = selectPreset(draft, 'asr', 'doubao', catalog)
    draft = setChannelMode(draft, 'asr', 'ai')
    draft = stageKey(draft, 'doubao', 'ark-doubao-test')

    const protectedConfig = await ctx.saveAiConfig(toConfigInput(draft))
    expect(protectedConfig.view?.privacySandbox).toBe(true)
    expect(ctx.aiAccess().vision).toMatchObject({ actualPresetId: 'local', endpoint: 'local' })
    expect(ctx.aiAccess().asr).toMatchObject({ actualPresetId: 'local', endpoint: 'local' })
    const saved = await ctx.saveAiConfig(toConfigInput({ ...createDraft(protectedConfig.view!), privacySandbox: false }))
    expect(saved.ok).toBe(true)
    expect(saved.view?.channels.text.presetId).toBe('deepseek')
    expect(saved.view?.channels.vision.presetId).toBe('doubao')
    expect(saved.view?.channels.vision.availability).toBe('available')
    expect(saved.view?.channels.asr.presetId).toBe('doubao')
    expect(saved.view?.channels.asr.availability).toBe('available')

    const access = ctx.aiAccess()
    expect(access.vision.kind).toBe('ready')
    expect(access.asr.kind).toBe('ready')
    if (access.vision.kind === 'ready' && access.asr.kind === 'ready') {
      expect(access.vision.actualPresetId).toBe('doubao')
      expect(access.asr.actualPresetId).toBe('doubao')
    }

    // 支持把视觉和语音改回本机免费解析
    const nextDraft = setChannelMode(setChannelMode(createDraft(saved.view!), 'vision', 'local'), 'asr', 'local')
    const savedLocal = await ctx.saveAiConfig(toConfigInput(nextDraft))
    expect(savedLocal.ok).toBe(true)
    expect(savedLocal.view?.channels.vision.mode).toBe('local')
    expect(savedLocal.view?.channels.asr.mode).toBe('local')
  })

  it('encodePcm16Wav 生成合法 RIFF/WAVE 头与 PCM 采样数据', () => {
    const buf = encodePcm16Wav(new Float32Array([0, 1, -1]), 16_000)
    const view = new DataView(buf)
    expect(buf.byteLength).toBe(44 + 6)
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe('RIFF')
    expect(String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11))).toBe('WAVE')
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getInt16(46, true)).toBe(32767)
    expect(view.getInt16(48, true)).toBe(-32768)
  })

  it('豆包预设默认绑定 doubao-seed-2-1-lite-260915 且 LlmProvider 走 /responses 附带 web_search', async () => {
    const doubao = findPreset('doubao')
    expect(doubao?.models).toEqual({
      text: 'doubao-seed-2-1-lite-260915',
      vision: 'doubao-seed-2-1-lite-260915',
      asr: 'doubao-seed-2-1-lite-260915'
    })
    expect(isVolcArkEndpoint('https://ark.cn-beijing.volces.com/api/v3', 'doubao')).toBe(true)
    expect(
      extractArkOutputText({
        output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }]
      })
    ).toBe('{"ok":true}')

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    intentKind: 'chitchat',
                    candidates: [],
                    replyText: '北京今天晴间多云，注意温差。',
                    confidence: 0.95
                  })
                }
              ]
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const llm = new LlmProvider(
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
    const parsed = await llm.parse({
      description: '北京的天气怎么样？',
      referenceTime: Date.now(),
      timeZone: 'Asia/Shanghai'
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.data.replyText).toBe('北京今天晴间多云，注意温差。')

    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe('https://ark.cn-beijing.volces.com/api/v3/responses')
    const payload = JSON.parse(String(init?.body)) as {
      model: string
      tools?: Array<{ type: string; max_keyword?: number }>
    }
    expect(payload.model).toBe('doubao-seed-2-1-lite-260915')
    expect(payload.tools).toEqual([{ type: 'web_search', max_keyword: 2 }])
  })

  it('OcrProvider 与 AsrProvider 在方舟 /chat/completions 返回 404 时自动回退到 /responses 多模态格式', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-ark-resp-fallback-'))
    dirs.push(dir)
    const imgPath = join(dir, 'shot.png')
    const wavPath = join(dir, 'voice.wav')
    writeFileSync(imgPath, Buffer.from('fake-png'))
    writeFileSync(wavPath, Buffer.from(encodePcm16Wav(new Float32Array([0, 0.5]), 16_000)))

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input)
      if (url.endsWith('/chat/completions')) {
        return new Response('unsupported route', { status: 404 })
      }
      return new Response(
        JSON.stringify({
          output: [
            {
              type: 'message',
              content: [{ type: 'output_text', text: 'Responses 多模态识别成功' }]
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const cfg = {
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      apiKey: 'ark-key',
      model: 'doubao-seed-2-1-lite-260915',
      visionModel: 'doubao-seed-2-1-lite-260915',
      asrModel: 'doubao-seed-2-1-lite-260915',
      presetId: 'doubao' as const
    }

    const ocrRes = await new OcrProvider(cfg, silentLogger).extract(imgPath, 'image/png')
    expect(ocrRes.ok).toBe(true)
    if (ocrRes.ok) expect(ocrRes.data.text).toBe('Responses 多模态识别成功')

    const asrRes = await new AsrProvider(cfg, silentLogger).transcribe(wavPath, 2000)
    expect(asrRes.ok).toBe(true)
    if (asrRes.ok) expect(asrRes.data.text).toBe('Responses 多模态识别成功')

    const fallbackBodies = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith('/responses'))
      .map(([, init]) => JSON.parse(String(init?.body)) as { input: Array<{ content: Array<{ type: string }> }> })
    expect(fallbackBodies[0]?.input[0]?.content.some((c) => c.type === 'input_image')).toBe(true)
    expect(fallbackBodies[1]?.input[0]?.content.some((c) => c.type === 'input_audio')).toBe(true)
  })
})
