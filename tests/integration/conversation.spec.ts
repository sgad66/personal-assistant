import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ok, type Result } from '@shared/result'
import type { ParseRequest, ParseResult } from '@main/providers/types'
import { resolveAccess, type ResolvedAccess, type ResolvedChannel } from '@main/ai/provider-resolver'
import { emptyShellConfig } from '@shared/ai/access-config'
import { getPresetCatalog } from '@shared/ai/preset-catalog'
import { MemoryVault } from '@main/ai/credential-vault'
import { Logger } from '@main/observability/logger'
import { localParse } from '@main/providers/local-parser'
import { at, createHarness } from '../helpers/harness'

const MEDIA_DIR = mkdtempSync(join(tmpdir(), 'pa-media-fixtures-'))
let mediaSeq = 0

function imagePart() {
  mediaSeq += 1
  const tempFilePath = join(MEDIA_DIR, `shot-${mediaSeq}.png`)
  writeFileSync(tempFilePath, Buffer.from('fake-image-bytes'))
  return {
    kind: 'image' as const,
    tempFilePath,
    byteSize: 1024,
    mimeType: 'image/png' as const
  }
}

function voicePart() {
  mediaSeq += 1
  const tempFilePath = join(MEDIA_DIR, `voice-${mediaSeq}.webm`)
  writeFileSync(tempFilePath, Buffer.from('fake-audio-bytes'))
  return {
    kind: 'voice' as const,
    tempFilePath,
    durationMs: 3000
  }
}

function textProvider() {
  return {
    parse: async (request: ParseRequest): Promise<Result<ParseResult>> =>
      ok(localParse(request.description, request.referenceTime))
  }
}

function baseAccess(overrides: Partial<ResolvedAccess> = {}): ResolvedAccess {
  return {
    revision: 1,
    status: 'custom',
    text: {
      kind: 'ready',
      presetId: 'custom',
      presetName: '自定义',
      endpoint: 'https://local.invalid',
      model: 'local',
      provider: textProvider()
    },
    vision: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED', presetId: 'groq' },
    asr: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED', presetId: 'groq' },
    ...overrides
  }
}


