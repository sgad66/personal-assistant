import { tau } from '../mesh'
import type { StarType } from './atlas'
import { cloud, flare, glow, noise, randomStream, surface, type Brush } from './light'

type Vertex = [number, number]
function facet(c: Brush, fill: string, ...points: Vertex[]) {
  c.beginPath()
  points.forEach(([x, y]) => c.lineTo(x, y))
  c.closePath()
  c.fillStyle = fill
  c.fill()
  c.stroke()
}

function crystal(c: Brush) {
  const rand = randomStream(17)
  glow(c, 0, 0, 98, '#15e5eb51')
  const rim: Vertex[] = [[-69, -14], [-39, -45], [0, -60], [44, -42], [68, -14], [36, -6], [0, -3], [-42, -7]]
  const crown: Vertex = [-4, -33], tip: Vertex = [0, 68]
  c.lineWidth = .9
  c.strokeStyle = '#afffffab'
  const colors = ['#b7fbff', '#42b6c4', '#157995', '#31c6da', '#078695', '#a7ffff', '#38d6df', '#ebffff']
  for (let i = 0; i < 8; i++) {
    const a = rim[i], b = rim[(i + 1) % 8]
    facet(c, colors[i], a, b, crown)
    const edge: Vertex = [(a[0] + b[0]) * .48, (a[1] + b[1]) * .5]
    facet(c, i % 2 ? '#063f6c99' : '#ecffff66', edge, b, crown)
    if (i < 4) continue
    const base: Vertex = [edge[0] * .7, 27]
    facet(c, ['#0b5168', '#19809b', '#055770', '#2795a8'][i - 4], a, b, tip)
    facet(c, i % 2 ? '#083352' : '#08233e', a, b, base)
    facet(c, '#30dce693', a, base, tip)
    facet(c, '#8cfff53d', b, [edge[0], 6], tip)
  }
  c.lineWidth = .5
  for (let i = 0; i < 93; i++) {
    const a = rand() * tau, r = 40 + rand() * 39
    const x = r * Math.sin(a), y = r * Math.cos(a), size = rand() ** 3 * 4 + .4
    facet(c, '#73edf999', [x - size, y - size], [x + size, y], [x, y + size * 1.8])
  }
  c.globalCompositeOperation = 'lighter'
  flare(c, -42, -10, 24, '#bcffff')
  glow(c, 0, -12, 91, '#4ee7ffb5', .065)
  flare(c, 2, -14, 39, '#6bffff')
  flare(c, 9, 49, 15, '#84faff')
}

// Evaluate the cloud bands on a sphere once, including foreshortening, shadows and rim lighting.
const globes: HTMLCanvasElement[] = []
function globe(variant: number) {
  if (globes[variant]) return globes[variant]
  const r = 96, c = surface(r * 2)
  const image = c.createImageData(2 * r, 2 * r)
  for (let j = 0, k = 0; j < 2 * r; j++) {
    for (let i = 0; i < 2 * r; i++, k += 4) {
      const x = (i - r + .5) / r, y = (j - r + .5) / r
      const d = x * x + y * y
      if (d > 1) continue
      const z = Math.sqrt(1 - d)
      const u = Math.atan2(x, z) * 2 + 13 * variant
      const v = y * 6 + x * .9 - z * 1.2
      const eddy = cloud(u * 1.6, v * 2) + .2 * Math.sin(3 * u + 2 * v)
      const bands = cloud(u + eddy, 4 * v + eddy * 4)
      const curl = noise(u * 12, 19 * v + 8 * bands + eddy * 16)
      const detail = Math.pow(bands * .8 + curl * .45, 2)
      const sun = Math.max(0, .59 * x - .65 * y + .32 * z)
      const pink = Math.pow(sun, 3) * (.7 + detail)
      const rim = Math.pow(1 - z, 3)
      const light = (sun + .12) * detail
      const blue = (1 - x) * light
      image.data[k] = 5 + 58 * light + 220 * pink + 152 * rim
      image.data[k + 1] = 8 + 47 * light + 68 * blue + 65 * pink + 165 * rim
      image.data[k + 2] = 29 + 145 * light + 55 * blue + 104 * pink + 220 * rim
      image.data[k + 3] = 255
    }
  }
  c.putImageData(image, 0, 0)
  return globes[variant] = c.canvas
}

function planet(c: Brush, variant: number) {
  const rand = randomStream(542)
  glow(c, 0, 0, 99, '#8434ec97')
  glow(c, 18, -17, 65, '#ff71ff9e')
  c.rotate([-.17, .22, -.32][variant])
  function rings(front: boolean) {
    c.save()
    c.globalCompositeOperation = 'lighter'
    c.lineWidth = .55
    for (let i = 0; i < 38; i++) {
      const r = 52 + rand() * 29
      c.strokeStyle = i % 4 === 0 ? '#a987ffca' : ['#ec46c959', '#8773fc62', '#b050fb50'][variant]
      c.beginPath()
      c.ellipse(0, 0, r, r * .226, 0, front ? 0 : Math.PI, front ? Math.PI : tau)
      c.stroke()
    }
    for (let i = 0; i < 850; i++) {
      const a = rand() * Math.PI + (front ? 0 : Math.PI), r = 52 + 35 * rand()
      c.fillStyle = i % 5 ? ['#fc6bcc9b', '#9aceffa4', '#d397ff9b'][variant] : '#ffd3ff'
      c.fillRect(Math.cos(a) * r, Math.sin(a) * r * .226 + (rand() - .5) * 6, 1, .75)
    }
    c.restore()
  }
  rings(false)
  c.drawImage(globe(variant), -39, -39, 78, 78)
  c.lineWidth = .9
  c.strokeStyle = '#dbacff'
  c.beginPath()
  c.arc(0, 0, 39, 2.95, 6.7)
  c.stroke()
  rings(true)
  flare(c, -62, 8, 18, '#ff87fa')
  flare(c, 33, -22, 21, '#ffb5fe')
  c.lineWidth = .5
  c.strokeStyle = '#d472ff9e'
  c.setLineDash([1, 4])
  for (let r = 50; r <= 75; r += 6) {
    c.beginPath()
    c.arc(0, 0, r, 0, tau)
    c.stroke()
  }
}

