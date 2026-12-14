import React, { useLayoutEffect, useRef, useState } from 'react'
import type { WeekItem, WeekView } from '@shared/domain/types'
import { formatDateShort, formatLocalDate, formatTime, getWeekDays, startOfDay } from '@shared/time-kit'
import { weekdayLong } from '../../ui-text'
import Icon, { type IconName } from '../Icon'
import { ErrandPlans, errandTime } from '../../context/ErrandSuggestion'
import AssignmentTodos, { readAssignments, sortAssignments } from './AssignmentTodos'
import { deliverySummary } from './delivery-check-data'
import HomeWeekTimeline from './HomeWeekTimeline'
import { HOME_VIEWS, type HomeView } from './home-layout'
import ThoughtsPanel from './ThoughtsPanel'
import type { Thought } from './thoughts'
import ReviewBook from './ReviewBook'
import { useReviewBookStore } from './review-book-storage'

const cards = [
  ...HOME_VIEWS.filter((item): item is Exclude<(typeof HOME_VIEWS)[number], { id: 'focus' }> => item.id !== 'focus'),
  { id: 'review', label: '复盘', icon: 'history' }
] as const
type CoverView = HomeView | 'review'

function scheduleTime(item: WeekItem, today: number): string {
  if (item.timeLabel === 'all_day_pending') return '全天'
  if (item.isDeadlineOnly && item.deadlineAt) return formatTime(item.deadlineAt)
  if (item.startAt < today) return '跨天'
  return formatTime(item.startAt)
}

function PreviewEmpty({ icon, children }: { readonly icon: IconName; readonly children: string }): React.ReactElement {
  return <span className="classic-home-preview-empty"><Icon name={icon} size={38} strokeWidth={1.25} />{children}</span>
}

function WeekPreview({ week, today, items }: {
  readonly week?: WeekView
  readonly today: number
  readonly items: readonly WeekItem[]
}): React.ReactElement {
  return (
    <>
      <span className="classic-home-week-strip">
        {getWeekDays(today).map((date) => {
          const hasEvents = week?.days.some((day) => day.date === date && day.items.length > 0)
          return (
            <span key={date} className="classic-home-week-day" data-events={hasEvents || undefined}
              aria-current={date === today ? 'date' : undefined}>
              <span className="classic-home-week-weekday">{weekdayLong(date).slice(-1)}</span>
              <time dateTime={formatLocalDate(date)}>{new Date(date).getDate()}</time>
            </span>
          )
        })}
      </span>
      <span className="classic-home-preview classic-home-agenda">
        {items.length ? items.slice(0, 3).map((item) => (
          <span key={item.eventId} className="classic-home-preview-row">
            <span className="classic-home-preview-time">{scheduleTime(item, today)}</span>
            <span className="classic-home-preview-label">{item.title}</span>
          </span>
        )) : <PreviewEmpty icon="calendar">{week ? '今天暂无日程' : '正在加载日程…'}</PreviewEmpty>}
      </span>
    </>
  )
}

function AssignmentsPreview({ items, now }: {
  readonly items: ReturnType<typeof readAssignments>
  readonly now: number
}): React.ReactElement {
  const plans = React.useContext(ErrandPlans)
  function hint(item: (typeof items)[number]) {
    const plan = plans.get(item.id)
    if (plan?.kind === 'gap') return '建议 ' + errandTime(plan.booking.startAt)
    if (plan?.kind === 'route') return errandTime(plan.depart) + ' 出发'
    if (plan?.kind === 'booked') return '已排 ' + errandTime(plan.event.startAt)
    return item.location?.slice(0, 8) || '不限时间'
  }
  const pending = items.filter((item) => !item.done)
  const complete = items.length - pending.length
  return (
    <>
      <span className="classic-home-preview">
        {pending.length ? pending.slice(0, 3).map((item) => (
          <span key={item.id} className="classic-home-preview-row">
            <span className="classic-home-task-box" aria-hidden="true" />
            <span className="classic-home-preview-label">{item.title}
              {item.delivery?.materials.length && Date.parse(item.due) - now <= 86400000
                ? ' · ' + deliverySummary(item.delivery) : null}</span>
            {item.due ? <time className="classic-home-preview-time" dateTime={item.due} data-overdue={Date.parse(item.due) <= now || undefined}>
              {formatDateShort(Date.parse(item.due))}
            </time> : <span className="classic-home-preview-time">{hint(item)}</span>}
          </span>
        )) : <PreviewEmpty icon="checkCircle">{items.length ? '待办已全部完成' : '暂无未完成待办'}</PreviewEmpty>}
      </span>
      {items.length > 0 && (
        <span className="classic-home-task-progress">
          <progress aria-label="待办完成进度" value={complete} max={items.length} />
          <span>已完成 {complete}/{items.length}</span>
        </span>
      )}
    </>
  )
}

function ThoughtsPreview({ thoughts }: { readonly thoughts: readonly Thought[] }): React.ReactElement {
  return (
    <span className="classic-home-preview classic-home-memos">
      {thoughts.length ? thoughts.slice(0, 3).map((item) => (
        <span key={item.id} className="classic-home-preview-row">
          <Icon name="note" size={15} />
          <span className="classic-home-preview-label">{item.text}</span>
          <time className="classic-home-preview-time" dateTime={formatLocalDate(item.updatedAt)}>{formatDateShort(item.updatedAt)}</time>
        </span>
      )) : <PreviewEmpty icon="pencil">暂无随想</PreviewEmpty>}
    </span>
  )
}

