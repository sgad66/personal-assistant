import { part, shade, type Art, type Brush } from './companion-art'
import type { Gesture } from './gesture'

// Place each seated silhouette on the shelf just in front of the roots.
// The snow reflects the aurora, the hillside catches light through the pine.
export function drawRest(ctx: Brush, art: Art, space: boolean, g: Gesture): void {
  const x = space ? 1396 : 1540
  const y = space ? 831 : 623
  const width = space ? 296 : 215
  shade(ctx, x + 20, y - 6, width * .79, 29, .69)
  shade(ctx, x + 48, y - 7, width * .44, 13, .92)
  shade(ctx, x - width * .34, y - 4, width * .19, 7, .85)
  part(ctx, art, space ? 'astronaut' : 'hiker', x, y, width, .5, .99)

  ctx.save()
  ctx.globalCompositeOperation = 'source-atop'
  const light = ctx.createRadialGradient(x - 66 + 16 * g.flutter, y - 214, 0, x, y - 200, width * .79)
  light.addColorStop(0, space ? '#63dfff3b' : '#ffc05419')
  light.addColorStop(.48, space ? '#2944ab42' : '#062d423c')
  light.addColorStop(1, 'transparent')
  ctx.fillStyle = light
  ctx.fillRect(x - width, y - width * 1.7, width * 2, width * 2)
  ctx.restore()
}
