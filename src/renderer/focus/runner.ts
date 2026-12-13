import type { UiStyle } from '../stores/preferences-store'
import { part, shade, sleevesAt, type Art, type Brush } from './companion-art'
import { gait, type Step } from './gait'
import { ease, mix, type Gesture } from './gesture'

// Centre lines sampled between the rocks, flowers and guide lights in each
// painting. One time-dependent perspective transform moves the whole figure.
const tracks = {
  classic: [[1304, 900], [1352, 842], [1422, 794], [1481, 722], [1492, 663], [1437, 621], [1401, 583], [1477, 551], [1515, 520], [1442, 500]],
  nebula: [[1383, 920], [1477, 863], [1447, 807], [1324, 756], [1242, 709], [1325, 670], [1452, 637], [1458, 605], [1353, 578], [1252, 553], [1368, 521], [1424, 498]],
  pixel16: [[294, 213], [311, 204], [333, 192], [344, 177], [328, 166], [323, 154], [342, 143], [364, 132], [344, 125], [326, 119]]
} as const

export function trailPosition(style: UiStyle, t: number, progress: number) {
  const path = tracks[style]
  // Get under way even in the preview, then recede with the real timer.
  const distance = 1 - (1 - progress) * (.61 + .39 * Math.exp(-t / 25))
  const index = distance * (path.length - 1)
  const i = Math.min(path.length - 2, Math.floor(index))
  return {
    x: mix(path[i][0], path[i + 1][0], index - i),
    y: mix(path[i][1], path[i + 1][1], index - i),
    scale: mix(1, .35, distance)
  }
}

function leg(ctx: Brush, art: Art, space: boolean, step: Step, hip: number, sway: number): void {
  const { side, heel, lift, knee } = step
  const root = side * 19 + sway
  const kneeX = side * (19 + 3 * heel - 3 * knee) + sway * .48
  const kneeY = hip + 74 - 10 * heel - 21 * knee
  const ankle = side * (19 + 7 * heel)
  // Keep the sole fixed on the path while the weight passes over the foot.
  // At toe-off the calf turns toward the viewer and the tread covers it.
  const bottom = -61 * lift
  shade(ctx, ankle, 0, 24 + 9 * lift, 5, .88 * (1 - ease(0, .33, lift)))
  part(ctx, art, space ? 'thighSuit' : 'thigh', root, hip - 21, 53, .5, 0,
    Math.atan2(root - kneeX, kneeY - hip), kneeY - hip + 36)
  const shin = Math.max(12, bottom - 16 - kneeY)
  part(ctx, art, space ? 'calfSuit' : 'calf', kneeX, kneeY - 9, 35, .5, 0,
    Math.atan2(kneeX - ankle, shin + 9), shin + 12)
  ctx.save()
  ctx.translate(ankle, bottom)
  ctx.scale(side, 1)
  const raised = heel > .27
  const shoe = space ? (raised ? 'tread' : 'boot') : (raised ? 'sole' : 'shoe')
  part(ctx, art, shoe, 0, 0, (space ? 37 : 35) - 4 * heel,
    .5, space ? .99 : .97, -.15 * heel, (space ? 40 : 36) + 9 * heel)
  ctx.restore()
}

function arm(ctx: Brush, art: Art, space: boolean, step: Step, hip: number, sway: number, g: Gesture): void {
  const { side, arm: pump } = step
  const u = g.stretch
  const arc = Math.sin(Math.PI * u)
  const shoulder = { x: 38 * side + sway, y: hip - 94 }
  const elbow = {
    x: side * (mix(63 - 8 * pump - 12 * g.settle, 59, u) + 29 * arc) + sway,
    y: hip - mix(56 - 9 * pump - 16 * g.settle, 143, u)
  }
  const wrist = {
    x: side * (mix(48 + 4 * pump + 5 * g.settle, 70, u) + 62 * arc) + sway,
    y: hip - mix(68 + 21 * pump - 79 * g.settle, 198, u)
  }
  const angle = mix(-1.48 + .31 * pump, 1.6, g.settle) - u * 3
  ctx.save()
  ctx.translate(wrist.x, wrist.y)
  ctx.scale(side, 1)
  const hand = space ? (u > .3 ? 'spread' : 'glove') : (u > .3 ? 'open' : 'hold')
  part(ctx, art, hand, 0, 0, 29, .05, .58, angle)
  ctx.restore()
  sleevesAt(ctx, art, space, shoulder, elbow, wrist, .41, true)
}

export function drawRunner(ctx: Brush, art: Art, space: boolean, g: Gesture, time: number, progress: number): void {
  const at = trailPosition(space ? 'nebula' : 'classic', time, progress)
  const { left, right, rise, sway } = gait(g)
  const hip = -150 - 11 * rise - 6 * g.settle
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.scale(at.scale, at.scale)
  shade(ctx, 0, 0, 83, 16, .65 - .16 * rise)
  leg(ctx, art, space, left, hip, sway * 4)
  leg(ctx, art, space, right, hip, sway * 4)
  // Both fists pass ahead of the torso. Keep the pack in front of the
  // shoulders and let the head counter a little of their rotation.
  arm(ctx, art, space, left, hip, sway * 4, g)
  arm(ctx, art, space, right, hip, sway * 4, g)
  ctx.translate(sway * 4, hip)
  const twist = left.arm * .051
  ctx.rotate(twist)
  // Exclude the baked-in short sleeves. They would hang beside the chest
  // when the animated upper arms rise above the shoulders.
  ctx.save()
  const body = space
    ? 'M-33 -132H33V-102Q21 -80 31 -34L39 -28V16H-39V-28L-31 -34Q-21 -80 -33 -102Z'
    : 'M-39 -132H39V-104Q26 -81 29 -46L36 -42L46 -23V16H-46V-28L-36 -40L-34 -49Q-29 -80 -39 -104Z'
  ctx.clip(new Path2D(body))
  part(ctx, art, space ? 'eva' : 'pack', 0, 0, 108, .5, .9, 0, 144)
  ctx.restore()
  part(ctx, art, space ? 'helmet' : 'hair', 0, -117, 82, .5, .96,
    .035 * g.flutter - .72 * twist - .08 * g.stretch)
  ctx.restore()
}
