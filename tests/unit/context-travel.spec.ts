import { expect, it, vi } from 'vitest'
import { inferPlace, planTrip, type Route, type AgendaItem } from '@shared/context/travel'
import { walkingRoute, projectStop } from '@main/services/walking-route'
import { MINUTE_MS as m } from '@shared/time-kit'
import { planErrands } from '@shared/context/errand-slots'

function event(id: string, from: number, to: number, mobility: AgendaItem['mobility'] = 'fixed'): AgendaItem {
  return { eventId: id, title: id, startAt: from*m, endAt: to*m, location: '教三楼', mobility }
}
const anchor = event('课', 100, 150)
const route: Route = { origin: '宿舍', destination: '教三楼', minutes: 10, source: 'manual',
  stops: [{ name: '南门驿站', meters: 75, position: 0.6 }, { name: '打印店', meters: 0, position: 0.2 }] }
const tasks = ['取快递', '去南门驿站取包裹', '打印资料', '还书'].map((title, id) =>
  ({ id: String(id), title, location: inferPlace(title), minutes: 2, due: '', done: false }))

it('uses free time after a class without a route and respects deadlines, completion and other suggestions', () => {
  const now = new Date(2026, 11, 14, 9).getTime()
  const lesson = { ...anchor, startAt: now, endAt: now + 60*m }
  const urgent = { ...tasks[1], due: new Date(now + 73*m).toISOString() }
  const plans = planErrands([lesson], [
    tasks[0], urgent, { ...tasks[2], done: true }, { ...tasks[3], due: new Date(now + 10*m).toISOString() }
  ], now)
  expect(plans.get('1')).toMatchObject({ kind: 'gap', after: '课', booking: { startAt: now + 70*m, endAt: now + 72*m } })
  expect(plans.get('0')).toMatchObject({ kind: 'gap', booking: { startAt: now + 85*m } })
  expect(plans.has('2')).toBe(false)
  expect(plans.get('3')).toEqual({ kind: 'full' })
  expect(planErrands([{ ...lesson, errandIds: ['0'] }], tasks, now).get('0')).toMatchObject({ kind: 'booked' })
})

it('reserves matched route time, skips overlapping gaps and fits a same-place errand before departure', () => {
  const now = new Date(2026, 11, 14, 9).getTime()
  const lesson = { ...anchor, startAt: now + 60*m, endAt: now + 120*m }
  const plan = planTrip(lesson, [lesson], tasks, route, now)
  const slots = planErrands([lesson], tasks, now, { anchor: lesson, plan })
  expect(slots.get('0')).toMatchObject({ kind: 'route', depart: now + 42*m })
  expect(slots.get('3')).toMatchObject({ kind: 'gap', booking: { startAt: now + 130*m } })
  const samePlace = planErrands([lesson], [{ ...tasks[0], location: lesson.location, minutes: 5 }], now)
  expect(samePlace.get('0')).toMatchObject({ kind: 'gap', booking: { startAt: now + 55*m } })
  const evening = new Date(2026, 11, 14, 20, 59).getTime()
  const tomorrow = new Date(2026, 11, 15, 8).getTime()
  expect(planErrands([], tasks, evening).get('0')).toMatchObject({ kind: 'gap', booking: { startAt: tomorrow } })
})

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
