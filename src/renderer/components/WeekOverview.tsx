import React, { useEffect, useRef, useState } from 'react'
import type { DayColumn } from '@shared/domain/types'
import { formatDateLabel, startOfDay } from '@shared/time-kit'
import { dayTimeLabel, eventWhen } from '../schedule-display'
import { pastelOf, type PastelTheme } from '@shared/pastel'
import { usePreferencesStore } from '../stores/preferences-store'
import { usePixelStore } from '../pixel/pixel-store'
import { skyModeOfHour } from '../pixel/sky-math'
import { busyMinutesOf } from '../schedule-insights'
import { weekdayShort } from '../ui-text'
import Icon from './Icon'

interface WeekOverviewProps {
  readonly days: readonly DayColumn[]
  readonly onSelect: (eventId: string) => void
  readonly onCreate: (date: number) => void
  readonly highlightEventId?: string
}

export default function WeekOverview({ days, onSelect, onCreate, highlightEventId }: WeekOverviewProps): React.ReactElement {
  const [expandedDate, setExpandedDate] = useState<number>()
  const overview = useRef<HTMLDivElement>(null)
  const highlightedDay = highlightEventId
    ? days.find((day) => day.items.some((item) => item.eventId === highlightEventId))
    : undefined

  useEffect(() => {
    if (highlightedDay && highlightedDay.items.findIndex((item) => item.eventId === highlightEventId) >= 3) {
      setExpandedDate(highlightedDay.date)
    }
  }, [highlightedDay, highlightEventId])

  useEffect(() => {
    if (!highlightEventId) return
    overview.current?.querySelector('.overview-event.is-new')?.scrollIntoView?.({ block: 'nearest' })
  }, [expandedDate, highlightedDay, highlightEventId])
  const theme = usePreferencesStore((state) => state.theme)
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)
  const effectiveTheme: PastelTheme =
    uiStyle === 'pixel16'
      ? (skyModeOfHour(minutesOfDay / 60) === 'day' && theme !== 'dark' ? 'light' : 'dark')
      : uiStyle === 'nebula' ? 'dark' : theme
  return (
    <div className="week-overview panel" ref={overview}>
      {days.map((day) => {
        const minutes = busyMinutesOf(day.items, startOfDay(day.date))
        const expanded = expandedDate === day.date
        return (
          <article key={day.date} className={`overview-day ${day.isToday ? 'is-today' : ''}`}>
            <header className="overview-head">
              <div className="overview-date" aria-current={day.isToday ? 'date' : undefined}>
                <strong>{new Date(day.date).getDate()}</strong>
                <span className="day-name">{day.isToday ? '今天' : weekdayShort(day.date)}</span>
              </div>
              <span className="overview-load">
                {minutes > 0 ? `已排 ${roundHour(minutes / 60)} 小时` : day.items.length ? `${day.items.length} 项` : '空闲'}
              </span>
            </header>

            {day.items.length > 0 && (
              <div className="overview-events">
                {(expanded ? day.items : day.items.slice(0, 3)).map((item) => {
                  const pastel = item.hasConflict ? undefined : pastelOf(item.eventId, effectiveTheme)
                  return (
                    <button
                      key={`${item.eventId}-${item.continuation}`}
                      type="button"
                      className={`overview-event ${highlightEventId === item.eventId ? 'is-new' : ''} ${item.hasConflict ? 'has-conflict' : ''}`}
                      style={
                        pastel
                          ? { backgroundColor: pastel.bg, color: pastel.fg, borderColor: pastel.border }
                          : undefined
                      }
                      onClick={() => onSelect(item.eventId)}
                      title={`${item.title} · ${eventWhen(item)}`}
                    >
                      <span className="overview-time">{dayTimeLabel(item, day.date)}</span>
                      <span className="overview-title">{item.title}</span>
                      {item.hasConflict && <span className="overview-flag">重叠</span>}
                    </button>
                  )
                })}
                {day.items.length > 3 && (
                  <button type="button" className="overview-more" aria-expanded={expanded}
                    onClick={() => setExpandedDate(expanded ? undefined : day.date)}>
                    {expanded ? '收起' : '还有 ' + (day.items.length - 3) + ' 项'}
                  </button>
                )}
              </div>
            )}

            <button type="button" className="overview-add" onClick={() => onCreate(day.date)}
              aria-label={`在${formatDateLabel(day.date)}添加安排`}>
              <Icon name="plus" size={16} />
              <span>添加安排</span>
            </button>
          </article>
        )
      })}
    </div>
  )
}

function roundHour(hours: number): number {
  return Math.round(hours * 10) / 10
}
