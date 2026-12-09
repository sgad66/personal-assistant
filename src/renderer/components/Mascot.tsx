import React, { useId } from 'react'
import { usePreferencesStore } from '../stores/preferences-store'

export type MascotMood = 'happy' | 'thinking' | 'sleepy' | 'surprised' | 'love'

interface MascotProps {
  readonly mood?: MascotMood
  readonly size?: number
  readonly className?: string
  readonly label?: string
}

interface PixelRun {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly fill: string
}

const PALETTE: Readonly<Record<string, string>> = {
  O: '#6D626E',
  W: '#FAF6EE',
  H: '#FFFFFF',
  S: '#E4DACB',
  P: '#F3B7AD',
  p: '#FCE0DC',
  B: '#F29A8E',
  b: '#F8C5BD'
}

// 25x25 symmetric pixel sprite (center axis x = 12)
const BODY_ROWS: readonly string[] = [
  '.........................', // 0
  '.........................', // 1
  '.........................', // 2
  '.........................', // 3
  '.........................', // 4
  '......OOO.......OOO......', // 5
  '.....OWWWO.....OWWWO.....', // 6
  '.....OWpPOOOOOOOPpWO.....', // 7
  '.....OWPPWWWWWWWPPWO.....', // 8
  '....OWWWWHHHWWWWWWWWO....', // 9
  '...OWWWWHWWWWWWWWWWWWO...', // 10
  '...OWWWWWWWWWWWWWWWWWO...', // 11
  '..OWWWWWWWWWWWWWWWWWWWO..', // 12
  '..OWWWWWWWWWWWWWWWWWWWO..', // 13
  '..OWWWWWWWWWWWWWWWWWWWO..', // 14
  '..OWWWWWWWWWWWWWWWWWWWO..', // 15
  '..OWWBBBWWWWWWWWWBBBWWO..', // 16
  '..OWWWbWWWWWWWWWWWbWWWO..', // 17
  '...OSWWWWWWWWWWWWWWWSO...', // 18
  '...OSSWWWWWWWWWWWWWSSO...', // 19
  '....OSSSWWWWWWWWWSSSO....', // 20
  '.....OOSSSSSSSSSSSOO.....', // 21
  '.......OOOOOOOOOOO.......', // 22
  '.........................', // 23
  '.........................'  // 24
]

function buildRuns(rows: readonly string[]): readonly PixelRun[] {
  const runs: PixelRun[] = []
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const ch = row[x]!
      const fill = PALETTE[ch]
      if (!fill) {
        x += 1
        continue
      }
      let end = x + 1
      while (end < row.length && row[end] === ch) end += 1
      runs.push({ key: `${y}-${x}`, x, y, w: end - x, fill })
      x = end
    }
  })
  return runs
}

const BODY_RUNS = buildRuns(BODY_ROWS)

