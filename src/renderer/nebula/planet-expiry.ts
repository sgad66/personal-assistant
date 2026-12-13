import { MINUTE_MS, clamp, easeOutCubic, lerp, orbitPoint, project, type Camera, type PlanetModel, type Viewport } from './orbit-math'

const COLLAPSE_MS = 300
export const EXPIRY_MS = 850
export const DUST_END_MS = 1600

export function hasExpired(planet: PlanetModel, now: number, isToday: boolean): boolean {
  return isToday && !planet.sample && now >= planet.endAt
}

/** After the ring fades, only the canvas needs the original orbital lane. */
export function planetTimeline(planets: readonly PlanetModel[], now: number, isToday: boolean, reduced: boolean) {
  const active: PlanetModel[] = []
  const visible: PlanetModel[] = []
  const afterglows: PlanetModel[] = []
  let refreshAt = now - (now % MINUTE_MS) + MINUTE_MS
  for (const planet of planets) {
    if (hasExpired(planet, now, isToday)) {
      if (reduced || now >= planet.endAt + DUST_END_MS) continue
      if (now < planet.endAt + EXPIRY_MS) {
        visible.push(planet)
        refreshAt = Math.min(refreshAt, planet.endAt + EXPIRY_MS)
      } else {
        afterglows.push(planet)
        refreshAt = Math.min(refreshAt, planet.endAt + DUST_END_MS)
      }
      continue
    }
    if (isToday && planet.startAt > now) refreshAt = Math.min(refreshAt, planet.startAt)
    if (isToday && planet.endAt > now) refreshAt = Math.min(refreshAt, planet.endAt)
    active.push(planet)
    visible.push(planet)
  }
  const canvas = afterglows.length ? visible.concat(afterglows) : visible
  return { active, visible, canvas, refreshAt }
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

function smoothstep(from: number, to: number, time: number): number {
  const t = clamp((time - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t)
}

export function expiryFrame(elapsed: number) {
  const charge = clamp(elapsed / COLLAPSE_MS, 0, 1)
  const collapse = easeIn(charge)
  const sinceRelease = elapsed - COLLAPSE_MS
  const pulse = clamp(sinceRelease / (EXPIRY_MS - COLLAPSE_MS), 0, 1)
  return {
    collapse,
    scale: lerp(1, 0.82, collapse),
    absorb: smoothstep(0, COLLAPSE_MS, elapsed),
    bodyAlpha: 1 - easeOutCubic(clamp(sinceRelease / 115, 0, 1)),
    // The core ignites just before release. The long flare peaks as the surface breaks up.
    core: collapse * collapse * (1 - smoothstep(0, 260, sinceRelease)),
    flare: smoothstep(-45, 36, sinceRelease) * (1 - smoothstep(36, 240, sinceRelease)),
    ringAlpha: sinceRelease < 0 ? 0 :
      (0.38 + 0.62 * smoothstep(0, 60, sinceRelease)) * (1 - smoothstep(95, EXPIRY_MS - COLLAPSE_MS, sinceRelease)),
    pulse,
    dust: clamp(sinceRelease / (DUST_END_MS - COLLAPSE_MS), 0, 1),
    ringScale: lerp(0.82, 2.2, easeOutCubic(pulse))
  }
}

/** A quick launch and a slow coast, with a bounded reach in close-up views. */
export function dustTravel(radius: number, progress: number): number {
  return clamp(radius * 7.4, 54, 250) * progress * (2 - progress)
}

/** Stagger the glints without accumulating frame-to-frame randomness. */
export function dustLight(progress: number, index: number) {
  const bright = index % 6 === 0
  const delay = ((index * 7) % 16) * 0.0025
  const end = bright ? 1 : 0.69 + ((index * 5) % 13) * 0.022
  const life = clamp((progress - delay) / (end - delay), 0, 1)
  const glint = Math.sin(Math.PI * life) ** 2
  return {
    bright,
    opacity: smoothstep(0, 0.055, life) * (1 - smoothstep(bright ? 0.68 : 0.5, 1, life)),
    glint: glint * (0.65 + 0.35 * Math.cos(life * 14 + index * 2.4))
  }
}

export type ExpiryFrame = ReturnType<typeof expiryFrame>

/** Increasing time in screen space, including perspective foreshortening off-axis. */
export function projectedTangent(planet: PlanetModel, camera: Camera, viewport: Viewport): number {
  const a = project(orbitPoint(planet.angle - 0.001, planet.orbitRadius), camera, viewport)
  const b = project(orbitPoint(planet.angle + 0.001, planet.orbitRadius), camera, viewport)
  return Math.atan2(b.y - a.y, b.x - a.x)
}
