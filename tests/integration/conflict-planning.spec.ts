import { expect, it } from 'vitest'
import type { ConversationTurn } from '@shared/ipc-contracts'
import type { Result } from '@shared/result'
import { at, createHarness, type Harness } from '../helpers/harness'

const time = (hour: number, minute = 0, day = 10) => at(2026, 11, day, hour, minute)

function create(h: Harness, title: string, startAt: number, endAt: number, allowConflict = false) {
  const result = h.schedule.createEvent({ title, startAt, endAt, sourceModality: 'text' }, { allowConflict })
  if (!result.ok) throw new Error(result.error.code)
  return result.data.eventId
}

function plan(result: Result<ConversationTurn>) {
  if (!result.ok) throw new Error(result.error.code)
  const preview = result.data.parsePreview?.conflictPlan
  if (!preview) throw new Error(result.data.assistantMessage.content)
  expect(result.data.state).toBe('conflict')
  return preview
}

it('优先保留已有安排，跳过过窄空档，收到文字确认才写入', async () => {
  const h = createHarness(time(10, 0, 9))
  const priority = create(h, '设计评审', time(15), time(16))
  create(h, '资料整理', time(17), time(18))
  expect(plan(await h.submit('明天下午三点半到四点半开会'))).toMatchObject({ keepExisting: true, keepProposed: true })
  const proposed = plan(await h.submit('先处理设计评审'))
  expect(proposed.suggestion).toMatchObject({ slot: { startAt: time(18, 10), endAt: time(19, 10) } })
  expect(h.store.snapshot().events).toHaveLength(2)
  const next = plan(await h.submit('换个时间'))
  expect(next.suggestion?.slot).toEqual({ startAt: time(19, 10), endAt: time(20, 10) })
  const saved = await h.submit('合适')
  expect(saved).toMatchObject({ ok: true, data: { state: 'idle' } })
  const db = h.store.snapshot()
  expect(db.events).toHaveLength(3)
  expect(db.events.find(event => event.eventId === priority)).toMatchObject({ startAt: time(15), endAt: time(16) })
  expect(db.events[2]).toMatchObject({ startAt: time(19, 10), endAt: time(20, 10), hasConflict: false })
  expect(db.reminders.find(item => item.eventId === db.events[2]!.eventId)).toMatchObject({ plannedAt: time(19), handled: false })
})

it('优先保留本次时段，空档失效时重新提议，确认后一起更新日程与提醒', async () => {
  const h = createHarness(time(10, 0, 9))
  const eventId = create(h, '设计评审', time(15), time(16))
  const priority = plan(await h.submit('明天下午三点半到四点半开会'))
  const proposed = plan(await h.conversation.resolve({ kind: 'plan_conflict', token: priority.token, choice: 'proposed' }))
  expect(proposed.suggestion?.slot).toEqual({ startAt: time(16, 40), endAt: time(17, 40) })
  create(h, '临时碰头', time(17), time(17, 30))
  const apply = { kind: 'plan_conflict', token: proposed.token, choice: 'apply' } as const
  const revised = plan(await h.conversation.resolve(apply))
  expect(revised.suggestion?.slot).toEqual({ startAt: time(17, 40), endAt: time(18, 40) })
  expect(h.store.snapshot().events).toHaveLength(2)
  expect(h.schedule.findEvent(eventId)?.startAt).toBe(time(15))
  expect(await h.conversation.resolve(apply)).toMatchObject({ ok: false, error: { code: 'E_SESSION_STATE_MISMATCH' } })
  expect(await h.conversation.resolve({ ...apply, token: revised.token })).toMatchObject({ ok: true, data: { state: 'idle' } })
  const db = h.store.snapshot()
  expect(db.events).toHaveLength(3)
  expect(db.events[2]).toMatchObject({ startAt: time(15, 30), endAt: time(16, 30), hasConflict: false })
  expect(h.schedule.findEvent(eventId)).toMatchObject({ startAt: time(17, 40), endAt: time(18, 40), hasConflict: false })
  expect(db.reminders.filter(item => item.eventId === eventId)).toMatchObject([
    { plannedAt: time(14, 50), handled: true }, { plannedAt: time(17, 30), handled: false }
  ])
})

it('排期建议未确认时询问短时待办，不能误改日程或继续使用旧确认卡', async () => {
  const h = createHarness(time(10, 0, 9))
  create(h, '设计评审', time(15), time(16))
  plan(await h.submit('明天下午三点半到四点半开会'))
  const pending = plan(await h.submit('先处理设计评审'))
  expect(pending.suggestion).toBeDefined()
  const before = h.store.snapshot()
  const result = await h.conversation.submit({
    ...h.envelope('还有 15 分钟，我现在只有手机'),
    quickTask: { title: '回复邮件', step: '确认参会时间', minutes: 5 }
  })
  expect(result).toMatchObject({
    ok: true, data: { state: 'idle', assistantMessage: { content: expect.stringContaining('确认参会时间') } }
  })
  expect(await h.conversation.resolve({ kind: 'plan_conflict', token: pending.token, choice: 'apply' }))
    .toMatchObject({ ok: false, error: { code: 'E_SESSION_STATE_MISMATCH' } })
  expect(h.store.snapshot()).toMatchObject({ events: before.events, reminders: before.reminders })
})

it('处理两个已保存的日程，保持记录身份并清除双方冲突标记', async () => {
  const h = createHarness(time(10, 0, 9))
  const first = create(h, '设计评审', time(15), time(16))
  const second = create(h, '课程答疑', time(15, 30), time(16, 30), true)
  expect(plan(await h.submit('处理日程冲突')).keepProposed).toBe(true)
  plan(await h.submit('优先保留本次时段'))
  expect(await h.submit('合适')).toMatchObject({ ok: true, data: { state: 'idle' } })
  expect(h.store.snapshot().events).toHaveLength(2)
  expect(h.schedule.findEvent(first)).toMatchObject({ startAt: time(15), hasConflict: false })
  expect(h.schedule.findEvent(second)).toMatchObject({ startAt: time(16, 10), endAt: time(17, 10), hasConflict: false })
})

it('七天都排满时保留手工选择，日程和提醒均可原样退出', async () => {
  const h = createHarness(time(10, 0, 9))
  for (let day = 10; day <= 16; day++) create(h, `全天课程 ${day}`, time(8, 0, day), time(21, 0, day))
  const priority = plan(await h.submit('明天下午三点半到四点半开会'))
  const before = h.store.snapshot()
  const result = await h.conversation.resolve({ kind: 'plan_conflict', token: priority.token, choice: 'existing' })
  expect(plan(result).suggestion).toBeUndefined()
  expect(result).toMatchObject({ ok: true, data: { assistantMessage: { content: expect.stringContaining('没有找到') } } })
  expect(await h.conversation.resolve({ kind: 'conflict_decision', choice: 'abandon' })).toMatchObject({ ok: true, data: { state: 'idle' } })
  expect(h.store.snapshot()).toMatchObject({ events: before.events, reminders: before.reminders })
})
