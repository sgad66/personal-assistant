import React from 'react'

export type IconName =
  | 'book' | 'pixelCalendar' | 'orbit' | 'mini' | 'crt' | 'pencil' | 'checkCircle'
  | 'community' | 'heart' | 'bookmark' | 'copy' | 'code' | 'download' | 'mail' | 'key' | 'unlink'
  | 'friends' | 'search' | 'smile' | 'panel' | 'muted' | 'attach' | 'reply' | 'thumbtack'
  | 'today'
  | 'spark'
  | 'focus'
  | 'bubble'
  | 'globe'
  | 'week'
  | 'settings'
  | 'plus'
  | 'arrowRight'
  | 'arrowLeft'
  | 'chevronLeft'
  | 'chevronRight'
  | 'arrowUp'
  | 'arrowDown'
  | 'check'
  | 'close'
  | 'mic'
  | 'image'
  | 'send'
  | 'refresh'
  | 'clock'
  | 'pin'
  | 'note'
  | 'alert'
  | 'sun'
  | 'moon' | 'shield' | 'cloud'
  | 'trash'
  | 'calendar'
  | 'repeat'
  | 'target'
  | 'darkroom'
  | 'more'
  | 'play'
  | 'pause'
  | 'history'
  | 'eye' | 'eyeOff' | 'pulse'

interface IconProps {
  readonly name: IconName
  readonly size?: number
  readonly strokeWidth?: number
  readonly className?: string
}

