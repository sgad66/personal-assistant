import { part, shade, sleevesAt, type Art, type Brush, type Point } from './companion-art'
import { deskOffset, turnPage, typingHands, workAtDesk, type DeskScene } from './desk'
import { changeGrip, contact, drawPalm, type Contact } from './hand'
import { ease, mix, type Gesture } from './gesture'

// Project two linked bones onto the shoulder-to-wrist line. The elbow bends
// outwards, with some foreshortening when the arm reaches across the table.
function elbowAt(shoulder: Point, wrist: Point): Point {
  const x = wrist.x - shoulder.x
  const y = wrist.y - shoulder.y
  const d = Math.max(1, Math.hypot(x, y))
  const upper = 153
  const lower = 134
  const along = Math.min(d, (upper ** 2 - lower ** 2 + d ** 2) / (2 * d))
  const bend = Math.sqrt(Math.max(0, upper ** 2 - along ** 2))
  return {
    x: shoulder.x + (along * x - bend * y) / d,
    y: shoulder.y + (along * y + bend * x) / d
  }
}

function stretching(target: Contact, shoulder: Point, amount: number, far: boolean): Contact {
  if (!amount) return target
  const lift = Math.sin(Math.PI * amount)
  const turn = target.angle > 1 ? ease(0, .64, amount) : amount
  const angle = mix(target.angle, far ? -1.97 : -1.21, turn)
  const x = mix(target.at.x, far ? 56 : 284, amount) + lift * (far ? -98 : 78)
  const y = mix(target.at.y, shoulder.y - 337, amount)
  const width = (far ? 76 : 85) + 14 * amount
  return changeGrip(contact('hand', x, y, width, angle),
    contact('open', x, y, width, angle, far), ease(.2, .48, amount))
}

function limitLength(joint: Point, anchor: Point, length: number): void {
  const x = joint.x - anchor.x
  const y = joint.y - anchor.y
  const d = Math.hypot(x, y)
  if (d > length) {
    joint.x = anchor.x + x * length / d
    joint.y = anchor.y + y * length / d
  }
}

export function projectedElbow(shoulder: Point, wrist: Point, g: Gesture, far: boolean, painting: boolean): Point {
  if (far) {
    // The far elbow passes behind the shoulder during a stretch. Use a
    // smooth depth projection across this near-singular configuration.
    const elbow = {
      x: mix(shoulder.x, wrist.x, .5) - 33 - 24 * g.stretch,
      y: mix(shoulder.y, wrist.y, .52) + 59 * (1 - g.stretch)
    }
    limitLength(elbow, wrist, 125)
    limitLength(elbow, shoulder, 139)
    return elbow
  }
  const elbow = elbowAt(shoulder, wrist)
  if (g.grip > 0) {
    // Let the elbow swing back past the chair post as the page approaches.
    // The forearm must still have visible length on the near stack.
    elbow.x = mix(elbow.x, Math.max(elbow.x, shoulder.x - 76), g.grip)
    elbow.y = mix(elbow.y, Math.max(elbow.y, shoulder.y + 132), g.grip)
  }
  if (g.cup > 0) {
    // With the cup at the lips the forearm points up and towards the
    // viewer. A purely planar IK solution would flip at the shoulder.
    const lift = ease(.28, .79, g.cup)
    elbow.x = mix(elbow.x, shoulder.x + 30 + .36 * (wrist.x - shoulder.x), lift)
    elbow.y = mix(elbow.y, shoulder.y + 87, lift)
  }
  if (painting) {
    const support = (1 - ease(0, .55, g.settle)) * (1 - ease(-35, 26, wrist.y - shoulder.y))
    elbow.x = mix(elbow.x, shoulder.x + 80 + 8 * g.stroke, support)
    elbow.y = mix(elbow.y, shoulder.y + 99 + 5 * g.flutter, support)
  }
  limitLength(elbow, wrist, 136)
  limitLength(elbow, shoulder, 155)
  return elbow
}

