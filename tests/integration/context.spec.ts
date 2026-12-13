import { describe, expect, it } from 'vitest'
import { ok, type Result } from '@shared/result'
import type { ParseRequest, ParseResult } from '@main/providers/types'
import { LocalTextProvider, type ResolvedAccess } from '@main/ai/provider-resolver'
import { at, createHarness } from '../helpers/harness'

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

describe('本地日历问答', () => {
  const local: ResolvedAccess = {
    revision: 1, status: 'custom',
    text: { kind: 'ready', presetId: 'custom', actualPresetId: 'local', endpoint: 'local',
      model: 'rules', provider: new LocalTextProvider() },
    vision: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' },
    asr: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' }
  }

  it('查询会检查第七条和下周的日程，跨日、截止和空闲时间按实际情况回复', async () => {
    const h = createHarness(at(2026, 11, 9, 10), { access: local })
    const add = (title: string, startAt: number, endAt: number, deadlineAt?: number) => {
      const res = h.schedule.createEvent({ title, startAt, endAt, sourceModality: 'text',
        ...(deadlineAt ? { isDeadlineOnly: true, deadlineAt } : {}) }, { allowConflict: true })
      expect(res.ok, title).toBe(true)
    }
    for (let i = 0; i < 6; i++) add('活动' + i, at(2026, 11, 9, 11 + i), at(2026, 11, 9, 12 + i))
    add('夜间值班', at(2026, 11, 9, 23, 30), at(2026, 11, 10, 1))
    add('提交报告', at(2026, 11, 10, 9), at(2026, 11, 10, 10), at(2026, 11, 10, 15))
    add('研讨会', at(2026, 11, 18, 14), at(2026, 11, 18, 16))
    add('实验课', at(2026, 11, 19, 9), at(2026, 11, 19, 11))
    const ask = async (text: string) => {
      const response = await h.submit(text)
      if (!response.ok) throw new Error(response.error.code)
      expect(response.data.state).toBe('idle')
      return response.data.assistantMessage.content
    }
    const tomorrow = await ask('明天有什么安排？')
    expect(tomorrow).toContain('23:30 至 11月10日 周二 01:00')
    expect(tomorrow).toContain('提交报告（截止 11月10日 周二 15:00）')
    expect(await ask('明天上午有什么安排')).not.toContain('提交报告')
    expect(await ask('明天下午有什么安排')).not.toContain('夜间值班')
    expect(await ask('下周有什么安排')).toContain('共有 2 项')
    const wednesday = await ask('下周三有什么安排')
    expect(wednesday).toContain('研讨会')
    expect(wednesday).not.toContain('实验课')
    expect(await ask('下周三下午三点有空吗')).toContain('研讨会')
    expect(await ask('下周三下午四点有空吗')).toContain('没有找到冲突')
    expect(await ask('下周四有空吗')).toContain('实验课')
    expect(await ask('下周四上午有空吗')).toContain('实验课')
    expect(await ask('明天下午有没有空')).toContain('没有找到冲突')
    expect(await ask('明天凌晨有空吗')).toContain('夜间值班')
    expect(await ask('帮我看看下周三的日程')).toContain('研讨会')
    expect(h.store.snapshot().events).toHaveLength(10)
  })

  it('云端对话沿用原有上下文范围', async () => {
    let captured: ParseRequest | undefined
    const h = createHarness(at(2026, 11, 9, 10), { access: capturingAccess(request => { captured = request }) })
    h.schedule.createEvent({ title: '下周实验课', startAt: at(2026, 11, 19, 9), endAt: at(2026, 11, 19, 10), sourceModality: 'text' })
    await h.submit('下周有什么安排')
    expect(captured?.conversationContext?.schedule).toEqual([])
    expect(JSON.stringify(captured)).not.toContain('下周实验课')
  })
})

function capturingAccess(
  capture: (request: ParseRequest) => void,
  summarizeConversation?: () => Promise<Result<string>>
): ResolvedAccess {
  return {
    revision: 1,
    status: 'custom',
    text: {
      kind: 'ready',
      presetId: 'custom',
      actualPresetId: 'deepseek',
      presetName: 'DeepSeek',
      endpoint: 'https://example.invalid',
      model: 'deepseek-chat',
      provider: {
        ...(summarizeConversation ? { summarizeConversation } : {}),
        parse: async (request: ParseRequest): Promise<Result<ParseResult>> => {
          capture(request)
          return ok({
            intentKind: 'chitchat',
            candidates: [],
            replyText: '收到。',
            confidence: 0.9
          })
        }
      }
    },
    vision: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' },
    asr: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' }
  }
}

