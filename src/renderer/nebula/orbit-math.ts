import type { WeekItem } from '@shared/domain/types'

export const DAY_MS = 86_400_000
export const ORBIT_RADIUS = 1
const TAU = Math.PI * 2

export interface Vec3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

export interface Camera {
  readonly yaw: number
  readonly pitch: number
  readonly distance: number
  readonly target: Vec3
}

export interface Viewport {
  readonly width: number
  readonly height: number
  readonly cx: number
  readonly cy: number
  readonly focal: number
}

export interface Projected {
  readonly x: number
  readonly y: number
  /** Distance from the camera along the view axis. Larger = farther. */
  readonly depth: number
  /** Pixels per world unit at this depth. */
  readonly scale: number
  readonly visible: boolean
}

export interface Rect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 }
export const DEFAULT_DISTANCE = 3
const NEAR_PLANE = 0.12

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function dayRatio(ts: number, dayStart: number): number {
  return clamp((ts - dayStart) / DAY_MS, 0, 1)
}

/** 00:00 → 0 rad, 12:00 → π. The orbit is walked clockwise when seen from above. */
export function angleOfRatio(ratio: number): number {
  return ratio * TAU
}

export function orbitPoint(angle: number, radius = ORBIT_RADIUS): Vec3 {
  return { x: radius * Math.sin(angle), y: 0, z: radius * Math.cos(angle) }
}

export function isCompactViewport(width: number): boolean {
  return width < 640
}

export function makeViewport(width: number, height: number): Viewport {
  const compact = isCompactViewport(width)
  const cy = height * (compact ? 0.5 : 0.48)
  // Orbit radius on screen ≈ focal / DEFAULT_DISTANCE at the default camera.
  // Compact: leave room for the outer lane and a planet inside the screen edge.
  const screenRadius = compact ? Math.min(width * 0.41, height * 0.3) : Math.min(width * 0.35, height * 0.6)
  return { width, height, cx: width / 2, cy, focal: screenRadius * DEFAULT_DISTANCE }
}

export function project(point: Vec3, camera: Camera, viewport: Viewport): Projected {
  const vx = point.x - camera.target.x
  const vy = point.y - camera.target.y
  const vz = point.z - camera.target.z
  const cosY = Math.cos(camera.yaw)
  const sinY = Math.sin(camera.yaw)
  const x1 = vx * cosY - vz * sinY
  const z1 = vx * sinY + vz * cosY
  const cosP = Math.cos(camera.pitch)
  const sinP = Math.sin(camera.pitch)
  const y2 = vy * cosP - z1 * sinP
  const z2 = vy * sinP + z1 * cosP
  const depth = camera.distance - z2
  if (depth < NEAR_PLANE) {
    return { x: viewport.cx, y: viewport.cy, depth, scale: 0, visible: false }
  }
  const scale = viewport.focal / depth
  return {
    x: viewport.cx + x1 * scale,
    y: viewport.cy - y2 * scale,
    depth,
    scale,
    visible: true
  }
}

/** Point on a tilted circle of `radius` around `center` (used for satellites and planet rings). */
export function tiltedCirclePoint(
  center: Vec3,
  radius: number,
  tilt: number,
  node: number,
  phase: number
): Vec3 {
  const lx = radius * Math.cos(phase)
  const lz = radius * Math.sin(phase)
  const ty = -lz * Math.sin(tilt)
  const tz = lz * Math.cos(tilt)
  const cosN = Math.cos(node)
  const sinN = Math.sin(node)
  return {
    x: center.x + lx * cosN + tz * sinN,
    y: center.y + ty,
    z: center.z - lx * sinN + tz * cosN
  }
}

