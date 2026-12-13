import React, { useId, useMemo, useRef } from 'react'
import type { WeekItem } from '@shared/domain/types'
import { DAY_MS, formatRange, formatTime, startOfDay } from '@shared/time-kit'
import { monthLabel, weekdayLong } from '../../ui-text'
import { usePreferencesStore, usesClassicComponents } from '../../stores/preferences-store'
import { usePixelStore } from '../../pixel/pixel-store'
import { formatMinutesClock, skyModeOfHour, skyPhaseLabelOfHour } from '../../pixel/sky-math'

interface DayArcProps {
  readonly now: number
  readonly items: readonly WeekItem[]
  readonly onSelect: (eventId: string) => void
}

const ARC_CX = 240
const ARC_CY = 126
const ARC_RX = 216
const ARC_RY = 105
const ARC_STEPS = 68

function arcPoint(ratio: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, ratio))
  const theta = Math.PI * (1 - clamped)
  return {
    x: Math.round(ARC_CX + ARC_RX * Math.cos(theta)),
    y: Math.round(ARC_CY - ARC_RY * Math.sin(theta))
  }
}

const CLASSIC_CX = 180
const CLASSIC_CY = 132
const CLASSIC_R = 116

function classicPolar(ratio: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, ratio))
  const angle = Math.PI * (1 - clamped)
  return {
    x: CLASSIC_CX + CLASSIC_R * Math.cos(angle),
    y: CLASSIC_CY - CLASSIC_R * Math.sin(angle)
  }
}

