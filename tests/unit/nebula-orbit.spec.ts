import { describe, expect, it } from 'vitest'
import {
  DAY_MS,
  anchorPlanetKey,
  buildPlanets,
  makeViewport,
  orbitPoint,
  placeLabels,
  presetCamera,
  project,
  rectsOverlap,
  type PlanetSource
} from '@renderer/nebula/orbit-math'

const DAY = new Date(2026, 11, 11).getTime()
const at = (h: number, m = 0): number => DAY + (h * 60 + m) * 60_000

const SOURCES: PlanetSource[] = [
  { key: 'a', title: '数据结构', startAt: at(8, 30), endAt: at(10, 5) },
  { key: 'b', title: '午餐', startAt: at(12), endAt: at(12, 50) },
  { key: 'c', title: '实验课', startAt: at(14), endAt: at(16, 30) },
  { key: 'd', title: '跑步', startAt: at(18), endAt: at(18, 45) }
]

describe('orbit geometry', () => {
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

  it('makes longer events bigger and gives neighbours different gem colours', () => {
    const planets = buildPlanets(SOURCES, DAY, at(7))
    const lunch = planets.find((p) => p.key === 'b')!
    const lab = planets.find((p) => p.key === 'c')!
    expect(lab.size).toBeGreaterThan(lunch.size)
    expect(new Set(planets.map((p) => p.hue.name)).size).toBe(planets.length)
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

  it('projects with perspective: the side of the orbit facing the camera is nearer and larger', () => {
    const viewport = makeViewport(1280, 820)
    const nowAngle = (at(13) - DAY) / DAY_MS * Math.PI * 2
    const camera = presetCamera('default', nowAngle)
    const near = project(orbitPoint(camera.yaw), camera, viewport)
    const far = project(orbitPoint(camera.yaw + Math.PI), camera, viewport)
    expect(near.depth).toBeLessThan(far.depth)
    expect(near.scale).toBeGreaterThan(far.scale)
    expect(near.y).toBeGreaterThan(viewport.cy)
    expect(far.y).toBeLessThan(viewport.cy)
  })
})

describe('label placement', () => {
  it('keeps labels on screen, off reserved areas and off each other', () => {
    const bounds = { x: 0, y: 0, w: 400, h: 300 }
    const reserved = [{ x: 150, y: 100, w: 100, h: 100 }]
    const placements = placeLabels(
      [
        { key: 'edge', anchorX: 395, anchorY: 150, gap: 10, width: 80, height: 24, priority: 0 },
        { key: 'twin-1', anchorX: 60, anchorY: 60, gap: 10, width: 80, height: 24, priority: 1 },
        { key: 'twin-2', anchorX: 62, anchorY: 62, gap: 10, width: 80, height: 24, priority: 2 }
      ],
      bounds,
      reserved
    )
    const rects = placements.filter((p) => p.visible).map((p) => ({ x: p.x, y: p.y, w: 80, h: 24 }))
    expect(rects).toHaveLength(3)
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.x + rect.w).toBeLessThanOrEqual(400)
      expect(rectsOverlap(rect, reserved[0]!)).toBe(false)
    }
    expect(rectsOverlap(rects[1]!, rects[2]!)).toBe(false)
  })
})
