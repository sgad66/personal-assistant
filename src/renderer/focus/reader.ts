import { part, shade, sleevesAt, type Art, type Brush, type Point } from './companion-art'
import { deskOffset, workAtDesk, type Contact, type DeskScene } from './desk'
import { mix, type Gesture } from './gesture'

// Project two linked bones onto the shoulder-to-wrist line. The elbow bends
// outwards, with some foreshortening when the arm reaches across the table.
export function elbowAt(shoulder: Point, wrist: Point, far: boolean): Point {
  const x = wrist.x - shoulder.x
  const y = wrist.y - shoulder.y
  const d = Math.max(1, Math.hypot(x, y))
  const upper = far ? 135 : 153
  const lower = far ? 121 : 134
  const along = Math.min(d, (upper ** 2 - lower ** 2 + d ** 2) / (2 * d))
  const bend = Math.sqrt(Math.max(0, upper ** 2 - along ** 2)) * (far ? Math.tanh(y / 50) : 1)
  return {
    x: shoulder.x + (along * x - bend * y) / d,
    y: shoulder.y + (along * y + bend * x) / d
  }
}

function hand(ctx: Brush, art: Art, space: boolean, g: Gesture, target: Contact, shoulder: Point, far: boolean, painting = false): void {
  const { stretch } = g
  const lift = Math.sin(Math.PI * stretch)
  const angle = mix(target.angle, far ? -1.97 : -1.21, stretch)
  const x = mix(target.x, far ? 42 : 284, stretch) + lift * (far ? -144 : 87)
  const y = mix(target.y, shoulder.y - 337, stretch)
  const size = (far ? 76 : 85) + 14 * stretch
  const wrist = { x: x - .86 * size * Math.cos(angle), y: y - .86 * size * Math.sin(angle) }
  const elbow = elbowAt(shoulder, wrist, far)
  if (painting) {
    // In front of the easel the forearm points almost directly into the
    // picture. Support the elbow at the waist through the short brush strokes.
    elbow.x = mix(shoulder.x + 63 + g.stroke * 9, elbow.x, g.settle)
    elbow.y = mix(shoulder.y + 113 + g.flutter * 5, elbow.y, g.settle)
  }
  if (!far && g.grip) {
    // As the book foreshortens the reach, the upper arm stays alongside
    // the torso instead of disappearing behind the back of the chair.
    elbow.x = mix(elbow.x, Math.max(elbow.x, shoulder.x - 16), g.grip)
    elbow.y = mix(elbow.y, Math.max(elbow.y, shoulder.y + 126), g.grip)
  }
  const spread = stretch > .34
  const holding = target.hold && !spread
  const id = spread ? 'open' : holding ? 'hold' : 'hand'
  part(ctx, art, id, x, y, size, .93, holding ? .64 : .57, angle)
  sleevesAt(ctx, art, space, shoulder, elbow, wrist, far ? .86 : 1)
}

function face(ctx: Brush, art: Art, g: Gesture, headphones: boolean): void {
  // Hair and eyelids move about their roots in the head's local coordinates.
  const f = g.flutter
  ctx.beginPath()
  ctx.moveTo(477, 180)
  ctx.bezierCurveTo(467, 271, 335 + 11 * f, 241, 383 + 13 * f, 362 + 2 * f)
  ctx.bezierCurveTo(367 + 10 * f, 288, 446, 300, 490, 220)
  ctx.fillStyle = '#662d23'
  ctx.strokeStyle = '#ef9957'
  ctx.lineWidth = 2
  ctx.fill()
  ctx.stroke()
  part(ctx, art, 'head', 365, 5, 504, 0, 0)
  if (g.blink > 0) {
    ctx.fillStyle = '#edab88'
    ctx.beginPath()
    ctx.moveTo(756, 350)
    ctx.lineTo(780, 362)
    ctx.lineTo(770, 380)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(755, 350)
    ctx.quadraticCurveTo(768 - g.blink * 6, 360 + g.blink * 12, 781, 366 + 7 * g.blink)
    ctx.lineWidth = 4
    ctx.strokeStyle = '#482022'
    ctx.stroke()
  }
  if (headphones) part(ctx, art, 'headphones', 682, 338, 266, .71, .69, -.09)
}

