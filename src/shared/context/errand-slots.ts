import { addDays, MINUTE_MS, startOfDay } from '../time-kit'
import type { AgendaItem, Errand, planTrip } from './travel'

export interface ErrandBooking {
  id: string
  title: string
  location: string
  startAt: number
  endAt: number
  due: string
}

type Trip = { anchor: AgendaItem; plan: ReturnType<typeof planTrip> }
export type ErrandPlan =
  | { kind: 'booked'; event: AgendaItem }
  | { kind: 'route'; title: string; depart: number; endAt: number; destination: string }
  | { kind: 'gap'; booking: ErrandBooking; after?: string }
  | { kind: 'full' }

type Block = { startAt: number; endAt: number; title?: string; location?: string }
const dueAt = (task: Errand) => task.due ? Date.parse(task.due) : Infinity

// Without a measured route, allow a short transition on either side and describe only the free time.
function findGap(task: Errand, busy: readonly Block[], now: number) {
  const duration = (task.minutes ?? 5) * MINUTE_MS
  const margin = 10 * MINUTE_MS
  const step = 5 * MINUTE_MS
  for (let day = 0; day < 7; day++) {
    const date = new Date(addDays(startOfDay(now), day))
    const from = Math.max(now + margin, date.setHours(8))
    const until = Math.min(dueAt(task), date.setHours(21))
    if (from + duration > until) continue
    let cursor = from
    let after: string | undefined
    let fallback: { startAt: number; after?: string } | undefined
    for (const block of busy) {
      if (block.endAt + margin < from) continue
      if (block.startAt >= until + margin) break
      const samePlace = block.location === task.location
      const startAt = Math.ceil(cursor / step) * step
      const limit = Math.min(until, block.startAt - (samePlace ? 0 : margin))
      if (startAt + duration <= limit) {
        if (samePlace) return { startAt: Math.floor((limit - duration) / step) * step }
        if (after) return { startAt, after }
        fallback ??= { startAt }
      }
      const next = block.endAt + (samePlace ? 0 : margin)
      if (next >= cursor) {
        cursor = next
        after = block.title
      }
    }
    const startAt = Math.ceil(cursor / step) * step
    if (startAt + duration <= until && after) return { startAt, after }
    if (fallback) return fallback
    if (startAt + duration <= until) return { startAt }
  }
  return undefined
}

export function planErrands(agenda: AgendaItem[], tasks: Errand[], now: number, trip?: Trip) {
  const plans = new Map<string, ErrandPlan>()
  const busy: Block[] = []
  for (const event of agenda) {
    if (event.endAt <= now) continue
    busy.push(event)
    for (const id of event.errandIds ?? []) plans.set(id, { kind: 'booked', event })
  }
  if (trip) {
    const { anchor, plan } = trip
    busy.push({ startAt: plan.depart, endAt: anchor.startAt })
    for (const visit of plan.visits) {
      for (const task of visit.errands) {
        plans.set(task.id, {
          kind: 'route', title: task.title, depart: plan.depart, endAt: anchor.startAt, destination: anchor.location!
        })
      }
    }
  }
  busy.sort((a, b) => a.startAt - b.startAt)
  const pending = tasks.filter(t => !t.done && t.location && dueAt(t) > now).sort((a, b) => dueAt(a) - dueAt(b))
  for (const task of pending) {
    if (plans.has(task.id)) continue
    const gap = findGap(task, busy, now)
    if (!gap) {
      plans.set(task.id, { kind: 'full' })
      continue
    }
    const { startAt, after } = gap
    const booking = {
      id: task.id, title: task.title, location: task.location!, due: task.due,
      startAt, endAt: startAt + (task.minutes ?? 5) * MINUTE_MS
    }
    plans.set(task.id, { kind: 'gap', booking, after })
    const next = busy.findIndex(e => e.startAt > startAt)
    busy.splice(next < 0 ? busy.length : next, 0, { startAt, endAt: booking.endAt, location: task.location })
  }
  return plans
}
