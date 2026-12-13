import partner from '../assets/focus/companion/partner.webp'
import costumes from '../assets/focus/companion/costumes.webp'
import sleeves from '../assets/focus/companion/arms.webp'
import props from '../assets/focus/companion/props.webp'
import tools from '../assets/focus/companion/work.webp'

const sources = { partner, costumes, sleeves, props, tools }
export type Art = Record<keyof typeof sources, HTMLImageElement>
export type Brush = CanvasRenderingContext2D
export type Point = { x: number; y: number }

export async function loadArt(): Promise<Art> {
  const art = {} as Art
  await Promise.all((Object.keys(sources) as (keyof Art)[]).map(async key => {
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
  pack: ['costumes', 680, 45, 468, 587],
  hair: ['costumes', 134, 733, 423, 485],
  helmet: ['costumes', 669, 780, 440, 415],
  eva: ['props', 60, 38, 583, 591],
  headphones: ['props', 720, 34, 466, 580],
  mug: ['props', 70, 720, 490, 477],
  shoe: ['props', 705, 650, 473, 561],
  book: ['tools', 15, 192, 601, 295],
  screen: ['tools', 679, 138, 538, 387],
  keyboard: ['tools', 11, 864, 603, 189],
  notebook: ['tools', 655, 806, 575, 315],
  upper: ['sleeves', 26, 19, 708, 355],
  lower: ['sleeves', 785, 91, 700, 266],
  upperSuit: ['sleeves', 25, 389, 726, 336],
  lowerSuit: ['sleeves', 791, 459, 713, 261],
  hand: ['sleeves', 31, 819, 455, 166],
  hold: ['sleeves', 540, 764, 411, 222],
  open: ['sleeves', 1003, 760, 511, 264]
} as const
export type Part = keyof typeof parts

export function part(ctx: Brush, art: Art, id: Part, x: number, y: number, width: number,
  pivotX = .5, pivotY = .5, angle = 0, height?: number): void {
  const [sheet, u, v, w, h] = parts[id]
  const size = height ?? width * h / w
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.drawImage(art[sheet], u, v, w, h, -pivotX * width, -pivotY * size, width, size)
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

// Rotate a rigid sleeve about its real shoulder/elbow. The projected length
// shortens as it points into the desk, while the sleeve keeps its thickness.
export function sleevesAt(ctx: Brush, art: Art, suit: boolean, shoulder: Point, elbow: Point, wrist: Point, scale = 1): void {
  const segment = (a: Point, b: Point, upper: boolean): void => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length = Math.hypot(dx, dy)
    const radius = (upper ? 43 : 34) * scale
    const width = length + radius * (upper ? 1.7 : 1.15)
    const id = upper ? (suit ? 'upperSuit' : 'upper') : (suit ? 'lowerSuit' : 'lower')
    part(ctx, art, id, a.x, a.y, width, radius / width, upper ? .48 : .53,
      Math.atan2(dy, dx) - (upper ? .085 : 0), radius * 2.28)
  }
  segment(shoulder, elbow, true)
  segment(elbow, wrist, false)
}
