import type { WeekItem } from '../domain/types'
import { DAY_MS, MINUTE_MS, overlapsWith, parseDurationMs } from '../time-kit'

export interface Stop {
  name: string
  position: number // fraction of route, from origin
  meters: number // one-way distance off the route
}

export interface Route {
  origin: string
  destination: string
  minutes: number
  stops: Stop[]
  source: 'manual' | 'amap'
}

export interface MapQuery {
  origin: string
  destination: string
  places: string[]
  city: string
}

export interface AmapKeyStatus {
  source: 'local' | 'environment' | 'none' | 'unreadable'
  canSave: boolean
}

export interface Errand {
  id: string
  title: string
  due: string
  done: boolean
  location?: string
  minutes?: number
}

export interface Booking {
  anchor: { eventId: string; startAt: number; title: string; location: string }
  depart: number
  origin: string
  errands: { id: string; title: string; location: string }[]
}

export type AgendaItem = Pick<WeekItem, 'eventId' | 'title' | 'startAt' | 'endAt' | 'location' | 'mobility' | 'isDeadlineOnly' | 'tripFor' | 'errandIds'>

export interface Move {
  eventId: string
  from: number
  to: number
  endAt: number
  mobility: 'flexible' | 'low'
}
export type Cause = 'traffic' | 'rain' | 'late'
export interface DraftRequest { cause: Cause; minutes: number; incoming?: boolean }
export interface DelayRequest {
  anchorId: string
  minutes: number
  fingerprint: string
}

export const causeLabels = { traffic: '堵车', rain: '暴雨', late: '临时延误' }
export const mobilityLabels = { fixed: '固定', flexible: '弹性', low: '低优先级弹性' }

export function extractDelay(message: string): DraftRequest | undefined {
  const tail = /(?:晚(?!上|餐|饭|安|间)|迟到|延[误迟后]|堵车|推迟|推后)([^。！？\n]{1,32})/.exec(message)?.[1]
  if (!tail || !/小时|钟头|分钟|刻钟/.test(tail)) return
  const duration = parseDurationMs(tail)
  if (!duration) return
  const minutes = Math.ceil(duration / MINUTE_MS)
  if (minutes > 360) return
  return { cause: /暴雨|大雨/.test(message) ? 'rain' : /堵车|拥堵/.test(message) ? 'traffic' : 'late', minutes }
}

export function inferPlace(title: string): string {
  const explicit = title.match(/(?:^|[\s，,])(?:去|到|在)?([^\s，,。]{0,14}?(?:菜鸟驿站|快递站|快递柜|图书馆|超市|打印店|文印店|便利店|药店|食堂|书店|驿站|快递点|校门|南门|北门|东门|西门))(?=取|寄|买|拿|还|借|打|复|[\s，,。]|$)/u)
  if (explicit) return explicit[1]
  if (/(?:取|拿|寄).{0,5}快递/.test(title)) return '驿站'
  if (/(?:还|借)书/.test(title)) return '图书馆'
  if (/打印|复印/.test(title)) return '打印店'
  if (/买(?:日用品|洗漱用品|零食)/.test(title)) return '超市'
  return ''
}

export function isFlexible(event: AgendaItem): boolean {
  return !event.isDeadlineOnly && !event.tripFor && (event.mobility === 'flexible' || event.mobility === 'low')
}

export const MAX_OFFSET = 200
const WALK_METERS_PER_MINUTE = 75

export interface Visit extends Stop {
  errands: Errand[]
  detour: number
  stay: number
}

function tidy(value: string): string {
  return value.trim().replace(/\s/g, '').toLowerCase()
}

