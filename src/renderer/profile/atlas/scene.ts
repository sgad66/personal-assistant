import { tau } from '../mesh'
import { guide, visibleAt, type Star } from './atlas'
import { texture } from './bodies'
import { deepSky, flare, glow, randomStream, surface, type Brush } from './light'

export interface Camera { zoom: number; x: number; y: number }
export interface Animation {
  time: number
  count: number
  focus?: string
  camera: Camera
  births: Map<string, number>
}

interface Point { x: number; y: number; size: number; star: Star }

function skyLayer(width: number, height: number, dpr: number) {
  const c = surface(Math.round(width * dpr), Math.round(height * dpr))
  const rand = randomStream(1947)
  c.scale(dpr, dpr)
  c.drawImage(deepSky(), 0, 0, width, height)
  for (let i = 0; i < Math.min(10000, width * height / 117); i++) {
    const x = rand(), t = rand()
    const y = i % 2 ? rand() : .5 - .56 * (x - .5) + (rand() + rand() + rand() - 1.5) * .27
    c.globalAlpha = (rand() * .72 + .1) * (1 - .77 * (x - .5) ** 2)
    c.fillStyle = ['#85adf8', '#eafaff', '#bfa8ec', '#fee2bd'][i % 4]
    const r = .45 + 1.13 * t ** 5
    c.fillRect(x * width, y * height, r, r)
    if (i % 143 === 0) glow(c, x * width, y * height, 5, '#98b9ffb0')
    if (i % 603 === 0) flare(c, x * width, y * height, 6, '#9fcaff')
  }
  return c.canvas
}

function orbit(c: Brush, radius: number, a: number, b: number, x: number, y: number, color: string) {
  c.beginPath()
  c.ellipse(x, y, a * radius, b * radius, 0, 0, tau)
  c.strokeStyle = color
  c.stroke()
}

function ripple(c: Brush, size: number, age: number) {
  const t = Math.min(1, age / 1.6)
  // Bend the light of the actual sky and orbits just outside the photon ring.
  // Three nested samples from the current frame avoid a GPU-to-CPU pixel read.
  const m = c.getTransform()
  const side = size * .93
  for (let i = 0; i < 3; i++) {
    const r = side * (1 - .26 * i), src = r * m.a * (.94 - i * .07)
    if (r < 3) continue
    c.save()
    c.globalAlpha *= .19 + .15 * i
    c.beginPath()
    c.arc(0, 0, r, 0, tau)
    c.clip()
    c.drawImage(c.canvas, m.e - src, m.f - src, src * 2, src * 2, -r, -r, 2 * r, 2 * r)
    c.restore()
  }
  if (t >= 1) return
  c.save()
  c.globalAlpha *= 1 - t
  glow(c, 0, 0, size * 1.45, '#ff7c2d90')
  for (let n = 0; n < 3; n++) {
    const f = Math.max(0, t - n * .13)
    c.lineWidth = 1.7 - f
    orbit(c, .16 + Math.sqrt(f) * 1.68, size, size * .64, 0, 0, '#ffbf7cb0')
  }
  c.restore()
}

