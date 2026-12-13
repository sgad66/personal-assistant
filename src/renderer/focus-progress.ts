import { MINUTE_MS } from '@shared/time-kit'
import type { FocusStart, FocusTimer } from '@shared/focus-timer'

export interface Progress {
  id: string
  task: string
  assignmentId?: string
  step: string
  note: string
  resource: string
  next: string
  planned: number
  spentMs: number
  remainingMs: number
  actual?: number
  savedAt: number
}

const key = 'pa-focus-progress-v1'

export function nextAction(note: string): string {
  const last = note.trim().split(/[，。；！？\n]/).filter(Boolean).pop()?.trim() ?? ''
  const pending = last.match(/^(.+?)(?:还没|尚未|未)(核对|检查|整理|提交|调试|完成|确认|处理|测试|运行)$/)
  if (pending) return pending[2] + pending[1]
  return /^(下一步|接下来|还要|需要)/.test(last) ? last.replace(/^(下一步|接下来|还要|需要)[：:\s]*/, '') : ''
}

export function readProgress(): Progress[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(rows) ? rows.filter(row => row && typeof row.id === 'string' &&
      typeof row.task === 'string' && typeof row.step === 'string' && Number.isFinite(row.spentMs) &&
      Number.isFinite(row.remainingMs) && row.planned > 0) : []
  } catch {
    return []
  }
}

export function saveProgress(row: Progress) {
  const rows = readProgress().filter(other => other.id !== row.id)
  const ordered = [row, ...rows].sort((a, b) => b.savedAt - a.savedAt)
  localStorage.setItem(key, JSON.stringify(ordered))
}

export function checkpoint(timer: FocusTimer, previous?: Progress): Progress {
  const session = timer.session!
  const remainingMs = timer.phase === 'paused' ? timer.remainingMs : timer.phase === 'complete'
    ? 0 : Math.max(0, timer.endsAt - Date.now())
  const elapsed = Math.max(0, timer.durationMs - remainingMs)
  return {
    id: session.id, task: timer.task, assignmentId: session.assignmentId,
    step: previous?.step ?? session.step ?? timer.task,
    note: previous?.note ?? '', resource: previous?.resource ?? '', next: previous?.next ?? '',
    planned: previous?.planned ?? Math.ceil(timer.durationMs / MINUTE_MS),
    spentMs: (previous?.spentMs ?? 0) + elapsed, remainingMs, savedAt: Date.now()
  }
}

export function resumeRequest(row: Progress): FocusStart {
  return {
    task: row.task, minutes: row.planned, step: row.step, assignmentId: row.assignmentId,
    resumeId: row.id, remainingMs: row.remainingMs || row.planned * MINUTE_MS
  }
}

export function estimate(rows: Progress[], step: string) {
  const samples = rows.filter(row => row.step.trim() === step.trim() && row.actual && row.actual > 0).slice(0, 5)
  if (samples.length < 2) return
  const times = samples.map(row => row.actual!).sort((a, b) => a - b)
  const mid = Math.floor(times.length / 2)
  return { samples, minutes: Math.round((times[mid] + times[times.length - 1 - mid]) / 2) }
}
