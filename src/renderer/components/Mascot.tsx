import React, { useId } from 'react'

export type MascotMood = 'happy' | 'thinking' | 'sleepy' | 'surprised' | 'love'

interface MascotProps {
  readonly mood?: MascotMood
  readonly size?: number
  readonly className?: string
  readonly label?: string
}

export default function Mascot({
  mood = 'happy',
  size = 48,
  className = '',
  label
}: MascotProps): React.ReactElement {
  const uid = useId().replace(/:/g, '')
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
          {/* Minimal ceramic ears */}
          <circle cx="30" cy="29" r="9.2" fill="#FAF7F2" stroke="#D8D1C7" strokeWidth="2.2" />
          <circle cx="30" cy="29" r="4.2" fill="#F2CFC7" />
          <circle cx="70" cy="29" r="9.2" fill="#FAF7F2" stroke="#D8D1C7" strokeWidth="2.2" />
          <circle cx="70" cy="29" r="4.2" fill="#F2CFC7" />

          {/* Smooth porcelain mochi body */}
          <path
            d="M18 58 C18 35 31 24 50 24 C69 24 82 35 82 58 C82 75 70 83 50 83 C30 83 18 75 18 58 Z"
            fill={`url(#${bodyGradId})`}
            stroke="#D8D1C7"
            strokeWidth="2.2"
          />

          {/* Soft ceramic specular highlight */}
          <ellipse cx="40" cy="35" rx="9" ry="3.4" transform="rotate(-14 40 35)" fill="#FFFFFF" fillOpacity="0.9" />

          {/* Subtle blush */}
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