function hand(ctx: Brush, art: Art, space: boolean, g: Gesture, target: Contact, shoulder: Point, far: boolean, painting = false): void {
  const pose = stretching(target, shoulder, g.stretch, far)
  const elbow = projectedElbow(shoulder, pose.wrist, g, far, painting)
  drawPalm(ctx, art, pose)
  sleevesAt(ctx, art, space, shoulder, elbow, pose.wrist, far ? .86 : 1)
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
  // Both heads share the same nape and lip anchors. The ear cup, hair
  // occlusion and band over the crown are painted into one silhouette.
  if (headphones) part(ctx, art, 'listening', 374, -1, 506, 0, 0)
  else part(ctx, art, 'head', 365, 5, 504, 0, 0)
  if (g.blink > 0) {
    ctx.save()
    if (headphones) ctx.translate(12, 3)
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
    ctx.restore()
  }
}

// Only tint existing paint on the transparent effects layer. The shadow
// falls across the back while the face and fingers catch the desk light.
function reflectedLight(ctx: Brush, scene: DeskScene, space: boolean): void {
  const night = scene === 'code' || scene === 'cafe'
  const light = ctx.createLinearGradient(12, 630, 493, 523)
  if (space) {
    light.addColorStop(0, '#031c54a1')
    light.addColorStop(.43, scene === 'studio' ? '#43259e46' : '#14377752')
    light.addColorStop(.64, scene === 'cafe' ? '#ff795028' : '#46bfff2d')
  } else if (night) {
    light.addColorStop(0, '#061934bd')
    light.addColorStop(.42, '#16143270')
    light.addColorStop(.7, '#ff9c2738')
  } else {
    light.addColorStop(0, '#2030294a')
    light.addColorStop(.46, '#702e0614')
    light.addColorStop(.7, '#fff4ae27')
  }
  light.addColorStop(1, 'transparent')
  ctx.save()
  ctx.globalCompositeOperation = 'source-atop'
  ctx.fillStyle = light
  ctx.fillRect(0, 0, 636, 1150)
  ctx.restore()
}

function chair(ctx: Brush, image: HTMLImageElement, scene: DeskScene): void {
  // The chair back must occlude the sweatshirt. Clip the actual foreground
  // from the illustration instead of drawing another chair on top of it.
  const edge = scene === 'library' ? 'M0 760Q67 753 155 771L191 777Q196 778 193 789L156 941H112L144 815Q72 803 0 809Z M51 806L84 808L55 941H25Z'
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
  let target = workAtDesk(ctx, art, scene, space, g, t, progress, mouth)
  // Both sets of fingertips land on the keycaps, including the receding
  // edge of the angled keyboard on the rain desk.
  const left = typing ? typingHands(space, g).far
    : artist && !space ? contact('hand', 145, 772, 72, 1.27)
    : artist ? contact('hand', 290, 836, 74, .13)
    : contact('hand', 278 - 91 * g.grip, 800 - 35 * g.grip, 76, .13)
  hand(ctx, art, space, g, left, { x: neckX - 42, y: neckY + 68 }, true)
  if (g.grip && (scene === 'library' || scene === 'study')) {
    target = turnPage(ctx, scene, space, g, target)
  }

  // Sitting and standing poses share one pivot; the palette, hood and life
  // support pack stay attached to the torso through a breath or a stretch.
  ctx.save()
  ctx.translate(neckX, neckY)
  ctx.rotate(.018 * g.breath + .026 * g.write - .045 * g.stretch)
  const coat = space ? 'suit' : artist ? 'apron' : 'hoodie'
  const length = artist ? 533 : 424
  if (artist) {
    const leg = space ? 'thighSuit' : 'thigh'
    part(ctx, art, leg, -91, length - 128, 151, .5, 0, -.04, 272)
    part(ctx, art, leg, 24, length - 134, 130, .5, 0, .05, 272)
  }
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
  hand(ctx, art, space, g, target, { x: neckX + 37, y: neckY + (artist ? 88 : 72) }, false, artist)
  reflectedLight(ctx, scene, space)
  ctx.restore()
  if (!space) chair(ctx, image, scene)
}