export function planTrip(anchor: AgendaItem, agenda: readonly AgendaItem[], tasks: readonly Errand[], route: Route, now: number) {
  const floor = Math.max(now, ...agenda.filter(e => e.eventId !== anchor.eventId && e.startAt < anchor.startAt)
    .map(e => e.endAt))
  // Leave one full minute between the last possible click and a newly scheduled departure.
  const available = Math.floor((anchor.startAt - Math.max(floor, now + MINUTE_MS)) / MINUTE_MS)
  const booked = agenda.some(e => e.tripFor === anchor.eventId)
  const reserved = new Set(agenda.filter(e => e.endAt > now).flatMap(e => e.errandIds ?? []))
  const pending = tasks.filter(e => !e.done && e.location && !reserved.has(e.id))
  const stops = [
    { name: route.origin, position: 0, meters: 0 },
    ...route.stops,
    { name: route.destination, position: 1, meters: 0 }
  ].sort((a, b) => a.position - b.position)
  const visits = new Map<Stop, Visit>()
  const skipped: { task: Errand; reason: string }[] = []
  let extra = 0
  let count = 0
  const due = (task: Errand) => task.due ? Date.parse(task.due) : Infinity
  const ready = !booked && !isFlexible(anchor) && !anchor.isDeadlineOnly && !anchor.tripFor &&
    !!anchor.location && tidy(anchor.location) === tidy(route.destination)
  for (const task of pending.sort((a, b) => due(a) - due(b))) {
    const location = tidy(task.location!)
    const stop = stops.find(s => tidy(s.name) === location) ??
      (['驿站', '图书馆', '打印店', '超市'].includes(location) ? stops.find(s => tidy(s.name).endsWith(location)) : undefined)
    const stay = task.minutes ?? 5
    let reason = ''
    if (!ready) reason = booked ? '行程已安排' : '终点或日程不匹配'
    else if (!stop) reason = '未经过此地点'
    else if (stop.meters > MAX_OFFSET) reason = '距路线超过 200 米'
    else if (due(task) < anchor.startAt) reason = '无法保证截止前办完'
    if (reason || !stop) {
      skipped.push({ task, reason })
      continue
    }
    const prior = visits.get(stop)
    const detour = prior ? 0 : Math.ceil(2 * stop.meters / WALK_METERS_PER_MINUTE)
    if (extra + stay + detour + route.minutes > available || extra + stay + detour > 120 || count >= 20) {
      skipped.push({ task, reason: '空档不足或超出单趟上限' })
      continue
    }
    const visit = prior ?? { ...stop, stay: 0, detour, errands: [] }
    visit.errands.push(task)
    visit.stay += stay
    visits.set(stop, visit)
    count++
    extra += stay + detour
  }
  const ordered = [...visits.values()].sort((a, b) => a.position - b.position)
  const depart = anchor.startAt - (route.minutes + extra) * MINUTE_MS
  return { visits: ordered, extra, depart, skipped, available, booked }
}

export interface Impact {
  event: AgendaItem
  start: number
  reason: string
  moved: boolean
}

/** Model the next 24h in time order. Gaps absorb lateness. A fixed appointment stays
 * on the calendar even when projecting a later real finish for its dependents. */
export function delayPlan(agenda: readonly AgendaItem[], anchorId: string, minutes: number, now: number) {
  const ordered = [...agenda].sort((a, b) => a.startAt - b.startAt || a.eventId.localeCompare(b.eventId))
  const anchor = ordered.find(e => e.eventId === anchorId)
  if (!anchor || anchor.endAt <= now || anchor.isDeadlineOnly || !Number.isInteger(minutes) || minutes <= 0 || minutes > 360) return
  const chain = ordered.slice(ordered.indexOf(anchor)).filter(e => e.startAt < anchor.startAt + DAY_MS)
  const locked = ordered.filter(e => !isFlexible(e) || e.startAt <= now)
  const impacts: Impact[] = []
  const moves: Move[] = []
  const bypassed = new Set<string>()
  let cursor = anchor.startAt + minutes * MINUTE_MS
  for (const event of chain) {
    if (event.startAt >= cursor) break
    if (bypassed.has(event.eventId)) continue
    const duration = event.endAt - event.startAt
    const movable = isFlexible(event) && event.startAt > now
    if (movable && event.mobility && event.mobility !== 'fixed') {
      const obstacles: string[] = []
      for (const fixed of locked) {
        if (overlapsWith(fixed, { startAt: cursor, endAt: cursor + duration })) {
          obstacles.push(fixed.title)
          if (fixed.startAt >= event.startAt) bypassed.add(fixed.eventId)
          cursor = fixed.endAt
        }
      }
      moves.push({ eventId: event.eventId, from: event.startAt, to: cursor, endAt: event.endAt, mobility: event.mobility })
      impacts.push({ event, start: cursor, moved: true, reason: obstacles.length ? '避开「' + obstacles.join('、') + '」' : '保留原时长，顺延至可用空档' })
      cursor += duration
    } else {
      impacts.push({ event, start: cursor, moved: false, reason: event.isDeadlineOnly ? '截止时间不变，请核对能否按时完成' :
        event.startAt <= now ? '已开始，仅推演结束时间' : '固定不改，按晚到后的原时长推演' })
      if (!event.isDeadlineOnly) cursor += duration
    }
  }
  const fingerprint = JSON.stringify(impacts.map(({ event, start, reason }) =>
    [event.eventId, event.title, event.startAt, event.endAt, event.mobility, event.isDeadlineOnly, start, reason]))
  return { impacts, moves, fingerprint }
}
