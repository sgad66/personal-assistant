import { describe, expect, it } from 'vitest'
import { readCompletions, readOpenGoals } from '@main/services/completions'
import { DataStore } from '@main/storage/data-store'
import { collectCompletions, achievementsFor } from '@renderer/profile/achievements'
import { habitHistory, toggleHabitState } from '@renderer/home-layout'
import { at, createHarness } from '../helpers/harness'

const now = at(2026, 3, 12, 9)

describe('个人造物与时间地质', () => {
  it('从所有周取已完成的日程，编辑说明不改完成时刻，撤销、取消和重启后与来源一致', () => {
    const h = createHarness(now)
    const created = h.schedule.createEvent({
      sourceModality: 'text', title: '值班', startAt: at(2026, 6, 1, 8), endAt: at(2026, 6, 1, 11)
    })
    if (!created.ok) throw new Error(created.error.code)
    const id = created.data.eventId
    const read = () => readCompletions(new DataStore({ initial: h.store.snapshot() }).snapshot())
    expect(read()).toEqual([])
    h.schedule.setFeedback(id, { status: 'done', note: '' })
    h.advance(9000)
    h.schedule.setFeedback(id, { status: 'done', note: '仅保存在日程中' })
    expect(read()).toEqual([{ id: 'event:' + id, title: '值班', source: '日程', at: now, minutes: 180 }])
    h.schedule.setFeedback(id, { status: 'partial', note: '' })
    expect(read()).toEqual([])
    h.schedule.setFeedback(id, { status: 'done', note: '' })
    expect(read()[0].at).toBe(h.now())
    h.schedule.cancelEvent(id)
    expect(read()).toEqual([])
  })

  it('只收录完成的目标，撤回一步就消失', () => {
    const h = createHarness(now)
    const created = h.goals.create({ title: '研究', instruction: '检查进度', cadence: 'daily', steps: ['选题', '实验', '整理', '投稿'] })
    if (!created.ok) throw new Error(created.error.code)
    const goalId = created.data.goalId
    const read = () => achievementsFor(readCompletions(h.store.snapshot()), {}, '')
    const open = () => readOpenGoals(h.store.snapshot())
    for (let index = 0; index < 4; index++) {
      expect(read()).toEqual([])
      expect(open()).toEqual([{ id: goalId, title: '研究', progress: index * 25 }])
      h.advance(300)
      h.goals.setStep({ goalId, stepIndex: index, done: true })
    }
    expect(read()).toMatchObject([{ title: '研究', kind: '目标', level: '挑战', at: h.now() }])
    expect(open()).toEqual([])
    h.goals.setStep({ goalId, stepIndex: 0, done: false })
    expect(read()).toEqual([])
    expect(open()).toEqual([{ id: goalId, title: '研究', progress: 75 }])
  })

  it('同名但不同 ID 的任务独立，去除关联日程和示例，缺日期不伪造，支持按年筛选与自评', () => {
    const rows = collectCompletions(
      [{ id: 'event:e', title: '取件', source: '日程', errandIds: ['a'], at: now }],
      [{ id: 'a', title: '取件', done: true, completedAt: now }, { id: 'b', title: '取件', done: false },
        { id: 'c', title: '交稿', done: true }],
      [{ id: 's', title: '取件', planetKey: 'e', createdAt: now, doneAt: now + 100 }],
      [{ id: 'x', title: '一', createdAt: now, sample: true, doneAt: now },
        { id: 'y', title: '二', createdAt: now, doneAt: now - 10, estimatedMinutes: 75 }], [], null)
    expect(rows.map(row => row.id)).toEqual(['task:c', 'asteroid:y', 'task:a', 'satellite:s'])
    expect(achievementsFor(rows, {}, '2026').map(row => row.kind)).toEqual(['大事', '小事', '小事'])
    expect(achievementsFor(rows, { 'task:a': { kind: '大事', level: '挑战', category: '工作' } }, '2026-03')[1].level).toBe('挑战')
    expect(achievementsFor(rows, {}, '2025')).toEqual([])
  })

  it('习惯打卡跨日保留，兼容旧版，撤销只影响当天', () => {
    const old = JSON.stringify({ date: '2026-01-01', done: ['read'] })
    const next = toggleHabitState(old, 'read', '2026-01-02')
    expect(Object.keys(habitHistory(next))).toHaveLength(2)
    expect(habitHistory(toggleHabitState(next, 'read', '2026-01-02'))).toEqual({ '2026-01-01:read': null })
  })
})
