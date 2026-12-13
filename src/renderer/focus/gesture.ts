import type { FocusScene } from './scenes'

// Sample the entire pose from one clock. Never pick a random position during a
// paint: a resize, tab switch or pause must reconstruct exactly the same hands.
export const restAfter = 4.8
export const pixelSeed = .27
export const mix = (a: number, b: number, fraction: number): number => a + (b - a) * fraction
export function ease(start: number, end: number, t: number): number {
  const x = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return x * x * (3 - 2 * x)
}

function variation(seed: number, beat: number): number {
  const n = Math.sin(seed * 83.19 + beat * 37.76) * 14375.52
  return n - Math.floor(n)
}

export function brushStroke(t: number) {
  return {
    sweep: Math.sin(t * Math.PI / 3),
    stroke: Math.sin(t * Math.PI * 2 / 3 + 1.2 * Math.sin(t * Math.PI / 9 + pixelSeed))
  }
}

export function gesture(scene: FocusScene, t: number, seed = 0, finish = 0) {
  // Give a new scene an early action, then allow longer uninterrupted
  // stretches of typing between sips and writing between glances outside.
  const period = scene === 'code' ? 96 : scene === 'cafe' ? 48 : 27
  const cycle = Math.floor(t / period)
  const beat = t - cycle * period
  const jitter = scene === 'code' ? 45 : scene === 'cafe' ? 18 : 9
  const offset = cycle === 0 ? 4 : 2 + variation(seed, cycle) * jitter
  const action = beat - offset
  const duration = cycle === 0 ? 4.2 : 3.6 + variation(seed, cycle + 42) * 1.2
  const blinkBeat = t % 5.3 - (1 + 3.8 * variation(seed, Math.floor(t / 5.3) + 13))
  const blink = ease(0, .085, blinkBeat) - ease(.11, .24, blinkBeat)
  const settle = ease(0, .84, finish)
  const drinks = scene === 'code' || scene === 'cafe'
  const freeAt = drinks ? 1.41 : scene === 'studio' ? 1.22 : .9
  const stretch = scene === 'trail' ? 0 : ease(freeAt, freeAt + 1.28, finish) - ease(3.28, restAfter, finish)
  const releaseBrush = ease(.56, 1.21, finish)
  const reading = scene === 'library' || scene === 'study'
  const turn = ease(0, duration, action)
  // If the bell sounds halfway through a page, put it on the nearer stack
  // before taking the fingers off it. A grip is held for the whole lift.
  const leaf = mix(turn, turn < .5 ? 0 : 1, ease(0, .52, finish))
  const grip = reading ? (ease(-1.05, 0, action) - ease(duration, duration + 1, action))
    * (1 - ease(.52, .86, finish)) : 0
  const noteStart = duration + 2 + variation(seed, cycle + 137) * 1.2
  const note = ease(noteStart, noteStart + .9, action) - ease(noteStart + 4, noteStart + 5, action)
  const look = scene === 'cafe' ? (ease(0, 1.15, action) - ease(3.64, 4.8, action)) * (1 - settle) : 0
  const write = (scene === 'study' ? 1 - ease(-1.95, -1.1, action) + ease(duration + 1, duration + 2, action)
    : scene === 'library' ? note
    : scene === 'cafe' ? 1 - ease(-2.4, -1.4, action) + ease(4.05, 5, action) : 0) * (1 - settle)
  // Right the mug before moving away from the face, including at expiry.
  // In the café, lay the pencil down first. Keep the grip closed while
  // the cuff, cup and hand move together to and from the lips.
  const tea = scene === 'cafe' ? action * 1.25 + .7 : action
  const cup = drinks ? (ease(0, 1.6, tea) - ease(3.1, 4.8, tea)) * (1 - ease(.18, .84, finish)) : 0
  const sip = drinks ? (ease(1.6, 2.03, tea) - ease(2.66, 3.1, tea)) * (1 - ease(0, .18, finish)) : 0
  const reach = drinks ? (ease(-.9, 0, tea) - ease(4.8, 5.7, tea))
    * (1 - ease(.84, 1.4, finish)) : 0
  // Close the breathing cycle at the seam of the matching pixel film.
  const cycleTime = scene === 'code' ? 4.8 : scene === 'cafe' || scene === 'study' ? 3.6 : 4.5
  const beatAngle = t * Math.PI / cycleTime
  const pulse = 2 * beatAngle + seed * 10 + .3 * Math.sin(beatAngle)
  const breath = Math.sin(pulse)
  const flutter = Math.sin(.75 * pulse) + .35 * Math.cos(2 * pulse)
  const { stroke, sweep } = brushStroke(t)
  const line = t % 3.6
  const scribble = (ease(0, 2.93, line) - ease(3, 3.6, line)) * 17
    + Math.sin(t * 13.2) * 2 + .76 * Math.cos(t * 16.1)
  const typing = ease(-.94, -.32, Math.sin(1.8 * t + seed)) * (1 - reach) * (1 - settle)
  const tap = Math.sin(13 * t + Math.sin(t * 1.8)) * typing
  const farTap = Math.sin(11 * t + 1.2 * Math.sin(t * 1.1) + 2) * typing
  return {
    blink: mix(Math.max(blink, sip), 1, stretch), breath, flutter, stroke, sweep, scribble, tap, farTap,
    elapsed: Math.min(restAfter, finish),
    look, write, grip, leaf, cup, sip, reach, settle, releaseBrush, stretch,
    nod: .019 * breath + .009 * flutter + .075 * write + .046 * grip - .31 * look
      - .16 * cup - .13 * settle - .24 * stretch
  }
}

export type Gesture = ReturnType<typeof gesture>
