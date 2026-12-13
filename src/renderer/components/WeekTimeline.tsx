import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { DayColumn, WeekItem } from '@shared/domain/types'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import { dayTimeLabel, eventWhen } from '../schedule-display'
import { useWeekFeedback, weekEventTitle } from './WeekFeedback'
import DrawerLayer from './DrawerLayer'
import { pastelOf, type PastelTheme } from '@shared/pastel'
import { usePreferencesStore } from '../stores/preferences-store'
import { usePixelStore } from '../pixel/pixel-store'
import { skyModeOfHour } from '../pixel/sky-math'
import { HOUR_HEIGHT, buildWeekTimeline, nowLineTop } from '../schedule-insights'
import { weekdayShort } from '../ui-text'
import Icon from './Icon'

interface WeekTimelineProps {
  readonly days: readonly DayColumn[]
  readonly empty?: boolean
  readonly hourHeight?: number
  readonly onSelect: (eventId: string) => void
  readonly onCreate: (date: number) => void
  readonly focusTodaySignal?: number
  readonly highlightEventId?: string
}

export default function WeekTimeline({
  days,
  empty = false,
  hourHeight = HOUR_HEIGHT,
  onSelect,
  onCreate,
  focusTodaySignal,
  highlightEventId
}: WeekTimelineProps): React.ReactElement {
  const { eventProps, drawer } = useWeekFeedback(onSelect)
  const theme = usePreferencesStore((state) => state.theme)
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)
  const effectiveTheme: PastelTheme =
    uiStyle === 'pixel16'
      ? (skyModeOfHour(minutesOfDay / 60) === 'day' && theme !== 'dark' ? 'light' : 'dark')
      : uiStyle === 'nebula' ? 'dark' : theme
  const [now, setNow] = useState(() => Date.now())
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const layout = useMemo(() => buildWeekTimeline(days, hourHeight), [days, hourHeight])
  const [picker, setPicker] = useState<{ items: readonly WeekItem[]; date: number }>()
  const firstDay = days[0]?.date
  const positioned = useRef<number>()
  const lastSignal = useRef<number>()
  const hours = Array.from(
    { length: layout.rangeEndHour - layout.rangeStartHour + 1 },
    (_unused, index) => layout.rangeStartHour + index
  )

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const node = scrollRef.current
    if (!node) return
    if (positioned.current === firstDay && lastSignal.current === focusTodaySignal) return
    positioned.current = firstDay
    lastSignal.current = focusTodaySignal

    const today = days.find((day) => day.isToday)
    const col = node.querySelector<HTMLElement>('.timeline-col.is-today')
    node.scrollLeft = col
      ? node.scrollLeft + col.getBoundingClientRect().left - node.getBoundingClientRect().left -
        (node.clientWidth - col.clientWidth) / 2
      : 0
    const nowTop = today && !empty
      ? nowLineTop(today, Date.now(), layout.rangeStartHour, layout.totalHeight, hourHeight)
      : undefined
    const starts = layout.days.flatMap((day) => day.segments
      .filter(({ item }) => item.continuation !== 'continues_from_prev')
      .map(({ top }) => top))
    const firstEventTop = starts.length ? Math.min(...starts) : 0
    const visibleHeight = node.clientHeight - (node.querySelector('.timeline-col-head')?.clientHeight ?? 58)
    const inset = Math.max(12, visibleHeight / 3)
    node.scrollTop = Math.max(0, nowTop !== undefined
      ? nowTop - Math.min(140, inset)
      : firstEventTop - Math.min(hourHeight + 10, inset))
  }, [firstDay, days, empty, focusTodaySignal, hourHeight, layout])

  useEffect(() => {
    if (!highlightEventId) return
    scrollRef.current?.querySelector('.is-new')?.scrollIntoView?.({ block: 'center', inline: 'center' })
  }, [firstDay, highlightEventId])

  return (
    <div className="timeline-week">
      {drawer}
      {!empty && (
        <div className="timeline-legend">
          <span>
            <i className="legend-dot is-busy" aria-hidden="true" />
            日程
          </span>
          <span>
            <i className="legend-dot is-conflict" aria-hidden="true" />
            时间重叠
          </span>
          <span className="legend-hint">左键反馈完成情况，右键查看和编辑</span>
        </div>
      )}

      <div className="timeline-scroll" ref={scrollRef}>
        <div className="timeline-canvas">
          <div className="timeline-gutter">
            <div className="timeline-gutter-head" />
            <div className="timeline-gutter-body" style={{ height: layout.totalHeight }}>
              {hours.map((hour) => (
                <span
                  key={hour}
                  className="timeline-hour-label"
                  style={{ top: (hour - layout.rangeStartHour) * hourHeight }}
                >
                  {String(hour).padStart(2, '0')}:00
                </span>
              ))}
            </div>
          </div>

          {layout.days.map(({ day, groups, pending }) => {
            const nowTop = nowLineTop(day, now, layout.rangeStartHour, layout.totalHeight, hourHeight)
            return (
              <section key={day.date} className={`timeline-col ${day.isToday ? 'is-today' : ''}`}>
                <header className="timeline-col-head">
                  <div className="timeline-col-date">
                    <span className="day-name">{day.isToday ? '今天' : weekdayShort(day.date)}</span>
                    <span className={`day-number ${day.isToday ? 'is-today' : ''}`}>
                      {new Date(day.date).getDate()}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="day-add"
                    onClick={() => onCreate(day.date)}
                    aria-label={`在${formatDateLabel(day.date)}添加安排`}
                    title="添加安排"
                  >
                    <Icon name="plus" size={14} />
                  </button>
                  {pending.length > 0 && (
                    <button
                      type="button"
                      className="pending-chip"
                      {...(pending.length === 1 ? eventProps(pending[0]) : {
                        onClick: () => setPicker({ items: pending, date: day.date }),
                        title: `${pending.length} 项时间待定`
                      })}
                    >
                      待定 {pending.length}
                    </button>
                  )}
                </header>

                <div
                  className="timeline-col-body"
                  style={{ height: layout.totalHeight, backgroundSize: `100% ${hourHeight}px` }}
                >
                  {groups.map(({ segments: cluster, top, height, compact, overlapping }) => {
                    const first = cluster[0]
                    if (!first) return null
                    if (cluster.length === 1) {
                      const pastel = first.item.hasConflict ? undefined : pastelOf(first.item.eventId, effectiveTheme)
                      return (
                        <button
                          key={`${first.item.eventId}-${first.startAt}`}
                          type="button"
                          className={`timeline-event ${highlightEventId === first.item.eventId ? 'is-new' : ''} ${first.item.hasConflict ? 'has-conflict' : ''} ${
                            first.item.continuation === 'continues_from_prev' ? 'is-continued' : ''
                          } ${first.height < 38 ? 'is-tiny' : ''} ${first.height < 72 ? 'is-short' : ''}`}
                          style={{
                            top,
                            height,
                            left: '2px',
                            width: 'calc(100% - 4px)',
                            zIndex: 1,
                            ...(pastel
                              ? {
                                  backgroundColor: pastel.bg,
                                  color: pastel.fg,
                                  borderColor: pastel.border,
                                  borderLeftColor: pastel.border
                                }
                              : {})
                          }}
                          {...eventProps(first.item)}
                          aria-label={`${first.item.title}，${eventWhen(first.item)}`}
                        >
                          <span className="timeline-event-time">
                            {dayTimeLabel(first.item, day.date)}
                            {first.item.hasNote && (
                              <span className="event-has-note" title="含详细内容，右键查看" aria-label="含详细内容">
                                <Icon name="note" size={10} />
                              </span>
                            )}
                          </span>
                          <span className="timeline-event-title">{weekEventTitle(first.item)}</span>
                          {first.height > 76 && first.item.location && (
                            <span className="timeline-event-location">{first.item.location}</span>
                          )}
                        </button>
                      )
                    }

                    const label = overlapping && cluster.every(({ laneCount }) => laneCount > 1)
                      ? `${cluster.length} 项重叠` : `${cluster.length} 项安排`
                    const isNew = cluster.some(({ item }) => item.eventId === highlightEventId)
                    const groupClass = 'timeline-cluster' + (overlapping ? '' : ' is-adjacent') + (isNew ? ' is-new' : '')
                    if (compact) {
                      return (
                        <button
                          type="button"
                          key={`compact-${first.startAt}`}
                          className={groupClass + ' is-compact'}
                          style={{ top, height }}
                          title={cluster.map(({ item }) => `${dayTimeLabel(item, day.date)} ${item.title}`).join('\n')}
                          aria-haspopup="dialog"
                          aria-label={`${formatDateLabel(day.date)} ${formatTime(first.startAt)}，查看${label}`}
                          onClick={() => setPicker({ items: cluster.map(({ item }) => item), date: day.date })}
                        >
                          <span className="timeline-cluster-head">{label}<Icon name="chevronRight" size={12} /></span>
                          {height >= 44 && <span className="timeline-cluster-title">{first.item.title}等</span>}
                        </button>
                      )
                    }
                    return (
                      <div
                        key={`cluster-${first.startAt}`}
                        className={groupClass}
                        style={{ top, height }}
                      >
                        <div className="timeline-cluster-head">
                          <Icon name={overlapping ? 'alert' : 'clock'} size={12} />
                          {label}
                        </div>
                        {cluster.map((segment) => (
                          <button
                            key={`${segment.item.eventId}-${segment.startAt}`}
                            type="button"
                            className="timeline-cluster-event"
                            {...eventProps(segment.item)}
                            aria-label={`${segment.item.title}，${eventWhen(segment.item)}`}
                          >
                            <span className="timeline-cluster-time">
                              {segment.item.isDeadlineOnly
                                ? formatTime(segment.item.deadlineAt ?? segment.item.endAt)
                                : segment.item.continuation === 'continues_from_prev' ? '延续' : formatTime(segment.item.startAt)}
                            </span>
                            <span className="timeline-cluster-title">{weekEventTitle(segment.item)}</span>
                          </button>
                        ))}
                      </div>
                    )
                  })}

                  {nowTop !== undefined && (
                    <span className="now-line" style={{ top: nowTop }} aria-label="当前时间">
                      <i />
                    </span>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      </div>
      {picker && (
        <DrawerLayer label="查看当天安排" busy={false} onDismiss={() => setPicker(undefined)}>
          <aside className="event-drawer">
            <header className="drawer-head">
              <h2 className="drawer-title">{formatDateLabel(picker.date)} · {picker.items.length} 项</h2>
              <button type="button" className="icon-button" aria-label="关闭当天安排" onClick={() => setPicker(undefined)}>
                <Icon name="close" size={18} />
              </button>
            </header>
            {picker.items.map((item) => (
              <button type="button" key={item.eventId} className="timeline-picker-item"
                {...eventProps(item, () => setPicker(undefined))}>
                <span>{dayTimeLabel(item, picker.date)}</span>
                <strong>{weekEventTitle(item)}</strong>
                <Icon name="chevronRight" size={16} />
              </button>
            ))}
          </aside>
        </DrawerLayer>
      )}
    </div>
  )
}
