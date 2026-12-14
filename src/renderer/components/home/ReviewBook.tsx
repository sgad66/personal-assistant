import React, { useRef, useState } from 'react'
import { REVIEW_NOTE_LIMIT, reviewDateSchema } from '@shared/daily-review'
import { addDays, formatLocalDate, getWeekStart, startOfDay } from '@shared/time-kit'
import { weekdayLong } from '../../ui-text'
import Icon from '../Icon'
import { readAssignments } from './AssignmentTodos'
import { readProgress, saveProgress } from '../../focus-progress'
import { useReviewBookStore } from './review-book-storage'
import type { Thought } from './thoughts'
import '../../styles/review-book.css'

const dateTitle = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })

function ReviewResult({ review }: { review: string }): React.ReactElement {
  const paragraphs: { title?: string; text: string }[] = []
  for (const line of review.split('\n').map(text => text.trim()).filter(Boolean)) {
    const heading = /^(?:#{1,6}\s*)?[「【]?(当天回顾|可以改进|接下来三天|整周复盘)[」】]?\s*(?:[：:]\s*|$)/u.exec(line)
    const previous = paragraphs.at(-1)
    if (heading) {
      paragraphs.push({ title: heading[1], text: line.slice(heading[0].length) })
    } else if (previous?.title && !previous.text) {
      // Older reviews put the heading on its own line.
      previous.text = line
    } else {
      paragraphs.push({ text: line })
    }
  }
  return (
    <div className="review-book-result" aria-live="polite">
      {paragraphs.map(({ title, text }, index) => (
        <p key={index}>{title && <strong>{title}：</strong>}{text}</p>
      ))}
    </div>
  )
}

interface Props {
  readonly now: number
  readonly thoughts: readonly Thought[]
}

export default function ReviewBook({ now, thoughts }: Props): React.ReactElement {
  const today = startOfDay(now)
  const [pastDay, setPastDay] = useState<number>()
  const [direction, setDirection] = useState<'previous' | 'next'>()
  const calendar = useRef<HTMLDetailsElement>(null)
  const swipeStart = useRef<{ id: number; x: number; y: number }>()
  const day = pastDay ?? today
  const date = formatLocalDate(day)
  const [records, setRecords] = useState(readProgress)
  const [recordError, setRecordError] = useState('')
  const completed = records.filter(row => row.actual && formatLocalDate(row.savedAt) === date)
  const isSunday = new Date(day).getDay() === 0
  const page = useReviewBookStore((state) => state.pages[date])
  const pending = useReviewBookStore((state) => Boolean(state.pending[date]))
  const error = useReviewBookStore((state) => state.errors[date])

  function goTo(next: number): void {
    if (next > today || next === day || !reviewDateSchema.safeParse(formatLocalDate(next)).success) return
    setDirection(next < day ? 'previous' : 'next')
    setPastDay(next === today ? undefined : next)
  }

  function generate(): void {
    const from = isSunday ? getWeekStart(day) : day
    const nextDay = addDays(day, 1)
    const upcomingEnd = addDays(nextDay, 3)
    const inReview = (time: number): boolean => time >= from && time < nextDay
    const assignments = readAssignments().map(({ title, due, done, completedAt }) => ({
      title: title.trim().slice(0, 120),
      dueAt: due ? Date.parse(due) : undefined,
      done,
      completedAt: typeof completedAt === 'number' && Number.isFinite(completedAt) ? completedAt : undefined
    })).filter(({ title, dueAt, completedAt }) =>
      title && ((dueAt !== undefined && (inReview(dueAt) || (dueAt >= nextDay && dueAt < upcomingEnd))) ||
        (completedAt !== undefined && inReview(completedAt)))
    ).sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity)).slice(0, 48)
    const recentThoughts = thoughts.filter(({ updatedAt }) => inReview(updatedAt))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 16)
      .map(({ text, updatedAt }) => ({ text: text.trim().slice(0, 320), updatedAt }))
    const book = useReviewBookStore.getState()
    const previousNotes = []
    for (let past = from; past < day; past = addDays(past, 1)) {
      const key = formatLocalDate(past)
      const text = book.pages[key]?.note?.trim()
      if (text) previousNotes.push({ date: key, text: text.slice(0, 800) })
    }
    void book.generate({ date, assignments, thoughts: recentThoughts, note: page?.note ?? '', previousNotes })
  }

  return (
    <div className="review-book">
      <div className="review-book-leaf" data-turn={direction} key={date}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          if (event.target instanceof Element && event.target.closest('button, input, textarea, details, .review-book-result')) return
          swipeStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        }}
        onPointerCancel={() => { swipeStart.current = undefined }}
        onPointerLeave={() => { swipeStart.current = undefined }}
        onPointerUp={(event) => {
          const start = swipeStart.current
          if (!start || start.id !== event.pointerId) return
          swipeStart.current = undefined
          const dx = event.clientX - start.x
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.5) {
            goTo(addDays(day, dx < 0 ? -1 : 1))
          }
        }}>
        <header className="review-book-header">
          <div className="review-book-date" aria-live="polite">
            <time dateTime={date}>{dateTitle.format(day)}</time>
            <span>{weekdayLong(day)}</span>
          </div>
          <details ref={calendar} className="review-book-calendar">
            <summary className="btn btn-quiet btn-sm" aria-label="打开日历" title="跳转日期">
              <Icon name="calendar" size={18} />
            </summary>
            <form onSubmit={(event) => {
              event.preventDefault()
              const value = new FormData(event.currentTarget).get('date')
              if (reviewDateSchema.safeParse(value).success) goTo(Date.parse(value + 'T00:00:00'))
              if (calendar.current) calendar.current.open = false
            }}>
              <label htmlFor="review-book-date-picker">跳转到日期</label>
              <input id="review-book-date-picker" type="date" name="date" defaultValue={date} max={formatLocalDate(today)} required />
              <button type="submit" className="btn btn-primary btn-sm">跳转</button>
            </form>
          </details>
        </header>

        <section className="review-book-ai" aria-labelledby="review-ai-title" aria-busy={pending}>
          <header>
            <h3 id="review-ai-title">AI 复盘</h3>
            <button type="button" className="btn btn-outline btn-sm" onClick={generate} disabled={pending}>
              <Icon name={page?.review ? 'refresh' : 'book'} size={15} />
              {pending ? '生成中…' : page?.review ? '重新生成' : 'AI 复盘'}
            </button>
          </header>
          {page?.review && <ReviewResult review={page.review} />}
        </section>

        {completed.length > 0 && <section>
          <h3>步骤耗时复盘</h3>
          {completed.map(row => <form className="assignment-form" key={row.id} onSubmit={event => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const step = String(data.get('step')).trim()
            if (!step) return setRecordError('请填写步骤。')
            try {
              saveProgress({ ...row, step, actual: Number(data.get('actual')) })
              setRecords(readProgress())
              setRecordError('已更新估时依据。')
            } catch {
              setRecordError('更新失败，请检查本地存储。')
            }
          }}>
            <span>{row.task} · 预计 {row.planned} 分钟 · 专注 {Math.round(row.spentMs / 60000)} 分钟</span>
            <label>步骤<input name="step" required maxLength={160} defaultValue={row.step} /></label>
            <label>实际分钟<input name="actual" type="number" required min={1} max={1440} defaultValue={row.actual} /></label>
            <button className="btn btn-quiet" type="submit">修正记录</button>
          </form>)}
          {recordError && <p role="status">{recordError}</p>}
        </section>}
        <section className="review-book-note">
          <label htmlFor="review-book-note">我的手记</label>
          <textarea id="review-book-note" data-record-edit={'review:review-' + date} maxLength={REVIEW_NOTE_LIMIT} value={page?.note ?? ''}
            onChange={(event) => useReviewBookStore.getState().saveNote(date, event.target.value)} />
        </section>
        {error && <p className="review-book-error" role="alert">{error}</p>}
      </div>

      <nav className="review-book-navigation" aria-label="日记书翻页">
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => goTo(addDays(day, -1))}>
          <Icon name="arrowLeft" size={16} /> 前一天
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => goTo(today)} disabled={day === today}>
          今天
        </button>
        <button type="button" className="btn btn-quiet btn-sm" disabled={day === today} onClick={() => goTo(addDays(day, 1))}>
          后一天 <Icon name="arrowRight" size={16} />
        </button>
      </nav>
    </div>
  )
}
