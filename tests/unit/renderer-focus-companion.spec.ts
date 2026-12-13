import { expect, it } from 'vitest'
import { drawCompanion } from '@renderer/focus/companion'
import type { FocusScene } from '@renderer/focus/scenes'

const activities = ['library', 'code', 'study', 'trail', 'cafe', 'studio'] as const

// Compare visible pixels, including occlusion, without depending on native canvas bindings.
function render(activity: FocusScene, time: number, progress: number): string {
  const pixels = Array<string>(88 * 64).fill('.')
  const canvas = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      if (![x, y, w, h].every(Number.isInteger) || x < -44 || y < -64 || x + w > 44 || y + h > 0 || !this.fillStyle) {
        throw new Error(`Invalid sprite rectangle at ${x},${y} of size ${w} × ${h}`)
      }
      for (let row = 0; row < h; row++) {
        const offset = (y + 64 + row) * 88 + x + 44
        pixels.fill(this.fillStyle, offset, offset + w)
      }
    }
  }
  drawCompanion(canvas as unknown as CanvasRenderingContext2D, activity, time, progress)
  return pixels.join('')
}

it('assigns a distinct activity to every scene', () => {
  expect(new Set(activities.map(activity => render(activity, 0, 0))).size).toBe(activities.length)
})

for (const activity of activities) {
  it(`animates ${activity} deterministically from supplied time and progress within the tile`, () => {
    const start = render(activity, 0, 0)
    const cycle = Array.from({ length: 60 }, (_, i) => render(activity, i / 10, 0))
    expect(new Set(cycle).size).toBeGreaterThan(1)
    expect(render(activity, 0, 1)).not.toBe(start)
    expect(render(activity, 0, 0)).toBe(start)
  })
}
