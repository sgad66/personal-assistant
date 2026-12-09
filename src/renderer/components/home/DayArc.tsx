import React, { useMemo, useRef } from 'react'
import type { WeekItem } from '@shared/domain/types'
import { DAY_MS, formatRange, formatTime, startOfDay } from '@shared/time-kit'
import { monthLabel, weekdayLong } from '../../ui-text'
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

export default function DayArc({ now, items, onSelect }: DayArcProps): React.ReactElement {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const draggingRef = useRef(false)

  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)
  const isManualTime = usePixelStore((state) => state.isManualTime)
  const isTimeLapsePlaying = usePixelStore((state) => state.isTimeLapsePlaying)
  const setMinutesOfDay = usePixelStore((state) => state.setMinutesOfDay)
  const resetToRealTime = usePixelStore((state) => state.resetToRealTime)
  const toggleTimeLapse = usePixelStore((state) => state.toggleTimeLapse)
  const playSfx = usePixelStore((state) => state.playSfx)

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
          playSfx('blip')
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
                playSfx('blip')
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
