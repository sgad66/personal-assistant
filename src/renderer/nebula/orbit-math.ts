import type { WeekItem } from '@shared/domain/types'
import { freeBlocksOf } from '@shared/free-blocks'

export const DAY_MS = 86_400_000
export const MINUTE_MS = 60_000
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
export const DEFAULT_DISTANCE = 3.55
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
  const cy = height * (compact ? 0.48 : 0.46)
  const screenRadius = compact ? Math.min(width * 0.34, height * 0.25) : Math.min(width * 0.31, height * 0.44)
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

/**
 * Cast a screen point onto the y = 0 orbital plane. Exact inverse of `project()`.
 * Returns null if the ray is nearly parallel to the plane or points behind the camera.
 */
export function screenToOrbitPlane(sx: number, sy: number, camera: Camera, viewport: Viewport): Vec3 | null {
  if (viewport.focal <= 0) return null
  const nx = (sx - viewport.cx) / viewport.focal
  const ny = -(sy - viewport.cy) / viewport.focal
  const cosY = Math.cos(camera.yaw)
  const sinY = Math.sin(camera.yaw)
  const cosP = Math.cos(camera.pitch)
  const sinP = Math.sin(camera.pitch)

  const eyeVy = camera.distance * sinP
  const eyeZ1 = camera.distance * cosP
  const eyeX = camera.target.x + eyeZ1 * sinY
  const eyeY = camera.target.y + eyeVy
  const eyeZ = camera.target.z + eyeZ1 * cosY

  const dirVy = ny * cosP - sinP
  if (Math.abs(dirVy) < 1e-4) return null
  const depth = -eyeY / dirVy
  if (depth <= NEAR_PLANE) return null

  const dirZ1 = -ny * sinP - cosP
  const dirVx = nx * cosY + dirZ1 * sinY
  const dirVz = -nx * sinY + dirZ1 * cosY

  return {
    x: eyeX + depth * dirVx,
    y: 0,
    z: eyeZ + depth * dirVz
  }
}

export function angleFromOrbitXZ(x: number, z: number): number {
  let angle = Math.atan2(x, z)
  if (angle < 0) angle += TAU
  return angle
}

export function angleToDayTimestamp(angle: number, dayStart: number, snapMinutes = 15): number {
  const norm = ((angle % TAU) + TAU) % TAU
  const rawMinutes = (norm / TAU) * 1440
  const maxMinutes = Math.max(0, 1440 - snapMinutes)
  const snapped = clamp(Math.round(rawMinutes / snapMinutes) * snapMinutes, 0, maxMinutes)
  return dayStart + snapped * MINUTE_MS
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

export function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - t, 5)
}

export function easeInCubic(t: number): number {
  return t * t * t
}

export type CameraPreset = 'default' | 'top' | 'side' | 'next'

export function presetCamera(preset: Exclude<CameraPreset, 'next'>, nowAngle: number): Camera {
  const yaw = nowAngle + 0.32
  if (preset === 'top') return { yaw, pitch: 1.24, distance: 3.65, target: ORIGIN }
  if (preset === 'side') return { yaw, pitch: 0.14, distance: 3.7, target: ORIGIN }
  return { yaw, pitch: 0.5, distance: DEFAULT_DISTANCE, target: ORIGIN }
}

/** Camera that sits just outside the orbit, looking at the planet with the core behind it. */
export function closeUpCamera(planetAngle: number, radius = ORBIT_RADIUS): Camera {
  return { yaw: planetAngle + 0.16, pitch: 0.32, distance: 1.08, target: orbitPoint(planetAngle, radius) }
}

// ---------------------------------------------------------------------------
// Semantic categories & planets
// ---------------------------------------------------------------------------

export type PlanetCategory = 'work' | 'study' | 'life' | 'play' | 'other'
export type PlanetRingKind = 'goal' | 'recurring' | 'none'
export type PlanetState = 'past' | 'current' | 'next' | 'future'

export interface GemHue {
  readonly name: string
  readonly base: string
  readonly light: string
  readonly deep: string
  readonly glow: string
}

export const CATEGORY_HUES: Readonly<Record<PlanetCategory, GemHue>> = {
  work: { name: 'sapphire', base: '#6EA8FF', light: '#E8F2FF', deep: '#152D63', glow: '110, 168, 255' },
  study: { name: 'amethyst', base: '#B396FF', light: '#F0E9FF', deep: '#32216B', glow: '179, 150, 255' },
  life: { name: 'topaz', base: '#F5B971', light: '#FFF3DF', deep: '#5E3415', glow: '245, 185, 113' },
  play: { name: 'emerald', base: '#5CE1B8', light: '#E2FFF5', deep: '#114A3B', glow: '92, 225, 184' },
  other: { name: 'aqua', base: '#8DD7EA', light: '#ECF9FF', deep: '#1B465A', glow: '141, 215, 234' }
}

