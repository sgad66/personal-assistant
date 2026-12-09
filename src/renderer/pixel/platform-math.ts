export interface PlatformBounds {
  readonly left: number
  readonly right: number
  readonly top: number
}

/** Minimum horizontal inset (in pixel-grid units) so a sprite's feet stay cleanly on the platform ledge. */
export function footMarginOf(spriteWidth: number): number {
  if (!Number.isFinite(spriteWidth) || spriteWidth <= 0) return 0
  return Math.max(2, Math.min(5, Math.floor(spriteWidth * 0.25)))
}

/** Usable horizontal center-X span `[minX, maxX]` on a platform for a sprite of `spriteWidth`. */
export function usableSpanOf(
  platform: PlatformBounds,
  spriteWidth: number
): { readonly minX: number; readonly maxX: number } {
  const margin = footMarginOf(spriteWidth)
  const width = platform.right - platform.left
  if (width <= margin * 2 + 2) {
    const mid = (platform.left + platform.right) * 0.5
    return { minX: mid, maxX: mid }
  }
  return {
    minX: platform.left + margin,
    maxX: platform.right - margin
  }
}

/** Clamps sprite center-X so its feet stay within the platform's usable top edge. */
export function clampToPlatform(x: number, platform: PlatformBounds, spriteWidth: number): number {
  const { minX, maxX } = usableSpanOf(platform, spriteWidth)
  return Math.max(minX, Math.min(maxX, x))
}

/** Returns true when `(x, y)` is actively supported on `platform.top` within tolerances. */
export function isSupportedOnPlatform(
  x: number,
  y: number,
  platform: PlatformBounds,
  spriteWidth: number,
  yTolerance = 2.5
): boolean {
  const { minX, maxX } = usableSpanOf(platform, spriteWidth)
  return x >= minX - 1 && x <= maxX + 1 && Math.abs(y - platform.top) <= yTolerance
}

/**
 * Finds the highest platform crossed while falling downward from `prevY` to `nextY`.
 * Returns `null` if no platform catches the sprite along `[prevY, nextY]`.
 */
export function findLandingPlatform<T extends PlatformBounds>(
  x: number,
  prevY: number,
  nextY: number,
  spriteWidth: number,
  platforms: readonly T[]
): T | null {
  if (nextY < prevY) return null
  let best: T | null = null
  for (const p of platforms) {
    const { minX, maxX } = usableSpanOf(p, spriteWidth)
    if (x < minX || x > maxX) continue
    if (prevY <= p.top + 2 && nextY >= p.top - 1) {
      if (!best || p.top < best.top) {
        best = p
      }
    }
  }
  return best
}

/**
 * Finds the nearest platform for snapping when releasing a dragged sprite (or showing a landing guide).
 * Returns `null` when no platform edge is within `maxDistY`.
 */
export function findDropSnapPlatform<T extends PlatformBounds>(
  x: number,
  y: number,
  spriteWidth: number,
  platforms: readonly T[],
  maxDistY = 14
): T | null {
  let best: T | null = null
  let bestDy = maxDistY + 0.001
  for (const p of platforms) {
    const { minX, maxX } = usableSpanOf(p, spriteWidth)
    if (x < minX - 2 || x > maxX + 2) continue
    const dy = Math.abs(y - p.top)
    if (dy <= maxDistY && dy < bestDy) {
      bestDy = dy
      best = p
    }
  }
  return best
}
