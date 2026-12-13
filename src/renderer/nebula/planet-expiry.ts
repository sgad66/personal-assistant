import { MINUTE_MS, clamp, easeOutCubic, lerp, orbitPoint, project, type Camera, type PlanetModel, type Viewport } from './orbit-math'

const COLLAPSE_MS = 300
export const EXPIRY_MS = 850

export function hasExpired(planet: PlanetModel, now: number, isToday: boolean): boolean {
  return isToday && !planet.sample && now >= planet.endAt
}

/** Keep the original orbital lanes and the outgoing label until its last frame. */
export function planetTimeline(planets: readonly PlanetModel[], now: number, isToday: boolean, reduced: boolean) {
  const active: PlanetModel[] = []
  const visible: PlanetModel[] = []
  let refreshAt = now - (now % MINUTE_MS) + MINUTE_MS
  for (const planet of planets) {
    if (hasExpired(planet, now, isToday)) {
      const removeAt = planet.endAt + EXPIRY_MS
      if (!reduced && now < removeAt) {
        visible.push(planet)
        refreshAt = Math.min(refreshAt, removeAt)
      }
      continue
    }
    if (isToday && planet.startAt > now) refreshAt = Math.min(refreshAt, planet.startAt)
    if (isToday && planet.endAt > now) refreshAt = Math.min(refreshAt, planet.endAt)
    active.push(planet)
    visible.push(planet)
  }
  return { active, visible, refreshAt }
}

// CSS ease-in, cubic-bezier(.42, 0, 1, 1). Invert its x coordinate for the canvas clock.
function easeIn(t: number): number {
  let u = t
  for (let i = 0; i < 5 && u < 1; i++) {
    const x = u * (1.26 + u * (0.48 - 0.74 * u))
    u = clamp(u - (x - t) / (1.26 + u * (0.96 - 2.22 * u)), 0, 1)
  }
  return u * u * (3 - 2 * u)
}

export function expiryFrame(elapsed: number) {
  const charge = clamp(elapsed / COLLAPSE_MS, 0, 1)
  const collapse = easeIn(charge)
  const pulse = clamp((elapsed - COLLAPSE_MS) / (EXPIRY_MS - COLLAPSE_MS), 0, 1)
  return {
    collapse,
    scale: lerp(1, 0.82, collapse),
    absorb: charge * charge * (3 - 2 * charge),
    bodyAlpha: 1 - easeOutCubic(clamp((elapsed - COLLAPSE_MS) / 115, 0, 1)),
    pulse,
    ringScale: lerp(0.82, 2.2, easeOutCubic(pulse))
  }
}

export type ExpiryFrame = ReturnType<typeof expiryFrame>

/** Increasing time in screen space, including perspective foreshortening off-axis. */
export function projectedTangent(planet: PlanetModel, camera: Camera, viewport: Viewport): number {
  const a = project(orbitPoint(planet.angle - 0.001, planet.orbitRadius), camera, viewport)
  const b = project(orbitPoint(planet.angle + 0.001, planet.orbitRadius), camera, viewport)
  return Math.atan2(b.y - a.y, b.x - a.x)
}
