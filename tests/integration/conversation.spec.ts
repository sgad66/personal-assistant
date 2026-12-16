import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fail, ok, type Result } from '@shared/result'
import type { ParseRequest, ParseResult } from '@main/providers/types'
import { resolveAccess, type ResolvedAccess, type ResolvedChannel } from '@main/ai/provider-resolver'
import { emptyShellConfig } from '@shared/ai/access-config'
import { getPresetCatalog } from '@shared/ai/preset-catalog'
import { MemoryVault } from '@main/ai/credential-vault'
import { Logger } from '@main/observability/logger'
import { localParse, parseLocalAttachment } from '@main/providers/local-parser'
import { at, createHarness, type Harness } from '../helpers/harness'

function imagePart(harness: Harness) {
  const tempFilePath = harness.tempFiles.stageBytes('shot.png', Buffer.from('fake-image-bytes'), 'image')
  return {
    kind: 'image' as const,
    tempFilePath,
    byteSize: 1024,
    mimeType: 'image/png' as const
  }
}

function voicePart(harness: Harness) {
  const tempFilePath = harness.tempFiles.stageBytes('voice.webm', Buffer.from('fake-audio-bytes'), 'voice')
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
    const result = await harness.submitParts([imagePart(harness)], 'image')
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
      [{ kind: 'text', text: '明天下午三点开会' }, imagePart(harness)],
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
    const result = await harness.submitParts([voicePart(harness)], 'voice')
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
      [{ kind: 'text', text: '明天下午三点开会' }, imagePart(harness)],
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
  it.each([
    ['讨论提醒功能', '讨论提醒功能'],
    ['参加用药提醒功能评审会', '参加用药提醒功能评审会'],
    ['提醒我开会', '开会']
  ])('只清理指令，保留事项名称 %s', async (text, title) => {
    const harness = createHarness(at(2026, 12, 16, 12))
    await harness.submit('明天下午三点在会议室' + text)
    expect(harness.store.snapshot().events).toMatchObject([{ title, location: '会议室' }])
  })

  it.each([
    ['2027年2月29日', '2月28日', at(2027, 2, 28, 10)],
    ['2027年4月31日', '2027年4月30日', at(2027, 4, 30, 10)]
  ])('指出无效日期 %s，单独更正日期保留时刻和活动', async (date, correction, startAt) => {
    const harness = createHarness(at(2026, 12, 16, 12))
    const result = await harness.submit(date + '上午十点在图书馆参加读书会')
    expect(result).toMatchObject({ ok: true, data: { state: 'clarifying', assistantMessage: {
      content: expect.stringContaining('日期不存在')
    } } })
    expect(harness.store.snapshot().events).toHaveLength(0)
    await harness.conversation.resolve({ kind: 'supplement', text: correction })
    expect(harness.store.snapshot().events).toMatchObject([{ title: '参加读书会', location: '图书馆', startAt }])
  })

  it('非法日期、时刻和时间段不写入日程或提醒', async () => {
    for (const input of ['明天上午25:70开会', '2026年2月30日上午9点开会', '明天上午9:00-11:75开会', '4月31日前交稿']) {
      const harness = createHarness(at(2026, 11, 9, 10))
      const result = await harness.submit(input)
      expect(result, input).toMatchObject({ ok: true, data: { state: 'clarifying' } })
      expect(harness.store.snapshot().events, input).toHaveLength(0)
      expect(harness.store.snapshot().reminders, input).toHaveLength(0)
    }
  })

  it('通知拆行的日期、起止时间、地点和备注按同一条写入', async () => {
    const harness = createHarness(at(2026, 11, 9, 10))
    const result = await harness.submit('会议主题：项目答辩\n日期：2026年11月12日（周四）\n开始时间：下午2:30\n结束时间：4:00\n地点：主楼 A302\n备注：请提前10分钟到场')
    expect(result).toMatchObject({ ok: true, data: { state: 'idle' } })
    expect(harness.store.snapshot().events).toMatchObject([{
      title: '项目答辩', startAt: at(2026, 11, 12, 14, 30), endAt: at(2026, 11, 12, 16),
      location: '主楼 A302', note: '备注：请提前10分钟到场'
    }])
  })

  it('相对偏移和实际时长单独处理', async () => {
    const harness = createHarness(at(2026, 11, 9, 10))
    await harness.submit('1小时30分钟后开会，持续45分钟')
    expect(harness.store.snapshot().events).toMatchObject([{
      title: '开会', startAt: at(2026, 11, 9, 11, 30), endAt: at(2026, 11, 9, 12, 15)
    }])
  })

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
    expect(result.data.state).toBe('confirming')
    expect(harness.store.snapshot().events[0]?.startAt).toBe(at(2026, 11, 10, 15, 0))
    const token = result.data.parsePreview?.change?.token
    if (!token) throw new Error('缺少确认凭证')
    const confirmed = await harness.conversation.resolve({ kind: 'review_change', token, choice: 'apply' })
    expect(confirmed).toMatchObject({ ok: true, data: { state: 'idle' } })
    const events = harness.store.snapshot().events
    expect(events).toHaveLength(1)
    expect(events[0]?.startAt).toBe(at(2026, 11, 9, 16, 0))
    expect(confirmed.ok && confirmed.data.assistantMessage.content).toContain('已修改')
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
    expect(harness.conversation.history().filter((item) => item.role === 'user').map(({ content }) => content))
      .toEqual(['下周一有个会', '下午三点，大概一小时'])
  })

  it('重试解析只记录一次用户操作，并清空失败前的待补充意图', async () => {
    let shouldFail = false
    const harness = createHarness(at(2026, 11, 9, 10), { access: baseAccess({
      text: {
        kind: 'ready', presetId: 'custom', endpoint: 'https://fixture.invalid', model: 'fixture',
        provider: { parse: async (request: ParseRequest) => shouldFail
          ? fail('E_AI_AUTH_FAILED', 'error.aiAuthFailed')
          : ok(localParse(request.description, request.referenceTime)) }
      }
    }) })
    await harness.submit('下周一有个会')
    expect(harness.store.session.state).toBe('clarifying')
    shouldFail = true
    const failed = await harness.conversation.resolve({ kind: 'supplement', text: '下午三点' })
    expect(failed).toMatchObject({ ok: true, data: { state: 'failed' } })
    expect(harness.store.session.pendingIntent).toBeUndefined()
    shouldFail = false
    const before = harness.conversation.history().filter((item) => item.role === 'user').length
    const retried = await harness.conversation.resolve({ kind: 'reparse' })
    expect(retried.ok).toBe(true)
    expect(harness.conversation.history().filter((item) => item.role === 'user')).toHaveLength(before + 1)
  })
})