export default function Icon({ name, size = 20, strokeWidth = 1.7, className }: IconProps): React.ReactElement | null {
  const common = {
    'data-icon': name,
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className
  }

  switch (name) {
    case 'eye':
    case 'eyeOff':
      return <svg {...common}><path d="M2 12q4-7 10-7t10 7q-4 7-10 7T2 12Z"/><circle cx="12" cy="12" r="3"/>
        {name === 'eyeOff' && <path d="M3 3l18 18"/>}</svg>
    case 'pulse':
      return <svg {...common}><path d="M2 12h5l3-9 4 18 3-9h5"/></svg>
    case 'mail':
      return <svg {...common}><rect x="2" y="4.5" width="20" height="15" rx="2.5"/><path d="m3 6 8 6a1.7 1.7 0 0 0 2 0l8-6"/></svg>
    case 'key':
      return <svg {...common}><path d="M10.5 9.5a5.7 5.7 0 1 1 4 4L12 16H9v3H6v2H3v-4z"/><circle cx="16.5" cy="7.5" r="1"/></svg>
    case 'unlink':
      return <svg {...common}><path d="M3 3l18 18M10 17H7a5 5 0 0 1 0-10M14 7h3a5 5 0 0 1 4 8M8 12h4"/></svg>
    case 'book':
      return <svg {...common}><path d="M12 7Q9 4 2 4v14q7 0 10 3 3-3 10-3V4q-7 0-10 3zm0 0v14"/></svg>
    case 'orbit':
      return <svg {...common}><g transform="rotate(-28 12 12)"><circle cx="12" cy="12" r="7.5"/><path d="M5 9.5C-3 11 0 15 12 15s15-4 7-5.5"/></g></svg>
    case 'pixelCalendar':
      return <svg {...common} strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
        <path d="M5 5h14v2h2v12h-2v2H5v-2H3V7h2zM4 10h16M8 3v4m8-4v4M8 14v1m8-1v1m-6 2h4"/>
      </svg>
    case 'mini':
      return <svg {...common}><rect x="2" y="4" width="20" height="16" rx="2.5"/><rect x="11" y="11" width="8" height="6" rx="1" fill="currentColor" stroke="none"/></svg>
    case 'crt':
      return <svg {...common}><rect x="2" y="5" width="20" height="15" rx="3"/><path d="M7 2l4 3m6-3-4 3M6 10h12M6 15h12"/></svg>
    case 'pencil':
      return <svg {...common}><path d="m3 21 1-5L16 4a2.83 2.83 0 0 1 4 4L8 20zM14 6l4 4"/></svg>
    case 'checkCircle':
      return <svg {...common}><circle cx="12" cy="12" r="10"/><path d="m7.5 12.5 3 3 6-6.5"/></svg>
    case 'community':
      return <svg {...common}><path d="M16 12a3 3 0 0 1-3 3H8l-5 4v-6a3 3 0 0 1-1-2V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3Z"/><path d="M19 8a3 3 0 0 1 3 3v5a3 3 0 0 1-1 2v4l-5-3h-5M6 8h6m-6 3h3"/></svg>
    case 'heart':
      return <svg {...common}><path d="M12 21S2 15 2 8.5C2 3 8 1 12 6c4-5 10-3 10 2.5C22 15 12 21 12 21Z"/></svg>
    case 'bookmark':
      return <svg {...common}><path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-5Z"/></svg>
    case 'copy':
      return <svg {...common}><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M4 16a2 2 0 0 1-2-2V5a3 3 0 0 1 3-3h9a2 2 0 0 1 2 2"/></svg>
    case 'code':
      return <svg {...common}><path d="m7 7-5 5 5 5"/><path d="m17 7 5 5-5 5"/><path d="M14 4l-4 16"/></svg>
    case 'download':
      return <svg {...common}><path d="M12 3v12m-5-5 5 5 5-5"/><path d="M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/></svg>
    case 'thumbtack':
      return <svg {...common}><path d="M6 3h12M8 3v6l-3 4v2h14v-2l-3-4V3M12 15v6"/></svg>
    case 'friends':
      return <svg {...common}><circle cx="9" cy="8" r="3.6"/><path d="M2 20v-1a7 5 0 0 1 14 0v1M16 4.5a3.6 3.6 0 0 1 0 7M18 14a5 5 0 0 1 4 5v1"/></svg>
    case 'search':
      return <svg {...common}><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg>
    case 'smile':
      return <svg {...common}><circle cx="12" cy="12" r="9.5"/><path d="M8 14q4 5 8 0M9 9h.1M15 9h.1"/></svg>
    case 'panel':
      return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 4v16"/></svg>
    case 'muted':
      return <svg {...common}><path d="M3 3l18 18M5.5 8.5C5.5 14 5 15 3 17h14M9 4a6 6 0 0 1 9 5v4M10 20q2 2 4 0"/></svg>
    case 'attach':
      return <svg {...common}><path d="m20 11-8.5 8.5a6 6 0 0 1-8.5-8.4l8-8a4 4 0 0 1 5.7 5.7l-8 8a2 2 0 0 1-2.8-2.9l7.5-7.5"/></svg>
    case 'reply':
      return <svg {...common}><path d="M9 5 3 11l6 6M3 11h11q7 0 7 8"/></svg>
    case 'today':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
        </svg>
      )
    case 'focus':
      return (
        <svg {...common}>
          <path d="M3 8V4a1 1 0 0 1 1-1h4m8 0h4a1 1 0 0 1 1 1v4m0 8v4a1 1 0 0 1-1 1h-4m-8 0H4a1 1 0 0 1-1-1v-4" />
          <circle cx="12" cy="12" r="2" stroke="none" fill="currentColor" />
        </svg>
      )
    case 'bubble':
      return (
        <svg {...common}>
          <path d="M9.5 18.5 4 22l1-5.5A7.5 7.5 0 0 1 10 3h4a7.75 7.75 0 0 1 0 15.5H9.5Z" />
          <g fill="currentColor" stroke="none">
            <circle cx="8" cy="11" r="1.3" opacity="0"/>
            <circle cx="12" cy="11" r="1.3" opacity="0"/>
            <circle cx="16" cy="11" r="1.3" opacity="0"/>
          </g>
        </svg>
      )
    case 'globe':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.5" />
          <ellipse cx="12" cy="12" rx="4.4" ry="9.5" />
          <path d="M3 9h18M3 15h18" />
        </svg>
      )
    case 'spark':
      return (
        <svg {...common}>
          <path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9L12 3.5Z" />
          <path d="M19 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
        </svg>
      )
    case 'week':
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="15" rx="3" />
          <path d="M3.5 9.5h17M8 3v4M16 3v4" />
          <path d="M7.5 13h2M11 13h2M14.5 13h2M7.5 16.5h2M11 16.5h2" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...common}>
          <path d="M4 7h16" strokeDasharray="10 4 16" strokeDashoffset="4" />
          <path d="M4 17h16" strokeDasharray="10 4 16" />
          <circle cx="12" cy="7" r="2.2" />
          <circle cx="16" cy="17" r="2.2" />
        </svg>
      )
    case 'more':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="6.5" height="6.5" rx="2" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" />
        </svg>
      )
    case 'plus':
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      )
    case 'arrowRight':
      return (
        <svg {...common}>
          <path d="M4 12h15M13 6l6 6-6 6" />
        </svg>
      )
    case 'arrowLeft':
      return (
        <svg {...common}>
          <path d="M20 12H5M11 6l-6 6 6 6" />
        </svg>
      )
    case 'chevronLeft':
      return (
        <svg {...common}>
          <path d="M14.5 6l-6 6 6 6" />
        </svg>
      )
    case 'chevronRight':
      return (
        <svg {...common}>
          <path d="M9.5 6l6 6-6 6" />
        </svg>
      )
    case 'arrowUp':
      return (
        <svg {...common}>
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      )
    case 'arrowDown':
      return (
        <svg {...common}>
          <path d="M12 5v14M6 13l6 6 6-6" />
        </svg>
      )
    case 'check':
      return (
        <svg {...common}>
          <path d="M4.5 12.5l5 5 10-11" />
        </svg>
      )
    case 'close':
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      )
    case 'mic':
      return (
        <svg {...common}>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7" />
        </svg>
      )
    case 'image':
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="14" rx="3" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="M5.5 17l4.5-4.5L13 16l2.5-2.5L19 17" />
        </svg>
      )
    case 'send':
      return (
        <svg {...common}>
          <path d="M4.5 11.5L20 4l-7.5 15.5-2.2-6.3-5.8-1.7Z" />
        </svg>
      )
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M20 11a8 8 0 1 0-2.3 6.2" />
          <path d="M20 4v7h-7" />
        </svg>
      )
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      )
    case 'pin':
      return (
        <svg {...common}>
          <path d="M12 21s6.5-5.7 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15.3 12 21 12 21Z" />
          <circle cx="12" cy="10.5" r="2.2" />
        </svg>
      )
    case 'note':
      return (
        <svg {...common}>
          <path d="M6 3.5h9l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
          <path d="M15 3.5V8h4M8.5 12.5h7M8.5 16h5" />
        </svg>
      )
    case 'alert':
      return (
        <svg {...common}>
          <path d="M12 4l8.5 15h-17L12 4Z" />
          <path d="M12 9.5v4.2M12 17h.01" />
        </svg>
      )
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.4 5.4L6.8 6.8M17.2 17.2l1.4 1.4M18.6 5.4l-1.4 1.4M6.8 17.2l-1.4 1.4" />
        </svg>
      )
    case 'cloud':
      return (
        <svg {...common}>
          <path d="M7 18.5h10.5a4.5 4.5 0 0 0 .45-8.98A6.5 6.5 0 0 0 5.2 10 4.3 4.3 0 0 0 7 18.5Z" />
        </svg>
      )
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 2.5 20 6v5c0 5.4-3.8 8.7-8 10.5C7.8 19.7 4 16.4 4 11V6Z" />
          <path d="m8.6 11.5 2.3 2.3 4.7-5" />
        </svg>
      )
    case 'moon':
      return (
        <svg {...common}>
          <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.5 8.5 0 1 0 20 14.2Z" />
        </svg>
      )
    case 'trash':
      return (
        <svg {...common}>
          <path d="M4 7h16M9.5 7V4.5h5V7" />
          <path d="M6.5 7l.8 13h9.4l.8-13M10 11v6M14 11v6" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="15" rx="3" />
          <path d="M3.5 9.5h17M8 3v4M16 3v4" />
        </svg>
      )
    case 'repeat':
      return (
        <svg {...common}>
          <path d="M4 9a4.5 4.5 0 0 1 4.5-4.5H18M18 4.5V9h-4.5" />
          <path d="M20 15a4.5 4.5 0 0 1-4.5 4.5H6M6 19.5V15h4.5" />
        </svg>
      )
    case 'target':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4" />
          <path d="M12 12l6.5-6.5M18.5 5.5h-3.6M18.5 5.5v3.6" />
        </svg>
      )
    case 'darkroom':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="2.6" />
          <path d="M12 3.5a8.5 8.5 0 0 1 6.5 3M5.5 17.5a8.5 8.5 0 0 0 6.5 3" />
        </svg>
      )
    case 'play':
      return (
        <svg {...common}>
          <path d="M8 5.5l11 6.5-11 6.5v-13Z" />
        </svg>
      )
    case 'pause':
      return (
        <svg {...common}>
          <path d="M8.5 5.5v13"/><path d="M15.5 5.5v13" />
        </svg>
      )
    case 'history':
      return (
        <svg {...common}>
          <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6.1L3.5 8.5" />
          <path d="M3.5 3.8v4.7h4.7" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      )
    default:
      return null
  }
}
