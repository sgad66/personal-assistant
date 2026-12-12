import type { WebContents } from 'electron'

export function isAppNavigation(target: string, appUrl: string | undefined): boolean {
  if (!appUrl) return false
  try {
    const destination = new URL(target)
    const source = new URL(appUrl)
    if (destination.username || destination.password) return false
    if (source.protocol === 'file:') {
      return destination.protocol === 'file:' &&
        destination.host === source.host && destination.pathname === source.pathname
    }
    return (source.protocol === 'http:' || source.protocol === 'https:') &&
      destination.protocol === source.protocol && destination.origin === source.origin
  } catch {
    return false
  }
}

export function protectWindowNavigation(contents: WebContents, appUrl?: string): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const preventExternal = (event: { url: string; preventDefault(): void }): void => {
    if (!isAppNavigation(event.url, appUrl)) event.preventDefault()
  }
  contents.on('will-navigate', preventExternal)
  contents.on('will-redirect', preventExternal)
}
