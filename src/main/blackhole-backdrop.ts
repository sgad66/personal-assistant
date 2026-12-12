import { desktopCapturer, screen, systemPreferences, type Display } from 'electron'
import { captureLensPatch } from './providers/local-media'

export interface LensBounds {
  x: number
  y: number
  radius: number
}

// Keep coordinates local to the overlay, even on displays with negative origins.
export function lensRegion(bounds: Electron.Rectangle, { x, y, radius }: LensBounds) {
  const left = Math.max(0, Math.floor(x - radius))
  const top = Math.max(0, Math.floor(y - radius))
  const width = Math.min(bounds.width, Math.ceil(x + radius)) - left
  const height = Math.min(bounds.height, Math.ceil(y + radius)) - top
  return { x: left, y: top, width, height }
}

export async function captureBackdrop(display: Display, lens: LensBounds) {
  const bounds = display.bounds
  const region = lensRegion(bounds, lens)
  if (region.width <= 0 || region.height <= 0) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // Electron can block the Windows main thread during screen enumeration.
    // Use the bundled media process to return just the patch, in physical pixels.
    if (process.platform === 'win32') {
      const rect = screen.dipToScreenRect(null, {
        ...region, x: bounds.x + region.x, y: bounds.y + region.y
      })
      const png = await captureLensPatch(rect)
      if (png) return { ...region, dataUrl: 'data:image/png;base64,' + png.toString('base64') }
    }
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      return null
    }
    const scale = Math.min(display.scaleFactor, 2)
    const sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale) }
      }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 350) })
    ])
    const image = sources?.find(source => source.display_id === String(display.id))?.thumbnail
    if (!image || image.isEmpty()) return null
    const size = image.getSize()
    const sx = size.width / bounds.width
    const sy = size.height / bounds.height
    const x = Math.round(region.x * sx)
    const y = Math.round(region.y * sy)
    const patch = image.crop({
      x, y,
      width: Math.round((region.x + region.width) * sx) - x,
      height: Math.round((region.y + region.height) * sy) - y
    })
    return { ...region, dataUrl: patch.toDataURL() }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
