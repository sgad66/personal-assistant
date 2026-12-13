import type { FocusScene } from './scenes'
import { part, shade, type Art, type Brush, type Point } from './companion-art'
import { ease, mix, type Gesture } from './gesture'
import { changeGrip, contact, type Contact } from './hand'
import { drawPageTurn } from './page-turn'
import { scrollCode } from './scene-effects'

export type DeskScene = Exclude<FocusScene, 'trail'>

// Local work surface is y=835. The painting and the hands are registered to
// the very same point, including the two right-hand classic workstations.
export const deskOffset = {
  classic: { library: 0, study: 0, cafe: -13, code: -160, studio: -118 },
  nebula: { library: 32, study: -13, cafe: 14, code: -16, studio: -45 }
}

function pen(ctx: Brush, x: number, y: number, angle: number, paint: boolean, space: boolean): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  const tip = paint ? 93 : 24
  const wood = ctx.createLinearGradient(0, -4, 0, 4)
  wood.addColorStop(0, '#241722')
  wood.addColorStop(.36, paint ? '#dc9d5c' : '#609b93')
  wood.addColorStop(.67, paint ? '#773726' : '#1a4447')
  wood.addColorStop(1, '#301f28')
  ctx.fillStyle = wood
  ctx.beginPath()
  ctx.roundRect(-68, -4, tip + 60, 8, 3)
  ctx.fill()
  ctx.fillStyle = '#f4be74'
  ctx.fillRect(-63, -4, 3, 8)
  ctx.fillRect(tip - 19, -4, 10, 8)
  ctx.fillStyle = paint ? (space ? '#e09acc' : '#917abf') : '#543524'
  ctx.beginPath()
  ctx.moveTo(tip - 10, -4)
  ctx.quadraticCurveTo(tip - 2, paint ? -7 : -1, tip, 0)
  ctx.quadraticCurveTo(tip - 3, 3, tip - 10, 4)
  ctx.fill()
  ctx.restore()
}

function paintCanvas(ctx: Brush, space: boolean, g: Gesture): Contact {
  // Lay the brush on the wooden ledge of the easel before opening the hand.
  // The centre of the palette is wet paint, not a place to rest the fingers.
  const down = ease(0, .72, g.settle)
  const release = g.releaseBrush
  const angle = mix(-.68 + .12 * g.stroke, space ? .012 : -.05, down)
  const x = mix((space ? 384 : 402) + 24 * g.stroke, 428, down)
  const y = mix((space ? 615 : 477) + 19 * g.flutter, space ? 752 : 638, down)
  const holdX = x - 93 * Math.cos(angle)
  const holdY = y - 93 * Math.sin(angle)
  const resting = space ? contact('hand', 331, 850, 85, .06) : contact('hand', 180, 872, 84, 1.33)
  const painted = 1 - ease(.19, .54, down)
  if (painted < .5) {
    if (down === 1) shade(ctx, holdX, holdY + 6, 102, 6)
    pen(ctx, holdX, holdY, angle, true, space)
  }
  const moving = contact('brush', x, y, 122, angle + .73)
  const laying = contact('hold', holdX, holdY, 88, -.28)
  const hand = changeGrip(laying, moving, painted)
  if (!release) return hand
  const restingHand = contact('hand', mix(holdX, resting.at.x, release), mix(holdY, resting.at.y, release),
    85, mix(-.28, resting.angle, release))
  return changeGrip(laying, restingHand, ease(0, .1, release))
}

export function cupPosition(g: Gesture, space: boolean, mouth: Point) {
  // Park the cup a hand's breadth beyond the keyboard, clear of the
  // controls in the middle of the room even at the start of the lift.
  const base = space ? 460 : 438
  const diameter = space ? 56 : 62
  const rim = 856 - diameter * 1.16
  // Get the base clear of the keys before drawing the mug in. The same
  // path in reverse places it down vertically, without sliding it sideways.
  const travel = ease(.08, 1, g.cup)
  return {
    x: mix(base, mouth.x, travel),
    y: mix(rim, mouth.y, g.cup) - Math.sin(Math.PI * g.cup) * 22,
    angle: -.27 * g.sip, base, diameter
  }
}

// In this view the far (left) hand plays the left half, slightly higher
// in perspective. The classic desk mirrors the entire setup, hands included.
export function typingHands(space: boolean, g: Gesture) {
  const far = space ? 303 : 301
  const near = space ? 369 : 366
  const x = near + 2 * g.stroke
  return {
    far: changeGrip(contact('farKeys', far, 818 - 3 * g.farTap, 78, .065 - .038 * g.farTap),
      contact('hand', far, 822, 76, .05), g.settle),
    near: contact('keys', x, 843 - 3 * g.tap, 86, .04 - .046 * g.tap)
  }
}

