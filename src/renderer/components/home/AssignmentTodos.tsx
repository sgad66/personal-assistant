import React, { useId, useRef, useState } from 'react'
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@shared/time-kit'
import Icon from '../Icon'
import './assignment-todos.css'

interface Assignment {
  readonly id: string
  readonly title: string
  readonly due: string
  readonly done: boolean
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

function readAssignments(): Assignment[] {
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

export default function AssignmentTodos({ now }: { readonly now: number }): React.ReactElement {
  const titleInput = useRef<HTMLInputElement>(null)
  const headingId = useId()
  const [items, setItems] = useState(readAssignments)
  const [sort, setSort] = useState(readSort)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [editing, setEditing] = useState<string>()
  const [error, setError] = useState('')
  // The saved array keeps insertion order, including records from earlier versions.
  const ordered = sort === 'added' ? [...items].reverse() : [...items]
  const sorted = ordered.sort((a, b) =>
    Number(a.done) - Number(b.done) || (sort === 'due' ? Date.parse(a.due) - Date.parse(b.due) : 0)
  )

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
        <div className="assignment-sort" title={sort === 'due' ? '按截止时间排序' : '按添加时间排序'}>
          <span aria-hidden="true">▾</span>
          <select aria-label="待办排序" value={sort}
            onChange={(event) => changeSort(event.target.value === 'added' ? 'added' : 'due')}>
            <option value="added">按添加时间（最新优先）</option>
            <option value="due">按截止时间（最早优先）</option>
          </select>
        </div>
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
            return (
              <li key={item.id} className={item.done ? 'is-done' : undefined}>
                <input type="checkbox" checked={item.done} aria-label={'完成：' + item.title}
                  onChange={(event) => {
                    const done = event.target.checked
                    save(items.map((row) => row.id === item.id ? { ...row, done } : row))
                  }} />
                <div className="assignment-text">
                  <strong>{item.title}</strong>
                  <div className="assignment-date">
                    截止 <time dateTime={item.due}>{deadlineFormat.format(new Date(item.due))}</time>
                  </div>
                </div>
                <span className={expired ? 'assignment-remaining is-expired' : 'assignment-remaining'}>
                  {item.done ? '已完成' : expired ? 'EXPIRED' : formatRemaining(remaining)}
                </span>
                <button type="button" className="btn btn-quiet btn-sm" aria-label={'编辑：' + item.title}
                  onClick={() => {
                    setTitle(item.title)
                    setDue(item.due)
                    setEditing(item.id)
                    titleInput.current?.focus()
                  }}>编辑</button>
                <button type="button" className="btn btn-quiet btn-sm" aria-label={'删除：' + item.title}
                  onClick={() => {
                    if (save(items.filter((row) => row.id !== item.id)) && editing === item.id) clearForm()
                  }}>
                  <Icon name="trash" size={15} />
                </button>
              </li>
            )
          })}
        </ul>
      ) : <p className="assignment-empty">暂无待办事项。</p>}
    </section>
  )
}
