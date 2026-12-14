import { categories, levels, type Achievement } from './achievements'
import type { Mode } from './appearance'
import { Mesh, seed, tau, type Point } from './mesh'

const { sin, cos, PI, sqrt, max, min } = Math

// Reserve the first beat for the silver nucleus, before the first record unfolds.
export const seedPhase = .23
export function formationAt(t: number) {
  const seed = min(1, t / seedPhase)
  const swell = seed * seed * (3 - 2 * seed)
  const progress = max(0, (t - seedPhase) / (1 - seedPhase))
  const open = progress * progress * (3 - 2 * progress)
  const spread = 1 - (1 - open) ** 2
  return {
    progress,
    nucleus: .14 + 1.86 * swell - .9 * spread,
    expansion: .22 * swell + .78 * spread
  }
}

function pearl(mesh: Mesh, i: number, center: Point, radius: number, detail: number) {
  mesh.grid(detail, detail * 2, i < 0 ? 'nucleus' : 'bead', i, (u, v) => {
    const a = (u * .998 + .001) * PI, b = v * tau
    const ripple = mesh.rows.length ? .065 * sin(3 * b + a) : .16 * sin(4 * b + 5 * cos(a)) + .11 * sin(6 * a + 2 * b)
    const r = radius * (i < 0 ? 1 + ripple * sin(a) ** 2 : 1)
    return [center[0] + r * sin(a) * cos(b), center[1] + r * cos(a), center[2] + r * sin(a) * sin(b)]
  }, true)
}

function positionInMode(mode: Mode, index: number, count: number, category: number, p: Point): Point {
  const [x, y, z] = p
  if (mode === '解剖') return [
    x * .29 + (category % 3 - 1) * .73,
    y * .33 + (category < 3 ? .36 : -.36), z * .32
  ]
  if (mode === '时间') {
    const t = (index + .5) / count
    return [x * .18 + (t - .5) * 1.75, y * .47 + .17 * sin(t * tau - 1.2), z * .5]
  }
  return p
}

// Sweep an elliptic cross-section along a curling spline. The tangent and rotating
// radial frame give every ribbon real thickness even seen edge-on during rotation.
export function morphMesh(rows: readonly Achievement[], mode: Mode, pending: readonly { id: string }[]) {
  const mesh = new Mesh(rows)
  const count = rows.length
  const broad = rows.filter(row => row.kind !== '小事' || row.level === '挑战').length
  const phase = rows.reduce((sum, row) => sum + seed(row.id) * .31, 0)
  const size = min(1, sqrt(42 / max(1, count)))
  if (mode === '实体' || !count) pearl(mesh, -1, [0, 0, 0], count ? .13 : .38, count ? 48 : 96)
  // The empty sculpture is the silver nucleus, with no task beads or countable records.
  if (!count) for (const tilt of [.33, .48]) {
    mesh.grid(240, 8, 'core', -1, (u,v) => {
      const t = u * tau
      const r = .69 + .05 * cos(3 * t) + (.006 + .005 * sin(2 * t)) * cos(v * tau)
      const x = r * cos(t), y = r * sin(t) * tilt
      return [x * .9 - y * .43, x * .43 + y * .9, r * sin(t) * .86 + .003 * sin(v * tau)]
    }, true)
  }

  function strand(i: number, key: string, shell = false) {
    const row = rows[i]
    const category = row ? categories.indexOf(row.category) : 3
    const level = row ? levels.indexOf(row.level) : 0
    const goal = row?.kind === '目标'
    const fine = !shell && !goal && (row?.kind === '小事' && level !== 2 || !row)
    const random = seed(key), twist = seed(key + 'x'), offset = seed(key + 'o')
    const start = (random - .5) * tau
    const extent = shell ? tau : fine ? 1.1 + 2.7 * offset : min(tau, (1.7 + 1.1 * level) * min(1.65, sqrt(10 / max(broad, 1))))
    const width = shell ? .169 : fine ? (.0014 + .0009 * level) :
      (goal ? .032 : .073 + .032 * level) * min(1, sqrt(11 / max(broad, 1)))
    const tilt = (twist - .5) * (fine ? 1.7 : 1.25)
    const ct = cos(tilt), st = sin(tilt)
    const path = (u: number): Point => {
      const t = start + u * extent
      const wave = t * 3 + phase + random * 4
      const r = (fine ? .8 : goal ? .47 : .55) + (fine ? .145 : .205) * cos(wave)
        + .075 * sin(t * 2 + twist * tau)
      const x = r * cos(t), y = r * sin(t)
      const z = (fine ? .24 : .32) * sin(t * 2 + offset * tau) + .115 * sin(wave)
      return [x * 1.08, (y * ct - z * st) * .84, y * st + z * ct]
    }
    const transform = (p: Point) => positionInMode(mode, i, count, category, p)
    const n = max(6, Math.ceil((fine ? 60 : 145) * size * extent / 4))
    const m = fine ? count > 160 ? 3 : 6 : max(6, Math.round(32 * size))
    let center: Point, sideways: Point, up: Point, w = 0, depth = 0, turn = 0
    mesh.grid(n, m, !row ? shell ? 'core' : 'ghost' : fine ? 'thread' : 'ribbon', i, (u, v) => {
      if (v === 0) {
        center = path(u)
        const next = path(u + .0001)
        const x = next[0] - center[0], y = next[1] - center[1], z = next[2] - center[2]
        const len = Math.hypot(x, y), length = Math.hypot(len, z)
        sideways = [y / len, -x / len, 0]
        up = [-x * z / (len * length), -y * z / (len * length), len / length]
        const envelope = shell ? 1 : .018 + .982 * sin(PI * u) ** (fine ? .24 : .62)
        w = width * envelope * (fine ? 1 : 1 + .21 * sin(4 * PI * u + start))
        depth = fine ? w : w * (.19 + .095 * sin(tau * u + random))
        turn = (start + u * extent) * (shell ? 2 : 1.25 + twist * .9) + phase
      }
      const s = cos(tau * v) * w, q = sin(tau * v) * depth
      const a = s * cos(turn) - q * sin(turn), b = s * sin(turn) + q * cos(turn)
      return transform([center[0] + a * sideways[0] + b * up[0], center[1] + a * sideways[1] + b * up[1],
        center[2] + a * sideways[2] + b * up[2]])
    }, true)
    if (!row) return
    mesh.anchors[i] = transform(path(.55))
    if (fine || goal) {
      const point = transform(path(fine ? .87 : .48))
      const radius = (fine ? .005 + .005 * random : .034 + .015 * level) * (mode === '实体' ? 1 : .65)
      pearl(mesh, i, point, radius, fine ? max(3, Math.round(6 * size)) : max(6, Math.round(20 * size)))
      mesh.anchors[i] = point
    }
  }

  if (count && mode === '实体') strand(-1, 'silver' + phase, true)
  rows.forEach((row, index) => strand(index, row.id))
  if (mode === '实体') for (const goal of pending) strand(-2, goal.id)
  return mesh
}
