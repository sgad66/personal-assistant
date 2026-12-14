import { categories, levels, type Achievement } from './achievements'
import type { Mode } from './appearance'
import { Mesh, seed, stride, surfaceNormals, tau, type MorphPose, type Point } from './mesh'

const { sin, cos, PI, sqrt, max, min } = Math

function clamp(t: number) { return min(1, max(0, t)) }
function mix(a: number, b: number, t: number) { return a + (b - a) * t }
function ease(a: number, b: number, t: number) {
  const k = clamp((t - a) / (b - a))
  return k * k * (3 - 2 * k)
}

export const seedPhase = .19
const silverLead = .15
export const firstRecord = mix(seedPhase, 1, silverLead)

// Overlap successive drops so even a long history has time to stretch into bands.
export function streamAge(index: number, count: number, flow: number) {
  const spacing = .61 / count
  return clamp((flow - silverLead - spacing * index) / (1 - silverLead - .61 + spacing))
}

export function formationAt(t: number) {
  const flow = clamp((t - seedPhase) / (1 - seedPhase))
  return {
    progress: clamp((t - firstRecord) / (1 - firstRecord)),
    nucleus: .14 + 2.26 * ease(0, seedPhase, t) - 1.3 * ease(0, 1, flow),
    flow
  }
}

export function poseAt(mode: Mode, t: number): MorphPose {
  const { flow, nucleus } = formationAt(mode === '实体' ? t : 1)
  return {
    flow, nucleus, anatomy: Number(mode === '解剖'), timeline: Number(mode === '时间'),
    trace: Number(mode === '时间' || (mode === '解剖' && t < 1))
  }
}