function classicArcPath(startRatio: number, endRatio: number): string {
  const s = classicPolar(startRatio)
  const e = classicPolar(endRatio)
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${CLASSIC_R} ${CLASSIC_R} 0 0 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`
}

export default function DayArc({ now, items, onSelect }: DayArcProps): React.ReactElement {
  const uid = useId().replace(/:/g, '')
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const draggingRef = useRef(false)

  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)
  const isManualTime = usePixelStore((state) => state.isManualTime)
  const isTimeLapsePlaying = usePixelStore((state) => state.isTimeLapsePlaying)
  const setMinutesOfDay = usePixelStore((state) => state.setMinutesOfDay)
  const resetToRealTime = usePixelStore((state) => state.resetToRealTime)
  const toggleTimeLapse = usePixelStore((state) => state.toggleTimeLapse)

  const ratio = Math.max(0, Math.min(1, minutesOfDay / 1440))
  const sun = arcPoint(ratio)
  const isNight = skyModeOfHour(minutesOfDay / 60) === 'night'
  const dayStart = startOfDay(now)
  const timedItems = items.filter((item) => item.timeLabel === 'timed')
  const dateObj = new Date(now)
  const dayNum = dateObj.getDate()

  const arcDots = useMemo(
    () =>
      Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
        const dotRatio = i / ARC_STEPS
        const pt = arcPoint(dotRatio)
        return { dotRatio, x: pt.x, y: pt.y }
      }),
    []
  )

  const updateFromPointer = (clientX: number, clientY: number): void => {
    const svg = svgRef.current
    if (!svg) return
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
    const angle = Math.atan2(Math.max(0, ARC_CY - point.y) / ARC_RY, (point.x - ARC_CX) / ARC_RX)
    setMinutesOfDay(Math.min(1439, Math.round((1 - angle / Math.PI) * 1440)), true)
  }

  const phaseLabel = isManualTime
    ? skyPhaseLabelOfHour(minutesOfDay / 60).replace('拖拽日晷', '双击复位')
    : skyPhaseLabelOfHour(minutesOfDay / 60)

  if (usesClassicComponents(uiStyle)) {
    const gradId = `dayArcGrad-${uid}`
    const progress = Math.max(0.015, Math.min(0.985, (now - dayStart) / DAY_MS))
    const classicSun = classicPolar(progress)
    return (
      <div className="day-arc-wrap" aria-label={`当前时间 ${formatTime(now)}`}>
        <svg className="day-arc-svg" viewBox="0 -4 360 154" fill="none">
          <defs>
            <linearGradient id={gradId} x1="60" y1="132" x2="300" y2="132" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="var(--ink)" stopOpacity="0.22" />
              <stop offset="60%" stopColor="var(--ink)" stopOpacity="0.58" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.95" />
            </linearGradient>
          </defs>

          <line x1="48" y1={CLASSIC_CY} x2="312" y2={CLASSIC_CY} stroke="var(--line)" strokeWidth="1" />

          <path d={classicArcPath(0, 1)} stroke="var(--line-strong)" strokeWidth="1.5" strokeLinecap="round" />

          <path d={classicArcPath(0, progress)} stroke={`url(#${gradId})`} strokeWidth="2.4" strokeLinecap="round" />

          {[0.25, 0.5, 0.75].map((tick) => {
            const pt = classicPolar(tick)
            return <circle key={tick} cx={pt.x} cy={pt.y} r="2" fill="var(--muted-2)" fillOpacity="0.65" />
          })}

          {timedItems.map((item) => {
            const itemRatio = Math.max(0.02, Math.min(0.98, (item.startAt - dayStart) / DAY_MS))
            const pt = classicPolar(itemRatio)
            return (
              <g
                key={item.eventId}
                className="day-arc-event"
                onClick={() => onSelect(item.eventId)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelect(item.eventId)
                  }
                }}
              >
                <title>{`${item.title} · ${formatRange(item.startAt, item.endAt)}`}</title>
                <circle cx={pt.x} cy={pt.y} r="8" fill="transparent" />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="4"
                  fill="var(--surface)"
                  stroke={item.hasConflict ? 'var(--warn)' : 'var(--ink)'}
                  strokeWidth="2"
                />
              </g>
            )
          })}

          <circle cx={classicSun.x} cy={classicSun.y} r="9" fill="var(--accent)" fillOpacity="0.16" />
          <circle cx={classicSun.x} cy={classicSun.y} r="4.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />

          <text x="52" y="145" fontSize="9.5" fill="var(--muted-2)" fontFamily="inherit">
            00:00
          </text>
          <text x="180" y="10" textAnchor="middle" fontSize="9.5" fill="var(--muted-2)" fontFamily="inherit">
            12:00
          </text>
          <text x="308" y="145" textAnchor="end" fontSize="9.5" fill="var(--muted-2)" fontFamily="inherit">
            24:00
          </text>
        </svg>

        <div className="day-arc-readout">
          <strong className="day-arc-clock">{formatTime(now)}</strong>
          <span className="day-arc-date">
            {monthLabel(now)}
            {dayNum}日 · {weekdayLong(now)}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div
      id="solar-arc-container"
      className="px-solar-wrap"
      aria-label={isManualTime ? `预览时间 ${formatMinutesClock(minutesOfDay)}` : `当前时间 ${formatTime(now)}`}
    >
      <svg
        id="solar-svg"
        ref={svgRef}
        className="px-solar-svg"
        viewBox="0 0 480 145"
        shapeRendering="crispEdges"
        onPointerDown={(e) => {
          if ((e.target as Element | null)?.closest('.px-solar-marker')) return
          draggingRef.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          if (isTimeLapsePlaying) toggleTimeLapse()
          updateFromPointer(e.clientX, e.clientY)
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return
          updateFromPointer(e.clientX, e.clientY)
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return
          draggingRef.current = false
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId)
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false
        }}
      >
        <title>{phaseLabel}</title>
        <g id="pixel-arc-dots" fill="currentColor">
          {arcDots.map(({ dotRatio, x, y }) => dotRatio === 0 || dotRatio === 1
            ? <circle key={dotRatio} cx={x} cy={y} r="5" fill="white" stroke="#263755" strokeWidth="2" />
            : <rect key={dotRatio} x={x - 1.5} y={y - 1.5} width="3" height="3" />)}
        </g>

        {timedItems.map((item) => {
          const itemRatio = Math.max(0.02, Math.min(0.98, (item.startAt - dayStart) / DAY_MS))
          const pt = arcPoint(itemRatio)
          return (
            <g
              key={item.eventId}
              className="px-solar-marker"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation()
                onSelect(item.eventId)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(item.eventId)
                }
              }}
            >
              <title>{`${item.title} · ${formatRange(item.startAt, item.endAt)}`}</title>
              <rect x={pt.x - 9} y={pt.y - 9} width="18" height="18" fill="transparent" />
              <rect
                x={pt.x - 6}
                y={pt.y - 6}
                width="12"
                height="12"
                fill="#FFF9EB"
                stroke="#170D21"
                strokeWidth="2"
              />
              <rect
                x={pt.x - 2}
                y={pt.y - 2}
                width="4"
                height="4"
                fill={item.hasConflict ? '#F43F5E' : '#FF6B35'}
              />
            </g>
          )
        })}

        <g id="sun-node-group" transform={`translate(${sun.x}, ${sun.y})`}>
          {isNight ? (
            <>
              <circle r="15" fill="#FFF4D1" stroke="#A7CAED" strokeWidth="2" />
              <path d="M-6-2l2 2 2-2M3-2l2 2 2-2M-2 4h5" stroke="#233356" fill="none" strokeWidth="2" />
              <path d="M-10-8h4v3h-4zM5 7h3v3H5z" fill="#DED8BE" />
            </>
          ) : (
            <>
              <circle r="14" fill="#FFCE46" stroke="#F39232" strokeWidth="2" />
              <path d="M0-21v4M0 17v4M17 0h4M-21 0h4M12-12l3-3M12 12l3 3M-12-12l-3-3M-12 12l-3 3" stroke="#FFB937" strokeWidth="3" />
              <path d="M-6-3v4M6-3v4M-3 3l2 2h2l2-2" fill="none" stroke="#25334b" strokeWidth="2" />
            </>
          )}
        </g>
      </svg>

      <div
        className="px-solar-readout"
        onDoubleClick={resetToRealTime}
        title={isManualTime ? '双击恢复真实当前时间' : '拖拽上方日晷滑块预览昼夜'}
      >
        {isManualTime && <button type="button" className="px-reset-time" onClick={resetToRealTime}>恢复当前时间</button>}
        <div id="clock-display" className="px-clock font-pixel-num pixel-text-shadow">
          {formatMinutesClock(minutesOfDay)}
        </div>
        <div className="px-date-line pixel-text-shadow">
          {monthLabel(now)}
          {dayNum}日 · {weekdayLong(now)}
        </div>
      </div>
    </div>
  )
}
