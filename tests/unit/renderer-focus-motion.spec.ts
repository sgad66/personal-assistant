import { expect, it } from 'vitest'
import { drawTrailGrass } from '@renderer/focus/trail-grass'

type Point = [number, number]

// Capture the actual paths without requiring a native canvas in the unit runner.
function trace(time: number) {
  const roots: Point[] = []
  const tips: Point[] = []
  const brush = {
    globalAlpha: 1,
    save() {}, restore() {}, beginPath() {}, stroke() {}, ellipse() {}, fill() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    moveTo(x: number, y: number) { roots.push([x, y]) },
    quadraticCurveTo(_x: number, _y: number, x: number, y: number) { tips.push([x, y]) }
  }
  drawTrailGrass(brush as unknown as CanvasRenderingContext2D, time)
  return { roots, tips }
}

it('anchors the grass outside the footpath and rocks while wind moves the tips', () => {
  const still = trace(0)
  const gust = trace(1.5)
  expect(still.roots.length).toBeGreaterThan(0)
  expect(gust.roots).toEqual(still.roots)
  expect(gust.tips).not.toEqual(still.tips)
  expect(trace(1.5)).toEqual(gust)
  // The two areas of trail.webp where the old rows crossed bare ground.
  for (const [x, y] of still.roots) {
    expect(x > 1200 && x < 1410 && y > 817).toBe(false)
    expect(x > 1430 && x < 1550 && y > 710 && y < 820).toBe(false)
  }
})
