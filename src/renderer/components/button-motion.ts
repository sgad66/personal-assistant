// One short response per glyph. Leave the button's hit area, label and any
// existing hover / busy animations alone, even on repeated clicks.
const playing = new WeakMap<Element, Animation>()

const arrows: Record<string, string> = {
  arrowLeft: '-4px 0', chevronLeft: '-3px 0',
  arrowRight: '4px 0', chevronRight: '3px 0',
  arrowUp: '0 -4px', arrowDown: '0 4px',
  download: '0 3px', reply: '-3px 0', play: '3px 0'
}

// React capture also reaches dialogs rendered through portals. Native click
// covers mouse, touch and keyboard without firing twice for Enter or Space.
export function animateButtonIcon({ target }: Pick<Event, 'target'>): void {
  if (!(target instanceof Element)) return
  const button = target.closest('button')
  if (!button || button.matches(':disabled, [aria-disabled="true"], [aria-busy="true"]')) return
  // A trailing action (e.g. an arrow after a suggestion) takes precedence
  // over the leading category icon.
  const icon = button.querySelector<SVGSVGElement>(':scope > svg[data-icon]:last-child')
    ?? button.querySelector<SVGSVGElement>('svg[data-icon]')
  if (!icon?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

  const name = icon.dataset.icon
  if (!name) return
  const theme = document.documentElement.dataset.uiTheme
  const pixel = theme === 'pixel16'
  function play(part: Element | null, frames: PropertyIndexedKeyframes, duration = 340, delay = 0): void {
    if (!part) return
    playing.get(part)?.cancel()
    playing.set(part, part.animate(frames, {
      duration: duration * (pixel ? .8 : theme === 'nebula' ? 1.16 : 1),
      delay,
      easing: pixel ? 'steps(6, end)' : 'cubic-bezier(.28, .24, .28, 1)'
    }))
  }

  if (arrows[name]) {
    play(icon, { translate: ['0 0', arrows[name], '0 0'] })
    return
  }

  switch (name) {
    case 'more':
      icon.querySelectorAll('rect').forEach((tile, i) =>
        play(tile, { translate: ['0 0', '0 -3px', '0 0'] }, 240, i * 42))
      break
    case 'target':
      // The arrow lands in the stationary rings.
      play(icon.querySelector('path'), { translate: ['0 0', '4px -4px', '-1px 1px', '0 0'] }, 410)
      break
    case 'week':
      play(icon.lastElementChild, { translate: ['0 0', '0 -3px', '0 0'], opacity: [1, .2, 1] })
      break
    case 'today':
    case 'sun':
    case 'plus':
      play(icon, { rotate: ['0deg', '90deg'], scale: [1, .8, 1] })
      break
    case 'repeat':
    case 'refresh':
      play(icon, { rotate: ['0deg', '360deg'] }, 480)
      break
    case 'history':
    case 'clock':
      // A single origin value would interpolate from the SVG path's top-left.
      play(icon.lastElementChild, { transformOrigin: ['12px 12px', '12px 12px'], rotate: ['0deg', '-360deg'] }, 450)
      break
    case 'send':
      play(icon, {
        translate: ['0 0', '6px -6px', '-4px 4px', '0 0'],
        opacity: [1, 0, 0, 1],
        offset: [0, .45, .46, 1]
      }, 410)
      break
    case 'pencil':
      play(icon, { translate: ['0 0', '-2px 1px', '2px -1px', '0 0'] }, 390)
      break
    case 'trash':
      play(icon.firstElementChild, { transformOrigin: ['4px 7px', '4px 7px'], rotate: ['0deg', '-18deg', '0deg'] }, 370)
      break
    case 'heart':
    case 'check':
    case 'checkCircle':
      play(icon, { scale: [1, .8, 1.18, 1] }, 410)
      break
    case 'bubble':
    case 'community':
    case 'friends':
    case 'mic':
    case 'moon':
      play(icon, { translate: ['0 0', '0 1px', '0 -3px', '0 0'], rotate: ['0deg', '-10deg', '0deg'] }, 400)
      break
    default:
      play(icon, { translate: ['0 0', '0 -2px', '0 0'], scale: [1, 1.1, 1] }, 280)
  }
}
