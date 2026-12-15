import type { Errand } from '@shared/context/travel'
import type { TaskMerge, TaskSource } from '@shared/task-merge'
import type { Delivery } from './delivery-check-data'

export interface Assignment extends Errand {
  readonly completedAt?: number
  readonly sources?: readonly TaskSource[]
  readonly delivery?: Delivery
  readonly parentId?: string
}

const STORAGE_KEY = 'pa-home-assignments-v1'
export { STORAGE_KEY as ASSIGNMENTS_STORAGE_KEY }

export function readAssignments(): Assignment[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (Array.isArray(saved)) {
      return saved.filter((item): item is Assignment =>
        item && typeof item.id === 'string' && typeof item.title === 'string' &&
        typeof item.due === 'string' && (!item.due || Number.isFinite(Date.parse(item.due))) && typeof item.done === 'boolean' &&
        (item.location === undefined || typeof item.location === 'string') &&
        (item.minutes === undefined || Number.isInteger(item.minutes) && item.minutes >= 1 && item.minutes <= 120)
      )
    }
  } catch {
    // The list is still usable when there is no readable local data.
  }
  return []
}

export function saveAssignments(items: Assignment[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
  window.dispatchEvent(new Event('pa:assignments'))
}

export function addWebsiteAssignment(id: string, title: string, due: string): void {
  const items = readAssignments()
  if (!items.some(item => item.id === id)) saveAssignments([...items, { id, title, due, done: false }])
}

export function pendingTaskMerge(items: readonly Assignment[], merge: TaskMerge): boolean {
  const related = items.filter(item => item.sources?.some(source => merge.sources.some(row => row.id === source.id)))
  return related.length < 2 && merge.sources.some(source => !related[0]?.sources?.some(row => row.id === source.id))
}

export function saveTaskMerge(merge: TaskMerge): boolean {
  const items = readAssignments()
  if (!pendingTaskMerge(items, merge)) return false
  const target = items.find(item => item.sources?.some(source => merge.sources.some(row => row.id === source.id)))
  const sources = [...(target?.sources ?? [])]
  for (const source of merge.sources) {
    const existing = sources.findIndex(row => row.id === source.id)
    if (existing === -1) sources.push(source)
    else sources[existing] = source
  }
  saveAssignments(target
    ? items.map(item => item.id === target.id ? { ...item, sources } : item)
    : [...items, { id: crypto.randomUUID(), title: merge.title, due: '', done: false, sources }])
  return true
}
