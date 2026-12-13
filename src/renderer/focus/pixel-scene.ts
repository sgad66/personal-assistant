import { drawCompanion } from './companion'
import { trailPosition } from './runner'
import type { Gesture } from './gesture'
import type { FocusScene } from './scenes'

type Brush = CanvasRenderingContext2D

// Positions in the 418 x 235 plates, not viewport percentages. The tile's
// baseline runs through the feet of the desk and the bottom of the shoes.
const floor = {
  library: [74, 218], code: [76, 218], study: [68, 209],
  trail: [300, 211], cafe: [83, 219], studio: [71, 214]
}

function atmosphere(ctx: Brush, scene: FocusScene, t: number, progress: number): void {
  const rain = scene === 'code' || scene === 'cafe'
  const bloom = scene === 'trail' ? [54, 91] : scene === 'library' ? [66, 107] : [81, 115]
  const light = ctx.createRadialGradient(bloom[0], bloom[1], 0, bloom[0], bloom[1], 92 + 77 * progress)
  light.addColorStop(0, rain ? '#3486e3' : '#ff9a34')
  light.addColorStop(1, 'transparent')
  ctx.globalAlpha = .1 + .22 * progress
  ctx.fillStyle = light
  ctx.fillRect(0, 0, 270, 225)
  for (let i = 0; i < (rain ? 64 : 29); i++) {
    const phase = (i * .764 + t * (rain ? .23 + (i % 8) * .028 : .019 + i % 4 * .006)) % 1
    const x = i * 53 % 91 + 34 + Math.round(Math.sin(i + 6 * phase) * (rain ? 2 : 11))
    const y = 27 + Math.floor(phase * (rain ? 120 : 161))
    ctx.globalAlpha = (.18 + .14 * (i % 4)) * Math.sin(Math.PI * phase)
    ctx.fillStyle = rain ? '#cae2fb' : scene === 'study' ? '#ffb0c4' : '#ffdd81'
    ctx.fillRect(x, y, scene === 'study' ? 2 : 1, rain ? 2 + i % 4 : 1)
  }
  ctx.globalAlpha = 1
}

export function drawPixelScene(ctx: Brush, image: HTMLImageElement, scene: FocusScene, activity: FocusScene,
  time: number, progress: number, pose?: Gesture): void {
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, 0, 0)
  atmosphere(ctx, scene, time, progress)
  if (!pose) return
  const run = activity === 'trail'
  const path = run && scene === 'trail' ? trailPosition('pixel16', time, progress) : null
  const [x, y] = floor[scene]
  ctx.save()
  ctx.translate(Math.round(path?.x ?? x), Math.round(path?.y ?? y))
  const scale = path?.scale ?? 1
  ctx.scale(scale, scale)
  for (let i = 0; i < 5; i++) {
    const w = Math.round((run ? 19 : 49) * Math.sqrt(1 - ((i - 2) / 3) ** 2))
    ctx.fillStyle = '#200f29aa'
    ctx.fillRect(-w, i - 3, w * 2, 1)
  }
  drawCompanion(ctx, activity, time, progress, pose, scene)
  ctx.restore()
}