function drawBody(c: Brush, point: Point, time: number, age: number, active: boolean) {
  const { star: s, size, x, y } = point
  const start = Math.min(1, age / (s.type === '奇点' ? .98 : .55))
  const f = 1 - (1 - start) ** 3
  const breath = Math.sin(s.phase + time * 1.6)
  const r = size * (.23 + .77 * f) * (s.type === '晶核' ? 1 + breath * .052 : 1)
  const tint = guide[s.type][2]
  if (size < 4 && !active) {
    c.fillStyle = tint
    c.fillRect(x - 1, y - 1, 2, 2)
    return
  }
  c.save()
  c.translate(x, y)
  if (active) {
    const d = Math.max(14, r * (s.type === '奇点' ? .62 : .95))
    c.strokeStyle = tint
    c.lineWidth = 1.25
    for (let i = 0; i < 4; i++) {
      const a = tau * (i + .5) / 4
      c.beginPath()
      c.arc(0, 0, d, a - .19, a + .19)
      c.stroke()
    }
  }
  if (s.type === '微光') {
    c.globalAlpha = .85 + breath * .15
    if (r > 8) glow(c, 0, 0, r * 1.48, '#2693ff49')
    c.drawImage(texture(s.type).canvas, -r, -r, 2 * r, 2 * r)
  } else {
    if (s.type === '晶核') {
      glow(c, 0, 0, size * 1.32, '#04dffc48')
      c.rotate(Math.sin(s.phase) * .17 + breath * .035)
    }
    const variant = s.type === '星体' ? Math.floor(3 * s.phase / tau)
      : s.type === '胚星' ? Math.round(s.progress / 5) : 0
    if (start < 1 && s.id.startsWith('goal:') && s.index !== null) {
      c.globalAlpha = 1 - start
      c.drawImage(texture('胚星', 18).canvas, -size * .55, -size * .55, size * 1.1, size * 1.1)
    }
    c.globalAlpha = f
    c.drawImage(texture(s.type, variant).canvas, -r, -r, 2 * r, 2 * r)
    if (s.type === '星体' && r > 16) {
      c.rotate([-.17, .22, -.32][variant])
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4 + time * (.48 + .04 * (i % 4)) + s.phase
        const u = .78 * Math.cos(a), v = .18 * Math.sin(a)
        if (v < 0 && Math.abs(u) < .39) continue
        if (i % 5 === 0) flare(c, r * u, r * v, r * .09, '#ffbbfc')
        else { c.fillStyle = '#fff2fe'; c.fillRect(u * r, v * r, 1.1, 1.1) }
      }
    } else if (s.type === '奇点' && r > 15) {
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4 + time * (1.1 + .09 * (i % 6))
        c.fillStyle = '#ffe1a9'
        c.fillRect(Math.cos(a) * r * (.51 + .026 * (i % 8)), Math.abs(Math.sin(a)) * r * .053, 1.55, .8)
      }
    }
  }
  if (start < 1) {
    c.globalAlpha = Math.sin(start * Math.PI)
    if (s.type === '奇点') c.scale(1.18, .44)
    flare(c, 0, 0, size * (s.type === '奇点' ? 1.5 : .84), tint)
  }
  c.restore()
}