function keyboard(ctx: Brush, art: Art, space: boolean, g: Gesture, t: number, mouth: Point): Contact {
  if (space) {
    shade(ctx, 353, 787, 122, 17)
    part(ctx, art, 'screen', 347, 794, 245, .5, 1)
    scrollCode(ctx, t, 242, 632, 210, 96)
    part(ctx, art, 'keyboard', 323, 829, 193, .5, .5, 0, 42)
  }
  const { base, x, y, diameter, angle } = cupPosition(g, space, mouth)
  shade(ctx, base + diameter * .45, 854, 69, 11, .73 * (1 - ease(0, .24, g.cup)))
  const close = ease(.88, 1, g.reach)
  const rotate = ease(.31, .59, g.cup)
  if (close < .5) {
    part(ctx, art, 'mug', x, y, diameter * 425 / 290, .295, .124, angle)
  }
  const { near, far } = typingHands(space, g)
  shade(ctx, far.at.x - 26, 822, 51, 8, .54)
  shade(ctx, near.at.x - 22, 844, 64, 10, .68 * (1 - g.reach))
  const reach = contact('keys', mix(near.at.x, base - 2, g.reach),
    mix(near.at.y, y + 48, g.reach) - 26 * Math.sin(Math.PI * g.reach),
    86, mix(near.angle, -.24, g.reach))
  const grip = contact('grasp', x, y, diameter * 598 / 283, angle)
  const lift = contact('sip', x, y, diameter * 535 / 272, angle)
  const free = changeGrip(reach, contact('hand', reach.at.x, reach.at.y, 85, reach.angle), g.settle)
  return changeGrip(free, changeGrip(grip, lift, rotate), close)
}

function notes(ctx: Brush, scene: DeskScene, space: boolean, g: Gesture, progress: number): Contact {
  const cafe = scene === 'cafe'
  const y = cafe ? (space ? 815 : 819) : space ? 819 : 870
  const x = cafe ? 352 : 367
  const nibX = x + g.scribble + 13 * progress
  const nibY = y + 6 * progress + 2 * Math.sin(g.scribble * 1.3)
  ctx.fillStyle = '#5b382b9c'
  for (let i = 0; i < Math.floor(progress * 70); i++) {
    ctx.fillRect(x - 14 + i % 18 * 2.9, y - 8 + Math.floor(i / 18) * 3 + Math.sin(i * 5), 2, 1.3)
  }
  // Move an empty hand first. Pick the pencil up from the table just in
  // front of the book, outside the sweep of the turning page.
  const grasp = ease(0, .26, g.write)
  const writing = ease(.26, 1, g.write)
  const drawn = ease(.58, .97, writing)
  const angle = mix(-.08, .95 + g.stroke * .065, writing)
  const tipX = mix(x + 57, nibX, writing)
  const tipY = mix(space && !cafe ? 851 : y + 7, nibY, writing)
  const holdX = tipX - 24 * Math.cos(angle)
  const holdY = tipY - 24 * Math.sin(angle)
  if (drawn < .5) {
    shade(ctx, holdX - 18, holdY + 4, 56, 5)
    pen(ctx, holdX, holdY, angle, false, space)
  }
  const reachX = mix(316, holdX, grasp)
  const reachY = mix(y + 3, holdY, grasp) - Math.sin(Math.PI * grasp) * 14
  const approach = changeGrip(contact('hand', reachX, reachY, 85, -.06),
    contact('hold', reachX, reachY, 85, -.18 - .12 * writing), ease(.49, .98, grasp))
  shade(ctx, nibX - 54, nibY - 2, 59, 9, .28 * drawn)
  return changeGrip(approach, contact('pencil', tipX, tipY, 96, angle - .9), drawn)
}

export function workAtDesk(ctx: Brush, art: Art, scene: DeskScene, space: boolean, g: Gesture,
  t: number, progress: number, mouth: Point): Contact {
  if (scene === 'code') return keyboard(ctx, art, space, g, t, mouth)
  if (scene === 'studio') return paintCanvas(ctx, space, g)
  if (scene === 'cafe') {
    if (space) part(ctx, art, 'notebook', 341, 810, 264, .5, .5, 0, 104)
    return notes(ctx, scene, space, g, progress)
  }
  if (space) {
    shade(ctx, 334, 833, 167, 28)
    part(ctx, art, 'book', 335, 835, 282, .5, .87, 0, 103)
  } else {
    part(ctx, art, 'notebook', 360, 870, 151, .5, .5, 0, 43)
  }
  return notes(ctx, scene, space, g, progress)
}

export function turnPage(ctx: Brush, scene: 'library' | 'study', space: boolean, g: Gesture, note: Contact): Contact {
  const edge = drawPageTurn(ctx, g, space ? 'atlas' : scene)
  const x = mix(note.at.x, edge.x, g.grip)
  const y = mix(note.at.y, edge.y, g.grip) - 36 * Math.sin(Math.PI * g.grip)
  // The wrist rotates back down as the leaf comes to rest on the left.
  const angle = mix(note.angle, -.12 - 1.02 * Math.sin(Math.PI * g.leaf), g.grip)
  const width = mix(85, 62, ease(.5, 1, g.leaf) * g.grip)
  return changeGrip(contact('hand', x, y, width, angle), contact('hold', x, y, width, angle), ease(.08, .58, g.grip))
}
