import { describe, expect, it } from 'vitest'
import { dustLight, dustTravel, expiryFrame, planetTimeline, projectedTangent } from '@renderer/nebula/planet-expiry'
import {
  DAY_MS,
  anchorPlanetKey,
  angleFromOrbitXZ,
  angleToDayTimestamp,
  buildPlanets,
  classifyCategory,
  computeOrbitGaps,
  makeViewport,
  orbitPoint,
  placeLabels,
  presetCamera,
  project,
  rectsOverlap,
  screenToOrbitPlane,
  type PlanetSource
} from '@renderer/nebula/orbit-math'

const DAY = new Date(2026, 11, 11).getTime()
const at = (h: number, m = 0): number => DAY + (h * 60 + m) * 60_000

const SOURCES: PlanetSource[] = [
  { key: 'a', title: '数据结构课', startAt: at(8, 30), endAt: at(10, 5), isRecurring: true },
  { key: 'b', title: '午餐', startAt: at(12), endAt: at(12, 50) },
  { key: 'c', title: '项目周会评审', startAt: at(14), endAt: at(16, 30), linkedGoalTitle: 'Q4 交付' },
  { key: 'd', title: '打绝区零', startAt: at(21), endAt: at(22) }
]

describe('orbit geometry & semantics', () => {
  it('places a planet at the angle of its time of day', () => {
    const planets = buildPlanets(SOURCES, DAY, at(13))
    const noon = planets.find((p) => p.key === 'b')!
    expect(noon.angle).toBeCloseTo(Math.PI, 5)
  })

  it('marks past / next / future and orbits loose chores around the next planet', () => {
    const planets = buildPlanets(SOURCES, DAY, at(13))
    expect(planets.map((p) => p.state)).toEqual(['past', 'past', 'next', 'future'])
    expect(anchorPlanetKey(planets)).toBe('c')
    const during = buildPlanets(SOURCES, DAY, at(15))
    expect(during.find((p) => p.key === 'c')!.state).toBe('current')
    expect(anchorPlanetKey(buildPlanets(SOURCES, DAY, at(23)))).toBe('d')
  })

  it('assigns semantic category hues and purposeful rings (goal / recurring / none)', () => {
    expect(classifyCategory('项目周会评审')).toBe('work')
    expect(classifyCategory('数据结构课')).toBe('study')
    expect(classifyCategory('傍晚跑步', '东操场')).toBe('life')
    expect(classifyCategory('打绝区零')).toBe('play')

    const planets = buildPlanets(SOURCES, DAY, at(7))
    const study = planets.find((p) => p.key === 'a')!
    const life = planets.find((p) => p.key === 'b')!
    const work = planets.find((p) => p.key === 'c')!
    const play = planets.find((p) => p.key === 'd')!

    expect(work.size).toBeGreaterThan(life.size)
    expect(new Set([study.hue.name, life.hue.name, work.hue.name, play.hue.name]).size).toBe(4)
    expect(study.ringKind).toBe('recurring')
    expect(study.hasRing).toBe(true)
    expect(work.ringKind).toBe('goal')
    expect(work.hasRing).toBe(true)
    expect(life.ringKind).toBe('none')
    expect(life.hasRing).toBe(false)
  })

  it('pushes planets at the same minute onto separate lanes', () => {
    const planets = buildPlanets(
      [
        { key: 'x', title: 'A', startAt: at(9), endAt: at(10) },
        { key: 'y', title: 'B', startAt: at(9), endAt: at(10) }
      ],
      DAY,
      at(7)
    )
    expect(planets[0]!.orbitRadius).not.toBe(planets[1]!.orbitRadius)
  })

  it('projects with perspective and inverts screen points onto the orbital plane accurately', () => {
    const viewport = makeViewport(1280, 820)
    const nowAngle = ((at(13) - DAY) / DAY_MS) * Math.PI * 2
    const camera = presetCamera('default', nowAngle)
    const near = project(orbitPoint(camera.yaw), camera, viewport)
    const far = project(orbitPoint(camera.yaw + Math.PI), camera, viewport)
    expect(near.depth).toBeLessThan(far.depth)
    expect(near.scale).toBeGreaterThan(far.scale)
    expect(near.y).toBeGreaterThan(viewport.cy)
    expect(far.y).toBeLessThan(viewport.cy)

    // Round-trip screenToOrbitPlane check at 15:30
    const targetAngle = ((at(15, 30) - DAY) / DAY_MS) * Math.PI * 2
    const worldPt = orbitPoint(targetAngle, 1)
    const screenPt = project(worldPt, camera, viewport)
    const unprojected = screenToOrbitPlane(screenPt.x, screenPt.y, camera, viewport)!
    expect(unprojected).not.toBeNull()
    expect(unprojected.x).toBeCloseTo(worldPt.x, 4)
    expect(unprojected.y).toBe(0)
    expect(unprojected.z).toBeCloseTo(worldPt.z, 4)

    const recoveredAngle = angleFromOrbitXZ(unprojected.x, unprojected.z)
    expect(angleToDayTimestamp(recoveredAngle, DAY, 15)).toBe(at(15, 30))
  })

  it('computes free orbit gaps between scheduled planets', () => {
    const planets = buildPlanets(SOURCES, DAY, at(13))
    const gaps = computeOrbitGaps(planets, DAY, at(13), true, 30)
    expect(gaps.length).toBeGreaterThanOrEqual(2)
    // Between 13:00 and 14:00 (60m) and between 16:30 and 21:00 (270m)
    expect(gaps.some((g) => g.startAt === at(13) && g.endAt === at(14))).toBe(true)
    expect(gaps.some((g) => g.startAt === at(16, 30) && g.endAt === at(21))).toBe(true)
  })

  it('frames the entire outer asteroid belt cleanly inside a 1180x820 viewport', () => {
    const viewport = makeViewport(1180, 820)
    const camera = presetCamera('default', 0.4)
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2
      const pt = project(orbitPoint(angle, 1.32), camera, viewport)
      expect(pt).not.toBeNull()
      expect(pt!.x).toBeGreaterThanOrEqual(40)
      expect(pt!.x).toBeLessThanOrEqual(1140)
      expect(pt!.y).toBeGreaterThanOrEqual(60)
      expect(pt!.y).toBeLessThanOrEqual(740)
    }
  })
})

