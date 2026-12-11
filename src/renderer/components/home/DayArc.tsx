import React, { useId, useMemo, useRef } from 'react'
import type { WeekItem } from '@shared/domain/types'
import { DAY_MS, formatRange, formatTime, startOfDay } from '@shared/time-kit'
import { monthLabel, weekdayLong } from '../../ui-text'
import { usePreferencesStore, usesClassicComponents } from '../../stores/preferences-store'
import { usePixelStore } from '../../pixel/pixel-store'
import { formatMinutesClock, skyPhaseLabelOfHour } from '../../pixel/sky-math'

interface DayArcProps {
  readonly now: number
  readonly items: readonly WeekItem[]
  readonly onSelect: (eventId: string) => void
}

const ARC_CX = 170
const ARC_CY = 164
const ARC_R = 140
const ARC_STEPS = 36

function arcPoint(ratio: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, ratio))
  const theta = Math.PI * (1 - clamped)
  return {
    x: Math.round(ARC_CX + ARC_R * Math.cos(theta)),
    y: Math.round(ARC_CY - ARC_R * Math.sin(theta))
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
    const rect = svg.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const svgX = (clientX - rect.left) * (340 / rect.width)
    const svgY = (clientY - rect.top) * (190 / rect.height)
    const angle = Math.atan2(Math.max(0, ARC_CY - svgY), svgX - ARC_CX)
    setMinutesOfDay((1 - angle / Math.PI) * 1440, true)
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
      aria-label={`当前时间 ${formatTime(now)}`}
    >
      <svg
        id="solar-svg"
        ref={svgRef}
        className="px-solar-svg"
        viewBox="0 0 340 190"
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
        <line
          x1="20"
          y1="164"
          x2="320"
          y2="164"
          stroke="var(--px-track)"
          strokeWidth="3"
          strokeDasharray="6 6"
        />

        <text
          x="170"
          y="14"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="10"
          className="font-pixel-num px-svg-shadow"
        >
          12:00
        </text>
        <text
          x="30"
          y="182"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="9"
          className="font-pixel-num px-svg-shadow"
        >
          00:00
        </text>
        <text
          x="310"
          y="182"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="9"
          className="font-pixel-num px-svg-shadow"
        >
          24:00
        </text>

        <g id="pixel-arc-dots">
          {arcDots.map((dot) => {
            const passed = dot.dotRatio <= ratio
            const fill = passed
              ? dot.dotRatio < 0.35
                ? '#38BDF8'
                : dot.dotRatio < 0.72
                  ? '#FFCA3A'
                  : '#FF6B35'
              : 'rgba(255,255,255,0.22)'
            return (
              <rect
                key={dot.dotRatio}
                x={dot.x - 3}
                y={dot.y - 3}
                width="6"
                height="6"
                fill={fill}
                stroke="#170D21"
                strokeWidth="1.5"
              />
            )
          })}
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
          <rect x="-12" y="-12" width="24" height="24" fill="rgba(255, 202, 58, 0.25)" />
          <rect x="-9" y="-9" width="18" height="18" fill="#170D21" />
          <rect x="-7" y="-7" width="14" height="14" fill="#FF6B35" />
          <rect x="-5" y="-5" width="6" height="6" fill="#FFCA3A" />
          <rect x="-3" y="-3" width="2" height="2" fill="#FFFFFF" />
        </g>
      </svg>

      <div
        className="px-solar-readout"
        onDoubleClick={resetToRealTime}
        title={isManualTime ? '双击恢复真实当前时间' : '拖拽上方日晷滑块预览昼夜'}
      >
        <span id="sky-phase-badge" className="px-phase-badge pixel-panel">
          {phaseLabel}
        </span>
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
