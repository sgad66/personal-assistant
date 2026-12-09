import { createHash } from 'node:crypto'

export interface ScreenCaptureSample {
  readonly bytes: Buffer
  readonly mimeType: 'image/jpeg' | 'image/png'
  readonly hash: string
}

export type ScreenCaptureFn = () => Promise<ScreenCaptureSample | undefined>

/**
 * Captures the primary desktop screen via Electron's main-process desktopCapturer.
 * Works silently even when the app window is hidden or minimized to tray.
 */
export async function captureDesktopScreen(): Promise<ScreenCaptureSample | undefined> {
  const electron = await import('electron')
  const sources = await electron.desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 1600, height: 900 },
    fetchWindowIcons: false
  })
  const primary = sources[0]
  if (!primary) return undefined
  const thumb = primary.thumbnail
  if (thumb.isEmpty()) return undefined
  const bytes = thumb.toJPEG(85)
  if (bytes.byteLength === 0) return undefined

  // Compute a coarse thumbnail hash to ignore sub-pixel jitter while catching real screen changes.
  const tiny = thumb.resize({ width: 64, height: 36, quality: 'good' }).toBitmap()
  const hash = createHash('sha256').update(tiny).digest('hex')
  return {
    bytes,
    mimeType: 'image/jpeg',
    hash
  }
}