function singularity(c: Brush) {
  const rand = randomStream(274)
  glow(c, 0, 0, 94, '#ff5c086e')
  glow(c, 0, 0, 100, '#ff5500d1', .125)
  glow(c, 0, 0, 98, '#ff8c238f', .036)
  c.save()
  c.scale(.035, 1)
  glow(c, 0, 0, 97, '#ff850acf')
  c.restore()
  // Lensed far side of the disk. The upper image is brighter and wider than its reflection.
  c.globalCompositeOperation = 'lighter'
  for (const side of [-1, 1]) {
    for (let i = 0; i < 114; i++) {
      const f = rand() ** 2
      const r = 29 + f * 18
      c.beginPath()
      for (let x = -99; x <= 99; x += 1) {
        const t = Math.abs(x) / r
        const bend = r * Math.exp(-.64 * t ** 2 - .24 * t ** 6)
        const y = bend + f * (1 - Math.abs(x) / 100) * (side < 0 ? 9 : 5)
        c.lineTo(x, y * side * (side < 0 ? 1 : .91))
      }
      c.lineWidth = .25 + rand() * .65
      c.globalAlpha = (.032 + .17 * (1 - f) ** 5) * (side < 0 ? 1 : .5)
      c.strokeStyle = i % 5 === 0 ? '#ffdb7d' : '#fa6014'
      c.stroke()
    }
  }
  c.globalAlpha = 1
  for (let i = 0; i < 1800; i++) {
    const a = tau * rand(), r = 30 + 65 * rand() ** 2
    c.fillStyle = i % 3 ? '#ff670947' : '#ffb65170'
    c.fillRect(r * Math.cos(a), (rand() - .5) * 19 * (1 - r / 100), .8, .4)
  }
  c.globalCompositeOperation = 'source-over'
  c.fillStyle = '#010106'
  c.strokeStyle = '#ffb039'
  c.lineWidth = 1.3
  c.beginPath()
  c.arc(0, 0, 27, 0, tau)
  c.fill()
  c.stroke()
  c.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 58; i++) {
    c.strokeStyle = i < 8 ? '#ffad55c2' : '#ff6d103b'
    c.lineWidth = .38
    c.beginPath()
    c.ellipse(0, 0, 52 + 36 * rand(), 3 + 4 * rand() ** 2, 0, 0, Math.PI)
    c.stroke()
  }
  glow(c, 0, 4, 96, '#ff7b12b5', .037)
  flare(c, -33, 3, 15, '#ffb250')
  flare(c, 14, -27, 9, '#ffc167')
}

function embryo(c: Brush, progress: number) {
  const rand = randomStream(728)
  glow(c, 0, 0, 92, '#2d98ff49')
  if (progress) {
    c.globalAlpha = .12 + progress * .82
    const r = 65 * Math.sqrt(progress)
    c.drawImage(globe(0), -r, -r, 2 * r, 2 * r)
    c.globalAlpha = 1
  }
  const grid: Vertex[][] = []
  const n = 16
  c.lineWidth = .75
  for (let j = 0; j <= 12; j++) {
    grid[j] = []
    for (let i = 0; i < n; i++) {
      const a = tau * (i + (j % 2) * .5 + .15 * rand()) / n, v = Math.PI * j / 12
      const x = 65 * Math.cos(a) * Math.sin(v), z = 65 * Math.sin(a) * Math.sin(v)
      const y = 65 * Math.cos(v) * .91 + .414 * z
      grid[j].push([x, y])
    }
    if (!j) continue
    for (let i = 0; i < n; i++) {
      const a = grid[j][i], b = grid[j][(i + 1) % n]
      const d = grid[j - 1][i], e = grid[j - 1][(i + 1) % n]
      c.strokeStyle = i < 8 ? '#74cbffa6' : '#509fe45e'
      facet(c, rand() > .84 ? '#5fcfff22' : '#1a87fb06', a, b, j % 2 ? e : d)
      c.fillStyle = '#cbf7ff'
      if (rand() > .63) c.fillRect(a[0] - 1, a[1] - 1, 2, 2)
      if (rand() < .1) facet(c, '#46d0ff0a', a, b, [a[0] * 1.35, a[1] * 1.3])
    }
  }
  flare(c, -33, -54, 12, '#88d5ff')
}

// A bounded atlas shared by the scene, legend, filters and record icons.
const cache = new Map<string, Brush>()
export function texture(type: StarType, variant = 0): Brush {
  const key = type + variant
  const previous = cache.get(key)
  if (previous) return previous
  const size = type === '微光' ? 112 : type === '奇点' ? 640 : 384
  const c = surface(size)
  c.translate(size / 2, size / 2)
  c.scale(size / 200, size / 200)
  if (type === '微光') flare(c, 0, 0, 97, '#63c6ff')
  if (type === '晶核') crystal(c)
  if (type === '星体') planet(c, variant)
  if (type === '奇点') singularity(c)
  if (type === '胚星') embryo(c, variant / 20)
  cache.set(key, c)
  return c
}
