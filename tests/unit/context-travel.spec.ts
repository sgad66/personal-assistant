import { expect, it, vi } from 'vitest'
import { inferPlace, planTrip, delayPlan, extractDelay, type Route, type AgendaItem } from '@shared/context/travel'
import { walkingRoute, projectStop } from '@main/services/walking-route'
import { MINUTE_MS as m } from '@shared/time-kit'

function event(id: string, from: number, to: number, mobility: AgendaItem['mobility'] = 'fixed'): AgendaItem {
  return { eventId: id, title: id, startAt: from*m, endAt: to*m, location: '教三楼', mobility }
}
const anchor = event('课', 100, 150)
it('reads only cause and duration from local delay messages', () => {
  expect(extractDelay('暴雨，我会晚到半小时')).toEqual({cause:'rain', minutes:30})
  expect(extractDelay('堵车了，迟到二十分钟')).toEqual({cause:'traffic', minutes:20})
  expect(extractDelay('列车延误 1 小时 20 分钟')).toEqual({cause:'late', minutes:80})
  expect(extractDelay('晚上学习20分钟')).toBeUndefined()
  expect(extractDelay('延误三天')).toBeUndefined()
})
const route: Route = { origin: '宿舍', destination: '教三楼', minutes: 10, source: 'manual',
  stops: [{ name: '南门驿站', meters: 75, position: 0.6 }, { name: '打印店', meters: 0, position: 0.2 }] }
const tasks = ['取快递', '去南门驿站取包裹', '打印资料', '还书'].map((title, id) =>
  ({ id: String(id), title, location: inferPlace(title), minutes: 2, due: '', done: false }))

it('orders visits by route, counts a shared detour once and observes the previous appointment', () => {
  expect(tasks[1].location).toBe('南门驿站')
  const plan = planTrip(anchor, [anchor, event('前序', 20, 82)], tasks, route, 50*m)
  expect(plan.visits.map(s => s.name)).toEqual(['打印店', '南门驿站'])
  expect(plan.extra).toBe(8)
  expect(plan.depart).toBe(82*m)
  expect(plan.skipped[0].reason).toContain('未经过')
  expect(planTrip(anchor, [event('前序', 20, 88)], tasks, route, 50*m).visits.map(s => s.name)).toEqual(['打印店'])
  expect(planTrip(anchor, [{ ...event('已安排', 1, 80), tripFor: anchor.eventId }], tasks, route, 50*m).visits).toEqual([])
})

it('excludes completed, expired, reserved and distant tasks, never proposes a past departure', () => {
  const rows = [{ ...tasks[0], done: true }, { ...tasks[1], due: '1970-01-01T00:01:00Z' }, tasks[2]]
  expect(planTrip(anchor, [{ ...event('已安排', 20, 65), errandIds: ['2'] }], rows, route, 50*m).visits).toEqual([])
  expect(planTrip(anchor, [], tasks, route, 95*m).visits).toEqual([])
  const far = { ...route, stops: route.stops.map(s => ({ ...s, meters: 201 })) }
  expect(planTrip(anchor, [], tasks, far, 50*m).visits).toEqual([])
})

it('propagates only the unabsorbed delay, keeps fixed and deadline nodes, jumps over constraints', () => {
  const a = event('通勤', 100, 120)
  const b = event('复习', 130, 160, 'low')
  const c = event('截止', 165, 170, 'flexible')
  c.isDeadlineOnly = true
  const d = event('弹性', 180, 200, 'flexible')
  const e = event('休息', 240, 270, 'low')
  const plan = delayPlan([a,b,c,d,e], '通勤', 20, 60*m)!
  expect(plan.moves.map(move => [move.eventId, move.to / m])).toEqual([['复习', 170], ['弹性', 200]])
  expect(plan.impacts[0].moved).toBe(false)
  expect(plan.impacts[1].reason).toContain('截止')
  expect(delayPlan([a,b], '通勤', 10, 60*m)?.moves).toEqual([])
  expect(delayPlan([a,b], '通勤', 10, 121*m)).toBeUndefined()
  expect(delayPlan([a,b], '通勤', 0, 60*m)).toBeUndefined()
})

it('projects against each polyline segment instead of the start/end chord', () => {
  const stop = projectStop('站', [116.001, 39.009], [[116,39],[116,39.01],[116,39.01],[116.01,39.01]])
  expect(stop.meters).toBeGreaterThan(80)
  expect(stop.meters).toBeLessThan(100)
  expect(stop.position).toBeCloseTo(0.51, 1)
})

it('limits external lookup to addresses after opt-in, reads walking seconds and fails closed', async () => {
  const query = { city: '城', origin: '宿舍', destination: '教学楼', places: ['驿站'] }
  const reply = (value: unknown) => Promise.resolve(new Response(JSON.stringify(value)))
  const mock = vi.fn().mockImplementationOnce(() => reply({status:'1',geocodes:[{location:'116,39'}]}))
    .mockImplementationOnce(() => reply({status:'1',geocodes:[{location:'116,39.01'}]}))
    .mockImplementationOnce(() => reply({status:'1',geocodes:[{location:'116,39.005'}]}))
    .mockImplementationOnce(() => reply({status:'1',route:{paths:[{duration:'610',steps:[{polyline:'116,39;116,39.01'}]}]}}))
  await expect(walkingRoute(query, '', mock)).rejects.toThrow('未配置')
  await expect(walkingRoute({...query, places:['取件码1234']}, 'key', mock)).rejects.toThrow('隐私')
  expect(mock).not.toHaveBeenCalled()
  const route = await walkingRoute(query, 'key', mock)
  expect(route.minutes).toBe(11)
  expect(route.stops[0].position).toBeCloseTo(0.5)
  expect(mock.mock.calls[3][0].pathname).toBe('/v3/direction/walking')
  await expect(walkingRoute(query, 'private-key', vi.fn().mockRejectedValue(new Error('private-key')))).rejects.not.toThrow('private-key')
})
