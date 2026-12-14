import { categories, completionDate, levels, type Achievement } from './achievements'
import type { Mode } from './appearance'
import { Mesh, seed, stride, type Point } from './mesh'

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

export function viewpoint(mode: Mode) {
  if (mode === '俯视') return { yaw: 0, pitch: Math.PI / 2, cut: 0 }
  if (mode === '剖切') return { yaw: .08, pitch: .12, cut: 1 }
  return mode === '地貌' ? { yaw: .74, pitch: .44, cut: 0 } : { yaw: 0, pitch: 0, cut: 0 }
}

type Camera = ReturnType<typeof viewpoint>
export function cameraMove(from: Camera, to: Camera, start: number) {
  // A manual orbit may have crossed several full turns. Take the shorter arc.
  const angle = to.yaw - from.yaw
  const turn = Math.atan2(Math.sin(angle), Math.cos(angle))
  return {
    elapsed: 0,
    manual: false,
    start,
    sample() {
      const t = fade(Math.min(1, this.elapsed / 820))
      return {
        yaw: from.yaw + turn * t, pitch: mix(from.pitch, to.pitch, t),
        cut: mix(from.cut, to.cut, t), t
      }
    }
  }
}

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
export function strataMesh(rows: readonly Achievement[]) {
  const mesh = new Mesh(rows)
  const n = 192, width = n + 1, total = width * width
  const heights = new Float32Array(total)
  const owners = new Int32Array(total).fill(-1)
  const weights = new Float32Array(total)
  // Per cell: record, cumulative uplift, strongest record so far. A later peak
  // must not punch a hole in the earlier landscape when scrubbing backwards.
  const tracks: number[][] = Array.from({ length: total }, () => [])
  const bed = new Float32Array(total)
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
        tracks[index].push(i, .46 * heights[index] + .73 * weights[index], owners[index])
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
    const history = tracks[index]
    for (let k = 1; k < history.length; k += 3) {
      history[k] = taper * .66 * Math.tanh(history[k] * (1.03 + ridge * 1.32))
    }
    bed[index] = base
    heights[index] = bed[index] + (history.at(-2) ?? 0)
  }
  mesh.anchors = peaks.map(k => point(k % width, Math.floor(k / width)))
  mesh.grid(n, n, 'rock', (u, v) => owners[Math.round(v * n) * width + Math.round(u * n)],
    (u, v) => point(Math.round(u * n), Math.round(v * n)))

  // The cross section exposes one band per completion date. Very deep stacks
  // share triangles at screen resolution, the day selector still reaches every layer.
  const depth = .21 + .18 * (1 - Math.exp(-layers.length / 15))
  const bands = Math.max(1, Math.min(192, layers.length))
  const walls: number[] = []
  for (let side = 0; side < 4; side++) {
    walls.push(mesh.vertices.length)
    mesh.grid(n, bands, 'layer', (_, v) =>
      layers[Math.max(0, Math.ceil(v * layers.length) - 1)]?.start ?? -1, (u, v) => {
      const x = side % 2 ? side === 1 ? n : 0 : Math.round(u * n)
      const z = side % 2 ? Math.round(u * n) : side === 2 ? n : 0
      const [px, h, pz] = point(x, z)
      const undulation = noise(px * 3 + v * .5, pz * 3 + v * .5) - .5
      return [px, mix(-depth, h, v) + .17 * Math.sin(v * Math.PI) * undulation, pz]
    })
  }

  const palette = rows.map(r => categories.indexOf(r.category))
  const strength = rows.map(r => levels.indexOf(r.level) + (r.kind === '目标' ? 1 : 0))
  const section = Math.round(n * .61)
  const column = (bands + 1) * stride
  mesh.terrain = {
    vertexCount: total,
    update(growth, vertices, cut = 0) {
      const stack = count ? fade(growth / count) : 1
      const current = Math.ceil(growth) - 1
      const t = fade(growth - current)
      const end = mix(n, section, cut)
      const last = Math.floor(end)
      const plane = (end / n - .5) * 1.62
      let p = 0
      for (let x = 0; x < width; x++) {
        // Fold all columns beyond the plane onto its interpolated edge. This
        // keeps the exposed peaks, their IDs and the picking mesh together.
        let edge = 0
        for (let z = 0; z <= n; z++, p += stride) {
          const index = z * width + x
          const track = tracks[index]
          let k = track.length - 3
          while (k >= 0 && track[k] > current) k -= 3
          // Most cells have no deposit early in playback. Avoid negative array keys in this hot loop.
          const id = k < 0 ? -1 : track[k + 2]
          const height = k < 0 ? 0 : track[k + 1]
          const deposit = k >= 0 && track[k] === current ? mix(k ? track[k - 2] : 0, height, t) : height
          const y = bed[index] * stack + deposit
          if (z <= last) edge = y
          else if (z === last + 1) edge = mix(edge, y, end - last)
          vertices[p + 1] = edge
          vertices[p + 2] = z <= last ? mesh.vertices[p + 2] : plane
          vertices[p + 6] = id
          vertices[p + 7] = id < 0 ? 3 : palette[id]
          vertices[p + 9] = id < 0 ? 0 : strength[id]
        }
        // The edge already includes the current deposits. Only scale the bed
        // below it, otherwise a gap opens when cutting during playback.
        const delta = edge - heights[n * width + x] * stack
        for (let j = 0, q = walls[2] + x * column; j <= bands; j++, q += stride) {
          vertices[q + 1] = mesh.vertices[q + 1] * stack + delta * (j / bands)
          vertices[q + 2] = plane
        }
      }
      for (const wall of [walls[0], walls[1], walls[3]]) {
        for (let z = 0; z <= n; z++) {
          const clipped = wall !== walls[0] && z > last
          for (let j = 0, q = wall + z * column; j <= bands; j++, q += stride) {
            const a = wall + last * column + j * stride
            vertices[q + 1] = stack * (clipped
              ? mix(mesh.vertices[a + 1], mesh.vertices[a + column + 1], end - last) : mesh.vertices[q + 1])
            vertices[q + 2] = clipped ? plane : mesh.vertices[q + 2]
          }
        }
      }
    }
  }
  return mesh
}
