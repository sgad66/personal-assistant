import { completionDate, levels, type Achievement } from './achievements'
import { Mesh, seed, type Point } from './mesh'

export function layersOf(rows: readonly Achievement[]) {
  const layers: { date: string; start: number; end: number }[] = []
  rows.forEach((row, i) => {
    const date = completionDate(row)
    if (layers.at(-1)?.date !== date) layers.push({ date, start: i, end: i + 1 })
    else layers[layers.length - 1].end++
  })
  return layers
}

function mix(x: number, y: number, k: number) { return x + (y - x) * k }
function fade(t: number) { return t * t * (3 - 2 * t) }
function hash(x: number, y: number) {
  const h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263)
  return (Math.imul(h ^ h >>> 13, 1274126177) >>> 0) / 4294967296
}
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y)
  const t = fade(x - i)
  return mix(mix(hash(i, j), hash(i + 1, j), t), mix(hash(i, j + 1), hash(i + 1, j + 1), t), fade(y - j))
}

// Sum local deposits. Store the dominant record separately so a peak can be picked.
export function strataMesh(rows: readonly Achievement[], cut: boolean) {
  const mesh = new Mesh(rows)
  const n = 192, width = n + 1, total = width * width
  const heights = new Float32Array(total)
  const owners = new Int32Array(total).fill(-1)
  const weights = new Float32Array(total)
  const layers = layersOf(rows)
  const peaks: number[] = []
  const count = rows.length
  const center = rows.reduce((last, row, i) => row.kind === '目标' || row.category === '突破' ? i : last, -1)
  const shift = rows.length ? seed(rows[0].id) * 69 : 0
  const point = (x: number, z: number): Point => [
    (x / n - .5) * 1.62, heights[z * width + x], (z / n - .5) * 1.62
  ]
  rows.forEach((row, i) => {
    const level = levels.indexOf(row.level)
    const major = row.kind === '目标' || row.category === '突破'
    const elevation = (major ? i === center ? .46 : .21 : row.kind === '大事' ? .105 : .038) + level * .054
    const radius = Math.max(2, Math.round(n * (.087 + elevation * .49) / Math.max(1, Math.sqrt(count / 84))))
    const span = i === center ? .055 : .82
    const x = Math.round(n * (.5 + span * (seed(row.id + 'x') - .5)))
    const z = Math.round(n * (.5 + span * (seed(row.id + 'z') - .5)))
    peaks.push(z * width + x)
    for (let j = Math.max(0, z - radius); j <= Math.min(z + radius, n); j++) {
      for (let k = Math.max(0, x - radius); k <= Math.min(x + radius, n); k++) {
        const d = Math.sqrt((j - z) ** 2 + (k - x) ** 2) / radius
        if (d >= 1) continue
        const index = j * width + k
        const h = elevation * (1 - d) ** 1.45
        if (h > weights[index]) { weights[index] = h; owners[index] = i }
        heights[index] += h
      }
    }
  })
  for (let index = 0; index < total; index++) {
    const u = (index % width) / n, v = Math.floor(index / width) / n
    let x = u * 5 + shift, y = v * 5
    const warp = noise(x * 1.9, y * 1.9)
    x += warp * .55
    y += warp * .26
    let ridge = 0, a = .54
    for (let octave = 0; octave < 6; octave++) {
      ridge += a * (1 - Math.abs(2 * noise(x, y) - 1)) ** 3
      const oldX = x
      x = x * 1.67 + y * 1.21
      y = y * 1.67 - oldX * 1.21
      a *= .55
    }
    const taper = Math.min(1, 6 * Math.min(u, v, 1 - u, 1 - v))
    const base = count ? (ridge - .2) * (.075 + .13 * taper) : 0
    const deposit = .66 * Math.tanh((.46 * heights[index] + .73 * weights[index]) * (1.03 + ridge * 1.32))
    heights[index] = base + taper * deposit
  }
  mesh.anchors = peaks.map(k => point(k % width, Math.floor(k / width)))
  const length = cut ? Math.round(n * .61) : n
  mesh.grid(n, length, 'rock', (u, v) => owners[Math.round(v * length) * width + Math.round(u * n)],
    (u, v) => point(Math.round(u * n), Math.round(v * length)))

  // The cross section exposes one band per completion date. Very deep stacks
  // share triangles at screen resolution, the day selector still reaches every layer.
  const depth = .21 + .18 * (1 - Math.exp(-layers.length / 15))
  const bands = Math.max(1, Math.min(192, layers.length))
  for (let side = 0; side < 4; side++) {
    const samples = side % 2 ? length : n
    mesh.grid(samples, bands, 'layer', (_, v) =>
      layers[Math.max(0, Math.ceil(v * layers.length) - 1)]?.start ?? -1, (u, v) => {
      const x = side % 2 ? side === 1 ? n : 0 : Math.round(u * n)
      const z = side % 2 ? Math.round(u * length) : side === 2 ? length : 0
      const [px, h, pz] = point(x, z)
      const undulation = noise(px * 3 + v * .5, pz * 3 + v * .5) - .5
      return [px, mix(-depth, h, v) + .17 * Math.sin(v * Math.PI) * undulation, pz]
    })
  }
  return mesh
}
