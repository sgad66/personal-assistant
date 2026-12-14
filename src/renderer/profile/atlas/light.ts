import { tau } from '../mesh'

export type Brush = CanvasRenderingContext2D

export function surface(w: number, h = w) {
  const image = document.createElement('canvas')
  image.width = w
  image.height = h
  return image.getContext('2d')!
}

export function randomStream(start: number) {
  let state = start
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

const random = randomStream(7123)
const values = Float32Array.from({ length: 65536 }, random)
const smooth = (t: number) => t * t * (3 - t * 2)
export function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), k = i + j * 256
  const u = smooth(x - i), v = smooth(y - j)
  return (values[k & 65535] * (1 - u) + values[(k + 1) & 65535] * u) * (1 - v)
    + (values[(k + 256) & 65535] * (1 - u) + values[(k + 257) & 65535] * u) * v
}

export function cloud(x: number, y: number) {
  return .51 * noise(x, y) + .26 * noise(x * 2.07, y * 2.07)
    + .14 * noise(x * 4.2, y * 4.2) + .09 * noise(x * 9, y * 9)
}

export function glow(c: Brush, x: number, y: number, r: number, color: string, stretch = 1) {
  c.save()
  c.translate(x, y)
  c.scale(1, stretch)
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r)
  g.addColorStop(0, color)
  g.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = g
  c.fillRect(-r, -r, 2 * r, 2 * r)
  c.restore()
}

export function flare(c: Brush, x: number, y: number, r: number, color: string) {
  glow(c, x, y, r * .5, color + '96')
  c.save()
  c.translate(x, y)
  c.fillStyle = color
  for (let i = 0; i < 4; i++) {
    glow(c, 0, 0, r, color + '9c', .045)
    c.beginPath()
    c.moveTo(0, -.035 * r)
    c.lineTo(r, 0)
    c.lineTo(0, .035 * r)
    c.fill()
    c.rotate(tau / 4)
  }
  glow(c, 0, 0, r * .18, '#ffffff')
  c.beginPath()
  c.arc(0, 0, r * .045, 0, tau)
  c.fillStyle = '#ffffff'
  c.fill()
  c.restore()
}

// A single low-frequency cloud layer, stretched across the viewport. Only the points
// and orbital particles on top need redrawing at the display cadence.
let sky: HTMLCanvasElement | undefined
export function deepSky() {
  if (sky) return sky
  const w = 528, h = 330
  const c = surface(w, h)
  const layer = c.createImageData(w, h)
  const rand = randomStream(1816)
  for (let j = 0, p = 0; j < h; j++) {
    for (let i = 0; i < w; i++, p += 4) {
      const x = i / w - .5, y = j / h - .5
      const wisp = cloud(x * 6 + 13, y * 6 + 31)
      const ridge = y + .55 * x + .34 * (wisp - .5) + .052 * Math.sin(12 * x)
      const gas = cloud(x * 11 + wisp * 2, ridge * 13 + 28)
      const dust = cloud(x * 41 + 14 * gas, y * 50 + wisp * 6)
      const density = Math.pow(Math.max(0, gas + .35 * dust - .24), 2.6)
      const band = Math.exp(-ridge * ridge * 16)
      const light = (18 + 230 * density) * band * Math.max(0, 1 - 2.8 * (x * x + y * y))
      const purple = smooth(Math.max(0, Math.min(1, .26 + 1.5 * x + wisp - .38)))
      const grain = rand() * 3
      layer.data[p] = 3 + grain + light * (.13 + .44 * purple)
      layer.data[p + 1] = 6 + grain + light * (.54 - .25 * purple)
      layer.data[p + 2] = 16 + grain + 6 * band + light
      layer.data[p + 3] = 255
    }
  }
  c.putImageData(layer, 0, 0)
  sky = c.canvas
  return sky
}
