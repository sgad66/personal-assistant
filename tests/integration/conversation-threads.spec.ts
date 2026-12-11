import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ok, type Result } from '@shared/result'
import type { ParseRequest, ParseResult } from '@main/providers/types'
import type { ResolvedAccess } from '@main/ai/provider-resolver'
import { createAppContext } from '@main/app-context'
import { resetLocalRecords } from '@main/services/reset-local-records'
import { at, createHarness } from '../helpers/harness'

function tick(ms = 25): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('多对话集成流程', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('开启新对话后上下文隔离（清空 recent/summary），但保留日程、目标和长期记忆，且可切换回旧对话', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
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

    await harness.submit('你好')
    await harness.submit('今天有点忙')
    await harness.submit('晚点再安排会议')
    await tick()

    expect(harness.summary.summary()?.text).toBeTruthy()
    expect(harness.conversation.history(100).length).toBeGreaterThanOrEqual(6)

    const started = await harness.conversation.startNewConversation()
    expect(started.ok).toBe(true)
    if (!started.ok || !started.data.archivedConversationId) return
    const archivedId = started.data.archivedConversationId

    expect(harness.conversation.history(100)).toEqual([])
    const freshCtx = harness.context.build(undefined, '明天上午的会议')
    expect(freshCtx.recent).toEqual([])
    expect(freshCtx.summary).toBeUndefined()
    expect(freshCtx.memories.some((item) => item.content.includes('会议'))).toBe(true)
    expect(freshCtx.goals.some((goal) => goal.title === '论文初稿')).toBe(true)
    expect(freshCtx.schedule.some((item) => item.title === '项目评审')).toBe(true)

    const switched = await harness.conversation.switchConversation(archivedId)
    expect(switched.ok).toBe(true)
    if (!switched.ok) return
    expect(switched.data.messages.length).toBeGreaterThanOrEqual(6)
    expect(harness.conversation.history(100).length).toBeGreaterThanOrEqual(6)

    const restoredCtx = harness.context.build(undefined, '明天上午的会议')
    expect(restoredCtx.summary).toBeTruthy()
    expect(restoredCtx.recent.length).toBeGreaterThan(0)
  })

  it('后台滚动摘要未完成前开启新对话，延迟完成的旧摘要不会污染新对话', async () => {
    let releaseSummary: (() => void) | undefined
    const summaryGate = new Promise<void>((resolve) => {
      releaseSummary = resolve
    })

    const access: ResolvedAccess = {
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
          parse: async (_request: ParseRequest): Promise<Result<ParseResult>> =>
            ok({
              intentKind: 'chitchat',
              candidates: [],
              replyText: '收到。',
              confidence: 0.9
            }),
          summarizeConversation: async (): Promise<Result<string>> => {
            await summaryGate
            return ok('旧对话的迟到摘要')
          }
        }
      },
      vision: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' },
      asr: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' }
    }

    const harness = createHarness(at(2026, 11, 9, 10, 0), { access })
    await harness.submit('第一轮')
    await harness.submit('第二轮')
    await harness.submit('第三轮')
    await tick(10)

    const started = await harness.conversation.startNewConversation()
    expect(started.ok).toBe(true)

    releaseSummary?.()
    await tick(30)

    expect(harness.summary.summary()).toBeUndefined()
    expect(harness.conversation.history(100)).toEqual([])
  })

  it('resetLocalRecords 会清空当前对话与全部已归档历史对话', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-reset-threads-'))
    dirs.push(dir)
    const now = at(2026, 6, 10, 10, 0)
    const ctx = createAppContext({ userDataDir: dir, clock: () => now })

    await ctx.conversation.submit({
      clientMessageId: 'msg-thread-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '旧对话消息' }]
    })
    const newRes = await ctx.conversation.startNewConversation()
    expect(newRes.ok).toBe(true)

    await ctx.conversation.submit({
      clientMessageId: 'msg-thread-2',
      modality: 'text',
      parts: [{ kind: 'text', text: '当前对话消息' }]
    })

    expect(ctx.store.snapshot().conversations).toHaveLength(1)
    expect(ctx.store.snapshot().messages.length).toBeGreaterThanOrEqual(2)

    const reset = resetLocalRecords(ctx)
    expect(reset.ok).toBe(true)
    if (!reset.ok) return

    expect(reset.data.clearedMessages).toBeGreaterThanOrEqual(4)
    const snap = ctx.store.snapshot()
    expect(snap.messages).toEqual([])
    expect(snap.conversations).toEqual([])
    expect(snap.activeConversationId).toBeUndefined()
  })
})
