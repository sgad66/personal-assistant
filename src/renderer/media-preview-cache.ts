const localPreviewByTempPath = new Map<string, string>()
const remoteMediaPromiseById = new Map<string, Promise<string | null>>()

export function registerLocalMediaPreview(tempFilePath: string, objectUrl: string): void {
  if (!tempFilePath || !objectUrl) return
  localPreviewByTempPath.set(tempFilePath, objectUrl)
}

export function getLocalMediaPreview(tempFilePath: string): string | undefined {
  return localPreviewByTempPath.get(tempFilePath)
}

export function resolveMediaPreviewUrl(mediaId: string): Promise<string | null> {
  if (!mediaId) return Promise.resolve(null)
  if (mediaId.startsWith('local:')) {
    const tempPath = mediaId.slice('local:'.length)
    return Promise.resolve(localPreviewByTempPath.get(tempPath) ?? null)
  }

  const cached = remoteMediaPromiseById.get(mediaId)
  if (cached) return cached

  const loader = (async (): Promise<string | null> => {
    try {
      const res = await window.pa?.agent?.readMedia?.(mediaId)
      if (!res) return null
      const blob = new Blob([res.bytes], { type: res.mimeType })
      return URL.createObjectURL(blob)
    } catch {
      return null
    }
  })()

  remoteMediaPromiseById.set(mediaId, loader)
  return loader
}
