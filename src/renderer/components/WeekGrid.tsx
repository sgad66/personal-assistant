import React, { useEffect, useRef } from 'react'
import type { DayColumn } from '@shared/domain/types'
import { formatDateLabel } from '@shared/time-kit'
import { dayTimeLabel } from '../schedule-display'
import { useWeekFeedback, weekEventTitle } from './WeekFeedback'
import { weekdayShort } from '../ui-text'
import Icon from './Icon'

interface WeekGridProps {
  readonly days: readonly DayColumn[]
  readonly onSelect: (eventId: string) => void
  readonly onCreate: (date: number) => void
  readonly focusTodaySignal?: number
  readonly highlightEventId?: string
}

export default function WeekGrid({
  days,
  onSelect,
  onCreate,
  focusTodaySignal,
  highlightEventId
}: WeekGridProps): React.ReactElement {
  const { eventProps, drawer } = useWeekFeedback(onSelect)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const firstDay = days[0]?.date

  useEffect(() => {
    const container = scrollRef.current
    const todayCol = container?.querySelector<HTMLElement>('.day-column.is-today')
    if (!container) return
    container.scrollTop = todayCol
      ? container.scrollTop + todayCol.getBoundingClientRect().top - container.getBoundingClientRect().top
      : 0
    container.scrollLeft = todayCol
      ? container.scrollLeft + todayCol.getBoundingClientRect().left - container.getBoundingClientRect().left -
        (container.clientWidth - todayCol.clientWidth) / 2
      : 0
  }, [firstDay, focusTodaySignal])

  useEffect(() => {
    if (!highlightEventId) return
    scrollRef.current?.querySelector('.event-card.is-new')?.scrollIntoView?.({ inline: 'center', block: 'nearest' })
  }, [firstDay, highlightEventId])

  return (
    <div className="week-grid-scroll" ref={scrollRef}>
      {drawer}
      <div className="week-grid" aria-label="周日程表">
      {days.map((day) => (
        <section key={day.date} className={`day-column ${day.isToday ? 'is-today' : ''}`}>
          <header className="day-head">
            <div className="day-head-copy">
              <span className="day-name">{day.isToday ? '今天' : weekdayShort(day.date)}</span>
              <span className={`day-number ${day.isToday ? 'is-today' : ''}`}>{new Date(day.date).getDate()}</span>
            </div>
            <button
              type="button"
              className="day-add"
              onClick={() => onCreate(day.date)}
              aria-label={`在${formatDateLabel(day.date)}添加安排`}
              title="在这一天添加安排"
            >
              <Icon name="plus" size={14} />
            </button>
          </header>

          <div className="day-items">
            {day.items.length === 0 && (
              <button type="button" className="day-empty" onClick={() => onCreate(day.date)}
                aria-label={`${formatDateLabel(day.date)}空闲，添加安排`}>
                <span aria-hidden="true">
                  <Icon name="plus" size={14} />
                </span>
                空闲
              </button>
            )}
            {day.items.map((item) => (
              <button
                key={`${item.eventId}-${item.continuation}`}
                type="button"
                className={`event-card ${highlightEventId === item.eventId ? 'is-new' : ''} ${item.hasConflict ? 'has-conflict' : ''} ${
                  item.continuation === 'continues_from_prev' ? 'is-continuation' : ''
                }`}
                {...eventProps(item)}
              >
                <span className="event-time">
                  {dayTimeLabel(item, day.date)}
                  {item.hasNote && (
                    <span className="event-has-note" title="含详细内容，右键查看" aria-label="含详细内容">
                      <Icon name="note" size={11} />
                    </span>
                  )}
                </span>
                <span className="event-title">{weekEventTitle(item)}</span>
                {item.location && (
                  <span className="event-location">
                    <Icon name="pin" size={11} />
                    {item.location}
                  </span>
                )}
                {item.hasConflict && <span className="event-flag">时间重叠</span>}
              </button>
            ))}
          </div>
        </section>
        ))}
      </div>
    </div>
  )
}
