import React, { useState } from 'react'
import { LIMITS } from '@shared/schemas'
import { formatLocalDate, formatTime } from '@shared/time-kit'

export interface EventFormValues {
  readonly title: string
  readonly startAt: number
  readonly endAt: number
  readonly location?: string
  readonly note?: string
}

interface EventFormProps {
  readonly initial?: Partial<EventFormValues>
  readonly submitLabel: string
  readonly busy?: boolean
  readonly onSubmit: (values: EventFormValues) => Promise<string | undefined>
  readonly onCancel: () => void
}

export default function EventForm({
  initial,
  submitLabel,
  busy = false,
  onSubmit,
  onCancel
}: EventFormProps): React.ReactElement {
  const defaultStart = initial?.startAt ?? nextWholeHour(Date.now())
  const defaultEnd = initial?.endAt ?? defaultStart + 60 * 60 * 1000

  const [title, setTitle] = useState(initial?.title ?? '')
  const [date, setDate] = useState(() => formatLocalDate(defaultStart))
  const [startClock, setStartClock] = useState(() => formatTime(defaultStart))
  const [endClock, setEndClock] = useState(() => formatTime(defaultEnd))
  const [location, setLocation] = useState(initial?.location ?? '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [error, setError] = useState<string | undefined>(undefined)

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    const trimmedTitle = title.trim()
    if (trimmedTitle.length === 0) {
      setError('请填写日程标题。')
      return
    }
    const startAt = combineLocalDateTime(date, startClock)
    const endAt = combineLocalDateTime(date, endClock)
    if (startAt === undefined || endAt === undefined) {
      setError('请选择有效的日期和时间。')
      return
    }
    if (endAt <= startAt) {
      setError('结束时间需要晚于开始时间。')
      return
    }
    setError(undefined)
    const failure = await onSubmit({
      title: trimmedTitle,
      startAt,
      endAt,
      location: location.trim(),
      note: note.trim()
    })
    if (failure) setError(failure)
  }

  return (
    <form className="drawer-edit-form" onSubmit={(event) => void handleSubmit(event)}>
      <label className="drawer-edit-field">
        <span>标题</span>
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={LIMITS.titleChars}
          placeholder="例如：产品评审"
          autoFocus
        />
      </label>

      <label className="drawer-edit-field">
        <span>日期</span>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>

      <div className="drawer-edit-row">
        <label className="drawer-edit-field">
          <span>开始时间</span>
          <input type="time" value={startClock} onChange={(event) => setStartClock(event.target.value)} />
        </label>
        <label className="drawer-edit-field">
          <span>结束时间</span>
          <input type="time" value={endClock} onChange={(event) => setEndClock(event.target.value)} />
        </label>
      </div>

      <label className="drawer-edit-field">
        <span>地点（可选）</span>
        <input
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          maxLength={LIMITS.locationChars}
          placeholder="例如：3 号会议室"
        />
      </label>

      <label className="drawer-edit-field">
        <span>备注（可选）</span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={LIMITS.noteChars}
          rows={3}
          placeholder="补充背景或需要准备的事项"
        />
      </label>

      {error && <p className="drawer-edit-error">{error}</p>}

      <div className="drawer-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>
          取消
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy || title.trim().length === 0}>
          {busy ? '保存中…' : submitLabel}
        </button>
      </div>
    </form>
  )
}

function nextWholeHour(now: number): number {
  const date = new Date(now)
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + 1)
  return date.getTime()
}

function combineLocalDateTime(dateStr: string, timeStr: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(timeStr)) return undefined
  const parsed = new Date(`${dateStr}T${timeStr}:00`)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.getTime()
}
