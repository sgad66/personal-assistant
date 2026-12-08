import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MIND_SETTINGS,
  buildLocalKickoffPack,
  classifyFragment,
  composeRescueNote,
  detectCrystals,
  detectDistressSignal,
  extractMicroWinFromText,
  extractSemanticTokens,
  findSerendipitySparks,
  isKickoffDue,
  selectRescueWin
} from '@shared/mind/engine'
import type { MindFragment } from '@shared/mind/types'
import { DAY_MS, MINUTE_MS } from '@shared/time-kit'
import { at } from '../helpers/harness'

function makeFrag(id: string, text: string, createdAt: number): MindFragment {
  const cls = classifyFragment(text)
  return {
    fragmentId: id,
    kind: cls.kind,
    content: text,
    tokens: extractSemanticTokens(text),
    polarity: cls.polarity,
    source: 'darkroom',
    createdAt,
    x: 0.3,
    y: 0.4,
    hue: cls.hue
  }
}

describe('mind engine pure semantics', () => {
  it('extracts Chinese, camelCase technical words, and URL tokens', () => {
    const tokens = extractSemanticTokens(
      '参考 https://docs.example.dev/webhook-retry 用指数退避队列 handleRetryQueue'
    )
    expect(tokens).toContain('webhook')
    expect(tokens).toContain('retry')
    expect(tokens).toContain('队列')
    expect(tokens).toContain('handle')
  })

  it('stitches older design ideas with newer related errors and avoids duplicates', () => {
    const monthAgo = at(2026, 3, 1, 14, 0)
    const today = at(2026, 4, 5, 16, 20)
    const older = makeFrag('f-old', '设计思路：Webhook 重试可以用幂等键和指数退避队列', monthAgo)
    const newer = makeFrag('f-new', 'Webhook 回调一直报错超时导致重复处理，卡住了', today)

    const sparks = findSerendipitySparks([older, newer], [], today)
    expect(sparks).toHaveLength(1)
    expect(sparks[0]?.olderAgeLabel).toBe('上个月')
    expect(sparks[0]?.olderFragmentId).toBe('f-old')
    expect(sparks[0]?.newerFragmentId).toBe('f-new')

    // Second pass with existing sparks produces zero duplicates
    const dupes = findSerendipitySparks([older, newer], sparks, today)
    expect(dupes).toHaveLength(0)
  })

  it('crystallizes only when 3+ related un-crystallized fragments converge', () => {
    const t0 = at(2026, 4, 15, 10, 0)
    const two = [
      makeFrag('c1', '移动端离线缓存同步怎么处理冲突比较优雅', t0),
      makeFrag('c2', '在考虑移动端离线缓存与增量游标对齐的设计方案', t0 + 10 * MINUTE_MS)
    ]
    expect(detectCrystals(two, [], t0 + 20 * MINUTE_MS)).toHaveLength(0)

    const three = [
      ...two,
      makeFrag('c3', '如果离线缓存超过版本上限需要重放日志', t0 + 30 * MINUTE_MS)
    ]
    const crystals = detectCrystals(three, [], t0 + 40 * MINUTE_MS)
    expect(crystals).toHaveLength(1)
    expect(crystals[0]?.fragmentIds).toHaveLength(3)
    expect(crystals[0]?.synthesis).toContain('你最近一直在思考这件事')
  })

  it('silently collects concrete micro-wins while rejecting negated/distressed phrasing', () => {
    const now = at(2026, 4, 15, 18, 0)
    expect(extractMicroWinFromText('今天终于把这个棘手的内存泄漏修好了', 'conversation', now)?.category).toBe(
      'breakthrough'
    )
    expect(extractMicroWinFromText('设计方案被导师表扬夸写得清晰', 'conversation', now)?.category).toBe(
      'praise'
    )
    expect(extractMicroWinFromText('下班路上拍到的晚霞好美，很治愈', 'darkroom', now)?.category).toBe(
      'moment'
    )

    // Negated or hopeless phrases must NEVER be stored as wins
    expect(extractMicroWinFromText('这个 bug 还是没搞定好崩溃', 'conversation', now)).toBeUndefined()
    expect(extractMicroWinFromText('完全解决不了太难了', 'conversation', now)).toBeUndefined()
  })

  it('detects distress signals and picks older micro-win for handwritten rescue note', () => {
    const oldWinTime = at(2026, 1, 10, 21, 0)
    const recentWinTime = at(2026, 4, 14, 18, 0)
    const now = at(2026, 4, 15, 23, 30)

    expect(detectDistressSignal('今天好崩溃感觉自己真笨做不到', [], now)).toBe('mood_tone')
    expect(detectDistressSignal('还在报错一直卡住好烦', [], now)).toBe('late_night_strain')
    expect(
      detectDistressSignal(
        '又报错打不开',
        [at(2026, 4, 15, 15, 10), at(2026, 4, 15, 15, 18)],
        at(2026, 4, 15, 15, 22)
      )
    ).toBe('rapid_frustration')

    const wRecent = extractMicroWinFromText('今天跑通了单元测试', 'conversation', recentWinTime)!
    const wOld = extractMicroWinFromText('当年熬夜把架构重构搞定了', 'conversation', oldWinTime)!
    const chosen = selectRescueWin([wRecent, wOld], now)
    expect(chosen?.winId).toBe(wOld.winId)

    const note = composeRescueNote(chosen!, 'mood_tone', now)
    expect(note.handwrittenNote).toContain('上个月')
    expect(note.evidenceExcerpt).toContain('架构重构')
  })

  it('triggers and builds end-of-day kickoff pack at configured evening clock', () => {
    const before = at(2026, 4, 15, 21, 0)
    const due = at(2026, 4, 15, 21, 35)
    expect(isKickoffDue(DEFAULT_MIND_SETTINGS, undefined, before)).toBe(false)
    expect(isKickoffDue(DEFAULT_MIND_SETTINGS, undefined, due)).toBe(true)
    expect(isKickoffDue(DEFAULT_MIND_SETTINGS, '2026-04-15', due)).toBe(false)

    const frags = [
      makeFrag('k1', '终于把渲染卡顿问题修好了', due - 3 * 60 * MINUTE_MS),
      makeFrag('k2', 'WebSocket 重连 token 过期还有报错卡住', due - MINUTE_MS)
    ]
    const pack = buildLocalKickoffPack('2026-04-15', [], frags, [], [], due + DAY_MS * 0)
    expect(pack.solved[0]).toContain('渲染卡顿')
    expect(pack.stuckAt[0]).toContain('WebSocket')
    expect(pack.firstStep.length).toBeGreaterThan(6)
  })
})