export default function Mascot({
  mood = 'happy',
  size = 48,
  className = '',
  label
}: MascotProps): React.ReactElement {
  const uid = useId().replace(/:/g, '')
  const uiStyle = usePreferencesStore((state) => state.uiStyle)

  if (uiStyle === 'pixel16') {
    return (
      <span
        className={`mascot-dango is-pixel mood-${mood} ${className}`.trim()}
        style={{ width: size, height: size }}
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
      >
        <svg viewBox="0 0 25 25" width={size} height={size} shapeRendering="crispEdges" fill="none">
          <rect x="8" y="23" width="9" height="1" fill="#191816" fillOpacity="0.18" />
          <rect x="10" y="24" width="5" height="1" fill="#191816" fillOpacity="0.09" />
          <g className="dango-body">
            {BODY_RUNS.map((run) => (
              <rect key={run.key} x={run.x} y={run.y} width={run.w} height="1" fill={run.fill} />
            ))}
            <g className="dango-eyes">{renderPixelEyes(mood)}</g>
            {renderPixelMouth(mood)}
            {renderPixelAccessory(mood)}
          </g>
        </svg>
      </span>
    )
  }

  const bodyGradId = `dangoBodyGrad-${uid}`
  const cheekGradId = `dangoCheek-${uid}`

  return (
    <span
      className={`mascot-dango mood-${mood} ${className}`.trim()}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 100 100" width={size} height={size} fill="none">
        <defs>
          <linearGradient id={bodyGradId} x1="20" y1="16" x2="82" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="60%" stopColor="#FAF7F2" />
            <stop offset="100%" stopColor="#F0EAE1" />
          </linearGradient>
          <radialGradient id={cheekGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#EA8C7B" stopOpacity="0.58" />
            <stop offset="100%" stopColor="#EA8C7B" stopOpacity="0" />
          </radialGradient>
        </defs>

        <ellipse cx="50" cy="89" rx="24" ry="4.2" fill="#191816" fillOpacity="0.08" />

        <g className="dango-body">
          <circle cx="30" cy="29" r="9.2" fill="#FAF7F2" stroke="#D8D1C7" strokeWidth="2.2" />
          <circle cx="30" cy="29" r="4.2" fill="#F2CFC7" />
          <circle cx="70" cy="29" r="9.2" fill="#FAF7F2" stroke="#D8D1C7" strokeWidth="2.2" />
          <circle cx="70" cy="29" r="4.2" fill="#F2CFC7" />

          <path
            d="M18 58 C18 35 31 24 50 24 C69 24 82 35 82 58 C82 75 70 83 50 83 C30 83 18 75 18 58 Z"
            fill={`url(#${bodyGradId})`}
            stroke="#D8D1C7"
            strokeWidth="2.2"
          />

          <ellipse cx="40" cy="35" rx="9" ry="3.4" transform="rotate(-14 40 35)" fill="#FFFFFF" fillOpacity="0.9" />

          <ellipse cx="30.5" cy="60" rx="7.5" ry="4.5" fill={`url(#${cheekGradId})`} />
          <ellipse cx="69.5" cy="60" rx="7.5" ry="4.5" fill={`url(#${cheekGradId})`} />

          <g className="dango-eyes">{renderEyes(mood)}</g>
          {renderMouth(mood)}
          {renderAccessory(mood)}
        </g>
      </svg>
    </span>
  )
}

function PixelHeart({ x, y }: { readonly x: number; readonly y: number }): React.ReactElement {
  return (
    <g>
      <rect x={x + 1} y={y} width="1" height="1" fill="#E05A47" />
      <rect x={x + 3} y={y} width="1" height="1" fill="#E05A47" />
      <rect x={x} y={y + 1} width="5" height="1" fill="#E05A47" />
      <rect x={x + 1} y={y + 1} width="1" height="1" fill="#FF9E8E" />
      <rect x={x + 1} y={y + 2} width="3" height="1" fill="#E05A47" />
      <rect x={x + 2} y={y + 3} width="1" height="1" fill="#E05A47" />
    </g>
  )
}

function renderPixelEyes(mood: MascotMood): React.ReactElement {
  if (mood === 'sleepy') {
    return (
      <>
        <rect x="6" y="13" width="1" height="1" fill="#231F20" />
        <rect x="7" y="14" width="2" height="1" fill="#231F20" />
        <rect x="9" y="13" width="1" height="1" fill="#231F20" />
        <rect x="15" y="13" width="1" height="1" fill="#231F20" />
        <rect x="16" y="14" width="2" height="1" fill="#231F20" />
        <rect x="18" y="13" width="1" height="1" fill="#231F20" />
      </>
    )
  }
  if (mood === 'love') {
    return (
      <>
        <PixelHeart x={6} y={12} />
        <PixelHeart x={14} y={12} />
      </>
    )
  }
  if (mood === 'surprised') {
    return (
      <>
        <rect x="7" y="12" width="3" height="3" fill="#231F20" />
        <rect x="7" y="12" width="1" height="1" fill="#FFFFFF" />
        <rect x="15" y="12" width="3" height="3" fill="#231F20" />
        <rect x="15" y="12" width="1" height="1" fill="#FFFFFF" />
      </>
    )
  }
  if (mood === 'thinking') {
    return (
      <>
        <rect x="7" y="12" width="2" height="3" fill="#231F20" />
        <rect x="7" y="12" width="1" height="1" fill="#FFFFFF" />
        <rect x="15" y="13" width="1" height="1" fill="#231F20" />
        <rect x="16" y="12" width="2" height="1" fill="#231F20" />
        <rect x="18" y="13" width="1" height="1" fill="#231F20" />
      </>
    )
  }
  return (
    <>
      <rect x="7" y="12" width="2" height="3" fill="#231F20" />
      <rect x="7" y="12" width="1" height="1" fill="#FFFFFF" />
      <rect x="16" y="12" width="2" height="3" fill="#231F20" />
      <rect x="16" y="12" width="1" height="1" fill="#FFFFFF" />
    </>
  )
}

function renderPixelMouth(mood: MascotMood): React.ReactElement {
  if (mood === 'surprised') {
    return (
      <g>
        <rect x="12" y="16" width="1" height="1" fill="#231F20" />
        <rect x="11" y="17" width="1" height="1" fill="#231F20" />
        <rect x="12" y="17" width="1" height="1" fill="#E05A47" />
        <rect x="13" y="17" width="1" height="1" fill="#231F20" />
        <rect x="12" y="18" width="1" height="1" fill="#231F20" />
      </g>
    )
  }
  if (mood === 'thinking') {
    return <rect x="11" y="17" width="3" height="1" fill="#231F20" />
  }
  if (mood === 'sleepy') {
    return <rect x="12" y="17" width="1" height="1" fill="#E05A47" />
  }
  return (
    <>
      <rect x="10" y="16" width="1" height="1" fill="#231F20" />
      <rect x="11" y="17" width="1" height="1" fill="#231F20" />
      <rect x="12" y="16" width="1" height="1" fill="#231F20" />
      <rect x="13" y="17" width="1" height="1" fill="#231F20" />
      <rect x="14" y="16" width="1" height="1" fill="#231F20" />
    </>
  )
}

function renderPixelAccessory(mood: MascotMood): React.ReactElement | null {
  if (mood === 'thinking') {
    return (
      <g fill="#E05A47" fillOpacity="0.85">
        <rect x="20" y="4" width="2" height="2" />
        <rect x="22" y="1" width="3" height="3" />
      </g>
    )
  }
  if (mood === 'sleepy') {
    return (
      <g fill="#847F77">
        <rect x="20" y="2" width="3" height="1" />
        <rect x="21" y="3" width="1" height="1" />
        <rect x="20" y="4" width="3" height="1" />
      </g>
    )
  }
  if (mood === 'love') {
    return <PixelHeart x={10} y={1} />
  }
  return null
}

function renderEyes(mood: MascotMood): React.ReactElement {
  if (mood === 'sleepy') {
    return (
      <>
        <path d="M32 52 Q36.5 55.5 41 52" stroke="#22201E" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M59 52 Q63.5 55.5 68 52" stroke="#22201E" strokeWidth="2.5" strokeLinecap="round" />
      </>
    )
  }
  if (mood === 'love') {
    return (
      <>
        <path
          d="M36.5 54.5 C33 51 31 47.5 33.8 45.8 C35.5 44.8 36.5 46.5 36.5 47.5 C36.5 46.5 37.5 44.8 39.2 45.8 C42 47.5 40 51 36.5 54.5 Z"
          fill="#E06D53"
        />
        <path
          d="M63.5 54.5 C60 51 58 47.5 60.8 45.8 C62.5 44.8 63.5 46.5 63.5 47.5 C63.5 46.5 64.5 44.8 66.2 45.8 C69 47.5 67 51 63.5 54.5 Z"
          fill="#E06D53"
        />
      </>
    )
  }
  if (mood === 'surprised') {
    return (
      <>
        <circle cx="36.5" cy="51" r="4.2" fill="#22201E" />
        <circle cx="37.8" cy="49.5" r="1.4" fill="#FFFFFF" />
        <circle cx="63.5" cy="51" r="4.2" fill="#22201E" />
        <circle cx="64.8" cy="49.5" r="1.4" fill="#FFFFFF" />
      </>
    )
  }
  if (mood === 'thinking') {
    return (
      <>
        <circle cx="36.5" cy="51" r="3.5" fill="#22201E" />
        <circle cx="37.7" cy="49.6" r="1.2" fill="#FFFFFF" />
        <path d="M59 51 Q63.5 48.2 68 51" stroke="#22201E" strokeWidth="2.4" strokeLinecap="round" />
      </>
    )
  }
  return (
    <>
      <circle cx="36.5" cy="51" r="3.7" fill="#22201E" />
      <circle cx="37.8" cy="49.6" r="1.25" fill="#FFFFFF" />
      <circle cx="63.5" cy="51" r="3.7" fill="#22201E" />
      <circle cx="64.8" cy="49.6" r="1.25" fill="#FFFFFF" />
    </>
  )
}

function renderMouth(mood: MascotMood): React.ReactElement {
  if (mood === 'surprised') {
    return <ellipse cx="50" cy="62.5" rx="3" ry="3.8" fill="#E06D53" stroke="#22201E" strokeWidth="1.8" />
  }
  if (mood === 'thinking') {
    return <path d="M46.5 61.5 Q50 59.8 53.5 61.5" stroke="#22201E" strokeWidth="2.2" strokeLinecap="round" />
  }
  if (mood === 'sleepy') {
    return <circle cx="50" cy="61.5" r="2" fill="#E06D53" />
  }
  return (
    <path
      d="M44.5 59.5 Q47.2 63 50 59.8 Q52.8 63 55.5 59.5"
      stroke="#22201E"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  )
}

function renderAccessory(mood: MascotMood): React.ReactElement | null {
  if (mood === 'thinking') {
    return (
      <g fill="#E06D53" fillOpacity="0.72">
        <circle cx="79" cy="24" r="2.2" />
        <circle cx="85" cy="17.5" r="3.3" />
      </g>
    )
  }
  if (mood === 'sleepy') {
    return (
      <text x="75" y="25" fontSize="10.5" fontWeight="600" fill="#847F77">
        z
      </text>
    )
  }
  if (mood === 'love') {
    return (
      <path
        d="M50 18.5 C48.2 16 45 16 45 18.5 C45 21 50 23.5 50 23.5 C50 23.5 55 21 55 18.5 C55 16 51.8 16 50 18.5 Z"
        fill="#E06D53"
      />
    )
  }
  return null
}