describe('冲突与重复（T6、T8）', () => {
  it('对话修改按原时长定位冲突，确认后更新原事项的标题和完整补丁', async () => {
    const harness = createHarness(at(2026, 11, 9, 10), { access: baseAccess({
      text: {
        kind: 'ready', presetId: 'custom', endpoint: 'https://fixture.invalid', model: 'fixture',
        provider: { parse: async () => ok({
          intentKind: 'modify', confidence: 0.95, replyText: '好的',
          candidates: [{ title: '新标题', startExpression: '明天上午九点', location: '会议室', note: '带资料' }]
        }) }
      }
    }) })
    const create = (title: string, startAt: number, endAt: number) => {
      const result = harness.schedule.createEvent({ title, startAt, endAt, sourceModality: 'text' })
      if (!result.ok) throw new Error(result.error.code)
      return result.data.eventId
    }
    const eventId = create('原事项', at(2026, 11, 9, 14), at(2026, 11, 9, 17))
    const conflictId = create('后半段冲突', at(2026, 11, 10, 11), at(2026, 11, 10, 12))
    harness.store.write((draft) => { draft.session.lastEventId = eventId })
    const result = await harness.submit('改到明天上午九点，换新标题和会议室')
    expect(result).toMatchObject({ ok: true, data: { state: 'conflict', conflicts: [{ eventId: conflictId, title: '后半段冲突' }] } })
    expect(harness.store.session.pendingModification).toMatchObject({ eventId, patch: { title: '新标题', note: '带资料' } })
    const token = result.ok && result.data.parsePreview?.change?.token
    if (!token) throw new Error('缺少确认凭证')
    const confirmed = await harness.conversation.resolve({ kind: 'review_change', token, choice: 'apply' })
    expect(confirmed).toMatchObject({ ok: true, data: { state: 'idle', createdEventId: eventId } })
    expect(harness.store.snapshot().events).toHaveLength(2)
    expect(harness.schedule.findEvent(eventId)).toMatchObject({
      title: '新标题', startAt: at(2026, 11, 10, 9), endAt: at(2026, 11, 10, 12), location: '会议室', note: '带资料'
    })
  })

  it('改期卡与实际截止点一致，二次改期保留原时段长度，核对取消时也展示截止点', async () => {
    const harness = createHarness(at(2026, 11, 9, 10))
    const initial = harness.schedule.createEvent({
      title: '提交报告', startAt: at(2026, 11, 10, 15), endAt: at(2026, 11, 10, 16),
      isDeadlineOnly: true, deadlineAt: at(2026, 11, 10, 16), sourceModality: 'text'
    })
    if (!initial.ok) throw new Error(initial.error.code)
    harness.store.write(draft => { draft.session.lastEventId = initial.data.eventId })
    const change = await harness.submit('改到明天下午五点')
    if (!change.ok || !change.data.parsePreview?.change) throw new Error('缺少改期卡')
    expect(change.data.parsePreview.change.before).toContain('截止 11月10日 周二 16:00')
    expect(change.data.parsePreview.deadlineAt).toBe(at(2026, 11, 10, 17))
    await harness.conversation.resolve({ kind: 'review_change', choice: 'reschedule', token: change.data.parsePreview.change.token })
    const revised = await harness.conversation.resolve({ kind: 'supplement', text: '后天中午十二点' })
    if (!revised.ok || !revised.data.parsePreview?.change) throw new Error('缺少二次改期卡')
    expect(revised.data.parsePreview.deadlineAt).toBe(at(2026, 11, 11, 12))
    expect(harness.schedule.findEvent(initial.data.eventId)?.deadlineAt).toBe(at(2026, 11, 10, 16))
    const done = await harness.conversation.resolve({ kind: 'review_change', choice: 'apply', token: revised.data.parsePreview.change.token })
    expect(done).toMatchObject({ ok: true, data: { assistantMessage: { content: expect.stringContaining('截止 11月11日 周三 12:00') } } })
    expect(harness.schedule.findEvent(initial.data.eventId)).toMatchObject({
      startAt: at(2026, 11, 11, 11), endAt: at(2026, 11, 11, 12), deadlineAt: at(2026, 11, 11, 12)
    })
    expect(await harness.submit('取消最近的日程')).toMatchObject({
      ok: true, data: { parsePreview: { isDeadlineOnly: true, deadlineAt: at(2026, 11, 11, 12) } }
    })
  })

  it('批量确认保留其余冲突供逐个处理', async () => {
    const harness = createHarness(at(2026, 11, 9, 10))
    const startAt = at(2026, 11, 10, 9)
    const endAt = at(2026, 11, 10, 10)
    harness.schedule.createEvent({ title: '已存在的安排', startAt, endAt, sourceModality: 'text' })
    harness.store.write((draft) => {
      draft.session.state = 'candidate_select'
      draft.session.pendingCandidates = ['候选甲', '候选乙'].map((title) => ({
        title, startAt, endAt, sourceModality: 'text', originalText: title, missingFields: [], confidence: 0.9
      }))
    })
    expect(await harness.conversation.resolve({ kind: 'confirm_candidates', selectedIndexes: [0, 1] }))
      .toMatchObject({ ok: true, data: { state: 'conflict', parsePreview: { title: '候选甲' } } })
    expect(await harness.conversation.resolve({ kind: 'conflict_decision', choice: 'abandon' }))
      .toMatchObject({ ok: true, data: { state: 'conflict', parsePreview: { title: '候选乙' } } })
    expect(await harness.conversation.resolve({ kind: 'conflict_decision', choice: 'create_anyway' }))
      .toMatchObject({ ok: true, data: { state: 'idle' } })
    expect(harness.store.snapshot().events.map((event) => event.title)).toEqual(['已存在的安排', '候选乙'])
  })

  it('批量部分失败时保存一致的会话状态，成功列表只包含真正写入的事项', async () => {
    const harness = createHarness(at(2026, 11, 9, 10))
    const startAt = at(2026, 11, 10, 9)
    const endAt = at(2026, 11, 10, 10)
    harness.schedule.createEvent({ title: '重复事项', startAt, endAt, sourceModality: 'text' })
    harness.store.write((draft) => {
      draft.session.state = 'candidate_select'
      draft.session.pendingCandidates = [
        { title: '重复事项', startAt, endAt },
        { title: '成功事项', startAt: endAt, endAt: endAt + 3600_000 },
        { title: '失败事项', startAt: endAt, endAt: startAt }
      ].map((item) => ({ ...item, sourceModality: 'text', originalText: item.title, missingFields: [], confidence: 0.9 }))
    })
    const result = await harness.conversation.resolve({ kind: 'confirm_candidates', selectedIndexes: [0, 1, 2] })
    if (!result.ok) throw new Error(result.error.code)
    expect(result.data.state).toBe('failed')
    expect(harness.store.session.state).toBe(result.data.state)
    expect(result.data.assistantMessage.content).toContain('已安排 1 项')
    expect(result.data.assistantMessage.content).toContain('成功事项')
    expect(result.data.assistantMessage.content).toContain('1 项已存在')
    expect(result.data.assistantMessage.content).toContain('1 项未写入')
    expect(result.data.assistantMessage.content).not.toMatch(/重复事项|失败事项/)
  })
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

describe('本地图片和单句多日程', () => {
  it('QuickCapture 图片保留结构化通知卡的标题、地点与备注', async () => {
    const harness = createHarness(at(2026, 12, 11, 10), { access: baseAccess({
      vision: { kind: 'ready', presetId: 'custom', endpoint: 'local', model: 'ocr',
        provider: { extract: async () => ok({ text: '主题：开题答辩\n时间：明天下午3点\n地点：A302\n备注：带纸质材料' }) } },
      text: { kind: 'ready', presetId: 'custom', endpoint: 'local', model: 'rules',
        provider: { parse: async (request: ParseRequest) => ok(parseLocalAttachment(request)) } }
    }) })
    const result = await harness.conversation.submit({
      modality: 'image', clientMessageId: 'quick-card', parts: [imagePart(harness)], attachment: { name: 'card.png' }
    })
    expect(result.ok).toBe(true)
    const [event] = harness.store.snapshot().events
    expect(event).toMatchObject({ title: '开题答辩', location: 'A302', note: '备注：带纸质材料' })
  })

  it('拆分同句安排，候选保留各自的日期和结束时刻', async () => {
    const harness = createHarness(at(2026, 12, 11, 10))
    const result = await harness.submit('明天9:00-10:30 晨会，下午14:00-15:00 评审')
    if (!result.ok) throw new Error(result.error.code)
    expect(result.data.state).toBe('candidate_select')
    expect((await harness.conversation.resolve({ kind: 'confirm_candidates', selectedIndexes: [0, 1] })).ok).toBe(true)
    expect(harness.store.snapshot().events.map(event => [event.startAt, event.endAt])).toEqual([
      [at(2026, 12, 12, 9), at(2026, 12, 12, 10, 30)],
      [at(2026, 12, 12, 14), at(2026, 12, 12, 15)]
    ])
  })
})
