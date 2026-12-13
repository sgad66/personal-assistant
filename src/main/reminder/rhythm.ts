import { createHash } from 'node:crypto'
import type { ScheduleEvent } from '@shared/domain/types'
import type { BufferMove, ShieldView } from '@shared/shield'
import { atClock } from '@shared/care/schedule'
import { addDays, HOUR_MS, MINUTE_MS, overlapsWith, startOfDay, truncateToMinute, type TimeInterval } from '@shared/time-kit'

const FULL_DAY = 8 * HOUR_MS
const REST = /休息|午睡|午休|睡觉|睡眠/
const STUDY = /上课|听课|课程|(?:高数|数学|物理|英语|实验|专业|必修|选修|体育|网|自习)课|赶稿|赶作业|DDL|deadline|复习|专注|自习|备考|深度工作|开会|会议|周会|例会|研讨会|评审会/i

export function protectedEvent(events: readonly ScheduleEvent[], now: number): ScheduleEvent | undefined {
  return events.find(event => event.status === 'active' && !event.isDeadlineOnly &&
    event.startAt <= now && now < event.endAt && (STUDY.test(event.title) || REST.test(event.title)))
}

// Clip at local midnight and merge overlapping events before measuring a day's load.
function busyTime(sorted: readonly TimeInterval[], start: number): number {
  const end = addDays(start, 1)
  let cursor = start
  let total = 0
  for (const item of sorted) {
    if (item.startAt >= end) break
    if (item.endAt <= cursor) continue
    const right = Math.min(item.endAt, end)
    total += Math.max(0, right - Math.max(cursor, item.startAt))
    cursor = right
  }
  return total
}

export function assessRhythm(
  events: readonly ScheduleEvent[], now: number, lateNight: boolean, dismissed: boolean
): Pick<ShieldView, 'loadMinutes' | 'proposal'> {
  const today = startOfDay(now)
  const yesterday = addDays(today, -1)
  const tomorrow = addDays(today, 1)
  const destination = addDays(today, 2)
  const limit = addDays(today, 3)
  const slots = events.filter(event => event.status === 'active' && !event.isDeadlineOnly &&
    event.startAt < limit && event.endAt > yesterday && event.startAt < event.endAt)
    .sort((a, b) => a.startAt - b.startAt)
  const work = slots.filter(event => !REST.test(event.title))
  const previous = busyTime(work, yesterday)
  const current = busyTime(work, today)
  const loadMinutes = [Math.floor(previous / MINUTE_MS), Math.floor(current / MINUTE_MS)] as const
  const full = previous >= FULL_DAY && current >= FULL_DAY
  if (dismissed || (!lateNight && !full)) return { loadMinutes }

  // Keep each duration intact and reserve proposed slots as we go.
  const busy: TimeInterval[] = events.filter(event => event.status === 'active' &&
    event.startAt < limit && event.endAt > destination)
  const anchors = new Set(slots.map(event => event.tripFor).filter(Boolean))
  let total = busyTime(work, destination)
  const moves: BufferMove[] = []
  const open = atClock(destination, '09:00')
  const close = atClock(destination, '21:00')
  for (const event of work) {
    if (event.startAt < tomorrow || event.endAt > destination || event.mobility !== 'low' || event.tripFor || anchors.has(event.eventId) ||
        event.variant === 'conflict' || event.syncStatus === 'conflict' || event.hasConflict) continue
    const duration = event.endAt - event.startAt
    if (total + duration >= FULL_DAY) continue
    const original = truncateToMinute(addDays(event.startAt, 1))
    const choices = [original]
    for (let to = open; to + duration <= close; to += 15 * MINUTE_MS) choices.push(to)
    const to = choices.find(startAt => startAt >= open && startAt + duration <= close &&
      !busy.some(item => overlapsWith(item, { startAt, endAt: startAt + duration })))
    if (to === undefined) continue
    busy.push({ startAt: to, endAt: to + duration })
    total += duration
    moves.push({
      eventId: event.eventId, title: event.title, mobility: 'low',
      from: event.startAt, endAt: event.endAt, to
    })
    if (moves.length >= 3) break
  }
  if (!moves.length) return { loadMinutes }
  const reason = full ? '昨天和今天各安排了至少 8 小时' : '深夜 15 分钟内在助手中频繁操作'
  const id = createHash('sha256').update(JSON.stringify({ moves, reason })).digest('hex')
  return { loadMinutes, proposal: { id, reason, moves } }
}
