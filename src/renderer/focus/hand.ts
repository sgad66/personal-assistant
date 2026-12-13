import { part, partSize, type Art, type Brush, type Point } from './companion-art'
import { mix } from './gesture'

// Positions in each cropped sprite, measured at the contact and wrist. In
// the pencil and brush drawings the contact is the nib, not the fingertips.
// On the cup it is the lip nearest the face, even as the grip rotates.
const anchors = {
  hand:   [423,  96,  30,  82],
  open:   [468, 105,  28, 144],
  hold:   [388, 136,  30, 152],
  keys:   [450, 278,  46, 185],
  farKeys: [551, 222,  52, 199],
  pencil: [527, 309,  41, 201],
  brush:  [559,  12,  60, 480],
  grasp:  [305,  49,  24, 263],
  sip:    [252,  48, 102, 378]
} as const

type Shape = keyof typeof anchors
interface Palm {
  id: Shape
  at: Point
  angle: number
  width: number
  mirrored: boolean
}

export interface Contact {
  at: Point
  angle: number
  wrist: Point
  palm: Palm
}

export function contact(id: Shape, x: number, y: number, width: number, angle = 0, mirrored = false): Contact {
  const at = { x, y }
  const [tipX, tipY, wristX, wristY] = anchors[id]
  const scale = width / partSize(id).w
  const dx = (wristX - tipX) * scale
  const dy = (wristY - tipY) * scale * (mirrored ? -1 : 1)
  const wrist = {
    x: x + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: y + dy * Math.cos(angle) + dx * Math.sin(angle)
  }
  return { at, angle, wrist, palm: { id, at, angle, width, mirrored } }
}

// Move the wrist continuously but expose just ONE opaque hand per frame.
// Cross-fading would let the desk show through the fingers at half grip.
export function changeGrip(from: Contact, to: Contact, amount: number): Contact {
  if (amount <= 0) return from
  if (amount >= 1) return to
  const point = (a: Point, b: Point) => ({ x: mix(a.x, b.x, amount), y: mix(a.y, b.y, amount) })
  return {
    at: point(from.at, to.at),
    angle: mix(from.angle, to.angle, amount),
    wrist: point(from.wrist, to.wrist),
    palm: amount < .5 ? from.palm : to.palm
  }
}

export function drawPalm(ctx: Brush, art: Art, target: Contact): void {
  const p = target.palm
  const [x, y] = anchors[p.id]
  const { w, h } = partSize(p.id)
  ctx.save()
  ctx.translate(p.at.x, p.at.y)
  ctx.rotate(p.angle)
  if (p.mirrored) ctx.scale(1, -1)
  part(ctx, art, p.id, 0, 0, p.width, x / w, y / h)
  ctx.restore()
}