export const CATEGORY_META: Readonly<Record<PlanetCategory, { readonly label: string; readonly hue: GemHue }>> = {
  work: { label: '工作', hue: CATEGORY_HUES.work },
  study: { label: '学习', hue: CATEGORY_HUES.study },
  life: { label: '生活', hue: CATEGORY_HUES.life },
  play: { label: '娱乐', hue: CATEGORY_HUES.play },
  other: { label: '其他', hue: CATEGORY_HUES.other }
}

export const GEM_HUES: readonly GemHue[] = [
  CATEGORY_HUES.study,
  { name: 'rose', base: '#EDA2CE', light: '#FFE8F5', deep: '#5C1C45', glow: '237, 162, 206' },
  CATEGORY_HUES.other,
  CATEGORY_HUES.work,
  CATEGORY_HUES.life,
  { name: 'magenta', base: '#CC8CFF', light: '#F5E6FF', deep: '#461D6E', glow: '204, 140, 255' },
  CATEGORY_HUES.play
]

const PLAY_KEYWORDS =
  /(绝区零|原神|崩铁|星铁|鸣潮|王者|吃鸡|steam|switch|ps5|xbox|游戏|开黑|打球|电影|影院|追剧|番剧|动漫|剧本杀|密室|ktv|唱k|聚餐|约饭|逛街|桌游|演唱会|漫展|livehouse|休闲|摸鱼)/i
const WORK_KEYWORDS =
  /(周会|例会|晨会|站会|评审|需求|方案|汇报|面试|出差|客户|上线|发布|排期|对齐|开发|代码|bug|prd|ppt|项目|工作|加班|值班|合同|报销|客户|商务|复试|实习)/i
const STUDY_KEYWORDS =
  /(课程|数据结构|算法|高数|线代|实验|作业|论文|开题|组会|复习|预习|自习|图书馆|考试|测验|答辩|讲座|选课|教务|背单词|单词|刷题|阅读|读书|学习|英语|数学|物理|化学|复盘|笔记|教资|考研)/i
const LIFE_KEYWORDS =
  /(跑步|健身|运动|瑜伽|游泳|散步|操场|早饭|早餐|午饭|午餐|晚饭|晚餐|吃饭|食堂|外卖|医院|体检|看病|牙科|理发|买菜|购物|快递|取件|寄件|家务|打扫|洗衣服|睡觉|午休|喝水|洗澡|通勤|接送|打车|地铁|高铁|航班)/i

export function classifyCategory(title: string, location?: string): PlanetCategory {
  const combined = `${title} ${location ?? ''}`.trim()
  if (!combined) return 'other'
  if (PLAY_KEYWORDS.test(combined)) return 'play'
  if (WORK_KEYWORDS.test(combined)) return 'work'
  if (STUDY_KEYWORDS.test(combined)) return 'study'
  if (LIFE_KEYWORDS.test(combined)) return 'life'
  return 'other'
}

export interface PlanetSource {
  readonly key: string
  readonly title: string
  readonly startAt: number
  readonly endAt: number
  readonly location?: string
  readonly sample?: boolean
  readonly category?: PlanetCategory
  readonly isRecurring?: boolean
  readonly linkedGoalTitle?: string
}

export interface PlanetModel extends PlanetSource {
  readonly angle: number
  /** Distance from the core; planets that would collide are pushed onto an inner/outer lane. */
  readonly orbitRadius: number
  /** World-space radius, from duration. */
  readonly size: number
  readonly state: PlanetState
  readonly category: PlanetCategory
  readonly hue: GemHue
  readonly ringTilt: number
  readonly ringKind: PlanetRingKind
  readonly hasRing: boolean
}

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