describe('长上下文装配', () => {
  it('生成摘要时删除中间消息会丢弃旧提纲，即使最后一条消息还在', async () => {
    let finish!: (result: Result<string>) => void
    const response = new Promise<Result<string>>((resolve) => { finish = resolve })
    const harness = createHarness(at(2026, 11, 9, 10), {
      access: capturingAccess(() => undefined, () => response)
    })
    harness.store.write((draft) => {
      draft.messages = Array.from({ length: 6 }, (_, index) => ({
        messageId: `summary-${index}`, role: 'user', content: `消息 ${index}`,
        modality: 'text', status: 'parsed', createdAt: harness.now()
      }))
    })
    const running = harness.summary.maybeUpdate()
    expect(harness.conversation.removeMessage('summary-2').ok).toBe(true)
    finish(ok('包括已删除消息的摘要'))
    await running
    expect(harness.summary.summary()).toBeUndefined()
    expect(harness.conversation.history().at(-1)?.messageId).toBe('summary-5')
  })

  it('多次滚动摘要累计覆盖消息数', async () => {
    const harness = createHarness(at(2026, 11, 9, 10))
    for (let index = 0; index < 6; index += 1) {
      await harness.submit(`你好${'！'.repeat(index + 1)}`)
    }
    expect(harness.summary.summary()?.messageCount).toBe(12)
  })
  it('对话积累后生成滚动摘要', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    await harness.submit('你好')
    await harness.submit('今天有点忙')
    await harness.submit('晚点再安排')
    await tick()
    const summary = harness.summary.summary()
    expect(summary?.text).toBeTruthy()
    expect(summary?.messageCount).toBeGreaterThanOrEqual(6)
    expect(summary?.coversUntil).toBeTruthy()
  })

  it('装配摘要、相关记忆、目标与未来日程，并控制预算', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    await harness.submit('你好')
    await harness.submit('今天有点忙')
    await harness.submit('晚点再安排')
    await tick()
    harness.memories.add('我喜欢把会议安排在上午', 'preference', 'user')
    harness.goals.create({
      title: '论文初稿',
      instruction: '跟进写作进度',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    harness.schedule.createEvent(
      {
        title: '项目评审',
        startAt: at(2026, 11, 10, 10, 0),
        endAt: at(2026, 11, 10, 11, 0),
        sourceModality: 'text'
      },
      { allowConflict: true }
    )
    const context = harness.context.build(undefined, '明天上午的会议')
    expect(context.summary).toBeTruthy()
    expect(context.memories.some((item) => item.content.includes('会议'))).toBe(true)
    expect(context.goals.some((goal) => goal.title === '论文初稿')).toBe(true)
    expect(context.schedule.some((item) => item.title === '项目评审')).toBe(true)
    expect(JSON.stringify(context).length).toBeLessThan(6_000)
  })

  it('对话请求会把装配后的上下文传给模型', async () => {
    let captured: ParseRequest | undefined
    const harness = createHarness(at(2026, 11, 9, 10, 0), {
      access: capturingAccess((request) => {
        captured = request
      })
    })
    harness.memories.add('我喜欢把会议安排在上午', 'preference', 'user')
    harness.goals.create({
      title: '论文进度',
      instruction: '检查写作',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    await harness.submit('明天上午的会议怎么安排？')
    expect(captured?.conversationContext).toBeDefined()
    expect(
      captured?.conversationContext?.memories.some((item) => item.content.includes('会议'))
    ).toBe(true)
    expect(captured?.conversationContext?.goals.some((goal) => goal.title === '论文进度')).toBe(true)
  })

  it('从对话中自动学习记忆', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    await harness.submit('请记住：我喜欢把会议安排在上午')
    await tick()
    const list = harness.memories.list()
    expect(list.some((item) => item.content.includes('会议'))).toBe(true)
    expect(list.find((item) => item.content.includes('会议'))?.source).toBe('auto')
  })
})
