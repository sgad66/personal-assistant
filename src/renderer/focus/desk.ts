import type { FocusScene } from './scenes'
import { part, shade, type Art, type Brush, type Point } from './companion-art'
import { ease, mix, type Gesture } from './gesture'
import { drawPageTurn } from './page-turn'
import { scrollCode } from './scene-effects'

export type DeskScene = Exclude<FocusScene, 'trail'>
export type Contact = Point & { angle: number; hold: boolean }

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
  const x = space ? 366 : 349
  const y = space ? 652 : 535
  const angle = mix(-.55 + .17 * g.stroke, -.04, g.settle)
  const gripX = mix(x + 25 * g.stroke - 93 * Math.cos(angle), 387, g.settle)
  const gripY = mix(y + 16 * g.flutter - 93 * Math.sin(angle), 830, g.settle)
  pen(ctx, gripX, gripY, angle, true, space)
  return { x: gripX, y: gripY, angle: -.32 + .16 * g.stroke, hold: true }
}

function keyboard(ctx: Brush, art: Art, space: boolean, g: Gesture, t: number, mouth: Point): Contact {
  if (space) {
    shade(ctx, 353, 787, 122, 17)
    part(ctx, art, 'screen', 347, 794, 245, .5, 1)
    scrollCode(ctx, t, 242, 632, 210, 96)
    part(ctx, art, 'keyboard', 323, 829, 193, .5, .5, 0, 42)
  }
  const base = space ? 452 : 478
  const size = space ? 69 : 82
  const angle = -.42 * g.cup
  const x = mix(base, mouth.x, g.cup)
  const y = mix(856 - size * .16, mouth.y, g.cup)
  // Keep the drinking rim at the mouth; rotate the handle and fingers with it.
  const handle = size * .23
  const below = size * .35
  const rimY = y - size * .68 * (1 - g.cup)
  shade(ctx, base + size * .3, 853, 84, 14, .7 * (1 - g.cup))
  part(ctx, art, 'mug', x, rimY, size, .32, .15, angle)
  return {
    x: mix(321 + 6 * g.stroke, x - handle * Math.cos(angle) - below * Math.sin(angle), g.reach),
    y: mix(832 + 4 * g.tap, rimY - handle * Math.sin(angle) + below * Math.cos(angle), g.reach),
    angle: .1 - 2.39 * g.cup,
    hold: g.reach > .65
  }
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
  // Approach a stationary pen first. Once the fingers close, the wrist and
  // the pen share a pivot until the barrel is lying on the desk again.
  const grasp = ease(0, .26, g.write)
  const writing = ease(.26, 1, g.write)
  const angle = mix(-.08, 1.17 + g.stroke * .07, writing)
  const holdX = mix(x + 35, nibX - 24 * Math.cos(angle), writing)
  const holdY = mix(y + 9, nibY - 24 * Math.sin(angle), writing)
  pen(ctx, holdX, holdY, angle, false, space)
  return {
    x: mix(323, holdX, grasp), y: mix(y + 3 - 7 * g.look, holdY, grasp),
    hold: grasp > .94, angle: -.1 - .24 * writing
  }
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
  const note = notes(ctx, scene, space, g, progress)
  if (!g.grip) return note
  const edge = drawPageTurn(ctx, g, space ? 'atlas' : scene)
  return {
    x: mix(note.x, edge.x, g.grip),
    y: mix(note.y, edge.y, g.grip) - 36 * Math.sin(Math.PI * g.grip),
    angle: mix(note.angle, -.27 - 1.17 * Math.sin(Math.PI * .74 * g.leaf), g.grip),
    hold: g.grip > .22
  }
}
