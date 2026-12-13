import { part, partSize, type Art, type Brush, type Point } from './companion-art'
import { mix } from './gesture'

// Positions in each cropped sprite, measured at the contact and wrist. In
// the pencil and brush drawings the contact is the nib, not the fingertips.
// On the cup it is the lip nearest the face, even as the grip rotates.
const anchors = {
  hand:   [423,  96,  30,  82],
  open:   [468, 105,  28, 144],
  hold:   [388, 136,  30, 152],
  keys:   [476, 275,  48, 191],
  farKeys:[449, 222,  54, 137],
  pencil: [548, 455,  38, 310],
  brush:  [534,  12,  65, 485],
  grasp:  [305,  49,  24, 263],
  sip:    [252,  48, 102, 378]
} as const

type Shape = keyof typeof anchors
interface Palm {
  id: Shape
  at: Point
  angle: number
  width: number
  alpha: number
  mirrored: boolean
}

export interface Contact {
  at: Point
  angle: number
  wrist: Point
  palms: Palm[]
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
  return { at, angle, wrist, palms: [{ id, at, angle, width, mirrored, alpha: 1 }] }
}

// During a grip change interpolate the wrist once for both drawings. The
// prop stays registered while the thumb moves around the handle or shaft.
export function changeGrip(from: Contact, to: Contact, amount: number): Contact {
  if (amount <= 0) return from
  if (amount >= 1) return to
  const point = (a: Point, b: Point) => ({ x: mix(a.x, b.x, amount), y: mix(a.y, b.y, amount) })
  return {
    at: point(from.at, to.at),
    angle: mix(from.angle, to.angle, amount),
    wrist: point(from.wrist, to.wrist),
    palms: [...from.palms.map(p => ({ ...p, alpha: p.alpha * (1 - amount) })),
      ...to.palms.map(p => ({ ...p, alpha: p.alpha * amount }))]
  }
}

export function drawPalm(ctx: Brush, art: Art, target: Contact): void {
  for (const p of target.palms) {
    const [x, y] = anchors[p.id]
    const { w, h } = partSize(p.id)
    ctx.save()
    ctx.globalAlpha *= p.alpha
    ctx.translate(p.at.x, p.at.y)
    ctx.rotate(p.angle)
    if (p.mirrored) ctx.scale(1, -1)
    part(ctx, art, p.id, 0, 0, p.width, x / w, y / h)
    ctx.restore()
  }
}
