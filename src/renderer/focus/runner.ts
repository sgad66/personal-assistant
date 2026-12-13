import type { UiStyle } from '../stores/preferences-store'
import { part, shade, sleevesAt, type Art, type Brush } from './companion-art'
import { mix, type Gesture } from './gesture'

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

export function drawRunner(ctx: Brush, art: Art, space: boolean, g: Gesture, time: number, progress: number): void {
  const at = trailPosition(space ? 'nebula' : 'classic', time, progress)
  const run = 1 - g.settle
  const swing = Math.sin(g.stride) * run
  const bounce = 9 * Math.abs(swing)
  const hip = -153 - bounce
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.scale(at.scale, at.scale)
  shade(ctx, 0, -1, 83, 16, .75)
  for (const side of [-1, 1]) {
    const phase = side * swing
    const kick = Math.max(0, Math.cos(g.stride) * side) * run
    const foot = -10 - kick * 55 - Math.abs(phase) * 8
    const ankle = side * (18 + 8 * kick) + swing * 6
    const knee = hip + 73 - 18 * Math.max(0, phase)
    const kneeX = side * (18 + 6 * phase)
    // A bent, recovering knee and a planted supporting leg alternate.
    part(ctx, art, space ? 'thighSuit' : 'thigh', side * 19 + swing * 3, hip - 21,
      53, .5, 0, (19 * side - kneeX) / 81, knee - hip + 37)
    part(ctx, art, space ? 'calfSuit' : 'calf', kneeX, knee - 9,
      35, .5, 0, (kneeX - ankle) / 59, foot - knee + 9)
    part(ctx, art, 'shoe', ankle, foot, 35, .5, .7, -.16 * side, 34 + kick * 9)
    const shoulder = { x: 38 * side, y: hip - 94 }
    const elbow = { x: side * (58 - phase * 7 + g.stretch * 11), y: hip - 47 - 20 * phase - g.stretch * 83 }
    const wrist = { x: side * (52 - 9 * phase), y: hip - 70 - 24 * phase - 11 * kick - g.stretch * 125 }
    part(ctx, art, g.stretch > .3 ? 'open' : 'hold', wrist.x, wrist.y, 28, 0, .6, -1.55)
    sleevesAt(ctx, art, space, shoulder, elbow, wrist, .41)
  }
  ctx.translate(swing * 4, hip)
  ctx.rotate(swing * .044)
  part(ctx, art, space ? 'eva' : 'pack', 0, 0, 108, .5, .9, 0, 144)
  part(ctx, art, space ? 'helmet' : 'hair', 0, -117, 82, .5, .96, .05 * g.flutter - .14 * g.stretch)
  ctx.restore()
}