describe('能力缺口与通道来源（D6.2/D6.3）', () => {
  it('图片绑定 DeepSeek 时直接拒绝，不调用识图、不写日程', async () => {
    let visionCalls = 0
    const visionProvider = {
      extract: async () => {
        visionCalls += 1
        return ok({ text: '明天下午三点开会' })
      }
    }
    const access = baseAccess({
      vision: {
        kind: 'unsupported',
        code: 'E_OCR_UNSUPPORTED',
        presetId: 'deepseek',
        presetName: 'DeepSeek（官方 API）',
        provider: visionProvider
      } as unknown as ResolvedChannel
    })
    const harness = createHarness(at(2026, 11, 9, 10, 0), { access })
    const result = await harness.submitParts([imagePart()], 'image')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.errorCode).toBe('E_OCR_UNSUPPORTED')
    expect(visionCalls).toBe(0)
    expect(harness.store.snapshot().events).toHaveLength(0)
  })

  it('文字加图片且视觉缺口时整体拒绝，不按纯文字创建', async () => {
    const access = baseAccess({
      vision: {
        kind: 'unsupported',
        code: 'E_OCR_UNSUPPORTED',
        presetId: 'deepseek',
        presetName: 'DeepSeek（官方 API）'
      }
    })
    const harness = createHarness(at(2026, 11, 9, 10, 0), { access })
    const result = await harness.submitParts(
      [{ kind: 'text', text: '明天下午三点开会' }, imagePart()],
      'composite'
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.errorCode).toBe('E_OCR_UNSUPPORTED')
    expect(harness.store.snapshot().events).toHaveLength(0)
  })

  it('语音绑定 DeepSeek 时拒绝转写且不写日程', async () => {
    let asrCalls = 0
    const asrProvider = {
      transcribe: async () => {
        asrCalls += 1
        return ok({ text: '明天下午三点开会' })
      }
    }
    const access = baseAccess({
      asr: {
        kind: 'unsupported',
        code: 'E_ASR_UNSUPPORTED',
        presetId: 'deepseek',
        presetName: 'DeepSeek（官方 API）',
        provider: asrProvider
      } as unknown as ResolvedChannel
    })
    const harness = createHarness(at(2026, 11, 9, 10, 0), { access })
    const result = await harness.submitParts([voicePart()], 'voice')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.errorCode).toBe('E_ASR_UNSUPPORTED')
    expect(asrCalls).toBe(0)
    expect(harness.store.snapshot().events).toHaveLength(0)
  })

  it('默认方案图片成功时来源标注为 DeepSeek 文字与 Groq 图片', async () => {
    const access = baseAccess({
      text: {
        kind: 'ready',
        presetId: 'deepseek',
        presetName: 'DeepSeek（官方 API）',
        endpoint: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        provider: textProvider()
      },
      vision: {
        kind: 'ready',
        presetId: 'groq',
        presetName: 'Groq（免费推荐）',
        endpoint: 'https://api.groq.com/openai/v1',
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        provider: { extract: async () => ok({ text: '' }) }
      }
    })
    const harness = createHarness(at(2026, 11, 9, 10, 0), { access })
    const result = await harness.submitParts(
      [{ kind: 'text', text: '明天下午三点开会' }, imagePart()],
      'composite'
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const trace = result.data.sourceTrace
    expect(trace).toHaveLength(2)
    const visionTrace = trace?.find((item) => item.channel === 'vision')
    const textTrace = trace?.find((item) => item.channel === 'text')
    expect(visionTrace?.actualPresetId).toBe('groq')
    expect(textTrace?.actualPresetId).toBe('deepseek')
    expect(result.data.assistantMessage.content.includes('图片识别：Groq')).toBe(false)
    expect(result.data.assistantMessage.content.includes('文字理解：DeepSeek')).toBe(false)
    expect(result.data.assistantMessage.sourceLabel).toBe('文字理解：DeepSeek；图片识别：Groq')
    expect(harness.store.snapshot().events).toHaveLength(1)
  })

  it('纯文字使用 DeepSeek 时显示来源并在历史中保留', async () => {
    const access = baseAccess({
      text: {
        kind: 'ready',
        presetId: 'deepseek',
        presetName: 'DeepSeek（官方 API）',
        endpoint: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        provider: textProvider()
      }
    })
    const harness = createHarness(at(2026, 11, 9, 10, 0), { access })
    const result = await harness.submit('明天下午三点开会')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.sourceTrace).toHaveLength(1)
    expect(result.data.assistantMessage.sourceLabel).toBe('文字理解：DeepSeek')
    expect(harness.conversation.history().at(-1)?.sourceLabel).toBe('文字理解：DeepSeek')
    expect(result.data.assistantMessage.content.includes('文字理解：')).toBe(false)
    expect(harness.store.snapshot().events).toHaveLength(1)
  })

  it('本地模式保留 DeepSeek 密钥时，普通问答仍显示本地解析', async () => {
    const now = at(2026, 11, 9, 10, 0)
    const config = emptyShellConfig(now)
    const logPath = join(mkdtempSync(join(tmpdir(), 'local-source-')), 'app.log')
    const logger = new Logger(logPath)
    const vault = new MemoryVault(() => now)
    const key = vault.seal('deepseek', 'test-key')
    const access = resolveAccess({
      ...config,
      channels: { ...config.channels, text: { ...config.channels.text, presetId: 'deepseek' } },
      keys: [{ ...key, keyMask: key.masked }]
    }, 1, { catalog: getPresetCatalog(), vault, logger })
    const harness = createHarness(now, { access, logger })
    const result = await harness.submit('你好')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const completed = readFileSync(logPath, 'utf8').trim().split('\n')
      .map(line => JSON.parse(line)).find(entry => entry.eventType === 'parse.completed')
    expect(completed?.sourcePresetId).toBe('local')
    expect(result.data.sourceTrace?.[0]?.boundPresetId).toBe('deepseek')
    expect(result.data.sourceTrace?.[0]?.actualPresetId).toBe('local')
    expect(result.data.assistantMessage.sourceLabel).toBe('文字理解：本地解析')
    expect(harness.conversation.history().at(-1)?.sourceLabel).toBe('文字理解：本地解析')
  })
})