export function blendPose(from: MorphPose, to: MorphPose, t: number): MorphPose {
  return {
    flow: mix(from.flow, to.flow, t), nucleus: mix(from.nucleus, to.nucleus, t),
    anatomy: mix(from.anatomy, to.anatomy, t), timeline: mix(from.timeline, to.timeline, t),
    trace: mix(from.trace, to.trace, t)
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

// Sweep an elliptic cross-section along a curling spline. The tangent and rotating
// radial frame give every ribbon real thickness even seen edge-on during rotation.
export function morphMesh(rows: readonly Achievement[], pending: readonly { id: string }[]) {
  const mesh = new Mesh(rows)
  const count = rows.length
  const broad = rows.filter(row => row.kind !== '小事' || row.level === '挑战').length
  const phase = rows.reduce((sum, row) => sum + seed(row.id) * .31, 0)
  const size = min(1, sqrt(42 / max(1, count)))
  pearl(mesh, -1, [0, 0, 0], count ? .13 : .38, count ? 48 : 96)
  const coreEnd = mesh.vertices.length
  const streams: NonNullable<Mesh['morph']>[] = []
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
    const drop = shell ? .096 : fine ? .016 * size : max(.028, width * .6)
    let age = 1, reach = 1, release = 1, orbit = 1, flatten = 1, source = 0
    const path = (u: number): Point => {
      // A short radial jet curves tangentially, then sweeps out its own orbit.
      // Grow the angular span instead of pulling the finished loop through the core.
      const t = start + u * mix(.34 * reach, extent, orbit)
      const wave = t * 3 + phase + random * 4
      const r = (fine ? .8 : goal ? .47 : .55) + (fine ? .145 : .205) * cos(wave)
        + .075 * sin(t * 2 + twist * tau)
      const x = r * cos(t), y = r * sin(t)
      const z = (fine ? .24 : .32) * sin(t * 2 + offset * tau) + .115 * sin(wave)
      const jet = source - .035 + reach * (.28 * u + release * (.21 - .12 * u))
      return [mix(jet * cos(t), x * 1.08, orbit), mix(jet * sin(t), (y * ct - z * st) * .84, orbit),
        mix(.07 * reach * u, y * st + z * ct, orbit)]
    }
    const n = max(6, Math.ceil((fine ? 60 : 145) * size * extent / 4))
    const m = fine ? count > 160 ? 3 : 6 : max(6, Math.round(32 * size))
    const ring = Array.from({ length: m + 1 }, (_, j) => [cos(tau * j / m), sin(tau * j / m)])
    let center: Point, sideways: Point, up: Point, w = 0, depth = 0, turnCos = 0, turnSin = 0
    const startVertex = mesh.vertices.length
    const sample = (u: number, v: number): Point => {
      if (v === 0) {
        center = path(u)
        const next = path(u + .0001)
        const x = next[0] - center[0], y = next[1] - center[1], z = next[2] - center[2]
        const len = max(1e-12, Math.hypot(x, y)), length = Math.hypot(len, z)
        sideways = [y / len, -x / len, 0]
        up = [-x * z / (len * length), -y * z / (len * length), len / length]
        const envelope = shell ? 1 : .018 + .982 * sin(PI * u) ** (fine ? .24 : .62)
        w = width * envelope * (fine ? 1 : 1 + .21 * sin(4 * PI * u + start))
        depth = fine ? w : w * (.19 + .095 * sin(tau * u + random))
        if (flatten < 1) {
          // Keep a rounded cap on the advancing tip. Surface tension draws
          // the tapered tail back into the drop as its neck breaks away.
          const neck = mix(.46, .055, ease(.08, .24, age))
          const attached = u >= 2/3 ? sqrt(max(0, 1 - (3 * u - 2) ** 2))
            : ease(0, .11, u) * mix(neck, 1, ease(.22, 2/3, u))
          const detached = 2 * sqrt(u * (1 - u))
          const fluid = drop * reach * mix(attached, detached, release) * (1 - .59 * ease(.28, .74, age))
          w = mix(fluid, w, flatten)
          depth = mix(fluid, depth, flatten)
        }
        const turn = (start + u * extent) * (shell ? 2 : 1.25 + twist * .9) + phase
        turnCos = cos(turn)
        turnSin = sin(turn)
      }
      const direction = ring[Math.round(v * m)]
      const s = direction[0] * w, q = direction[1] * depth
      const a = s * turnCos - q * turnSin, b = s * turnSin + q * turnCos
      return [center[0] + a * sideways[0] + b * up[0], center[1] + a * sideways[1] + b * up[1],
        center[2] + a * sideways[2] + b * up[2]]
    }
    mesh.grid(n, m, !row ? shell ? 'core' : 'ghost' : fine ? 'thread' : 'ribbon', i, sample, true)
    const bead = mesh.vertices.length
    const anchorU = fine ? .87 : goal ? .48 : .55
    const anchor = path(anchorU)
    if (row) mesh.anchors[i] = anchor
    if (row && (fine || goal)) {
      const radius = fine ? .005 + .005 * random : .034 + .015 * level
      pearl(mesh, i, anchor, radius, fine ? max(3, Math.round(6 * size)) : max(6, Math.round(20 * size)))
    }
    const end = mesh.vertices.length
    const date = (i + .5) / max(count, 1)
    const ageAt = (flow: number) => shell ? clamp(flow / .76) : row ? streamAge(i, count, flow)
      : clamp((flow - .25 - .38 * random) / .36)
    streams.push(({ flow, nucleus, anatomy, timeline }, vertices, previous) => {
      age = ageAt(flow)
      // Hidden and fully formed streams no longer depend on the shrinking nucleus.
      if (previous && (age === 0 || age === 1) && age === ageAt(previous.flow) &&
        anatomy === previous.anatomy && timeline === previous.timeline) return 0
      const solid = max(0, 1 - anatomy - timeline)
      const sx = solid + (row ? .29 * anatomy + .18 * timeline : 0)
      const sy = solid + (row ? .33 * anatomy + .47 * timeline : 0)
      const sz = solid + (row ? .32 * anatomy + .5 * timeline : 0)
      const dx = row ? (category % 3 - 1) * .73 * anatomy + (date - .5) * 1.75 * timeline : 0
      const dy = row ? (category < 3 ? .36 : -.36) * anatomy + .17 * sin(date * tau - 1.2) * timeline : 0
      const base = mesh.vertices
      if (!age || !sx) {
        for (let k = startVertex; k < end; k += stride) vertices[k] = vertices[k+1] = vertices[k+2] = 0
        if (row) mesh.anchors[i] = [0, 0, 0]
        return end
      }
      source = nucleus * .13
      reach = ease(0, .24, age)
      release = ease(.19, .39, age)
      orbit = ease(.26, 1, age)
      flatten = ease(.36, .94, age)
      for (let k = startVertex; k < bead; k += stride) {
        const point = age < 1 ? sample(base[k+10], base[k+11]) : undefined
        vertices[k] = (point ? point[0] : base[k]) * sx + dx
        vertices[k+1] = (point ? point[1] : base[k+1]) * sy + dy
        vertices[k+2] = (point ? point[2] : base[k+2]) * sz
      }
      surfaceNormals(vertices, startVertex, n, m)
      if (!row) return end
      const [x,y,z] = path(anchorU)
      const at: Point = [x * sx + dx, y * sy + dy, z * sz]
      mesh.anchors[i] = at
      const radius = ease(.54, .91, age) * (.65 + .35 * solid)
      for (let k = bead; k < end; k += stride) {
        for (let d = 0; d < 3; d++) vertices[k+d] = at[d] + radius * (base[k+d] - anchor[d])
      }
      return end
    })
  }

  if (count) strand(-1, 'silver' + phase, true)
  rows.forEach((row, index) => strand(index, row.id))
  for (const goal of pending) strand(-2, goal.id)
  if (count) mesh.morph = (pose, vertices, previous) => {
    const radius = pose.nucleus * max(0, 1 - pose.anatomy - pose.timeline)
    for (let k = 0; k < coreEnd; k += stride) {
      for (let d = 0; d < 3; d++) vertices[k+d] = mesh.vertices[k+d] * radius
    }
    let end = coreEnd
    for (const update of streams) end = max(end, update(pose, vertices, previous))
    return end
  }
  return mesh
}
