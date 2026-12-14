import React, { useEffect, useId, useRef, useState } from 'react'
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@shared/time-kit'
import { inferPlace, type Errand } from '@shared/context/travel'
import { useNavigationStore } from '../../stores/navigation-store'
import { ErrandSuggestion } from '../../context/ErrandSuggestion'
import DeleteHomeItem from './DeleteHomeItem'
import { readProgress } from '../../focus-progress'
import DeliveryCheck from './DeliveryCheck'
import { deliverySummary, type Delivery } from './delivery-check-data'
import Icon from '../Icon'
import './assignment-todos.css'

interface Assignment extends Errand {
  readonly completedAt?: number
  readonly delivery?: Delivery
  readonly parentId?: string
  readonly phoneFile?: { name: string; data: string }
  readonly phoneReport?: string
}

const STORAGE_KEY = 'pa-home-assignments-v1'
export { STORAGE_KEY as ASSIGNMENTS_STORAGE_KEY }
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

function saveAssignments(items: Assignment[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
  window.dispatchEvent(new Event('pa:assignments'))
}

export function addWebsiteAssignment(id: string, title: string, due: string): void {
  const items = readAssignments()
  if (!items.some(item => item.id === id)) saveAssignments([...items, { id, title, due, done: false }])
}

export function sortAssignments(items: readonly Assignment[], sort = readSort()): Assignment[] {
  // The saved array keeps insertion order, including records from earlier versions.
  const ordered = sort === 'added' ? [...items].reverse() : [...items]
  return ordered.sort((a, b) =>
    Number(a.done) - Number(b.done) || (sort === 'due' ? (a.due ? Date.parse(a.due) : Infinity) - (b.due ? Date.parse(b.due) : Infinity) : 0)
  )
}

export default function AssignmentTodos({ now }: { readonly now: number }): React.ReactElement {
  const titleInput = useRef<HTMLInputElement>(null)
  const headingId = useId()
  const [items, setItems] = useState(readAssignments)
  useEffect(() => {
    const reload = (): void => setItems(readAssignments())
    window.addEventListener('pa:records', reload)
    return () => window.removeEventListener('pa:records', reload)
  }, [])
  const [progress] = useState(readProgress)
  const [sort, setSort] = useState(readSort)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [place, setPlace] = useState<string>()
  const [extracting, setExtracting] = useState(false)
  const [minutes, setMinutes] = useState('5')
  const location = place ?? inferPlace(title)
  const [editing, setEditing] = useState<string>()
  const [error, setError] = useState('')
  const sorted = sortAssignments(items, sort)

  async function suggestPlace(): Promise<void> {
    setError('')
    setExtracting(true)
    try {
      const value = await window.pa.schedule.suggestPlace(title)
      if (titleInput.current?.value === title) setPlace(value)
    } catch (err) {
      if (titleInput.current?.value === title) setError(err instanceof Error
        ? err.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') : '请手动填写地点。')
    } finally {
      setExtracting(false)
    }
  }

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
      saveAssignments(next)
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
    setPlace(undefined)
    setMinutes('5')
    setEditing(undefined)
  }

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle || (due && !Number.isFinite(Date.parse(due)))) return
    const fields = { title: cleanTitle, due, location: location.trim() || undefined, minutes: location.trim() ? Number(minutes) : undefined }
    const next = editing
      ? items.map((item) => item.id === editing ? { ...item, ...fields } : item)
      : [...items, { id: crypto.randomUUID(), ...fields, done: false }]
    if (save(next)) {
      clearForm()
      titleInput.current?.focus()
    }
  }

  return (
    <section className="assignment-panel" aria-labelledby={headingId}>
      <header className="assignment-heading">
        <h3 id={headingId}>待办事项</h3>
        <button type="button" className="btn btn-quiet btn-sm"
          onClick={() => useNavigationStore.getState().showPanel('trip')}><Icon name="pin" size={14} />顺路安排</button>
        <select className="assignment-sort" aria-label="待办排序" value={sort}
          onChange={(event) => changeSort(event.target.value === 'added' ? 'added' : 'due')}>
          <option value="due">最早截止优先</option>
          <option value="added">最新添加优先</option>
        </select>
      </header>
      <form className="assignment-form" data-record-edit={editing && 'todo:' + editing} onSubmit={submit}>
        <label>
          事项
          <input ref={titleInput} value={title} maxLength={120} required placeholder="例如：交高数作业"
            onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          地点或场景{place === undefined && location ? ' · 自动识别' : ''}
          <input value={location} maxLength={100} disabled={extracting} placeholder="如南门驿站" onChange={e => setPlace(e.target.value)} />
        </label>
        {title.trim() && !location && <button className="btn btn-quiet btn-sm" type="button" disabled={extracting}
          title="只使用本机轻量模型，从待办原文提取地点" onClick={() => void suggestPlace()}>
          {extracting ? '识别中…' : '本机 AI 提取地点'}
        </button>}
        {location.trim() && <label className="assignment-stay">办理分钟
          <input type="number" value={minutes} min={1} max={120} required onChange={e => setMinutes(e.target.value)} />
        </label>}
        <label>
          截止时间（可选）
          <input type="datetime-local" value={due} onChange={(event) => setDue(event.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim()}>
          <Icon name={editing ? 'check' : 'plus'} size={16} />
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
                  {!item.done && <ErrandSuggestion id={item.id} />}
                  {checkpoint && <div className="assignment-date">专注进度 · {checkpoint.note}
                    {checkpoint.resource && ' · ' + checkpoint.resource}
                    {checkpoint.next && ' · 下一步 ' + checkpoint.next}</div>}
                  {item.delivery?.materials.length ? <div className="assignment-date">
                    {remaining <= DAY_MS && !item.done && '提交前核对 · '}{deliverySummary(item.delivery)}
                  </div> : null}
                  {item.phoneFile && <a href={'data:application/octet-stream;base64,' + item.phoneFile.data}
                    download={item.phoneFile.name} onClick={e => e.stopPropagation()}>附件 · {item.phoneFile.name}</a>}
                  {item.phoneReport && <details><summary>手机交付自查</summary><div style={{ whiteSpace: 'pre-wrap' }}>{item.phoneReport}</div></details>}
                  {!item.parentId && <DeliveryCheck initial={item.delivery}
                    save={delivery => save(items.map(row => row.id === item.id ? { ...row, delivery } : row))} />}
                  <div className="assignment-date">
                    {item.location && <span>{item.location} · {item.minutes ?? 5} 分钟　</span>}
                    {item.due && <>截止 <time dateTime={item.due}>{deadlineFormat.format(new Date(item.due))}</time></>}
                  </div>
                </div>
                <span className={expired ? 'assignment-remaining is-expired' : 'assignment-remaining'}>
                  {item.done ? '已完成' : !item.due ? '不限时间' : expired ? '已逾期' : formatRemaining(remaining)}
                </span>
                <button type="button" className="btn btn-quiet btn-sm" aria-label={'编辑：' + item.title}
                  onClick={() => {
                    setTitle(item.title)
                    setDue(item.due)
                    setPlace(item.location)
                    setMinutes(String(item.minutes ?? 5))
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
