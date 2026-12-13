import { afterEach, beforeEach, expect, it } from 'vitest'
import type { GatherDraft, GatherVote } from '@shared/gather'
import { GatherService } from '@main/gather/service'
import { matchGathering } from '@main/gather/match'
import { at, createHarness, type Harness } from '../helpers/harness'

const now = at(2026, 12, 14, 9)
const draft: GatherDraft = {
  title: '一起吃饭,讨论;周末出行',
  duration: 90,
  slots: [at(2026, 12, 15, 18), at(2026, 12, 16, 19)],
  venues: [
    { name: '小馆', cost: 45, description: '可点素菜' },
    { name: '西街面馆', cost: 30, description: '面食' },
    { name: '东门', cost: 70, description: '简餐' }
  ]
}
const alice: GatherVote = {
  alias: '小甲', budget: 80, slots: [0, 1], choices: [
    { kind: 'prefer', minutes: 5 }, { kind: 'accept', minutes: 10 }, { kind: 'accept', minutes: 7 }
  ]
}
const bob: GatherVote = {
  alias: '小乙', budget: 50, slots: [1], choices: [
    { kind: 'avoid' }, { kind: 'prefer', minutes: 5 }, { kind: 'prefer', minutes: 2 }
  ]
}
let harness: Harness
let service: GatherService
beforeEach(() => {
  harness = createHarness(now)
  service = new GatherService({ store: harness.store, scheduleService: harness.schedule, clock: harness.now })
})
afterEach(() => service.close())

async function start() {
  const current = await service.dispatch({ type: 'start', address: '127.0.0.1', draft })
  return current.session!
}
async function vote(url: string, data: unknown, cookie = '', origin = new URL(url).origin) {
  return fetch(url + 'vote', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie },
    body: JSON.stringify(data)
  })
}

it('ranks distinct places, enforces every veto, free slot and cap, and explains empty intersections', () => {
  const top = matchGathering(draft, [alice], now, [])
  expect(top.plans.map(p => p.venue)).toEqual([0, 2, 1])
  expect(matchGathering(draft, [alice, bob], now, []).plans).toEqual([
    { slot: 1, venue: 1, likedBy: ['小乙'], travel: [{ alias: '小甲', minutes: 10 }, { alias: '小乙', minutes: 5 }] }
  ])
  expect(matchGathering(draft, [alice, { ...bob, budget: 5 }], now, []).reason).toContain('预算')
  expect(matchGathering(draft, [{ ...alice, slots: [0] }, bob], now, []).reason).toContain('共同空闲')
  expect(matchGathering(draft, [bob], draft.slots[1], []).reason).toContain('过期')
  expect(matchGathering(draft, [{ ...alice, choices: alice.choices.map(() => ({ kind: 'avoid' })) }], now, []).plans).toEqual([])
})

it('limits management to validated actions and only starts a listener on an available local address', async () => {
  const view = await service.dispatch({ type: 'view' })
  expect(view.addresses).toContain('127.0.0.1')
  expect(view.session).toBeUndefined()
  await expect(service.dispatch({ type: 'start', draft, address: '0.0.0.0' })).rejects.toThrow('地址')
  await expect(service.dispatch({ type: 'start', draft: { ...draft, slots: [now] }, address: '127.0.0.1' })).rejects.toThrow('时间')
  const invite = await start()
  expect(invite.qr).toMatch(/^data:image\/png;base64,/)
  await expect(start()).rejects.toThrow('关闭')
  const page = await fetch(invite.url)
  expect((await page.text())).toContain('提交偏好')
  expect((await fetch(invite.url + '?from=group')).status).toBe(200)
  expect(page.headers.get('Cache-Control')).toBe('no-store')
  expect((await fetch(new URL('/missing', invite.url))).status).toBe(404)
  expect((await vote(invite.url, alice, '', 'https://example.com')).status).toBe(403)
  expect((await vote(invite.url, { ...alice, slots: [23] })).status).toBe(400)
  expect((await vote(invite.url, { ...alice, choices: [] })).status).toBe(400)
  expect((await vote(invite.url, { ...alice, alias: 'A'.repeat(5000) })).status).toBe(413)
  harness.advance(24 * 60 * 60 * 1000)
  expect((await fetch(invite.url)).status).toBe(404)
  expect((await service.dispatch({ type: 'view' })).session).toBeUndefined()
})

it('keeps guest votes private, supports only own revisions, rechecks the schedule and confirms once', async () => {
  const { sessionId, url } = await start()
  const first = await vote(url, alice)
  const cookie = first.headers.get('set-cookie')!.split(';')[0]
  expect(first.ok).toBe(true)
  expect((await vote(url, alice)).status).toBe(409)
  expect((await vote(url, bob)).ok).toBe(true)
  const privateCard = await (await fetch(url + 'card', { headers: { cookie } })).json()
  expect(privateCard).toMatchObject({ own: alice })
  expect(JSON.stringify(privateCard)).not.toContain(bob.alias)
  const before = await (await fetch(url + 'event.ics')).text()
  expect(before).not.toContain('BEGIN:VEVENT')
  const command = { type: 'confirm', sessionId, revision: 2, slot: 1, venue: 1 }
  expect((await vote(url, { ...alice, budget: 65 }, cookie)).ok).toBe(true)
  await expect(service.dispatch(command)).rejects.toThrow('变化')
  expect(harness.store.snapshot().events).toEqual([])
  command.revision++
  const conflict = harness.schedule.createEvent({ title: '已有安排', sourceModality: 'text', startAt: draft.slots[1] })
  if (!conflict.ok) throw new Error('fixture')
  expect((await service.dispatch({ type: 'view' })).session!.plans).toEqual([])
  await expect(service.dispatch(command)).rejects.toThrow('变化')
  harness.schedule.cancelEvent(conflict.data.eventId)
  const final = (await service.dispatch(command)).session!
  expect(final.responses).toEqual(['小甲', '小乙'])
  expect(final.confirmed).toMatchObject({ slot: 1, venue: 1 })
  await expect(service.dispatch(command)).rejects.toThrow('已定稿')
  expect((await vote(url, alice, cookie)).status).toBe(409)
  const publicCard = await (await fetch(url + 'card')).json()
  expect(publicCard).toMatchObject({ final: { slot: 1, venue: 1 } })
  expect(JSON.stringify(publicCard)).not.toContain(alice.alias)
  const ics = await (await fetch(url + 'event.ics')).text()
  expect(ics).toContain('SUMMARY:一起吃饭\\,讨论\\;周末出行')
  expect(ics).toContain('LOCATION:西街面馆')
  expect(ics).not.toContain(alice.alias)
  const events = harness.store.snapshot().events.filter(e => e.status === 'active')
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({
    title: draft.title, startAt: draft.slots[1], endAt: draft.slots[1] + 90 * 60_000, location: '西街面馆'
  })
  const evidence = events[0].evidence!
  expect(evidence.highlight).toBe('西街面馆')
  expect(evidence.excerpt).toContain('90 分钟 · 西街面馆 · 预计人均 30 元')
  expect(evidence.excerpt).not.toContain(alice.alias)
  expect(evidence.excerpt).not.toContain(bob.alias)
  expect(evidence.excerpt).not.toContain(url)
  const stopped = await service.dispatch({ type: 'stop', sessionId })
  expect(stopped.session).toBeUndefined()
  await expect(fetch(url)).rejects.toThrow()
})