export function createScene(canvas: HTMLCanvasElement, field: HTMLElement) {
  const c = canvas.getContext('2d', { alpha: false })!
  let w = 0, h = 0, cx = 0, cy = 0, rx = 0, ry = 0
  let sky: HTMLCanvasElement
  let points: Point[] = []
  function resize() {
    w = canvas.clientWidth
    h = canvas.clientHeight
    if (w <= 0 || h <= 0) return
    const dpr = Math.min(1.75, Math.max(1, devicePixelRatio))
    sky = skyLayer(w, h, dpr)
    canvas.width = sky.width
    canvas.height = sky.height
    c.scale(dpr, dpr)
    cx = field.offsetLeft + field.clientWidth * .5
    cy = field.offsetTop + field.clientHeight * .5
    rx = field.clientWidth * .473
    ry = field.clientHeight * .445
  }
  function draw(stars: Star[], frame: Animation) {
    if (!w || !h || !sky) return
    const { time, count, camera, births, focus } = frame
    const zoom = camera.zoom
    const a = rx * zoom, b = ry * zoom
    const mx = cx + camera.x, my = cy + camera.y
    const scale = Math.min(rx * 1.34, ry * 2.2) * zoom
    const large = stars.reduce((n, s) => n + Number(s.type !== '微光'), 0)
    const density = Math.min(1, Math.sqrt(22 / Math.max(1, large)))
    const lightScale = Math.min(1, Math.sqrt(64 / Math.max(1, stars.length)))
    c.drawImage(sky, 0, 0, w, h)
    points = []
    c.save()
    c.translate(mx, my)
    c.transform(1, -.24 * b / Math.max(a, 1), 0, 1, 0, 0)
    c.lineWidth = .8
    if (stars.length) {
      c.setLineDash([2, 6])
      for (const r of [.41, .74, 1.09]) orbit(c, r, a, b, 0, 0, '#a4ccff4d')
      c.setLineDash([])
      orbit(c, 1.102, a, b, 0, 0, '#b0d4ff29')
      c.beginPath()
      for (let i = 0; i < 120; i++) {
        const angle = i * tau / 120, u = Math.cos(angle) * a, v = Math.sin(angle) * b
        const long = i % 10 === 0
        c.moveTo(1.1 * u, 1.1 * v)
        c.lineTo((long ? 1.14 : 1.112) * u, (long ? 1.14 : 1.112) * v)
      }
      c.strokeStyle = '#b2dfff55'
      c.stroke()
    }
    let lights = 0
    for (const s of stars) {
      if (!visibleAt(s, count)) continue
      const hero = s.orbit === 0
      const planet = s.type === '星体'
      const small = s.type === '微光'
      if (small) lights++
      const drift = planet && !hero ? .055 * Math.sin(time * .18 + s.phase) : 0
      const u = s.x * Math.cos(drift) - s.y * Math.sin(drift)
      const v = s.y * Math.cos(drift) + s.x * Math.sin(drift)
      const x = mx + a * u, y = my + b * (v - .24 * u)
      const unit = s.type === '奇点' ? (hero ? .339 : .144)
        : planet ? (hero ? .297 : .117) : s.type === '胚星' ? (hero ? .207 : .083)
        : s.type === '晶核' ? (hero ? .154 : .065) : (hero ? .104 : .046)
      const variation = hero ? 1 : .9 + .13 * Math.sin(s.phase)
      const size = Math.max(small ? 1.8 : 3, unit * scale * variation * (hero ? 1 : small ? lightScale : density))
      if (planet && (!hero || large === 1) && (large < 40 || focus === s.id)) {
        orbit(c, s.orbit || .7, a, b, 0, 0, focus === s.id ? '#e8baff80' : '#c6bbff38')
      }
      if (x + size < 0 || y + size < 0 || x - size > w || y - size > h) continue
      points.push({ x, y, size, star: s })
    }
    // The dust lane grows with the actual number of everyday accomplishments in view.
    if (lights >= 4) {
      const rand = randomStream(23)
      c.fillStyle = '#8ad4ff'
      for (let i = 0; i < Math.min(2400, lights * 32); i++) {
        const f = rand(), angle = f * 5.2 + (i % 2) * Math.PI + .24 * rand() + time * .009
        const r = .15 + .78 * f + .14 * (rand() + rand() - 1)
        c.globalAlpha = rand() * .8
        c.fillRect(Math.cos(angle) * a * r, Math.sin(angle) * b * r, .95 * zoom, .95 * zoom)
      }
    }
    c.restore()
    // Bend the background before the bodies, so the lens cannot cover nearby records.
    for (const p of points) {
      if (p.star.type !== '奇点' || (p.size <= 36 && p.star.id !== focus)) continue
      c.save()
      c.translate(p.x, p.y)
      ripple(c, p.size, time - (births.get(p.star.id) ?? -5))
      c.restore()
    }
    // Small points first, then the larger foreground bodies.
    for (const p of points) {
      if (p.star.type === '微光' && p.star.id !== focus) drawBody(c, p, time, time - (births.get(p.star.id) ?? -5), false)
    }
    for (const p of points) {
      if (p.star.type !== '微光' && p.star.id !== focus) drawBody(c, p, time, time - (births.get(p.star.id) ?? -5), false)
    }
    const current = points.find(p => p.star.id === focus)
    if (current) drawBody(c, current, time, time - (births.get(current.star.id) ?? -5), true)
  }
  function pick(x: number, y: number) {
    let best: Star | undefined, distance = Infinity
    for (const p of points) {
      const d = Math.hypot(x - p.x, y - p.y)
      if (d < distance && d <= Math.max(13, p.size * .74)) {
        best = p.star
        distance = d
      }
    }
    return best
  }
  return { resize, draw, pick }
}