export function buildPlanets(
  sources: readonly PlanetSource[],
  dayStart: number,
  now: number,
  isToday = true
): PlanetModel[] {
  const sorted = [...sources].sort((a, b) => a.startAt - b.startAt || a.key.localeCompare(b.key))
  const todayStart = startOfDayOf(now)
  const isPastDay = !isToday && dayStart < todayStart
  const isFutureDay = !isToday && dayStart > todayStart
  const nextStart = isFutureDay
    ? sorted[0]?.startAt
    : isPastDay
      ? undefined
      : sorted.find((item) => item.startAt > now)?.startAt
  const used: number[] = []
  const lanes = [0, 0.09, -0.09, 0.17, -0.17]

  return sorted.map((item) => {
    const angle = angleOfRatio(dayRatio(Math.max(item.startAt, dayStart), dayStart))
    const crowded = used.filter((other) => Math.abs(wrapAngle(other - angle)) < MIN_LANE_GAP).length
    used.push(angle)
    const lane = lanes[Math.min(crowded, lanes.length - 1)] ?? 0
    const seed = hashString(item.key + item.title)
    const duration = Math.max(15 * MINUTE_MS, item.endAt - item.startAt)
    const category = item.category ?? classifyCategory(item.title, item.location)
    const ringKind: PlanetRingKind = item.linkedGoalTitle ? 'goal' : item.isRecurring ? 'recurring' : 'none'
    const state: PlanetState = isPastDay
      ? 'past'
      : isFutureDay
        ? nextStart !== undefined && item.startAt === nextStart
          ? 'next'
          : 'future'
        : planetStateOf(item.startAt, item.endAt, now, nextStart)

    return {
      ...item,
      angle,
      orbitRadius: ORBIT_RADIUS + lane,
      size: planetSizeOf(duration),
      state,
      category,
      hue: CATEGORY_HUES[category],
      ringTilt: 0.35 + ((seed >> 8) % 100) / 220,
      ringKind,
      hasRing: ringKind !== 'none'
    }
  })
}

function startOfDayOf(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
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
// Orbit gaps (free windows for asteroid capture / auto-scheduling)
// ---------------------------------------------------------------------------

export interface OrbitGap {
  readonly startAt: number
  readonly endAt: number
  readonly startAngle: number
  readonly endAngle: number
  readonly minutes: number
}

export function computeOrbitGaps(
  planets: readonly Pick<PlanetSource, 'startAt' | 'endAt'>[],
  dayStart: number,
  now: number,
  isToday: boolean,
  minMinutes = 25
): OrbitGap[] {
  const todayStart = startOfDayOf(now)
  if (!isToday && dayStart < todayStart) return []
  const effectiveNow = isToday
    ? Math.ceil(now / (15 * MINUTE_MS)) * (15 * MINUTE_MS)
    : dayStart
  const blocks = freeBlocksOf(planets, effectiveNow, 8, 24, minMinutes)
  return blocks
    .filter((b) => b.endAt > b.startAt)
    .map((b) => ({
      startAt: b.startAt,
      endAt: b.endAt,
      startAngle: angleOfRatio(dayRatio(b.startAt, dayStart)),
      endAngle: angleOfRatio(dayRatio(b.endAt, dayStart)),
      minutes: Math.floor((b.endAt - b.startAt) / MINUTE_MS)
    }))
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
  readonly dirIndex: number
}

export function rectsOverlap(a: Rect, b: Rect, pad = 0): boolean {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y
}

/**
 * Greedy placement with direction hysteresis: try previous direction first,
 * then right, left, below, above the anchor. Keeps labels on screen and away
 * from reserved areas and already placed labels.
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  bounds: Rect,
  reserved: readonly Rect[],
  margin = 6,
  preferredDirs?: ReadonlyMap<string, number>
): LabelPlacement[] {
  const placed: Rect[] = []
  const result: LabelPlacement[] = []
  const ordered = [...requests].sort((a, b) => a.priority - b.priority)
  for (const req of ordered) {
    const { anchorX: ax, anchorY: ay, gap, width: w, height: h } = req
    const candidates: readonly Rect[] = [
      { x: ax + gap + 8, y: ay - h / 2, w, h },
      { x: ax - gap - 8 - w, y: ay - h / 2, w, h },
      { x: ax - w / 2, y: ay + gap + 6, w, h },
      { x: ax - w / 2, y: ay - gap - 6 - h, w, h }
    ]
    const prev = preferredDirs?.get(req.key)
    const order =
      prev !== undefined && prev >= 0 && prev < 4
        ? [prev, 0, 1, 2, 3].filter((v, idx, arr) => arr.indexOf(v) === idx)
        : [0, 1, 2, 3]

    let chosen: Rect | undefined
    let chosenDir = 0
    for (const dirIndex of order) {
      const raw = candidates[dirIndex]!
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
        chosenDir = dirIndex
        break
      }
    }
    if (chosen) {
      placed.push(chosen)
      result.push({ key: req.key, x: chosen.x, y: chosen.y, visible: true, dirIndex: chosenDir })
    } else {
      result.push({ key: req.key, x: ax, y: ay, visible: false, dirIndex: prev ?? 0 })
    }
  }
  return result
}