function ReviewPreview({ note, review }: { readonly note?: string; readonly review?: string }): React.ReactElement {
  const summary = review?.trim().replace(/^(?:#{1,6}\s*)?当天回顾[：:]?\s*/u, '')
  return (
    <span className="classic-home-journal">
      <span className="classic-home-journal-page">
        <span className="classic-home-journal-label">AI 复盘</span>
        <span className="classic-home-journal-excerpt">{summary || '尚未生成'}</span>
      </span>
      <span className="classic-home-journal-page">
        <span className="classic-home-journal-label">我的手记</span>
        <span className="classic-home-journal-excerpt">{note?.trim() || '尚未记录'}</span>
      </span>
    </span>
  )
}

interface Props {
  readonly now: number
  readonly week?: WeekView
  readonly thoughts: readonly Thought[]
  readonly onThoughtsChange: (thoughts: readonly Thought[]) => void
  readonly capture: React.ReactNode
  readonly focusPanel: React.ReactNode
  readonly onKickoff?: () => void
}

export default function ClassicHomeCover({ now, week, thoughts, onThoughtsChange, capture, focusPanel, onKickoff }: Props): React.ReactElement {
  const [view, setView] = useState<CoverView>()
  const lastView = useRef<CoverView>()
  const buttons = useRef<Partial<Record<CoverView, HTMLButtonElement | null>>>({})
  const back = useRef<HTMLButtonElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const today = startOfDay(now)
  const reviewPage = useReviewBookStore((state) => state.pages[formatLocalDate(today)])

  useLayoutEffect(() => {
    if (!lastView.current) return
    const page = container.current?.closest('.home-page')
    if (page) page.scrollTop = 0
    const target = view ? back.current : buttons.current[lastView.current]
    target?.focus({ preventScroll: true })
  }, [view])

  function open(next: CoverView): void {
    lastView.current = next
    setView(next)
  }

  const todayItems = week?.days.find((day) => day.date === today)?.items ?? []
  const assignments = view ? [] : sortAssignments(readAssignments())
  const previews = {
    week: <WeekPreview week={week} today={today} items={todayItems} />,
    assignments: <AssignmentsPreview items={assignments} now={now} />,
    thoughts: <ThoughtsPreview thoughts={thoughts} />,
    review: <ReviewPreview note={reviewPage?.note} review={reviewPage?.review} />
  }
  const details = {
    week: week ? '今日 ' + todayItems.length + ' 项' : undefined,
    assignments: assignments.filter((item) => !item.done).length + ' 项未完成',
    thoughts: thoughts.length + ' 条',
    review: formatDateShort(now)
  }

  return (
    <div ref={container} className="classic-home-content">
      {view ? (
        <section className="classic-home-expanded" aria-labelledby="classic-home-panel-title">
          <header className="classic-home-expanded-head">
            <button ref={back} type="button" className="btn btn-quiet btn-sm" onClick={() => setView(undefined)}>
              <Icon name="arrowLeft" size={16} />
              返回封面
            </button>
            <h2 id="classic-home-panel-title">{view === 'review' ? '复盘日记书' : HOME_VIEWS.find(({ id }) => id === view)?.label}</h2>
          </header>
          {view === 'week' ? <HomeWeekTimeline week={week} />
            : view === 'assignments' ? <AssignmentTodos now={now} />
            : view === 'thoughts' ? <ThoughtsPanel thoughts={thoughts} onChange={onThoughtsChange} />
            : view === 'review' ? <ReviewBook now={now} thoughts={thoughts} />
            : focusPanel}
        </section>
      ) : (
        <header className="classic-home-clock">
          <time dateTime={formatTime(now)}>{formatTime(now)}</time>
          <div>
            <span>{formatDateShort(now)} · {weekdayLong(now)}</span>
            <span className="classic-clock-actions">
              <button ref={(element) => { buttons.current.focus = element }} type="button" onClick={() => open('focus')}>
                <Icon name="target" size={16} />
                近期焦点
              </button>
              {onKickoff && (
                <button type="button" onClick={onKickoff}>
                  <Icon name="calendar" size={16} />
                  明日启动包
                </button>
              )}
            </span>
          </div>
        </header>
      )}
      {capture}
      {!view && (
        <div className="classic-home-grid">
          {cards.map(({ id, label }) => (
            <button
              key={id}
              ref={(element) => { buttons.current[id] = element }}
              type="button"
              className={'classic-home-tile tile-' + id}
              aria-label={'展开' + label}
              aria-describedby={'classic-home-preview-' + id}
              onClick={() => open(id)}
            >
              <span className="classic-home-tile-head">
                <span className="classic-home-tile-label">{label}</span>
                {details[id] && <span className="classic-home-tile-detail">{details[id]}</span>}
                <Icon name="chevronRight" size={16} />
              </span>
              <span id={'classic-home-preview-' + id} className="classic-home-tile-body">
                {previews[id]}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