describe('会话解析主链路（T1~T5、T22、T23）', () => {
  it('T1 文字录入后写入日程并回显', async () => {
    const harness = createHarness(at(2026, 11, 5, 20, 0))
    const result = await harness.submit('明天下午三点开会')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.state).toBe('idle')
    expect(result.data.createdEventId).toBeDefined()
    expect(result.data.assistantMessage.content).toContain('已安排：开会')
    expect(result.data.assistantMessage.content).toContain('15:00-16:00')

    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(events[0]?.startAt).toBe(at(2026, 11, 6, 15, 0))
    expect(events[0]?.endAt).toBe(at(2026, 11, 6, 16, 0))
    expect(harness.store.snapshot().reminders).toHaveLength(1)
    expect(harness.store.snapshot().reminders[0]?.plannedAt).toBe(at(2026, 11, 6, 14, 50))
  })

  it('T2 下周三上午写入下一自然周周三 09:00', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const result = await harness.submit('下周三上午碰一下方案')
    expect(result.ok).toBe(true)
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(events[0]?.startAt).toBe(at(2026, 11, 18, 9, 0))
  })

  it('T3 缺少开始时间只追问、不写入', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const result = await harness.submit('帮我记一下要买牛奶')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.state).toBe('clarifying')
    expect(result.data.errorCode).toBe('E_MISSING_START_TIME')
    expect(harness.store.snapshot().events).toHaveLength(0)
    expect(result.data.assistantMessage.content).toContain('几点')
  })

  it('T4 一次性追问全部缺失信息', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const result = await harness.submit('下周一有个会')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.state).toBe('clarifying')
    expect(result.data.assistantMessage.content).toContain('几点开始')
    expect(result.data.assistantMessage.content).toContain('多长时间')
    expect(harness.store.snapshot().events).toHaveLength(0)
  })

  it('T5 结束早于开始返回不一致错误且不写入', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const result = await harness.submit('明天 15:00 到 14:00 开会')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.errorCode).toBe('E_TIME_INCONSISTENT')
    expect(result.data.assistantMessage.content).toContain('结束时间需晚于开始时间')
    expect(harness.store.snapshot().events).toHaveLength(0)
  })

  it('T22 闲聊只回复、不创建日程', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const result = await harness.submit('你好')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.state).toBe('idle')
    expect(result.data.assistantMessage.content.length).toBeGreaterThan(0)
    expect(harness.store.snapshot().events).toHaveLength(0)
  })

  it('T23 会话内修正最近事项时间', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const created = await harness.submit('明天下午三点开会')
    expect(created.ok).toBe(true)
    const result = await harness.submit('改到下午四点')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.state).toBe('idle')
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(events[0]?.startAt).toBe(at(2026, 11, 9, 16, 0))
    expect(result.data.assistantMessage.content).toContain('已修改')
  })

  it('追问后补充信息可继续完成写入', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const first = await harness.submit('下周一有个会')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.data.state).toBe('clarifying')

    const resolved = await harness.conversation.resolve({ kind: 'supplement', text: '下午三点，大概一小时' })
    expect(resolved.ok).toBe(true)
    if (!resolved.ok) return
    expect(resolved.data.state).toBe('idle')
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(events[0]?.startAt).toBe(at(2026, 11, 16, 15, 0))
    expect(events[0]?.endAt).toBe(at(2026, 11, 16, 16, 0))
  })
})

describe('冲突与重复（T6、T8）', () => {
  it('T6 冲突后放弃不产生任何数据', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const first = await harness.submit('明天下午三点开会')
    expect(first.ok).toBe(true)

    const second = await harness.submit('明天下午三点半开会')
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.data.state).toBe('conflict')
    expect(second.data.conflicts?.length).toBeGreaterThan(0)
    expect(harness.store.snapshot().events).toHaveLength(1)

    const abandoned = await harness.conversation.resolve({
      kind: 'conflict_decision',
      choice: 'abandon'
    })
    expect(abandoned.ok).toBe(true)
    if (!abandoned.ok) return
    expect(abandoned.data.state).toBe('idle')
    expect(harness.store.snapshot().events).toHaveLength(1)
    expect(harness.store.snapshot().reminders).toHaveLength(1)
  })

  it('冲突时仍然创建会写入并标记冲突', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    await harness.submit('明天下午三点开会')
    const second = await harness.submit('明天下午三点半开会')
    expect(second.ok).toBe(true)
    if (!second.ok) return
    const created = await harness.conversation.resolve({
      kind: 'conflict_decision',
      choice: 'create_anyway'
    })
    expect(created.ok).toBe(true)
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(2)
    expect(events.every((event) => event.hasConflict)).toBe(true)
  })

  it('T8 24 小时内重复提交被抑制', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const first = await harness.submit('明天上午9点晨会')
    expect(first.ok).toBe(true)
    const second = await harness.submit('明天上午9点晨会')
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.data.state).toBe('duplicate')
    expect(second.data.errorCode).toBe('E_DUPLICATE_EVENT')
    expect(harness.store.snapshot().events).toHaveLength(1)
  })
})

