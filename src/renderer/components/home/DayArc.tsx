import React, { useId } from 'react'
import type { WeekItem } from '@shared/domain/types'
import { DAY_MS, formatRange, formatTime, startOfDay } from '@shared/time-kit'
import { monthLabel, weekdayLong } from '../../ui-text'

interface DayArcProps {
  readonly now: number
  readonly items: readonly WeekItem[]
  readonly onSelect: (eventId: string) => void
}

const CX = 180
const CY = 132
const R = 116

function polarPoint(ratio: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, ratio))
  // Left horizon (PI) -> zenith (PI/2) -> right horizon (0)
  const angle = Math.PI * (1 - clamped)
  return {
    x: CX + R * Math.cos(angle),
    y: CY - R * Math.sin(angle)
  }
}

function arcPath(startRatio: number, endRatio: number): string {
  const s = polarPoint(startRatio)
  const e = polarPoint(endRatio)
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${R} ${R} 0 0 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`
}

export default function DayArc({ now, items, onSelect }: DayArcProps): React.ReactElement {
  const uid = useId().replace(/:/g, '')
  const gradId = `dayArcGrad-${uid}`
  const dayStart = startOfDay(now)
  const progress = Math.max(0.015, Math.min(0.985, (now - dayStart) / DAY_MS))
  const sun = polarPoint(progress)

  const timedItems = items.filter((item) => item.timeLabel === 'timed')
  const dateObj = new Date(now)
  const dayNum = dateObj.getDate()

  return (
    <div className="day-arc-wrap" aria-label={`当前时间 ${formatTime(now)}`}>
      <svg className="day-arc-svg" viewBox="0 0 360 148" fill="none">
        <defs>
          <linearGradient id={gradId} x1="60" y1="132" x2="300" y2="132" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--ink)" stopOpacity="0.22" />
            <stop offset="60%" stopColor="var(--ink)" stopOpacity="0.58" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        {/* Subtle horizon line */}
        <line x1="48" y1={CY} x2="312" y2={CY} stroke="var(--line)" strokeWidth="1" />

        {/* Full day hairline arc */}
        <path
          d={arcPath(0, 1)}
          stroke="var(--line-strong)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Elapsed daylight arc */}
        <path
          d={arcPath(0, progress)}
          stroke={`url(#${gradId})`}
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {/* Subtle 06:00, 12:00, 18:00 horizon markers */}
        {[0.25, 0.5, 0.75].map((tick) => {
          const pt = polarPoint(tick)
          return <circle key={tick} cx={pt.x} cy={pt.y} r="2" fill="var(--muted-2)" fillOpacity="0.65" />
        })}

        {/* Today's scheduled events along the arc */}
        {timedItems.map((item) => {
          const ratio = Math.max(0.02, Math.min(0.98, (item.startAt - dayStart) / DAY_MS))
          const pt = polarPoint(ratio)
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

        {/* Current time glowing beacon */}
        <circle cx={sun.x} cy={sun.y} r="9" fill="var(--accent)" fillOpacity="0.16" />
        <circle cx={sun.x} cy={sun.y} r="4.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />

        {/* Subtle horizon time labels */}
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
