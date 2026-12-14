import type { Completion, OpenGoal } from '@shared/ipc-contracts'
import { MINUTE_MS } from '@shared/time-kit'
import type { DbShape } from '../storage/data-store'

// Send only display fields. Notes, source messages and goal instructions stay in the main process.
export function readOpenGoals({ goals }: Pick<DbShape, 'goals'>): OpenGoal[] {
  return goals.filter(g => g.status === 'active' || g.status === 'paused')
    .map(g => ({ id: g.goalId, title: g.title, progress: g.progress }))
}

export function readCompletions({ events, goals, concierge }: DbShape): Completion[] {
  const rows: Completion[] = []
  const done = new Set(concierge?.completedEvents)
  for (const e of events) {
    if (e.status !== 'active' || !done.has(e.eventId)) continue
    rows.push({
      id: 'event:' + e.eventId, title: e.title, source: '日程',
      at: concierge?.eventFeedback[e.eventId]?.completedAt,
      minutes: e.isDeadlineOnly ? undefined : Math.round((e.endAt - e.startAt) / MINUTE_MS),
      errandIds: e.errandIds
    })
  }
  for (const item of concierge?.items ?? []) {
    if (!item.done || item.cancelled || item.eventId || (item.kind !== '待办' && item.kind !== '日程')) continue
    rows.push({ id: 'inbox:' + item.id, title: item.title, source: '管家待办', at: item.completedAt })
  }
  for (const goal of goals) {
    if (goal.status !== 'completed') continue
    rows.push({
      id: 'goal:' + goal.goalId, title: goal.title, source: '目标',
      at: goal.updatedAt, steps: goal.steps?.length
    })
  }
  return rows
}
