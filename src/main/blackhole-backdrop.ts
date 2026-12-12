import { desktopCapturer, systemPreferences, type Display, type NativeImage } from 'electron'

export interface LensBounds {
  x: number
  y: number
  radius: number
}

// Start while the transparent window is loading. Never let a slow capture block the shortcut.
export async function captureBackdrop(display: Display): Promise<NativeImage | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      return null
    }
    const { width, height } = display.bounds
    const scale = Math.min(display.scaleFactor, 2)
    const sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) }
      }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 350) })
    ])
    const image = sources?.find(source => source.display_id === String(display.id))?.thumbnail
    return image && !image.isEmpty() ? image : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// The renderer measures the text and places the hole. Only send the pixels around that point.
export function cropBackdrop(image: NativeImage, display: Display, lens: LensBounds) {
  const size = image.getSize()
  const sx = size.width / display.bounds.width
  const sy = size.height / display.bounds.height
  const { x, y, radius } = lens
  const left = Math.max(0, Math.floor((x - radius) * sx))
  const top = Math.max(0, Math.floor((y - radius) * sy))
  const width = Math.min(size.width, Math.ceil((x + radius) * sx)) - left
  const height = Math.min(size.height, Math.ceil((y + radius) * sy)) - top
  if (width <= 0 || height <= 0) return null
  const patch = image.crop({ x: left, y: top, width, height })
  return {
    dataUrl: patch.toDataURL(),
    x: left / sx, y: top / sy, width: width / sx, height: height / sy
  }
}
