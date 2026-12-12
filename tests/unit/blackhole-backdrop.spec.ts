import { describe, expect, it, vi } from 'vitest'
import type { Display } from 'electron'
import { captureBackdrop, lensRegion } from '@main/blackhole-backdrop'

const mocks = vi.hoisted(() => ({
  grab: vi.fn(),
  getSources: vi.fn(),
  toPixels: vi.fn((_win, rect) => rect)
}))
vi.mock('@main/providers/local-media', () => ({ captureLensPatch: mocks.grab }))
vi.mock('electron', () => ({
  desktopCapturer: { getSources: mocks.getSources },
  screen: { dipToScreenRect: mocks.toPixels },
  systemPreferences: { getMediaAccessStatus: () => 'granted' }
}))

const bounds = { x: -1280, y: 120, width: 1280, height: 800 }
const display = { id: 42, scaleFactor: 2, bounds } as Display
const lens = { x: 1100.4, y: 185.5, radius: 285 }

describe('星云轨道桌面引力透镜', () => {
  it('裁切右上角与左下角，保留相对于当前屏幕的坐标', () => {
    expect(lensRegion(bounds, lens)).toEqual({ x: 815, y: 0, width: 465, height: 471 })
    expect(lensRegion(bounds, { x: 160, y: 620, radius: 200 }))
      .toEqual({ x: 0, y: 420, width: 360, height: 380 })
  })

  it('按显示器 ID 选择桌面，并按实际截图分辨率裁切', async () => {
    const crop = vi.fn(() => ({ toDataURL: () => 'data:image/png;base64,AA==' }))
    mocks.grab.mockResolvedValue(null)
    mocks.getSources.mockResolvedValue([
      { display_id: '1' },
      { display_id: '42', thumbnail: { isEmpty: () => false, getSize: () => ({ width: 1920, height: 1200 }), crop } }
    ])
    const patch = await captureBackdrop(display, lens)
    if (process.platform === 'win32') {
      expect(mocks.toPixels).toHaveBeenCalledWith(null, { x: -465, y: 120, width: 465, height: 471 })
    }
    expect(crop).toHaveBeenCalledWith({ x: 1223, y: 0, width: 697, height: 707 })
    expect(patch).toEqual({ ...lensRegion(bounds, lens), dataUrl: 'data:image/png;base64,AA==' })
  })

  it('屏幕不匹配或截图失败时不提供背景', async () => {
    mocks.grab.mockResolvedValue(null)
    mocks.getSources.mockResolvedValueOnce([{ display_id: '1' }]).mockRejectedValueOnce(new Error('denied'))
    expect(await captureBackdrop(display, lens)).toBeNull()
    expect(await captureBackdrop(display, lens)).toBeNull()
  })
})
