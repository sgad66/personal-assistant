import type { Completion } from '@shared/ipc-contracts'
import { formatLocalDate, formatTime } from '@shared/time-kit'
import type { Progress } from '../focus-progress'
import { HABITS, habitHistory } from '../home-layout'
import type { Asteroid, Satellite } from '../nebula/nebula-store'

export const RATINGS_KEY = 'pa-achievement-ratings-v1'
export const kinds = ['小事', '大事', '目标'] as const
export const levels = ['轻松', '投入', '挑战'] as const
export type Kind = typeof kinds[number]
export type Level = typeof levels[number]
export type Rating = { kind: Kind; level: Level }
export type Ratings = Record<string, Rating>
export type Star = Completion & Rating

export function readRatings(): Ratings {
  try {
    const data = JSON.parse(localStorage.getItem(RATINGS_KEY) ?? '{}') as Ratings
    return Object.fromEntries(Object.entries(data).filter(([, r]) =>
      kinds.includes(r?.kind) && levels.includes(r?.level)))
  } catch { return {} }
}

export function ratingFor(row: Completion): Rating {
  const goal = row.source === '目标'
  const minutes = row.minutes ?? 0
  const steps = row.steps ?? 0
  const big = minutes >= 45 || steps >= 2 || (row.source === '日程' && !row.minutes)
  const challenge = minutes >= 120 || steps >= 4
  return {
    kind: goal ? '目标' : big ? '大事' : '小事',
    level: challenge ? '挑战' : goal || big || minutes >= 25 ? '投入' : '轻松'
  }
}

interface Assignment {
  id: string
  title: string
  done: boolean
  completedAt?: number
  minutes?: number
  delivery?: { materials: readonly unknown[] }
}

export function collectCompletions(
  remote: readonly Completion[], assignments: Assignment[], satellites: readonly Satellite[],
  asteroids: readonly Asteroid[], progress: Progress[], habits: string | null
): Completion[] {
  const rows: Completion[] = []
  const errands = new Set<string>()
  const actual = new Map<string, number>()
  for (const p of progress) {
    if (!p.actual || !Number.isFinite(p.actual) || p.actual < 1) continue
    if (p.assignmentId) {
      actual.set(p.assignmentId, (actual.get(p.assignmentId) ?? 0) + p.actual)
    } else {
      rows.push({ id: 'focus:' + p.id, title: p.step, source: '专注步骤', at: p.savedAt, minutes: p.actual })
    }
  }
  for (const task of assignments) {
    if (!task.done) continue
    errands.add(task.id)
    rows.push({
      id: 'task:' + task.id, title: task.title, source: '待办', at: task.completedAt,
      minutes: actual.get(task.id) ?? task.minutes, steps: task.delivery?.materials?.length
    })
  }
  for (const s of satellites) {
    if (s.sample || s.doneAt === undefined) continue
    rows.push({ id: 'satellite:' + s.id, title: s.title, source: '卫星', at: s.doneAt })
  }
  for (const a of asteroids) {
    if (a.sample || a.doneAt === undefined) continue
    errands.add('nebula-' + a.id)
    rows.push({ id: 'asteroid:' + a.id, title: a.title, source: '小行星', at: a.doneAt, minutes: a.estimatedMinutes })
  }
  for (const row of remote) {
    if (row.errandIds?.length && row.errandIds.every(id => errands.has(id))) continue
    rows.push(row)
  }
  for (const [key, at] of Object.entries(habitHistory(habits))) {
    const habit = HABITS.find(h => h.id === key.slice(11))
    if (habit) rows.push({ id: 'habit:' + key, title: habit.label, source: '习惯打卡', at: at ?? undefined })
  }
  return rows.map(row => typeof row.at === 'number' && Number.isFinite(new Date(row.at).getTime())
    ? row : { ...row, at: undefined })
    .sort((a, b) => (a.at ?? -Infinity) - (b.at ?? -Infinity) || a.id.localeCompare(b.id))
}

export function starsFor(rows: readonly Completion[], ratings: Ratings, period: string): Star[] {
  const stars: Star[] = []
  for (const row of rows) {
    if (period && (row.at === undefined || !formatLocalDate(row.at).startsWith(period))) continue
    stars.push({ ...row, ...(ratings[row.id] ?? ratingFor(row)) })
  }
  return stars
}

export function starDate(star: Completion, withTime = false): string {
  if (star.at === undefined) return '时间未记录'
  const day = formatLocalDate(star.at).replaceAll('-', '.')
  return withTime ? day + ' ' + formatTime(star.at) : day
}
