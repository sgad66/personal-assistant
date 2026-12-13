import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { Brush, Part, Point } from '@renderer/focus/companion-art'
import { cupPosition, type DeskScene } from '@renderer/focus/desk'
import { gesture, restAfter } from '@renderer/focus/gesture'
import { drawReader } from '@renderer/focus/reader'

type Arm = { shoulder: Point; elbow: Point; wrist: Point }
const trace = vi.hoisted(() => ({ arms: [] as Arm[], layers: [] as string[] }))

// Intercept the last step only. Exercise real grip transitions, page curvature,
// inverse kinematics and drawing order without requiring a GPU or image decode.
vi.mock('@renderer/focus/companion-art', async importOriginal => ({
  ...await importOriginal<typeof import('@renderer/focus/companion-art')>(),
  part(_: Brush, _art: unknown, id: Part) { trace.layers.push(id) },
  sleevesAt(_: Brush, _art: unknown, _space: boolean, shoulder: Point, elbow: Point, wrist: Point) {
    trace.arms.push({ shoulder, elbow, wrist })
  }
}))

const noop = () => {}
const gradient = () => ({ addColorStop: noop })
const ctx = new Proxy({
  createLinearGradient: gradient, createRadialGradient: gradient,
  drawImage() { trace.layers.push('chair') },
  setLineDash(dashes: number[]) { if (!dashes.length) trace.layers.push('page') }
}, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as Brush

beforeAll(() => vi.stubGlobal('Path2D', class {}))
afterAll(() => vi.unstubAllGlobals())

function draw(scene: DeskScene, space: boolean, t: number, finish = 0) {
  trace.arms = []
  trace.layers = []
  drawReader(ctx, {}, {} as HTMLImageElement, scene, space, gesture(scene, t, .27, finish), t, .43)
  return trace.layers
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

it.each(['library', 'study', 'code', 'cafe', 'studio'] as const)(
  'keeps the %s arm lengths and movement continuous through work, release and stretch', scene => {
    let minNear = Infinity, maxUpper = 0, maxLower = 0, elbowStep = 0, wristStep = 0, invalid = 0
    for (const space of [false, true]) {
      // Exercise expiry during a normal pose, a reach, a lift and a return.
      for (const bell of [0, 1.4, 3.3, 4.76, 6, 7.89, 12.6]) {
        let last: Arm[] = []
        for (let i = 0; i <= (bell ? restAfter : 16) * 60; i++) {
          const layers = draw(scene, space, bell || i / 60, bell ? i / 60 : 0)
          if (trace.arms.length !== 2) invalid++
          if (scene === 'code' && layers.filter(x => ['mug', 'grasp', 'sip'].includes(x)).length !== 1) invalid++
          trace.arms.forEach(({ shoulder, elbow, wrist }, j) => {
            if (j === 1) minNear = Math.min(minNear, distance(shoulder, elbow), distance(elbow, wrist))
            maxUpper = Math.max(maxUpper, distance(shoulder, elbow))
            maxLower = Math.max(maxLower, distance(elbow, wrist))
            if (!last[j]) return
            elbowStep = Math.max(elbowStep, distance(elbow, last[j].elbow))
            wristStep = Math.max(wristStep, distance(wrist, last[j].wrist))
          })
          last = trace.arms
        }
      }
      const hands = draw(scene, space, 6, 2.92).filter(id => ['open', 'pencil', 'brush', 'grasp', 'sip', 'hold'].includes(id))
      expect(hands).toEqual(['open', 'open'])
    }
    expect(invalid).toBe(0)
    // Lengths are projected source pixels in the 1672 × 941 illustration.
    expect(minNear).toBeGreaterThan(50)
    expect(maxUpper).toBeLessThan(156)
    expect(maxLower).toBeLessThan(140)
    expect(elbowStep).toBeLessThan(20)
    expect(wristStep).toBeLessThan(22)
  })

it.each(['library', 'study'] as const)('draws the %s page between the supporting hand and the pinching fingers', scene => {
  expect(draw(scene, false, 6)).toEqual(['notebook', 'hand', 'page', 'hoodie', 'head', 'hold', 'chair'])
  expect(draw(scene, true, 6)).toEqual(['book', 'hand', 'page', 'suit', 'head', 'hold'])
})

it('tilts the cup only at the lips and keeps the near grip in front of the face', () => {
  const mouth = { x: 211, y: 551 }
  for (const space of [false, true]) {
    for (const t of [3.8, 4.1, 5.5, 5.9, 6.3, 6.8, 7.5, 8.6, 9.2]) {
      for (const finish of [0, .08, .21, .52, .85, 1.3]) {
        const g = gesture('code', t, .4, finish)
        const cup = cupPosition(g, space, mouth)
        if (cup.angle !== 0) expect(distance(cup, mouth)).toBeCloseTo(0)
        if (g.cup > 0) expect(g.reach).toBe(1)
        if (g.reach < 1) expect(cup.x).toBe(cup.base)
      }
    }
    const layers = draw('code', space, 6.3)
    expect(layers.indexOf('farKeys')).toBeLessThan(layers.indexOf('head'))
    expect(layers.indexOf('sip')).toBeGreaterThan(layers.indexOf('head'))
    if (!space) expect(layers.at(-1)).toBe('chair')
  }
})
