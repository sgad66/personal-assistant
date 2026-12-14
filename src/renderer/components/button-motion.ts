// One short response per glyph. Leave the button's hit area, label and any
// existing hover / busy animations alone, even on repeated clicks.
const playing = new WeakMap<Element, Animation>()

const arrows: Record<string, string> = {
  arrowLeft: '-4px 0', chevronLeft: '-3px 0',
  arrowRight: '4px 0', chevronRight: '3px 0',
  arrowUp: '0 -4px', arrowDown: '0 4px',
  reply: '-3px 0', play: '3px 0'
}

// Start on press so navigation buttons still respond before the old page unmounts.
// The synthetic click for keyboard and assistive input has no pointer click count.
type Activation = Pick<Event, 'target'> & Partial<Pick<PointerEvent, 'type' | 'detail' | 'button' | 'isPrimary'>>
export function animateButtonIcon(event: Activation): void {
  if (event.type === 'pointerdown' ? event.button !== 0 || event.isPrimary === false : event.detail) return
  const { target } = event
  if (!(target instanceof Element)) return
  const button = target.closest('button')
  if (!button || button.matches(':disabled, [aria-disabled="true"], [aria-busy="true"]')) return
  // Prefer the named action beside the label over a decorative trailing chevron.
  const icon = button.querySelector<SVGSVGElement>('svg[data-icon]')
  if (!icon?.animate) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    playing.get(icon)?.cancel()
    icon.querySelectorAll('*').forEach(part => playing.get(part)?.cancel())
    return
  }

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

  // Inner SVG elements use the top left of the viewBox as their default pivot.
  const pivot = (point = '12px 12px') => ({ transformOrigin: [point, point] })
  const first = icon.firstElementChild
  const last = icon.lastElementChild
  const draw = (part: Element | null, length: number) =>
    play(part, { strokeDasharray: ['0 ' + length, length + ' ' + length], opacity: [.35, 1] }, 380)
  if (arrows[name]) {
    play(icon, { translate: ['0 0', arrows[name], '0 0'], opacity: [1, .6, 1] })
    return
  }

  switch (name) {
    case 'more':
      icon.querySelectorAll('rect').forEach((tile, i) =>
        play(tile, { ...pivot(), rotate: ['0deg', '90deg'] }, 390, i * 25))
      break
    case 'settings':
      // Move the gap in each track with its knob.
      play(first, { strokeDashoffset: [4, 0, 4] }, 440)
      play(icon.children[2], { translate: ['0 0', '4px 0', '0 0'] }, 440)
      play(icon.children[1], { strokeDashoffset: [0, 6, 0] }, 440)
      play(last, { translate: ['0 0', '-6px 0', '0 0'] }, 440)
      break
    case 'globe':
      play(icon.querySelector('ellipse'), { ...pivot(), scale: ['1 1', '.12 1', '1.75 1', '1 1'] }, 500)
      break
    case 'bubble':
      icon.querySelectorAll('circle').forEach((dot, i) =>
        play(dot, { opacity: [0, 1, 1, 0] }, 380, i * 75))
      break
    case 'community':
    case 'copy':
      play(first, { translate: ['0 0', '-2px -2px', '0 0'] }, 370)
      play(last, { translate: ['0 0', '2px 2px', '0 0'] }, 370)
      break
    case 'friends':
      play(first, { ...pivot('9px 12px'), rotate: ['0deg', '-20deg', '7deg', '0deg'] }, 410)
      play(last, { translate: ['0 0', '-3px 0', '0 0'] }, 400)
      break
    case 'focus':
      play(first, { ...pivot(), scale: [1, .62, 1] }, 390)
      play(last, { ...pivot(), scale: [1, 1.7, 1] }, 390)
      break
    case 'mail':
      play(last, { ...pivot('12px 6px'), scale: ['1 1', '1 -.62', '1 1'] }, 460)
      break
    case 'search':
      play(icon, { translate: ['0 0', '-2px 1px', '2px -2px', '0 0'], rotate: ['0deg', '-16deg', '8deg', '0deg'] }, 440)
      break
    case 'code':
      play(first, { translate: ['0 0', '4px 0', '0 0'] })
      play(icon.children[1], { translate: ['0 0', '-4px 0', '0 0'] })
      play(last, { opacity: [1, 0, 1] })
      break
    case 'panel':
      if (first === last) play(icon, { scale: [1, .72, 1] })
      else play(last, { translate: ['0 0', '-7px 0', '0 0'] }, 410)
      break
    case 'download':
      play(first, { translate: ['0 -4px', '0 3px', '0 0'], opacity: [.3, 1, 1] }, 410)
      break
    case 'mini':
      play(last, { ...pivot('19px 17px'), scale: [1, 1.85, 1] }, 410)
      break
    case 'spark':
      play(first, { ...pivot('12px 10.5px'), rotate: ['0deg', '90deg'], scale: [1, .55, 1.2, 1] }, 420)
      play(last, { ...pivot('19px 19.5px'), scale: [1, .1, 1.35, 1] }, 370, 95)
      break
    case 'image':
      play(icon.querySelector('circle'), { translate: ['0 0', '6px -2px', '0 0'] }, 480)
      draw(last, 21)
      break
    case 'target':
      // The arrow lands in the stationary rings.
      play(icon.querySelector('path'), { translate: ['0 0', '4px -4px', '-1px 1px', '0 0'] }, 410)
      break
    case 'week':
      play(last, { ...pivot('12px 10px'), scale: ['1 1', '1 0', '1 1'], opacity: [1, .1, 1] }, 410)
      break
    case 'calendar':
    case 'book':
      play(icon, { scale: ['1 1', '.35 1', '1 1'] }, 390)
      break
    case 'today':
    case 'sun':
      play(last, { ...pivot(), rotate: ['0deg', '90deg'], scale: [1, .72, 1.1, 1] }, 460)
      break
    case 'plus':
    case 'close':
      play(icon, { rotate: ['0deg', name === 'plus' ? '90deg' : '-90deg'], scale: [1, .72, 1] })
      break
    case 'repeat':
    case 'refresh':
      play(icon, { rotate: ['0deg', '360deg'] }, 480)
      break
    case 'history':
    case 'clock':
      play(last, { ...pivot(), rotate: ['0deg', name === 'history' ? '-360deg' : '360deg'] }, 450)
      break
    case 'send':
      play(icon, {
        translate: ['0 0', '6px -6px', '-4px 4px', '0 0'],
        opacity: [1, 0, 0, 1],
        offset: [0, .45, .46, 1]
      }, 410)
      break
    case 'pencil':
      play(icon, { translate: ['0 0', '-2px -1px', '0 1px', '3px -2px', '0 0'], rotate: ['0deg', '-12deg', '0deg'] }, 440)
      break
    case 'trash':
      play(first, { ...pivot('4px 7px'), rotate: ['0deg', '-18deg', '0deg'] }, 370)
      break
    case 'heart':
      play(icon, { scale: [1, 1.2, .95, 1.12, 1] }, 460)
      break
    case 'check':
    case 'checkCircle':
    case 'shield':
      draw(last, name === 'check' ? 24 : 15)
      break
    case 'attach':
    case 'unlink':
    case 'note':
      draw(last, name === 'attach' ? 90 : 36)
      break
    case 'mic':
      play(first, { ...pivot('12px 8px'), scale: ['1 1', '1 .55', '1 1', '1 .76', '1 1'] }, 500)
      break
    case 'pause':
      if (first === last) {
        play(icon, { scale: ['1 1', '1.45 1', '1 1'] })
        break
      }
      play(first, { translate: ['0 0', '-3px 0', '0 0'] })
      play(last, { translate: ['0 0', '3px 0', '0 0'] })
      break
    case 'orbit':
    case 'darkroom':
      play(icon, { rotate: ['0deg', '360deg'] }, 560)
      break
    case 'key':
    case 'moon':
    case 'pin':
    case 'thumbtack':
    case 'muted':
    case 'alert':
      play(icon, { rotate: ['0deg', '-25deg', '12deg', '0deg'] }, 400)
      break
    default:
      play(icon, { opacity: [1, .45, 1], scale: [1, .85, 1] }, 280)
  }
}