export function wrapAngle(angle: number): number {
  let a = angle % TAU
  if (a > Math.PI) a -= TAU
  if (a < -Math.PI) a += TAU
  return a
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function lerpCamera(from: Camera, to: Camera, t: number): Camera {
  return {
    yaw: from.yaw + wrapAngle(to.yaw - from.yaw) * t,
    pitch: lerp(from.pitch, to.pitch, t),
    distance: lerp(from.distance, to.distance, t),
    target: {
      x: lerp(from.target.x, to.target.x, t),
      y: lerp(from.target.y, to.target.y, t),
      z: lerp(from.target.z, to.target.z, t)
    }
  }
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

export function easeInCubic(t: number): number {
  return t * t * t
}

export type CameraPreset = 'default' | 'top' | 'side' | 'next'

export function presetCamera(preset: Exclude<CameraPreset, 'next'>, nowAngle: number): Camera {
  const yaw = nowAngle + 0.32
  if (preset === 'top') return { yaw, pitch: 1.24, distance: 3.25, target: ORIGIN }
  if (preset === 'side') return { yaw, pitch: 0.1, distance: 3.35, target: ORIGIN }
  return { yaw, pitch: 0.43, distance: DEFAULT_DISTANCE, target: ORIGIN }
}

/** Camera that sits just outside the orbit, looking at the planet with the core behind it. */
export function closeUpCamera(planetAngle: number, radius = ORBIT_RADIUS): Camera {
  return { yaw: planetAngle + 0.18, pitch: 0.3, distance: 0.9, target: orbitPoint(planetAngle, radius) }
}

// ---------------------------------------------------------------------------
// Planets
// ---------------------------------------------------------------------------

export type PlanetState = 'past' | 'current' | 'next' | 'future'

export interface PlanetSource {
  readonly key: string
  readonly title: string
  readonly startAt: number
  readonly endAt: number
  readonly location?: string
  readonly sample?: boolean
}

export interface PlanetModel extends PlanetSource {
  readonly angle: number
  /** Distance from the core; planets that would collide are pushed onto an inner/outer lane. */
  readonly orbitRadius: number
  /** World-space radius, from duration. */
  readonly size: number
  readonly state: PlanetState
  readonly hue: GemHue
  readonly ringTilt: number
  readonly hasRing: boolean
}

export interface GemHue {
  readonly name: string
  readonly base: string
  readonly light: string
  readonly deep: string
  readonly glow: string
}

export const GEM_HUES: readonly GemHue[] = [
  { name: 'amethyst', base: '#A77BFF', light: '#E7D9FF', deep: '#3A1A78', glow: '167, 123, 255' },
  { name: 'rose', base: '#FF7EB8', light: '#FFE0EF', deep: '#6E1544', glow: '255, 126, 184' },
  { name: 'aqua', base: '#55E3E0', light: '#DDFFFC', deep: '#0E4B5E', glow: '85, 227, 224' },
  { name: 'sapphire', base: '#6F8DFF', light: '#DCE4FF', deep: '#16246E', glow: '111, 141, 255' },
  { name: 'topaz', base: '#FFC47E', light: '#FFF1DC', deep: '#6E3A12', glow: '255, 196, 126' },
  { name: 'magenta', base: '#E065FF', light: '#F8DDFF', deep: '#561070', glow: '224, 101, 255' },
  { name: 'jade', base: '#6FEAAE', light: '#E0FFEE', deep: '#0F5A3C', glow: '111, 234, 174' }
]

export function hashString(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function planetSizeOf(durationMs: number): number {
  const hours = Math.max(0.25, durationMs / 3_600_000)
  return clamp(0.034 + 0.026 * Math.sqrt(hours), 0.042, 0.088)
}

export function planetStateOf(startAt: number, endAt: number, now: number, nextKeyStart: number | undefined): PlanetState {
  if (endAt <= now) return 'past'
  if (startAt <= now) return 'current'
  return nextKeyStart !== undefined && startAt === nextKeyStart ? 'next' : 'future'
}

const MIN_LANE_GAP = 0.2

export function buildPlanets(sources: readonly PlanetSource[], dayStart: number, now: number): PlanetModel[] {
  const sorted = [...sources].sort((a, b) => a.startAt - b.startAt || a.key.localeCompare(b.key))
  const nextStart = sorted.find((item) => item.startAt > now)?.startAt
  const used: number[] = []
  const lanes = [0, 0.13, -0.13, 0.24, -0.24]
  const usedHues = new Set<number>()
  return sorted.map((item) => {
    const angle = angleOfRatio(dayRatio(Math.max(item.startAt, dayStart), dayStart))
    const crowded = used.filter((other) => Math.abs(wrapAngle(other - angle)) < MIN_LANE_GAP).length
    used.push(angle)
    const lane = lanes[Math.min(crowded, lanes.length - 1)] ?? 0
    const seed = hashString(item.key + item.title)
    let hueIndex = seed % GEM_HUES.length
    for (let i = 0; i < GEM_HUES.length && usedHues.has(hueIndex) && usedHues.size < GEM_HUES.length; i += 1) {
      hueIndex = (hueIndex + 1) % GEM_HUES.length
    }
    usedHues.add(hueIndex)
    const duration = Math.max(15 * 60_000, item.endAt - item.startAt)
    return {
      ...item,
      angle,
      orbitRadius: ORBIT_RADIUS + lane,
      size: planetSizeOf(duration),
      state: planetStateOf(item.startAt, item.endAt, now, nextStart),
      hue: GEM_HUES[hueIndex]!,
      ringTilt: 0.35 + ((seed >> 8) % 100) / 220,
      hasRing: duration >= 75 * 60_000 || seed % 3 === 0
    }
  })
}

export function planetSourcesFromItems(items: readonly WeekItem[], dayStart: number): PlanetSource[] {
  const dayEnd = dayStart + DAY_MS
  return items
    .filter((item) => item.timeLabel === 'timed' && !item.isDeadlineOnly)
    .filter((item) => item.startAt < dayEnd && item.endAt > dayStart)
    .map((item) => ({
      key: item.eventId,
      title: item.title,
      startAt: item.startAt,
      endAt: item.endAt,
      ...(item.location ? { location: item.location } : {})
    }))
}

/** The planet a new loose chore should orbit: the next/current one, else the latest past one. */
export function anchorPlanetKey(planets: readonly PlanetModel[]): string | undefined {
  const live = planets.find((planet) => planet.state === 'current' || planet.state === 'next')
  if (live) return live.key
  const future = planets.find((planet) => planet.state === 'future')
  if (future) return future.key
  return planets[planets.length - 1]?.key
}

// ---------------------------------------------------------------------------
// Label layout
// ---------------------------------------------------------------------------

export interface LabelRequest {
  readonly key: string
  readonly anchorX: number
  readonly anchorY: number
  /** Clearance around the anchor (planet radius on screen). */
  readonly gap: number
  readonly width: number
  readonly height: number
  /** Lower = placed first (nearer / more important). */
  readonly priority: number
}

export interface LabelPlacement {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly visible: boolean
}

export function rectsOverlap(a: Rect, b: Rect, pad = 0): boolean {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y
}

/**
 * Greedy placement: try right, left, below, above the anchor; keep the label fully on screen,
 * away from reserved areas (clock, input, header) and from labels already placed.
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  bounds: Rect,
  reserved: readonly Rect[],
  margin = 6
): LabelPlacement[] {
  const placed: Rect[] = []
  const result: LabelPlacement[] = []
  const ordered = [...requests].sort((a, b) => a.priority - b.priority)
  for (const req of ordered) {
    const { anchorX: ax, anchorY: ay, gap, width: w, height: h } = req
    const candidates: Rect[] = [
      { x: ax + gap + 8, y: ay - h / 2, w, h },
      { x: ax - gap - 8 - w, y: ay - h / 2, w, h },
      { x: ax - w / 2, y: ay + gap + 6, w, h },
      { x: ax - w / 2, y: ay - gap - 6 - h, w, h }
    ]
    let chosen: Rect | undefined
    for (const raw of candidates) {
      const rect: Rect = {
        x: clamp(raw.x, bounds.x + margin, bounds.x + bounds.w - w - margin),
        y: clamp(raw.y, bounds.y + margin, bounds.y + bounds.h - h - margin),
        w,
        h
      }
      const blocked =
        reserved.some((area) => rectsOverlap(rect, area, 4)) || placed.some((other) => rectsOverlap(rect, other, 4))
      if (!blocked) {
        chosen = rect
        break
      }
    }
    if (chosen) {
      placed.push(chosen)
      result.push({ key: req.key, x: chosen.x, y: chosen.y, visible: true })
    } else {
      result.push({ key: req.key, x: ax, y: ay, visible: false })
    }
  }
  return result
}
