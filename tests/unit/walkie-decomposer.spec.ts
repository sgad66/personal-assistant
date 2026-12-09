import { describe, expect, it } from 'vitest'
import { WALKIE_DEMO_SAMPLES, decomposeWalkieSpeech } from '@shared/capture/walkie-decomposer'

describe('长按空格对讲机实时拆解', () => {
  it('一句话可同时拆出日程、娱乐、待办 3 个气泡并指向对应区域', () => {
    const refTime = new Date(2026, 11, 7, 10, 0, 0, 0).getTime()
    const result = decomposeWalkieSpeech(WALKIE_DEMO_SAMPLES[0]!, refTime)

    expect(result.bubbles).toHaveLength(3)
    const schedule = result.bubbles.find((b) => b.category === 'schedule')
    const leisure = result.bubbles.find((b) => b.category === 'leisure')
    const todo = result.bubbles.find((b) => b.category === 'todo')

    expect(schedule).toBeDefined()
    expect(schedule?.targetPage).toBe('week')
    expect(schedule?.title).toContain('项目评审会')
    expect(schedule?.startAt).toBeDefined()

    expect(leisure).toBeDefined()
    expect(leisure?.targetPage).toBe('home')
    expect(leisure?.title).toContain('英雄联盟')

    expect(todo).toBeDefined()
    expect(todo?.targetPage).toBe('goals')
    expect(todo?.title).toContain('快递')
  })

  it('空字符串返回空气泡列表', () => {
    const empty = decomposeWalkieSpeech('   ')
    expect(empty.bubbles).toHaveLength(0)
  })
})
