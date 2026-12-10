import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppContext } from '../../src/main/app-context'
import type { MindEventNotice } from '@shared/mind/types'
import { DAY_MS } from '@shared/time-kit'
import { at } from '../helpers/harness'

describe('MindService end-to-end cognitive flows', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('triggers Serendipity collision and Ambient Crystallization across fragments', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-mind-crystal-'))
    dirs.push(dir)

    let now = at(2026, 3, 1, 15, 0)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })
    const events: MindEventNotice[] = []
    ctx.events.on('mind-event', (notice: MindEventNotice) => events.push(notice))

    // Day 0: drop a design thought
    await ctx.mind.dropFragment({
      text: '设计思路：向量索引切片检索时可以加入时间衰减权重'
    })

    // Month later: drop a related bug/struggle -> Serendipity Engine sparks!
    now = at(2026, 4, 2, 11, 0)
    await ctx.mind.dropFragment({
      text: '今天排查向量索引切片检索准确率下降，报错卡住了'
    })
    expect(events.some((e) => e.kind === 'serendipity')).toBe(true)
    expect(ctx.mind.view().activeSparks).toHaveLength(1)

    // Drop a 3rd converging fragment -> Darkroom develops a Crystal Card!
    now = at(2026, 4, 2, 16, 30)
    await ctx.mind.dropFragment({
      text: '总结一下向量索引切片与时间衰减加权的检索重构方案'
    })
    const view = ctx.mind.view()
    expect(view.crystals.length).toBeGreaterThanOrEqual(1)
    expect(events.some((e) => e.kind === 'crystal')).toBe(true)
    expect(view.fragments.some((f) => Boolean(f.crystalId))).toBe(true)
  })

  it('silently collects micro-wins from conversation and delivers handwritten rescue note only during distress', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-mind-rescue-'))
    dirs.push(dir)

    let now = at(2026, 3, 20, 20, 0)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })
    const events: MindEventNotice[] = []
    ctx.events.on('mind-event', (notice: MindEventNotice) => events.push(notice))

    // Normal win mentioned in conversation -> recorded silently, ZERO rescue popup
    await ctx.conversation.submit({
      clientMessageId: 'msg-win-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '今天终于把同步协议的大 bug 彻底修好了，测试全部跑通' }]
    })
    expect(ctx.mind.view().winCount).toBe(1)
    expect(ctx.mind.view().activeRescue).toBeUndefined()
    expect(events.some((e) => e.kind === 'rescue')).toBe(false)

    // Days later, user feels overwhelmed -> handwritten rescue note surfaces the old evidence
    now += 15 * DAY_MS
    await ctx.conversation.submit({
      clientMessageId: 'msg-distress-1',
      modality: 'text',
      parts: [{ kind: 'text', text: '好崩溃啊，卡死了完全搞不定，感觉自己好没用' }]
    })

    const rescued = ctx.mind.view().activeRescue
    expect(rescued).toBeDefined()
    expect(rescued?.evidenceExcerpt).toContain('修好了')
    expect(events.some((e) => e.kind === 'rescue')).toBe(true)
  })

  it('generates end-of-day Kickoff Pack at configured time once per day', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-mind-kickoff-'))
    dirs.push(dir)

    let now = at(2026, 4, 15, 20, 10)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })

    await ctx.mind.dropFragment({ text: '今天搞定了音频流切片合并' })
    await ctx.mind.dropFragment({ text: 'WebSocket 心跳超时的报错明天还要继续查' })

    // Too early for 21:30 kickoff
    expect(await ctx.mind.runDueKickoff(now)).toBe(false)

    now = at(2026, 4, 15, 21, 35)
    expect(await ctx.mind.runDueKickoff(now)).toBe(true)
    expect(await ctx.mind.runDueKickoff(now + 60_000)).toBe(false)

    const pack = ctx.mind.view().latestKickoff
    expect(pack).toBeDefined()
    expect(pack?.solved[0]).toContain('音频流')
    expect(pack?.stuckAt[0]).toContain('WebSocket')
    expect(pack?.firstStep.length).toBeGreaterThan(5)
  })
})