describe('planet expiry', () => {
  const end = at(10, 5) + 1234
  const sources = [{ ...SOURCES[0]!, endAt: end }, ...SOURCES.slice(1)]
  const timeline = (now: number, reduced = false) => planetTimeline(buildPlanets(sources, DAY, now), now, true, reduced)

  it('schedules the exact end, keeps the label for 850ms and advances the satellite anchor', () => {
    expect(timeline(end - 1).refreshAt).toBe(end)
    expect(anchorPlanetKey(timeline(end - 1).active)).toBe('a')
    const exit = timeline(end)
    expect(anchorPlanetKey(exit.active)).toBe('b')
    expect(exit.visible[0]?.key).toBe('a')
    expect(exit.refreshAt).toBe(end + 850)
    expect(timeline(end + 849).visible).toHaveLength(4)
    expect(timeline(end + 850).visible).toEqual(exit.active)
    expect(timeline(end, true).visible).toEqual(exit.active)
    expect(timeline(at(23)).visible).toEqual([])
  })

  it('keeps only a canvas afterglow past the ring, skipping it for reduced motion', () => {
    expect(timeline(end + 849).canvas).toEqual(timeline(end + 849).visible)
    const trail = timeline(end + 850)
    expect(trail.visible).toEqual(trail.active)
    expect(trail.canvas.map(p => p.key).sort()).toEqual(timeline(end).canvas.map(p => p.key).sort())
    expect(trail.refreshAt).toBe(end + 1600)
    expect(timeline(end + 1599).canvas).toEqual(trail.canvas)
    expect(timeline(end + 1600).canvas).toEqual(trail.active)
    expect(timeline(end + 900, true).canvas).toEqual(trail.active)
  })

  it('preserves past dates, sample planets and the lanes of overlapping events', () => {
    const history = buildPlanets(SOURCES, DAY, DAY + DAY_MS, false)
    expect(planetTimeline(history, DAY + DAY_MS, false, false).active).toEqual(history)
    const pair = buildPlanets([sources[0]!, { ...sources[0]!, sample: true, key: 'sample' }], DAY, at(11))
    expect(planetTimeline(pair, at(11), true, false).visible).toEqual([pair[1]])
    expect(pair[1]?.orbitRadius).not.toBe(pair[0]?.orbitRadius)
  })

  it('eases in for 300ms, then expands the pulse to 2.2 diameters by 850ms', () => {
    expect(expiryFrame(0)).toMatchObject({ scale: 1, absorb: 0, collapse: 0, pulse: 0 })
    expect(expiryFrame(150).collapse).toBeCloseTo(0.31536, 4)
    expect(expiryFrame(299).absorb).toBeLessThan(1)
    expect(expiryFrame(300)).toMatchObject({ scale: 0.82, absorb: 1, ringScale: 0.82, pulse: 0 })
    expect(expiryFrame(575)).toMatchObject({ pulse: 0.5, bodyAlpha: 0 })
    expect(expiryFrame(575).ringScale).toBeGreaterThan(0.82)
    expect(expiryFrame(850)).toMatchObject({ ringScale: 2.2, pulse: 1, bodyAlpha: 0 })
  })

  it('separates peak core, flare and ring brightness and clears all three by 850ms', () => {
    expect(expiryFrame(0)).toMatchObject({ core: 0, flare: 0, ringAlpha: 0 })
    expect(expiryFrame(300).core).toBe(1)
    expect(expiryFrame(300).flare).toBeLessThan(expiryFrame(336).flare)
    expect(expiryFrame(336).ringAlpha).toBeLessThan(expiryFrame(395).ringAlpha)
    expect(expiryFrame(560)).toMatchObject({ core: 0, flare: 0 })
    expect(expiryFrame(560).ringAlpha).toBeGreaterThan(0.5)
    expect(expiryFrame(850)).toMatchObject({ core: 0, flare: 0, ringAlpha: 0 })
  })

  it('launches quickly, coasts beyond the ring and limits close-up travel', () => {
    const reach = (ms: number) => dustTravel(20, expiryFrame(ms).dust)
    expect(reach(300)).toBe(0)
    expect(reach(850)).toBeGreaterThan(20 * 3.1)
    expect(reach(950)).toBeGreaterThan(reach(1600) / 2)
    expect(reach(1600)).toBeCloseTo(20 * 7.4)
    expect(reach(1900)).toBe(reach(1600))
    expect(dustTravel(100, 1)).toBe(250)
  })

  it('lights the dust promptly and leaves only three glints before it fades out', () => {
    const atTime = (ms: number) => Array.from({ length: 16 }, (_, i) => dustLight(expiryFrame(ms).dust, i))
    expect(atTime(300).every(dust => dust.opacity === 0)).toBe(true)
    const early = atTime(325).filter(dust => dust.opacity > 0)
    expect(early.length).toBeGreaterThan(0)
    expect(early.length).toBeLessThan(16)
    expect(atTime(425).every(dust => dust.opacity === 1)).toBe(true)
    expect(atTime(850).every(dust => dust.opacity > 0.8)).toBe(true)
    expect(atTime(1300).filter(dust => dust.opacity > 0.6)).toHaveLength(3)
    expect(atTime(1550).filter(dust => dust.opacity > 0)).toHaveLength(3)
    expect(atTime(1600).every(dust => dust.opacity === 0)).toBe(true)
  })

  it.each(['default', 'top', 'side'] as const)('drifts along increasing time in the %s view', (view) => {
    const vp = makeViewport(1147, 738)
    const camera = presetCamera(view, 1.5)
    for (const planet of buildPlanets(sources, DAY, end)) {
      const tangent = projectedTangent(planet, camera, vp)
      const p = project(orbitPoint(planet.angle, planet.orbitRadius), camera, vp)
      const q = project(orbitPoint(planet.angle + 0.00001, planet.orbitRadius), camera, vp)
      const forward = Math.atan2(q.y - p.y, q.x - p.x)
      expect(Math.cos(tangent - forward)).toBeCloseTo(1, 7)
    }
  })
})

