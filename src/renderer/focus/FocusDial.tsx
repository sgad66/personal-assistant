import React from 'react'
import { usePreferencesStore, type UiStyle } from '../stores/preferences-store'
import Icon, { type IconName } from '../components/Icon'
import { pixelDigits as glyphs } from '@shared/ui/pixel-digits'

function PixelTime({ value }: { value: string }): React.ReactElement {
  const width = value.length * 12 - 2 - (value.split(':').length - 1) * 7
  let x = 0
  return (
    <svg viewBox={'0 0 ' + width + ' 14'} aria-hidden="true" className="focus-bitmap" shapeRendering="crispEdges">
      <defs>
        <linearGradient id="focus-gold" x2="0" y2="1">
          <stop stopColor="#fff7c9" /><stop offset="1" stopColor="#ffda81" />
        </linearGradient>
      </defs>
      {Array.from(value, (char, i) => {
        const offset = x
        x += char === ':' ? 5 : 12
        return <path key={i} d={glyphs[char]} fill="url(#focus-gold)" fillRule="evenodd" transform={'translate(' + offset + ')'} />
      })}
    </svg>
  )
}

const marks = Array.from({ length: 120 }, (_, i) =>
  <path key={i} d={i % 10 === 0 ? 'M0 -232v13' : i % 2 === 0 ? 'M0 -232v6' : 'M0 -232v2'}
    strokeWidth={i % 10 ? 1 : 1.6} transform={'rotate(' + i * 3 + ')'} />)

function Orbit({ progress }: { progress?: number }): React.ReactElement {
  return (
    <svg viewBox="-250 -250 500 500" className="focus-orbit" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="focus-orbit-light" x2="1" y2=".3">
          <stop stopColor="#cea7ff" /><stop offset="1" stopColor="#6ce9ff" />
        </linearGradient>
      </defs>
      <circle r="244" stroke="#aabfff" opacity=".53" />
      <circle r="213" stroke="#9ebffe" opacity=".34" strokeDasharray="1 5" />
      <g stroke="#bde5ff" opacity=".8">{marks}</g>
      <circle r="238" strokeWidth="4.5" pathLength="1" strokeDasharray={(progress ?? 0) + ' 1'}
        stroke="url(#focus-orbit-light)" transform="rotate(-90)" className="focus-orbit-glow" />
      <circle cy="-238" r="5.5" fill="#86f2ff" className="focus-orbit-glow" transform={'rotate(' + (progress ?? 0) * 360 + ')'} />
    </svg>
  )
}

interface DigitsProps {
  style: UiStyle
  value: string
  compact?: boolean
  progress?: number
}

export function FocusDigits({ style, value, compact, progress }: DigitsProps): React.ReactElement {
  const preview = progress === undefined
  const display = compact ? value : value.replace(/^00:(?=\d\d:)/, '')
  const fontPreset = usePreferencesStore(state => state.fontPreset)
  const bitmap = style === 'pixel16' && fontPreset === 'theme'
  return (
    <div className="focus-timer-digits" data-hours={display.length > 5}
      aria-hidden={preview || undefined} role={preview ? undefined : 'timer'} aria-label={preview ? undefined : '剩余时间'}>
      {!compact && style === 'nebula' && <Orbit progress={progress} />}
      {display !== value && <span className="sr-only">00:</span>}
      <span className={bitmap ? 'sr-only' : 'focus-digits-text'}>{display}</span>
      {bitmap && <PixelTime value={display} />}
    </div>
  )
}

const symbols = {
  book: 'M1 3H8V4H10V5H12V4H14V3H21V17H14V18H12V19H10V18H8V17H1Z M3 5V15H8V16H10V7H8V5Z M12 7V16H14V15H19V5H14V7Z',
  play: 'M5 2H8V4H11V6H14V8H17V10H19V12H17V14H14V16H11V18H8V20H5Z',
  pause: 'M5 3H9V19H5Z M13 3H17V19H13Z',
  close: 'M3 3H19V19H3Z M5 5V17H17V5Z',
  panel: 'M2 6H16V20H2Z M4 8V18H14V8Z M6 2H20V16H18V4H6Z',
  chevronLeft: 'M13 3H16V6H13V9H10V13H13V16H16V19H13V17H10V14H7V8H10V5H13Z',
  pencil: 'M15 2H18V4H20V7H18V9H16V11H14V13H12V15H10V17H8V19H2V13H4V11H6V9H8V7H10V5H12V3H15Z M4 14V17H7V15H6V14Z M8 12H10V10H12V8H14V6H12V8H10V10H8Z'
}

export function FocusIcon({ name, style, size = 18 }: { name: IconName; style: UiStyle; size?: number }): React.ReactElement {
  if (style === 'pixel16' && name in symbols) {
    return <svg data-icon={name} viewBox="0 0 22 22" width={size} height={size} aria-hidden="true" fill="currentColor" shapeRendering="crispEdges">
      <path d={symbols[name as keyof typeof symbols]} fillRule="evenodd" />
    </svg>
  }
  if (name === 'close') {
    return <svg data-icon={name} width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="3" y="3" width="14" height="14" rx="2" />
    </svg>
  }
  return <Icon name={name} size={size} />
}
