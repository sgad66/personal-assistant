import partner from '../assets/focus/companion/partner.webp'
import costumes from '../assets/focus/companion/costumes.webp'
import sleeves from '../assets/focus/companion/arms.webp'
import rolled from '../assets/focus/companion/rolled.webp'
import listening from '../assets/focus/companion/listening.webp'
import tools from '../assets/focus/companion/work.webp'
import legs from '../assets/focus/companion/legs.webp'
import grasp from '../assets/focus/companion/grasp.webp'
import fingers from '../assets/focus/companion/fingers.webp'
import rest from '../assets/focus/companion/rest.webp'
import type { FocusScene } from './scenes'

const sources = { partner, costumes, sleeves, rolled, listening, tools, legs, grasp, fingers, rest }
export type Art = Partial<Record<keyof typeof sources, HTMLImageElement>>
export type Brush = CanvasRenderingContext2D
export type Point = { x: number; y: number }

export async function loadArt(scene?: FocusScene, space = false): Promise<Art> {
  const art: Art = {}
  const keys = (Object.keys(sources) as (keyof Art)[]).filter(key => {
    if (!scene) return true
    if (scene === 'trail' || key === 'rest') return scene === 'trail' && key === 'rest'
    if (key === 'grasp' || key === 'listening') return scene === 'code'
    if (key === 'legs' || key === 'costumes') return scene === 'studio'
    if (key === 'tools') return space || scene === 'library' || scene === 'study'
    return true
  })
  await Promise.all(keys.map(async key => {
    const sheet = new Image()
    sheet.src = sources[key]
    await sheet.decode()
    art[key] = sheet
  }))
  return art
}

// Texture atlas regions in source pixels. The pivot of each moving part is a
// joint (or a contact point), not the centre of the transparent rectangle.
const parts = {
  head: ['partner', 365, 5, 504, 520],
  hoodie: ['partner', 39, 553, 529, 669],
  suit: ['partner', 640, 550, 536, 670],
  apron: ['costumes', 135, 35, 425, 690],
  listening: ['listening', 48, 16, 544, 576],
  hiker: ['rest', 24, 25, 550, 540],
  astronaut: ['rest', 660, 40, 502, 524],
  mug: ['grasp', 88, 106, 425, 396],
  grasp: ['grasp', 620, 106, 598, 396],
  sip: ['grasp', 18, 682, 535, 547],
  keys: ['fingers', 25, 200, 558, 292],
  farKeys: ['fingers', 655, 195, 588, 298],
  pencil: ['fingers', 650, 700, 536, 320],
  brush: ['fingers', 46, 627, 571, 556],
  thigh: ['legs', 158, 15, 365, 593],
  thighSuit: ['legs', 157, 640, 366, 600],
  book: ['tools', 15, 192, 601, 295],
  screen: ['tools', 679, 138, 538, 387],
  keyboard: ['tools', 11, 864, 603, 189],
  notebook: ['tools', 655, 806, 575, 315],
  upper: ['rolled', 60, 104, 632, 350],
  lower: ['rolled', 818, 204, 660, 193],
  upperSuit: ['rolled', 54, 573, 638, 366],
  lowerSuit: ['rolled', 810, 682, 675, 199],
  hand: ['sleeves', 31, 819, 455, 166],
  hold: ['sleeves', 540, 764, 411, 222],
  open: ['sleeves', 1003, 760, 511, 264]
} as const
export type Part = keyof typeof parts

export function partSize(id: Part) {
  const [, , , w, h] = parts[id]
  return { w, h }
}

export function part(ctx: Brush, art: Art, id: Part, x: number, y: number, width: number,
  pivotX = .5, pivotY = .5, angle = 0, height?: number): void {
  const [sheet, u, v, w, h] = parts[id]
  const image = art[sheet]
  if (!image) return
  const size = height ?? width * h / w
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.drawImage(image, u, v, w, h, -pivotX * width, -pivotY * size, width, size)
  ctx.restore()
}

export function shade(ctx: Brush, x: number, y: number, width: number, height: number, opacity = .45): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(width, height)
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  grad.addColorStop(0, 'rgba(25, 12, 33, ' + opacity + ')')
  grad.addColorStop(1, 'rgba(25, 12, 33, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

// The rolled cuff ends above the elbow. Keep it aligned with the upper
// arm, letting only the exposed forearm pivot when the wrist moves.
export function sleevesAt(ctx: Brush, art: Art, suit: boolean, shoulder: Point, elbow: Point, wrist: Point,
  scale = 1): void {
  const upper = Math.hypot(elbow.x - shoulder.x, elbow.y - shoulder.y)
  const lower = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y)
  const angle = Math.atan2(elbow.y - shoulder.y, elbow.x - shoulder.x)
  const bend = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x)
  const cap = 44 * scale
  const sleeve = upper + cap - 4 * scale
  const arm = lower + 30 * scale
  const flex = (1 - Math.cos(angle - bend)) / 2
  // A little more gathered fabric on a bent elbow. The shoulder seam
  // stays seated over the armhole, well underneath the collar.
  part(ctx, art, suit ? 'upperSuit' : 'upper', shoulder.x, shoulder.y, sleeve,
    cap / sleeve, .47, angle - .055, (101 + flex * 6) * scale)
  part(ctx, art, suit ? 'lowerSuit' : 'lower', elbow.x, elbow.y, arm,
    22 * scale / arm, .5, bend, (suit ? 61 : 55) * scale)
}