describe('label placement', () => {
  it('keeps labels on screen, off reserved areas, and honors direction hysteresis', () => {
    const bounds = { x: 0, y: 0, w: 400, h: 300 }
    const reserved = [{ x: 150, y: 100, w: 100, h: 100 }]
    const preferred = new Map<string, number>([['twin-1', 2]])
    const placements = placeLabels(
      [
        { key: 'edge', anchorX: 395, anchorY: 150, gap: 10, width: 80, height: 24, priority: 0 },
        { key: 'twin-1', anchorX: 60, anchorY: 60, gap: 10, width: 80, height: 24, priority: 1 },
        { key: 'twin-2', anchorX: 62, anchorY: 62, gap: 10, width: 80, height: 24, priority: 2 }
      ],
      bounds,
      reserved,
      6,
      preferred
    )
    const rects = placements.filter((p) => p.visible).map((p) => ({ x: p.x, y: p.y, w: 80, h: 24 }))
    expect(rects).toHaveLength(3)
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.x + rect.w).toBeLessThanOrEqual(400)
      expect(rectsOverlap(rect, reserved[0]!)).toBe(false)
    }
    expect(rectsOverlap(rects[1]!, rects[2]!)).toBe(false)
    expect(placements.find((p) => p.key === 'twin-1')?.dirIndex).toBe(2)
  })
})