describe('需结束/下课时间的事项自动追问与补全', () => {
  it('只提供上课开始时间（下午4.35上课）时先询问下课时间，直接回复下课时刻后写入', async () => {
    const harness = createHarness(at(2026, 12, 10, 10, 0))
    const first = await harness.submit('下午4.35上课')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.data.state).toBe('clarifying')
    expect(first.data.assistantMessage.content).toContain('下课时间')
    expect(first.data.parsePreview?.missingFields).toContain('endAt')
    expect(harness.store.snapshot().events).toHaveLength(0)

    const second = await harness.submit('5.20')
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.data.state).toBe('idle')
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(events[0]?.title).toBe('上课')
    expect(new Date(events[0]!.startAt).getHours()).toBe(16)
    expect(new Date(events[0]!.startAt).getMinutes()).toBe(35)
    expect(new Date(events[0]!.endAt).getHours()).toBe(17)
    expect(new Date(events[0]!.endAt).getMinutes()).toBe(20)
  })

  it('通过 supplement 补充课时（两节课）后正确写入起止时间', async () => {
    const harness = createHarness(at(2026, 12, 10, 10, 0))
    const first = await harness.submit('明天上午8点上高数课')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.data.state).toBe('clarifying')
    expect(first.data.assistantMessage.content).toContain('下课时间')

    const second = await harness.conversation.resolve({
      kind: 'supplement',
      text: '两节课'
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.data.state).toBe('idle')
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(new Date(events[0]!.startAt).getHours()).toBe(8)
    expect(new Date(events[0]!.endAt).getHours()).toBe(9)
    expect(new Date(events[0]!.endAt).getMinutes()).toBe(30)
  })

  it('考试/值班等类型也会询问结束/下班时间，若回复早于开始时间则提示重试', async () => {
    const harness = createHarness(at(2026, 12, 10, 10, 0))
    const first = await harness.submit('明天下午2点考试')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.data.state).toBe('clarifying')
    expect(first.data.assistantMessage.content).toContain('结束时间')

    const bad = await harness.submit('13:00')
    expect(bad.ok).toBe(true)
    if (!bad.ok) return
    expect(bad.data.state).toBe('clarifying')
    expect(bad.data.errorCode).toBe('E_TIME_INCONSISTENT')
    expect(harness.store.snapshot().events).toHaveLength(0)

    const good = await harness.submit('4点')
    expect(good.ok).toBe(true)
    if (!good.ok) return
    expect(good.data.state).toBe('idle')
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(new Date(events[0]!.startAt).getHours()).toBe(14)
    expect(new Date(events[0]!.endAt).getHours()).toBe(16)
  })

  it('已明确说明结束时间或时长时直接写入，不再重复追问', async () => {
    const harness = createHarness(at(2026, 12, 10, 10, 0))
    const r1 = await harness.submit('下午4.35-5.20上课')
    expect(r1.ok).toBe(true)
    if (r1.ok) expect(r1.data.state).toBe('idle')

    const r2 = await harness.submit('明天下午2点考试两小时')
    expect(r2.ok).toBe(true)
    if (r2.ok) expect(r2.data.state).toBe('idle')

    const r3 = await harness.submit('后天上午8点上课，9点半下课')
    expect(r3.ok).toBe(true)
    if (r3.ok) expect(r3.data.state).toBe('idle')

    expect(harness.store.snapshot().events).toHaveLength(3)
  })

  it('即使外部模型擅自脑补默认 endExpression，只要原话未提结束时间仍会追问', async () => {
    const hallucinatingAccess = baseAccess({
      text: {
        kind: 'ready',
        presetId: 'deepseek',
        presetName: 'DeepSeek',
        endpoint: 'https://api.deepseek.com',
        model: 'deepseek-chat',
        provider: {
          parse: async () =>
            ok({
              intentKind: 'schedule',
              candidates: [
                {
                  title: '上课',
                  startExpression: '下午4.35',
                  endExpression: '下午5.35'
                }
              ],
              replyText: '好的',
              confidence: 0.95
            })
        }
      }
    })
    const harness = createHarness(at(2026, 12, 10, 10, 0), { access: hallucinatingAccess })
    const first = await harness.submit('下午4.35上课')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.data.state).toBe('clarifying')
    expect(first.data.assistantMessage.content).toContain('下课时间')
    expect(harness.store.snapshot().events).toHaveLength(0)
  })
})
