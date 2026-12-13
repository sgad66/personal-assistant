import type { FocusScene } from './scenes'

// The same spectrum colours the gas, sunlit cloud tops and outer atmosphere.
const spectra: Record<FocusScene, readonly [string, string]> = {
  library: ['#ca6597', '#fff3b6'],
  code: ['#3851c8', '#7bf9ff'],
  study: ['#6547c9', '#c7e5ff'],
  trail: ['#177290', '#a8ffdb'],
  cafe: ['#9b3d80', '#ffb080'],
  studio: ['#7737b8', '#ffbfe5']
}
const size = 208
const width = 256
const height = 160
const tilt = .255 // projected ring minor/major radius
const tau = 2 * Math.PI

// Periodic turbulence distorts the latitudes. All longitude frequencies are
// integers so the cloud map wraps seamlessly after one rotation.
function cloudMap(): Float32Array {
  const texture = new Float32Array(width * height)
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const u = col * tau / width
      const v = row * Math.PI / height
      const eddy = Math.sin(5 * u + 20 * v) + .5 * Math.cos(9 * u - 28 * v)
      const curl = Math.sin(17 * u + v * 37 + eddy * 2) + Math.cos(41 * u - 113 * v + eddy * 4)
      const latitude = v + .019 * eddy + .006 * curl
      texture[row * width + col] = .55 + .23 * Math.sin(22 * latitude) + .14 * Math.cos(51 * latitude)
        + .08 * Math.sin(123 * latitude + curl) + .05 * Math.cos(97 * latitude + eddy) + .05 * curl
    }
  }
  return texture
}

function createSphere() {
  const canvas = new OffscreenCanvas(size, size)
  const surface = canvas.getContext('2d')!
  const image = surface.createImageData(size, size)
  const texture = cloudMap()
  const cos = Math.sqrt(1 - tilt * tilt)
  // Cache the sphere projection, normal and limb scattering once. Animating
  // only shifts the texture coordinates and moves the light direction.
  const normals = new Float32Array(size * size * 5)
  for (let i = 0; i < size * size; i++) {
    const x = (i % size + .5) * 2 / size - 1
    const y = (Math.floor(i / size) + .5) * 2 / size - 1
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    if (!z) continue
    normals[i * 5] = Math.atan2(x, z * cos + y * tilt) * width / tau + width / 2
    normals[i * 5 + 1] = Math.floor(height / 2 + Math.asin(y * cos - z * tilt) * height / Math.PI) * width
    normals[i * 5 + 2] = -.54 * x - .84 * y
    normals[i * 5 + 3] = z
    normals[i * 5 + 4] = (1 - z) ** 3
    image.data[i * 4 + 3] = Math.min(255, z * z * size * 100)
  }

  let lastFrame = ''
  return (low: string, high: string, time: number, progress: number): OffscreenCanvas => {
    // The equator advances less than two logical pixels per second.
    const tick = Math.floor(time * 8)
    const phase = Math.round(progress * 1000)
    const frame = low + tick + '/' + phase
    if (frame === lastFrame) return canvas
    lastFrame = frame
    const base = [1, 3, 5].map(i => parseInt(low.slice(i, i + 2), 16))
    const top = [1, 3, 5].map(i => parseInt(high.slice(i, i + 2), 16))
    const sun = .13 + phase / 1000 * .78
    const shift = (tick / 8 * .9) % width
    const horizontal = Math.cos(sun)
    const depth = Math.sin(sun)
    for (let i = 0; i < size * size; i++) {
      const z = normals[i * 5 + 3]
      if (!z) continue
      const u = normals[i * 5] + width - shift
      const v = normals[i * 5 + 1]
      const left = Math.floor(u)
      const fraction = u - left
      const cloud = texture[v + left % width] * (1 - fraction) + texture[v + (left + 1) % width] * fraction
      const incidence = normals[i * 5 + 2] * horizontal + z * depth
      const light = (incidence + Math.sqrt(incidence * incidence + .032)) * .5
      const brightness = .015 + Math.sqrt(light)
      const rim = normals[i * 5 + 4] * (.46 + light * .65)
      for (let c = 0; c < 3; c++) {
        const gas = base[c] + (top[c] - base[c]) * cloud
        image.data[i * 4 + c] = gas * brightness + top[c] * rim + (1 - light) * (c === 2 ? 35 : 8)
      }
    }
    surface.putImageData(image, 0, 0)
    return canvas
  }
}

let sphere: ReturnType<typeof createSphere> | undefined

/** Draw on a transparent layer at the current origin, with time in seconds. */
export function drawPlanet(ctx: CanvasRenderingContext2D, scene: FocusScene, time: number, progress: number): void {
  const [low, high] = spectra[scene]
  sphere ??= createSphere()
  ctx.save()
  ctx.rotate(-.32)
  const halo = ctx.createRadialGradient(0, 0, 79, 0, 0, 114)
  halo.addColorStop(0, high + '91')
  halo.addColorStop(.12, high + '48')
  halo.addColorStop(.5, low + '28')
  halo.addColorStop(1, low + '00')
  ctx.fillStyle = halo
  ctx.fillRect(-114, -114, 228, 228)

  const alpha = ctx.globalAlpha
  const rings = ctx.createLinearGradient(-146, 0, 146, 0)
  rings.addColorStop(0, high + 'aa')
  rings.addColorStop(.16, '#fff3e4')
  rings.addColorStop(.57, high + 'a2')
  rings.addColorStop(.83, low + '9d')
  rings.addColorStop(1, high + 'db')
  // Back half first. Scaling circular strokes makes ring widths foreshorten
  // in the same plane as the planet's equator.
  for (const back of [true, false]) {
    ctx.save()
    ctx.scale(1, tilt)
    ctx.strokeStyle = rings
    const ring = (radius: number, width: number, opacity: number): void => {
      ctx.globalAlpha = alpha * opacity
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.arc(0, 0, radius, back ? Math.PI : 0, back ? tau : Math.PI)
      ctx.stroke()
    }
    ring(108, 13, .18)
    ring(114, 2, .82)
    ring(119, 6, .34)
    ring(124, 2.5, .94)
    ring(131, 4, .42)
    ring(137, 1.8, .69)
    ring(146, 1.5, .38)
    ctx.restore()
    if (back) ctx.drawImage(sphere(low, high, time, progress), -80, -80, 160, 160)
  }
  ctx.restore()
}
