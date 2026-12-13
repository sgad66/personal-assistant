import React, { useState } from 'react'
import { DEADLINE_INTERVAL_PRESETS } from '@shared/reminder/deadline-reminder'
import { LIMITS } from '@shared/schemas'
import { formatLocalDate, formatTime, HOUR_MS, MINUTE_MS, truncateToMinute } from '@shared/time-kit'
import { formatDuration } from '../schedule-insights'
import Icon from './Icon'

export interface EventFormValues {
  readonly title: string
  readonly startAt: number
  readonly endAt: number
  readonly location?: string
  readonly note?: string
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly deadlineReminderIntervalHours?: number | null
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
  const [defaultStart] = useState(() => initial?.startAt ?? nextWholeHour(Date.now()))
  const [duration] = useState(() => initial?.endAt === undefined ? HOUR_MS : initial.endAt - defaultStart)

  const [title, setTitle] = useState(initial?.title ?? '')
  const [isDeadlineOnly, setIsDeadlineOnly] = useState(Boolean(initial?.isDeadlineOnly))
  const [date, setDate] = useState(() => formatLocalDate(defaultStart))
  const [startClock, setStartClock] = useState(() => formatTime(defaultStart))
  // Preserve the duration across midnight until the user chooses an explicit end.
  const [manualEnd, setManualEnd] = useState<{ date: string; clock: string }>()
  const startAt = combineLocalDateTime(date, startClock)
  const suggestedEnd = (startAt ?? defaultStart) + duration
  const endDate = manualEnd?.date ?? formatLocalDate(suggestedEnd)
  const endClock = manualEnd?.clock ?? formatTime(suggestedEnd)
  const endAt = combineLocalDateTime(endDate, endClock)
  const [deadlineDate, setDeadlineDate] = useState(() =>
    initial?.deadlineAt !== undefined ? formatLocalDate(initial.deadlineAt) : undefined
  )
  const [deadlineClock, setDeadlineClock] = useState(() =>
    initial?.deadlineAt !== undefined ? formatTime(initial.deadlineAt) : '23:59'
  )
  const [intervalChoice, setIntervalChoice] = useState<string>(() =>
    initial?.deadlineReminderIntervalHours !== undefined && initial?.deadlineReminderIntervalHours !== null
      ? String(initial.deadlineReminderIntervalHours)
      : ''
  )
  const [location, setLocation] = useState(initial?.location ?? '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [error, setError] = useState<string | undefined>(undefined)

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy) return
    const trimmedTitle = title.trim()
    if (trimmedTitle.length === 0) {
      setError('请填写日程标题。')
      return
    }
    if (isDeadlineOnly) {
      const deadlineAt = combineLocalDateTime(deadlineDate ?? date, deadlineClock)
      if (deadlineAt === undefined) {
        setError('请选择有效的截止日期和时间。')
        return
      }
      const startAt = truncateToMinute(deadlineAt - 30 * MINUTE_MS)
      const endAt = truncateToMinute(deadlineAt)
      setError(undefined)
      const parsedInterval = intervalChoice === '' ? null : Number(intervalChoice)
      const failure = await onSubmit({
        title: trimmedTitle,
        startAt,
        endAt,
        location: location.trim(),
        note: note.trim(),
        isDeadlineOnly: true,
        deadlineAt: endAt,
        deadlineReminderIntervalHours: parsedInterval
      })
      if (failure) setError(failure)
      return
    }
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
      note: note.trim(),
      ...(initial?.isDeadlineOnly ? { isDeadlineOnly: false } : {})
    })
    if (failure) setError(failure)
  }

  return (
    <form className="drawer-edit-form" aria-busy={busy} onSubmit={(event) => void handleSubmit(event)}
      onChange={() => { if (error) setError(undefined) }}>
      <fieldset disabled={busy} className="drawer-edit-fields">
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

        <label className="drawer-deadline-toggle">
          <input
            type="checkbox"
            checked={isDeadlineOnly}
            onChange={(event) => setIsDeadlineOnly(event.target.checked)}
          />
          <span>只设截止时间，可选周期提醒</span>
        </label>

        {isDeadlineOnly ? (
          <>
            <div className="drawer-edit-row">
              <label className="drawer-edit-field">
                <span>截止日期</span>
                <input
                  type="date"
                  value={deadlineDate ?? date}
                  onChange={(event) => setDeadlineDate(event.target.value)}
                />
              </label>
              <label className="drawer-edit-field">
                <span>截止时间</span>
                <input
                  type="time"
                  value={deadlineClock}
                  onChange={(event) => setDeadlineClock(event.target.value)}
                />
              </label>
            </div>
            <label className="drawer-edit-field">
              <span>提醒频率</span>
              <select
                value={intervalChoice}
                onChange={(event) => setIntervalChoice(event.target.value)}
                aria-label="截止事项提醒频率"
              >
                <option value="">跟随全局设置</option>
                {DEADLINE_INTERVAL_PRESETS.map((preset) => (
                  <option key={preset.hours} value={String(preset.hours)}>
                    {preset.label}
                  </option>
                ))}
                <option value="0">仅截止前 10 分钟提醒一次</option>
              </select>
            </label>
          </>
        ) : (
          <>
            <div className="drawer-edit-row">
              <label className="drawer-edit-field">
                <span>开始日期</span>
                <input type="date" value={date} onChange={(event) => {
                  const nextDate = event.target.value
                  if (manualEnd && nextDate && (endDate === date || endDate < nextDate)) {
                    setManualEnd({ date: nextDate, clock: endClock })
                  }
                  setDate(nextDate)
                }} />
              </label>
              <label className="drawer-edit-field">
                <span>开始时间</span>
                <input type="time" value={startClock} onChange={(event) => setStartClock(event.target.value)} />
              </label>
            </div>
            <div className="drawer-edit-row">
              <label className="drawer-edit-field">
                <span>结束日期</span>
                <input type="date" min={date} value={endDate}
                  onChange={(event) => setManualEnd({ date: event.target.value, clock: endClock })} />
              </label>
              <label className="drawer-edit-field">
                <span>结束时间</span>
                <input type="time" value={endClock}
                  onChange={(event) => setManualEnd({ date: endDate, clock: event.target.value })} />
              </label>
            </div>
            {startAt !== undefined && endAt !== undefined && endAt > startAt && (
              <p className="drawer-duration-hint" role="status">
                {date !== endDate ? '跨天 · ' : ''}共 {formatDuration(endAt - startAt)}
              </p>
            )}
          </>
        )}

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
          <span>详细内容 / 备注（可选）</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={LIMITS.noteChars}
            rows={3}
            placeholder="补充会议议程、提交要求、链接或需要准备的事项（支持换行）"
          />
        </label>
      </fieldset>
      <div className="drawer-actions">
        {error && <p className="drawer-edit-error" role="alert">{error}</p>}
        <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>
          取消
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy || title.trim().length === 0}>
          <Icon name="check" size={17} />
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
  const value = parsed.getTime()
  if (!Number.isFinite(value) || formatLocalDate(value) !== dateStr || formatTime(value) !== timeStr) return undefined
  return value
}
