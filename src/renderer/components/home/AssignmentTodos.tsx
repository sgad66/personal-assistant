import React, { useId, useRef, useState } from 'react'
import Icon from '../Icon'
import './assignment-todos.css'

interface Assignment {
  readonly id: string
  readonly title: string
  readonly due: string
  readonly done: boolean
}

const STORAGE_KEY = 'pa-home-assignments-v1'
const deadlineFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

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
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [editing, setEditing] = useState<string>()
  const [error, setError] = useState('')
  const sorted = [...items].sort((a, b) => Number(a.done) - Number(b.done) || a.due.localeCompare(b.due))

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

  function renderDeadline(item: Assignment): React.ReactElement {
    const overdue = !item.done && Date.parse(item.due) < now
    return (
      <div className={overdue ? 'assignment-error' : 'assignment-date'}>
        截止{' '}
        <time dateTime={item.due}>{deadlineFormat.format(new Date(item.due))}</time>
        {overdue && <span> · 已逾期</span>}
      </div>
    )
  }

  return (
    <section className="assignment-panel" aria-labelledby={headingId}>
      <h3 id={headingId}>待办事项</h3>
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
        <ul className="assignment-list" aria-label="待办清单">
          {sorted.map((item) => (
            <li key={item.id} className={item.done ? 'is-done' : undefined}>
              <input type="checkbox" checked={item.done} aria-label={'完成：' + item.title}
                onChange={(event) => {
                  const done = event.target.checked
                  save(items.map((row) => row.id === item.id ? { ...row, done } : row))
                }} />
              <div className="assignment-text">
                <strong>{item.title}</strong>
                {renderDeadline(item)}
              </div>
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
          ))}
        </ul>
      ) : <p className="assignment-empty">暂无待办事项。</p>}
    </section>
  )
}
