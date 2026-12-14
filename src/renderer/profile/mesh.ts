import { categories, levels, type Achievement } from './achievements'

export type Point = [number, number, number]
export const surfaces = ['ribbon', 'thread', 'bead', 'rock', 'layer', 'ghost', 'core', 'nucleus'] as const
export type Surface = typeof surfaces[number]
export interface MorphPose {
  nucleus: number
  flow: number
  anatomy: number
  timeline: number
  trace: number
}
export const stride = 12
export const tau = Math.PI * 2

// Stable per record across restarts and changes to other tasks.
export function seed(key: string): number {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507)
  return (hash >>> 0) / 4294967296
}

export class Mesh {
  vertices: number[] = []
  indices: number[] = []
  anchors: Point[] = []
  // With a previous pose, reuse this buffer and return the end of the changed prefix in floats.
  morph?: (pose: MorphPose, vertices: Float32Array, previous?: MorphPose) => number
  terrain?: { vertexCount: number; update(growth: number, vertices: Float32Array, cut?: number): void }
  constructor(readonly rows: readonly Achievement[]) {}

  // Each vertex carries its source index for animation, material and picking.
  grid(n: number, m: number, type: Surface, owner: number | ((u: number, v: number) => number),
    point: (u: number, v: number) => Point, wrap = false) {
    const a = this.vertices
    const start = a.length / stride
    const step = m + 1
    const part = surfaces.indexOf(type)
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= m; j++) {
        const u = i / n, v = j / m
        const index = typeof owner === 'function' ? owner(u, v) : owner
        const row = this.rows[index]
        const p = point(u, v)
        a.push(p[0], p[1], p[2], 0, 0, 0, index, row ? categories.indexOf(row.category) : 3,
          part, row ? levels.indexOf(row.level) + (row.kind === '目标' ? 1 : 0) : 0, u, v)
        if (i === n || j === m) continue
        const k = start + i * step + j
        this.indices.push(k, k + 1, k + step, k + 1, k + step + 1, k + step)
      }
    }
    surfaceNormals(a, start * stride, n, m, wrap)
  }
}

// Symmetric tangents keep the seam smooth, including while the liquid changes shape.
export function surfaceNormals(a: number[] | Float32Array, start: number, n: number, m: number, wrap = true) {
  const step = m + 1
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const k = start + (i * step + j) * stride
      const l = i ? k - step * stride : k
      const r = i === n ? k : k + step * stride
      const b = j ? k - stride : wrap ? k + (m - 1) * stride : k
      const t = j === m ? wrap ? k - (m - 1) * stride : k : k + stride
      const x = a[r] - a[l], y = a[r + 1] - a[l + 1], z = a[r + 2] - a[l + 2]
      const s = a[t] - a[b], q = a[t + 1] - a[b + 1], d = a[t + 2] - a[b + 2]
      const nx = y * d - z * q, ny = z * s - x * d, nz = x * q - y * s
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
      a[k + 3] = nx / length
      a[k + 4] = ny / length
      a[k + 5] = nz / length
    }
  }
}
