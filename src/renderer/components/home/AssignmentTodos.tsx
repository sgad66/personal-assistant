import React, { useId, useRef, useState } from 'react'
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@shared/time-kit'
import DeleteHomeItem from './DeleteHomeItem'
import { readProgress } from '../../focus-progress'
import DeliveryCheck from './DeliveryCheck'
import { deliverySummary, type Delivery } from './delivery-check-data'
import './assignment-todos.css'

interface Assignment {
  readonly id: string
  readonly title: string
  readonly due: string
  readonly done: boolean
  readonly completedAt?: number
  readonly delivery?: Delivery
  readonly parentId?: string
}

const STORAGE_KEY = 'pa-home-assignments-v1'
const SORT_STORAGE_KEY = 'pa-home-assignments-sort-v1'
const deadlineFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

type AssignmentSort = 'added' | 'due'

function readSort(): AssignmentSort {
  try {
    return localStorage.getItem(SORT_STORAGE_KEY) === 'added' ? 'added' : 'due'
  } catch {
    return 'due'
  }
}

function formatRemaining(ms: number): string {
  if (ms < MINUTE_MS) return '不足 1 分钟'
  if (ms < HOUR_MS) return `剩 ${Math.floor(ms / MINUTE_MS)} 分钟`
  const days = Math.floor(ms / DAY_MS)
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS)
  return days > 0 ? `剩 ${days} 天 ${hours} 小时` : `剩 ${hours} 小时`
}

export function readAssignments(): Assignment[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (Array.isArray(saved)) {
      return saved.filter((item): item is Assignment =>
        item && typeof item.id === 'string' && typeof item.title === 'string' &&
        typeof item.due === 'string' && Number.isFinite(Date.parse(item.due)) && typeof item.done === 'boolean'
      )
    }
  } catch {
    // The list is still usable when there is no readable local data.
  }
  return []
}

export function sortAssignments(items: readonly Assignment[], sort = readSort()): Assignment[] {
  // The saved array keeps insertion order, including records from earlier versions.
  const ordered = sort === 'added' ? [...items].reverse() : [...items]
  return ordered.sort((a, b) =>
    Number(a.done) - Number(b.done) || (sort === 'due' ? Date.parse(a.due) - Date.parse(b.due) : 0)
  )
}

export default function AssignmentTodos({ now }: { readonly now: number }): React.ReactElement {
  const titleInput = useRef<HTMLInputElement>(null)
  const headingId = useId()
  const [items, setItems] = useState(readAssignments)
  const [progress] = useState(readProgress)
  const [sort, setSort] = useState(readSort)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [editing, setEditing] = useState<string>()
  const [error, setError] = useState('')
  const sorted = sortAssignments(items, sort)

  function changeSort(value: AssignmentSort): void {
    setSort(value)
    try {
      localStorage.setItem(SORT_STORAGE_KEY, value)
    } catch {
      // Sorting still works for the current view.
    }
  }

  function save(next: Assignment[]): boolean {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      setItems(next)
      setError('')
      return true
    } catch {
      setError('待办未能保存，请重试。')
      return false
    }
  }

  function clearForm(): void {
    setTitle('')
    setDue('')
    setEditing(undefined)
  }

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle || !Number.isFinite(Date.parse(due))) return
    const next = editing
      ? items.map((item) => item.id === editing ? { ...item, title: cleanTitle, due } : item)
      : [...items, { id: crypto.randomUUID(), title: cleanTitle, due, done: false }]
    if (save(next)) {
      clearForm()
      titleInput.current?.focus()
    }
  }

  return (
    <section className="assignment-panel" aria-labelledby={headingId}>
      <header className="assignment-heading">
        <h3 id={headingId}>待办事项</h3>
        <select className="assignment-sort" aria-label="待办排序" value={sort}
          onChange={(event) => changeSort(event.target.value === 'added' ? 'added' : 'due')}>
          <option value="due">最早截止优先</option>
          <option value="added">最新添加优先</option>
        </select>
      </header>
      <form className="assignment-form" onSubmit={submit}>
        <label>
          事项
          <input ref={titleInput} value={title} maxLength={120} required placeholder="例如：交高数作业"
            onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          截止时间
          <input type="datetime-local" value={due} required onChange={(event) => setDue(event.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim() || !due}>
          {editing ? '保存修改' : '添加待办'}
        </button>
        {editing && <button type="button" className="btn btn-quiet btn-sm" onClick={clearForm}>取消编辑</button>}
      </form>
      {error && <p role="alert" className="assignment-error">{error}</p>}
      {sorted.length ? (
        <ul className="assignment-list todo-list" aria-label="待办清单">
          {sorted.map((item) => {
            const remaining = Date.parse(item.due) - now
            const expired = !item.done && remaining <= 0
            const checkpoint = progress.find(row => row.assignmentId === item.id && !row.actual)
            return (
              <li key={item.id} className={item.done ? 'is-done' : undefined}>
                <input type="checkbox" checked={item.done} aria-label={'完成：' + item.title}
                  onChange={(event) => {
                    const done = event.target.checked
                    const completedAt = done ? Date.now() : undefined
                    save(items.map((row) => row.id === item.id ? { ...row, done, completedAt } : row))
                  }} />
                <div className="assignment-text">
                  <strong>{item.title}</strong>
                  {checkpoint && <div className="assignment-date">专注进度 · {checkpoint.note}
                    {checkpoint.resource && ' · ' + checkpoint.resource}
                    {checkpoint.next && ' · 下一步 ' + checkpoint.next}</div>}
                  {item.delivery?.materials.length ? <div className="assignment-date">
                    {remaining <= DAY_MS && !item.done && '提交前核对 · '}{deliverySummary(item.delivery)}
                  </div> : null}
                  {!item.parentId && <DeliveryCheck initial={item.delivery}
                    save={delivery => save(items.map(row => row.id === item.id ? { ...row, delivery } : row))} />}
                  <div className="assignment-date">
                    截止 <time dateTime={item.due}>{deadlineFormat.format(new Date(item.due))}</time>
                  </div>
                </div>
                <span className={expired ? 'assignment-remaining is-expired' : 'assignment-remaining'}>
                  {item.done ? '已完成' : expired ? '已逾期' : formatRemaining(remaining)}
                </span>
                <button type="button" className="btn btn-quiet btn-sm" aria-label={'编辑：' + item.title}
                  onClick={() => {
                    setTitle(item.title)
                    setDue(item.due)
                    setEditing(item.id)
                    titleInput.current?.focus()
                  }}>编辑</button>
                <DeleteHomeItem kind="待办" text={item.title} onDelete={() => {
                  if (save(items.filter((row) => row.id !== item.id)) && editing === item.id) clearForm()
                }} />
              </li>
            )
          })}
        </ul>
      ) : <p className="assignment-empty">暂无待办事项。</p>}
    </section>
  )
}