function chair(ctx: Brush, image: HTMLImageElement, scene: DeskScene): void {
  // The chair back must occlude the sweatshirt. Clip the actual foreground
  // from the illustration instead of drawing another chair on top of it.
  const edge = scene === 'library' ? 'M0 759Q109 756 194 779L143 941H0Z'
    : scene === 'study' ? 'M0 800Q165 782 171 868L182 941H0Z'
    : scene === 'code' ? 'M1271 941Q1283 742 1444 734L1477 721Q1574 695 1672 688V941Z' : ''
  if (!edge) return
  ctx.save()
  ctx.clip(new Path2D(edge))
  ctx.drawImage(image, 0, 0, 1672, 941)
  ctx.restore()
}

export function drawReader(ctx: Brush, art: Art, image: HTMLImageElement, scene: DeskScene,
  space: boolean, g: Gesture, t: number, progress: number): void {
  const artist = scene === 'studio'
  const typing = scene === 'code'
  const mirror = !space && (typing || artist)
  const height = deskOffset[space ? 'nebula' : 'classic'][scene]
  const bob = 3.1 * g.breath - 17 * g.stretch
  const shift = 12 * g.grip + 7 * g.write - 11 * g.look - 21 * g.stretch
  const neckX = (artist ? 121 : 142) + shift
  const neckY = (artist ? (space ? 571 : 519) : 632) + bob
  const tilt = g.nod - (artist ? .26 : typing ? .21 : 0)
  // Mouth relative to the head pivot. The cup follows the nod during a sip.
  const mouth = {
    x: neckX + Math.cos(tilt) * 82 + Math.sin(tilt) * 19,
    y: neckY - 6 + Math.sin(tilt) * 82 - Math.cos(tilt) * 19
  }

  ctx.save()
  if (mirror) {
    ctx.translate(1672, 0)
    ctx.scale(-1, 1)
  }
  ctx.translate(0, height)
  shade(ctx, 217, 865, 233, 41, .64)
  shade(ctx, 192, 824, 156, 76, .42)
  const target = workAtDesk(ctx, art, scene, space, g, t, progress, mouth)
  const left = {
    x: typing ? 392 - g.tap * 5 : 278 - 49 * g.grip,
    y: typing ? 817 - g.tap * 4 : artist ? 819 : 793 - 9 * g.grip,
    angle: .13,
    hold: false
  }
  hand(ctx, art, space, g, left, { x: neckX - 42, y: neckY + 68 }, true)

  // Sitting and standing poses share one pivot; the palette, hood and life
  // support pack stay attached to the torso through a breath or a stretch.
  ctx.save()
  ctx.translate(neckX, neckY)
  ctx.rotate(.018 * g.breath + .026 * g.write - .045 * g.stretch)
  const coat = space ? 'suit' : artist ? 'apron' : 'hoodie'
  const length = artist ? 533 : 424
  const hem = ctx.createLinearGradient(-171, 0, 75, 0)
  hem.addColorStop(0, space ? '#52587d' : '#302637')
  hem.addColorStop(.42, space ? '#282c4f' : '#1f1929')
  hem.addColorStop(.61, space ? '#444a78' : '#413a47')
  hem.addColorStop(1, space ? '#898cb5' : '#605252')
  ctx.fillStyle = hem
  ctx.beginPath()
  ctx.roundRect(-171, length - 99, 240, 216, 62)
  ctx.fill()
  ctx.save()
  // Leave the armhole free for the moving upper arm.
  ctx.clip(new Path2D('M-240 -70H70L79 55Q59 102 57 203L55 260L67 335V600H-240Z'))
  part(ctx, art, coat, 0, 0, artist ? 301 : 318, .588, .07, 0, length)
  ctx.restore()
  ctx.restore()

  ctx.save()
  ctx.translate(neckX, neckY - 6)
  ctx.rotate(tilt)
  ctx.scale(.449, .449)
  ctx.translate(-568, -482)
  ctx.clip(new Path2D('M300 0H900V530H635V485Q573 500 460 492H300Z'))
  face(ctx, art, g, typing)
  ctx.restore()
  hand(ctx, art, space, g, target, { x: neckX + 42, y: neckY + (artist ? 93 : 71) }, false, artist)
  ctx.restore()
  if (!space) chair(ctx, image, scene)
}
