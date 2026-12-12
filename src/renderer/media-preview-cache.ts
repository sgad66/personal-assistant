const localPreviewByTempPath = new Map<string, string>()
const remoteMediaPromiseById = new Map<string, Promise<string | null>>()

export function registerLocalMediaPreview(tempFilePath: string, objectUrl: string): void {
  if (!tempFilePath || !objectUrl) return
  if (localPreviewByTempPath.get(tempFilePath) === objectUrl) return
  releaseLocalMediaPreview(tempFilePath)
  localPreviewByTempPath.set(tempFilePath, objectUrl)
}

export function releaseLocalMediaPreview(tempFilePath: string): void {
  const url = localPreviewByTempPath.get(tempFilePath)
  localPreviewByTempPath.delete(tempFilePath)
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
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
      if (!res) {
        remoteMediaPromiseById.delete(mediaId)
        return null
      }
      const blob = new Blob([res.bytes], { type: res.mimeType })
      return URL.createObjectURL(blob)
    } catch {
      remoteMediaPromiseById.delete(mediaId)
      return null
    }
  })()

  remoteMediaPromiseById.set(mediaId, loader)
  return loader
}

export function invalidateMediaPreview(mediaId: string): void {
  if (mediaId.startsWith('local:')) {
    releaseLocalMediaPreview(mediaId.slice('local:'.length))
    return
  }
  const existing = remoteMediaPromiseById.get(mediaId)
  if (!existing) return
  remoteMediaPromiseById.delete(mediaId)
  void existing.then((url) => {
    if (url && url.startsWith('blob:')) {
      URL.revokeObjectURL(url)
    }
  })
}

export function clearAllMediaPreviews(): void {
  for (const path of localPreviewByTempPath.keys()) {
    releaseLocalMediaPreview(path)
  }

  const pending = Array.from(remoteMediaPromiseById.values())
  remoteMediaPromiseById.clear()
  for (const promise of pending) {
    void promise.then((url) => {
      if (url && url.startsWith('blob:')) {
        URL.revokeObjectURL(url)
      }
    })
  }
}
