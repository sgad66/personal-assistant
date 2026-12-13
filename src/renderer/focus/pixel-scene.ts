import { drawCompanion } from './companion'
import { restAfter, type Gesture } from './gesture'
import type { FocusScene } from './scenes'

type Brush = CanvasRenderingContext2D

// Positions in the 418 x 235 plates, not viewport percentages. The tile's
// baseline runs through the feet of the desk or the roots of the sunlit pine.
const floor = {
  library: [74, 218], code: [76, 218], study: [68, 209],
  trail: [368, 157], cafe: [83, 219], studio: [71, 214]
}

function windowLight(ctx: Brush, scene: FocusScene, progress: number): void {
  const rain = scene === 'code' || scene === 'cafe'
  const bloom = scene === 'trail' ? [54, 91] : scene === 'library' ? [66, 107] : [81, 115]
  const light = ctx.createRadialGradient(bloom[0], bloom[1], 0, bloom[0], bloom[1], 92 + 77 * progress)
  light.addColorStop(0, rain ? '#3486e3' : '#ff9a34')
  light.addColorStop(1, 'transparent')
  ctx.globalAlpha = .1 + .22 * progress
  ctx.fillStyle = light
  ctx.fillRect(0, 0, 418, 235)
  ctx.globalAlpha = 1
}

function particles(ctx: Brush, scene: FocusScene, t: number): void {
  const rain = scene === 'code' || scene === 'cafe'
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

// The rail, rug, lantern and chair share the same floor. Cast the shadow
// away from the window, with short dark contact patches under the legs.
function ground(ctx: Brush, outdoors: boolean): void {
  for (let i = -4; i <= 4; i++) {
    const w = Math.round((outdoors ? 24 : 47) * Math.sqrt(1 - (i / 5) ** 2))
    ctx.fillStyle = Math.abs(i) < 3 ? '#210f2685' : '#34153143'
    ctx.fillRect(2 * i - w, outdoors ? i - 2 : i, w * 2, 1)
  }
  if (outdoors) return
  for (const x of [-33, -14, 7, 35]) {
    ctx.fillStyle = '#1e1126bb'
    ctx.fillRect(x - 5, -1, 11, 2)
    ctx.fillStyle = '#2f132544'
    for (let row = 0; row < 6; row++) ctx.fillRect(x - 3 + row, row + 1, 5, 1)
  }
}

function lantern(ctx: Brush, time: number): void {
  ctx.fillStyle = '#2d1526'
  ctx.fillRect(6, 221, 29, 2)
  ctx.fillRect(12, 203, 14, 18)
  ctx.fillRect(14, 201, 10, 2)
  ctx.fillRect(17, 198, 4, 3)
  ctx.fillStyle = '#b35629'
  ctx.fillRect(13, 205, 12, 1)
  ctx.fillRect(13, 219, 12, 1)
  for (const x of [14, 20]) {
    ctx.fillStyle = '#ff9e31'
    ctx.fillRect(x, 207, 4, 11)
    ctx.fillStyle = '#fff4a9'
    ctx.fillRect(x, 209, 3, 8)
  }
  const fire = ctx.createRadialGradient(19, 213, 1, 19, 213, 46 + 3 * Math.sin(time * 2))
  fire.addColorStop(0, '#ffb81c80')
  fire.addColorStop(1, '#ff661000')
  ctx.fillStyle = fire
  ctx.fillRect(0, 160, 69, 75)
}

export function drawPixelScene(ctx: Brush, image: HTMLImageElement, scene: FocusScene, activity: FocusScene,
  time: number, progress: number, pose?: Gesture, actor?: HTMLVideoElement | null, stretch?: HTMLVideoElement | null): void {
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, 0, 0)
  particles(ctx, scene, time)
  if (pose) {
    const [x, y] = floor[scene]
    ctx.save()
    ctx.translate(x, y)
    ground(ctx, scene === 'trail')
    // The bell can ring midway through any action. Set the prop down
    // from that exact pose before cutting to the shared stretch take.
    const finishing = pose.elapsed >= 1.41 && pose.elapsed < restAfter && stretch
      && Math.abs(stretch.currentTime - pose.elapsed) < .2
    const clip = pose.elapsed === 0 ? actor : finishing ? stretch : null
    if (clip && !clip.error && clip.readyState >= 2) {
      ctx.drawImage(clip, -44, -64, 88, 64)
    } else {
      drawCompanion(ctx, activity, actor && actor.readyState >= 2 ? actor.currentTime : time, progress, pose, activity)
    }
    ctx.restore()
  }
  if (scene === 'library') lantern(ctx, time)
  windowLight(ctx, scene, progress)
}
