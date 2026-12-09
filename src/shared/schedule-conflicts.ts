import type { ScheduleEvent } from './domain/types'

export function recalcConflictFlags(events: readonly ScheduleEvent[]): void {
  const active: ScheduleEvent[] = []
  for (const event of events) {
    if (event === null || typeof event !== 'object') continue
    event.hasConflict = false
    if (event.status === 'active' && event.startAt < event.endAt) active.push(event)
  }
  active.sort((a, b) => a.startAt - b.startAt)

  let latestEnding: ScheduleEvent | undefined
  for (const event of active) {
    // 其他仍在进行的事项已经彼此重叠，因而已被标记。
    if (latestEnding && event.startAt < latestEnding.endAt) {
      event.hasConflict = true
      latestEnding.hasConflict = true
    }
    if (!latestEnding || latestEnding.endAt < event.endAt) latestEnding = event
  }
}
