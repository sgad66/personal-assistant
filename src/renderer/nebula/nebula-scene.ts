import { canvasFontFamily } from '../font-presets'
import {
  CATEGORY_HUES,
  DAY_MS,
  DEFAULT_DISTANCE,
  ORIGIN,
  angleFromOrbitXZ,
  angleOfRatio,
  angleToDayTimestamp,
  clamp,
  closeUpCamera,
  dayRatio,
  easeInCubic,
  easeOutCubic,
  easeOutQuint,
  hashString,
  isCompactViewport,
  lerp,
  lerpCamera,
  makeViewport,
  orbitPoint,
  placeLabels,
  presetCamera,
  project,
  rectsOverlap,
  screenToOrbitPlane,
  tiltedCirclePoint,
  type Camera,
  type LabelRequest,
  type OrbitGap,
  type PlanetCategory,
  type PlanetModel,
  type Projected,
  type Rect,
  type Vec3,
  type Viewport
} from './orbit-math'
import { DUST_END_MS, expiryFrame, hasExpired, projectedTangent, type ExpiryFrame } from './planet-expiry'
import { drawChargingRim, drawCoreFlare, drawOrbitGleam, drawTangentDust } from './planet-expiry-light'

export interface SceneSatellite {
  readonly id: string
  readonly title: string
  readonly planetKey: string
}

export interface SceneAsteroid {
  readonly id: string
  readonly title: string
  readonly estimatedMinutes?: number
  readonly category?: PlanetCategory
}

export interface SceneData {
  readonly planets: readonly PlanetModel[]
  readonly satellites: readonly SceneSatellite[]
  readonly asteroids: readonly SceneAsteroid[]
  readonly gaps: readonly OrbitGap[]
  readonly now: number
  readonly dayStart: number
  readonly isToday: boolean
}

export interface ReservedArea {
  readonly rect: Rect
  /** The clock/核心 area: planets crossing it are faded so the text stays readable. */
  readonly center?: boolean
}

export type AsteroidDragTarget =
  | { readonly kind: 'belt' }
  | { readonly kind: 'orbit'; readonly angle: number; readonly startAt: number }
  | { readonly kind: 'planet'; readonly planetKey: string; readonly planetTitle: string }

export interface AsteroidDragHud {
  readonly id: string
  readonly title: string
  readonly estimatedMinutes: number
  readonly x: number
  readonly y: number
  readonly target: AsteroidDragTarget
}

export interface SceneCallbacks {
  readonly onClickPlanet: (key: string) => void
  readonly onClickAsteroid: (id: string) => void
  readonly onBackgroundClick: () => void
  readonly onSatelliteDone: (id: string) => void
  readonly onAsteroidDone: (id: string) => void
  readonly onAsteroidDropToOrbit: (id: string, startAt: number) => void
  readonly onAsteroidDropToPlanet: (id: string, planetKey: string) => void
  readonly onAsteroidDragState?: (hud: AsteroidDragHud | null) => void
  readonly onViewCustomChange?: (custom: boolean) => void
  readonly onHoverPlanet?: (key: string | null) => void
  readonly getReservedAreas: () => readonly ReservedArea[]
}

export type ViewPreset = 'default' | 'top' | 'side'

interface StarDot {
  x: number
  y: number
  r: number
  layer: number
  phase: number
  speed: number
  tint: string
  flare: boolean
}

interface DustMote {
  p: Vec3
  r: number
  tint: string
}

interface BeltMote {
  readonly angle: number
  readonly radius: number
  readonly bobPhase: number
  readonly speed: number
  readonly r: number
  readonly tint: string
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  color: string
}

interface Flight {
  readonly start: number
  readonly from: Vec3
  readonly planetKey: string
}

interface AsteroidCaptureFlight {
  readonly start: number
  readonly from: Vec3
  readonly targetAngle: number
  readonly color: string
}

interface CompletionWave {
  readonly planetKey: string
  readonly start: number
}

interface SatScreen {
  readonly id: string
  readonly title: string
  readonly planetKey: string
  readonly x: number
  readonly y: number
  readonly r: number
}

interface AsteroidScreen {
  readonly id: string
  readonly title: string
  readonly estimatedMinutes: number
  readonly x: number
  readonly y: number
  readonly r: number
  readonly depth: number
}

interface PlanetScreen {
  readonly key: string
  readonly title: string
  readonly x: number
  readonly y: number
  readonly r: number
  readonly depth: number
  readonly faded: boolean
  readonly visible: boolean
  readonly absorb?: number
}

interface DragAsteroidState {
  readonly id: string
  readonly title: string
  readonly estimatedMinutes: number
  readonly startX: number
  readonly startY: number
  currentX: number
  currentY: number
  moved: boolean
  target: AsteroidDragTarget
}

type Drawable = { readonly depth: number; readonly draw: () => void }

const TAU = Math.PI * 2
const FLIGHT_MS = 520
const CAPTURE_MS = 640
const ARRIVAL_MS = 900
const SAT_PERIOD_S = 44
const ASTEROID_ORBIT_SPEED = 0.14
const BELT_RING_SPEED = 0.055
const WAVE_MS = 1_350

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hexToRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

export class NebulaScene {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly callbacks: SceneCallbacks
  private reducedMotion: boolean

  private viewport: Viewport = makeViewport(1, 1)
  private renderViewport: Viewport = makeViewport(1, 1)
  private focusOffsetX = 0
  private dpr = 1
  private nebulaLayers: HTMLCanvasElement[] = []
  private vignetteLayer: HTMLCanvasElement | null = null
  private stars: StarDot[] = []
  private dust: DustMote[] = []
  private beltMotes: BeltMote[] = []
  private particles: Particle[] = []

  private data: SceneData = {
    planets: [],
    satellites: [],
    asteroids: [],
    gaps: [],
    now: Date.now(),
    dayStart: Date.now(),
    isToday: true
  }
  private knownPlanets = new Set<string>()
  private knownSatellites = new Set<string>()
  private knownAsteroids = new Set<string>()
  private hasData = false
  private arrivals = new Map<string, number>()
  private satPhase = new Map<string, number>()
  private astPhase = new Map<string, number>()
  private astSpeedFactor = new Map<string, number>()
  private flights = new Map<string, Flight>()
  private captureFlights = new Map<string, AsteroidCaptureFlight>()
  private gone = new Set<string>()
  private goneAsteroids = new Set<string>()
  private flashes = new Map<string, number>()
  private energyBoosts = new Map<string, number>()
  private waves: CompletionWave[] = []

  private cam: Camera = presetCamera('default', 0)
  private targetCam: Camera = presetCamera('default', 0)
  private preset: ViewPreset = 'default'
  private tween: { from: Camera; to: Camera; start: number; duration: number } | null = null
  private focusKey: string | null = null
  private selectedAsteroidId: string | null = null
  private customView = false
  private velYaw = 0
  private velPitch = 0
  private lastDragPoint: { x: number; y: number; time: number } | null = null

  private pointers = new Map<number, { x: number; y: number }>()
  private dragStart: { x: number; y: number; yaw: number; pitch: number } | null = null
  private dragged = false
  private dragAsteroid: DragAsteroidState | null = null
  private pinchStart: { dist: number; distance: number } | null = null
  private mouse = { x: 0, y: 0, sx: 0, sy: 0 }
  private hoverSat: string | null = null
  private hoverAsteroid: string | null = null
  private labelHoverAsteroid: string | null = null
  private hoverPlanet: string | null = null
  private hoverPoint: { x: number; y: number } | null = null
  private hoverRaf = 0
  private canvasOrigin = { left: 0, top: 0 }

  private hitPlanets: PlanetScreen[] = []
  private hitSats: SatScreen[] = []
  private hitAsteroids: AsteroidScreen[] = []
  private labelEls = new Map<string, HTMLElement>()
  private labelSizes = new Map<string, { w: number; h: number }>()
  private labelStyle = new Map<string, string>()
  private labelPreferredDir = new Map<string, number>()
  private astLabelEls = new Map<string, HTMLElement>()
  private astLabelSizes = new Map<string, { w: number; h: number }>()
  private astLabelStyle = new Map<string, string>()
  private satLabelEls = new Map<string, HTMLElement>()
  private satLabelStyle = new Map<string, string>()
  private tooltipEl: HTMLElement | null = null
  private coreEl: HTMLElement | null = null
  private lastCoreSig = ''
  private lastAngleMode: 'default' | 'top' | 'side' | '' = ''
  private reservedCache: { at: number; areas: readonly ReservedArea[] } = { at: -Infinity, areas: [] }

  private raf = 0
  private lastFrame = 0
  private lastPaint = 0
  private dirty = true
  private running = false
  private resizeObserver: ResizeObserver
  private resizeTimer: number | null = null
  private readonly cleanups: (() => void)[] = []
  private readonly clockFontFamily: string

  constructor(canvas: HTMLCanvasElement, callbacks: SceneCallbacks, options: { reducedMotion: boolean }) {
    this.canvas = canvas
    this.clockFontFamily = canvasFontFamily(canvas, '"Cormorant Garamond", "Noto Serif SC", Georgia, serif')
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) throw new Error('Canvas 2D unavailable')
    this.ctx = ctx
    this.callbacks = callbacks
    this.reducedMotion = options.reducedMotion

    this.resize()
    this.resizeObserver = new ResizeObserver(() => {
      if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer)
      this.resizeTimer = window.setTimeout(() => this.resize(), 120)
    })
    this.resizeObserver.observe(canvas.parentElement ?? canvas)
    this.bindEvents()
    this.start()
  }

  // ---------------------------------------------------------------- public API

  setData(data: SceneData): void {
    const now = performance.now()
    if (this.hasData) {
      for (const planet of data.planets) {
        if (!this.knownPlanets.has(planet.key)) this.arrivals.set(planet.key, now)
      }
      for (const sat of data.satellites) {
        if (!this.knownSatellites.has(sat.id)) this.arrivals.set(sat.id, now)
      }
      for (const ast of data.asteroids) {
        if (!this.knownAsteroids.has(ast.id)) this.arrivals.set(ast.id, now)
      }
    }
    if (this.hasData && data.dayStart !== this.data.dayStart) {
      this.gone.clear()
      this.goneAsteroids.clear()
    }
    this.knownPlanets = new Set(data.planets.map((planet) => planet.key))
    this.knownSatellites = new Set(data.satellites.map((sat) => sat.id))
    this.knownAsteroids = new Set(data.asteroids.map((ast) => ast.id))
    for (const id of this.arrivals.keys()) {
      if (!this.knownPlanets.has(id) && !this.knownSatellites.has(id) && !this.knownAsteroids.has(id)) this.arrivals.delete(id)
    }
    for (const [id, flight] of this.flights) {
      // Honour a click already in flight even if the host expired while the tab was asleep.
      if (!this.knownPlanets.has(flight.planetKey)) this.finishFlight(id)
    }
    if (this.hoverPlanet && !this.knownPlanets.has(this.hoverPlanet)) this.setHoverPlanet(null)
    if (this.hoverSat && !this.knownSatellites.has(this.hoverSat)) this.setHoverSat(null)
    for (const id of [...this.gone]) if (!this.knownSatellites.has(id)) this.gone.delete(id)
    for (const id of [...this.goneAsteroids]) if (!this.knownAsteroids.has(id)) this.goneAsteroids.delete(id)
    for (const id of [...this.astPhase.keys()]) if (!this.knownAsteroids.has(id)) this.astPhase.delete(id)
    for (const id of [...this.astSpeedFactor.keys()]) if (!this.knownAsteroids.has(id)) this.astSpeedFactor.delete(id)
    if (this.labelHoverAsteroid && !this.knownAsteroids.has(this.labelHoverAsteroid)) {
      this.labelHoverAsteroid = null
    }
    this.data = data
    if (!this.hasData) {
      this.hasData = true
      const initCam = this.presetFor('default')
      this.cam = initCam
      this.targetCam = initCam
    }
    if (this.focusKey && !this.knownPlanets.has(this.focusKey)) this.clearFocus()
    if (this.selectedAsteroidId && !this.knownAsteroids.has(this.selectedAsteroidId)) this.selectedAsteroidId = null
    this.dirty = true
  }

  resetTransientState(): void {
    this.gone.clear()
    this.goneAsteroids.clear()
    this.astPhase.clear()
    this.astSpeedFactor.clear()
    this.labelHoverAsteroid = null
    this.flights.clear()
    this.captureFlights.clear()
    this.arrivals.clear()
    this.flashes.clear()
    this.energyBoosts.clear()
    this.waves = []
    this.particles = []
    this.dirty = true
  }

  selectAsteroid(id: string | null): void {
    if (this.selectedAsteroidId === id) return
    this.selectedAsteroidId = id
    this.dirty = true
  }

  setLabelHoverAsteroid(id: string | null): void {
    if (this.labelHoverAsteroid === id) return
    this.labelHoverAsteroid = id
    this.dirty = true
  }

  private isAsteroidHovered(id: string): boolean {
    return this.hoverAsteroid === id || this.labelHoverAsteroid === id
  }

  setLabelElement(key: string, el: HTMLElement | null): void {
    if (el) {
      this.labelEls.set(key, el)
      this.labelSizes.set(key, { w: el.offsetWidth, h: el.offsetHeight })
    } else {
      this.labelEls.delete(key)
      this.labelSizes.delete(key)
      this.labelStyle.delete(key)
      this.labelPreferredDir.delete(key)
    }
    this.dirty = true
  }

  setAsteroidLabelElement(id: string, el: HTMLElement | null): void {
    if (el) {
      this.astLabelEls.set(id, el)
      this.astLabelSizes.set(id, { w: el.offsetWidth, h: el.offsetHeight })
    } else {
      this.astLabelEls.delete(id)
      this.astLabelSizes.delete(id)
      this.astLabelStyle.delete(id)
      this.labelPreferredDir.delete(`ast:${id}`)
    }
    this.dirty = true
  }

  setSatLabelElement(id: string, el: HTMLElement | null): void {
    if (el) {
      this.satLabelEls.set(id, el)
    } else {
      this.satLabelEls.delete(id)
      this.satLabelStyle.delete(id)
    }
    this.dirty = true
  }

  setTooltipElement(el: HTMLElement | null): void {
    this.tooltipEl = el
  }

  setCoreElement(el: HTMLElement | null): void {
    this.coreEl = el
    this.lastCoreSig = ''
    this.lastAngleMode = ''
    this.dirty = true
  }

  remeasureLabels(): void {
    for (const [key, el] of this.labelEls) this.labelSizes.set(key, { w: el.offsetWidth, h: el.offsetHeight })
    for (const [id, el] of this.astLabelEls) this.astLabelSizes.set(id, { w: el.offsetWidth, h: el.offsetHeight })
    this.dirty = true
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced
    this.dirty = true
  }

  setPreset(preset: ViewPreset): void {
    this.preset = preset
    this.focusKey = null
    this.setCustomView(false)
    this.velYaw = 0
    this.velPitch = 0
    this.flyTo(this.presetFor(preset), 500)
  }

  resetView(): void {
    this.focusKey = null
    this.setCustomView(false)
    this.velYaw = 0
    this.velPitch = 0
    this.flyTo(this.presetFor(this.preset), 480)
  }

  focusPlanet(key: string): void {
    const planet = this.data.planets.find((item) => item.key === key)
    if (!planet) return
    this.focusKey = key
    this.setCustomView(false)
    this.velYaw = 0
    this.velPitch = 0
    this.flyTo(closeUpCamera(planet.angle, planet.orbitRadius), 560)
  }

  clearFocus(): void {
    if (!this.focusKey) return
    this.focusKey = null
    this.setCustomView(false)
    this.velYaw = 0
    this.velPitch = 0
    this.flyTo(this.presetFor(this.preset), 460)
  }

  /** Fly the satellite into its planet, burst into stardust, then report completion. */
  completeSatellite(id: string): void {
    if (this.flights.has(id) || this.gone.has(id)) return
    const sat = this.data.satellites.find((item) => item.id === id)
    if (!sat) return
    const from = this.satelliteWorld(sat)
    if (!from) {
      this.callbacks.onSatelliteDone(id)
      return
    }
    if (this.hoverSat === id) this.setHoverSat(null)
    this.flights.set(id, { start: performance.now(), from, planetKey: sat.planetKey })
    if (this.reducedMotion) this.finishFlight(id)
    this.dirty = true
  }

  /** Disintegrate an asteroid into a shooting star / stardust burst and report done. */
  completeAsteroid(id: string): void {
    if (this.goneAsteroids.has(id)) return
    const ast = this.data.asteroids.find((item) => item.id === id)
    if (!ast) return
    if (this.hoverAsteroid === id) this.setHoverAsteroid(null)
    const world = this.asteroidWorld(ast)
    const p = project(world, this.cam, this.viewport)
    const hue = CATEGORY_HUES[ast.category ?? 'other']
    if (p.visible) {
      this.burst(p.x, p.y, hue.light, hue.base, 26)
      this.meteorBurst(p.x, p.y, hue.light)
    }
    this.goneAsteroids.add(id)
    this.callbacks.onAsteroidDone(id)
    this.dirty = true
  }

  /** Visual capture flight used by AI "见缝插针" when moving an asteroid onto the main orbit. */
  captureAsteroidToOrbit(id: string, targetAngle: number): void {
    const ast = this.data.asteroids.find((item) => item.id === id)
    if (!ast) return
    const from = this.asteroidWorld(ast)
    const hue = CATEGORY_HUES[ast.category ?? 'other']
    this.goneAsteroids.add(id)
    if (!this.reducedMotion) {
      this.captureFlights.set(id, {
        start: performance.now(),
        from,
        targetAngle,
        color: hue.light
      })
    }
    this.dirty = true
  }

  restoreAsteroidVisual(id: string): void {
    if (this.goneAsteroids.delete(id)) this.dirty = true
  }

  destroy(): void {
    this.running = false
    cancelAnimationFrame(this.raf)
    if (this.hoverRaf) cancelAnimationFrame(this.hoverRaf)
    this.hoverRaf = 0
    this.resizeObserver.disconnect()
    if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer)
    for (const off of this.cleanups) off()
  }

  // ---------------------------------------------------------------- lifecycle

  private start(): void {
    if (this.running) return
    this.running = true
    this.lastFrame = performance.now()
    const loop = (t: number): void => {
      if (!this.running) return
      this.raf = requestAnimationFrame(loop)
      const hasInertia = Math.abs(this.velYaw) > 1e-4 || Math.abs(this.velPitch) > 1e-4
      const targetFocusOffset = this.focusKey && this.viewport.width >= 760 ? -Math.min(140, this.viewport.width * 0.12) : 0
      const focusShifting = Math.abs(this.focusOffsetX - targetFocusOffset) > 0.25
      const animating =
        this.tween !== null ||
        this.flights.size > 0 ||
        this.captureFlights.size > 0 ||
        this.particles.length > 0 ||
        this.arrivals.size > 0 ||
        this.waves.length > 0 ||
        this.dragged ||
        this.dragAsteroid !== null ||
        focusShifting ||
        hasInertia
      if (this.reducedMotion && !this.dirty && !animating && t - this.lastPaint < 500) return
      this.frame(t)
    }
    this.raf = requestAnimationFrame(loop)
  }

  private bindEvents(): void {
    const c = this.canvas
    const onDown = (e: PointerEvent): void => this.onPointerDown(e)
    const onMove = (e: PointerEvent): void => this.onPointerMove(e)
    const onUp = (e: PointerEvent): void => this.onPointerUp(e)
    const onLeave = (): void => {
      this.hoverPoint = null
      this.setHoverSat(null)
      this.setHoverAsteroid(null)
      this.setHoverPlanet(null)
    }
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      this.dirty = true
      this.tween = null
      if (!this.focusKey) this.setCustomView(true)
      const factor = Math.exp(e.deltaY * 0.0012)
      this.targetCam = {
        ...this.targetCam,
        distance: clamp(this.targetCam.distance * factor, this.focusKey ? 0.55 : 1.45, 6.2)
      }
    }
    const onWindowMove = (e: PointerEvent): void => {
      this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1
      this.mouse.y = (e.clientY / window.innerHeight) * 2 - 1
    }
    const onVisibility = (): void => {
      if (document.hidden) {
        this.running = false
        cancelAnimationFrame(this.raf)
      } else {
        this.start()
      }
    }
    const onViewportShift = (): void => this.syncCanvasOrigin()
    c.addEventListener('pointerdown', onDown)
    c.addEventListener('pointermove', onMove)
    c.addEventListener('pointerup', onUp)
    c.addEventListener('pointercancel', onUp)
    c.addEventListener('pointerleave', onLeave)
    window.addEventListener('scroll', onViewportShift, true)
    window.addEventListener('resize', onViewportShift, { passive: true })
    c.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('pointermove', onWindowMove, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    this.cleanups.push(() => {
      c.removeEventListener('pointerdown', onDown)
      c.removeEventListener('pointermove', onMove)
      c.removeEventListener('pointerup', onUp)
      c.removeEventListener('pointercancel', onUp)
      c.removeEventListener('pointerleave', onLeave)
      c.removeEventListener('wheel', onWheel)
      window.removeEventListener('scroll', onViewportShift, true)
      window.removeEventListener('resize', onViewportShift)
      window.removeEventListener('pointermove', onWindowMove)
      document.removeEventListener('visibilitychange', onVisibility)
    })
  }

  private resize(): void {
    const host = this.canvas.parentElement ?? this.canvas
    const width = Math.max(1, host.clientWidth)
    const height = Math.max(1, host.clientHeight)
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.75)
    this.canvas.width = Math.round(width * this.dpr)
    this.canvas.height = Math.round(height * this.dpr)
    this.canvas.style.width = `${width}px`
    this.canvas.style.height = `${height}px`
    this.viewport = makeViewport(width, height)
    this.syncCanvasOrigin()
    this.buildNebula(width, height)
    this.buildVignette(width, height)
    this.buildStars(width, height)
    this.buildDust()
    this.reservedCache.at = -Infinity
    this.remeasureLabels()
  }

  private setCustomView(next: boolean): void {
    if (this.customView === next) return
    this.customView = next
    this.callbacks.onViewCustomChange?.(next)
  }

  // ---------------------------------------------------------------- input

  private localPoint(e: PointerEvent): { x: number; y: number } {
    return { x: e.clientX - this.canvasOrigin.left, y: e.clientY - this.canvasOrigin.top }
  }

  private syncCanvasOrigin(): void {
    const rect = this.canvas.getBoundingClientRect()
    this.canvasOrigin = { left: rect.left, top: rect.top }
  }

  private onPointerDown(e: PointerEvent): void {
    const p = this.localPoint(e)
    this.pointers.set(e.pointerId, p)
    this.canvas.setPointerCapture(e.pointerId)
    this.dirty = true

    if (this.pointers.size === 1) {
      const hitAst = this.hitAsteroidObj(p.x, p.y)
      if (hitAst) {
        this.dragAsteroid = {
          id: hitAst.id,
          title: hitAst.title,
          estimatedMinutes: hitAst.estimatedMinutes,
          startX: p.x,
          startY: p.y,
          currentX: p.x,
          currentY: p.y,
          moved: false,
          target: { kind: 'belt' }
        }
        this.setHoverSat(null)
        this.canvas.classList.add('is-dragging')
        return
      }
      this.velYaw = 0
      this.velPitch = 0
      this.lastDragPoint = { x: p.x, y: p.y, time: performance.now() }
      this.dragStart = { x: p.x, y: p.y, yaw: this.targetCam.yaw, pitch: this.targetCam.pitch }
      this.dragged = false
    } else if (this.pointers.size === 2) {
      if (this.dragAsteroid) {
        this.dragAsteroid = null
        this.callbacks.onAsteroidDragState?.(null)
      }
      const [a, b] = [...this.pointers.values()]
      this.pinchStart = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), distance: this.targetCam.distance }
      this.dragged = true
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const p = this.localPoint(e)
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p)

    if (this.dragAsteroid) {
      this.dragAsteroid.currentX = p.x
      this.dragAsteroid.currentY = p.y
      const distMoved = Math.hypot(p.x - this.dragAsteroid.startX, p.y - this.dragAsteroid.startY)
      if (!this.dragAsteroid.moved && distMoved > 6) {
        this.dragAsteroid.moved = true
      }
      if (this.dragAsteroid.moved) {
        this.dragAsteroid.target = this.resolveAsteroidDropTarget(p.x, p.y)
        this.callbacks.onAsteroidDragState?.({
          id: this.dragAsteroid.id,
          title: this.dragAsteroid.title,
          estimatedMinutes: this.dragAsteroid.estimatedMinutes,
          x: p.x + this.canvasOrigin.left,
          y: p.y + this.canvasOrigin.top,
          target: this.dragAsteroid.target
        })
      }
      this.dirty = true
      return
    }

    if (this.pointers.size === 2 && this.pinchStart) {
      const [a, b] = [...this.pointers.values()]
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      if (dist > 0) {
        this.tween = null
        if (!this.focusKey) this.setCustomView(true)
        this.targetCam = {
          ...this.targetCam,
          distance: clamp((this.pinchStart.distance * this.pinchStart.dist) / dist, this.focusKey ? 0.55 : 1.45, 6.2)
        }
        this.dirty = true
      }
      return
    }

    if (this.pointers.size === 1 && this.dragStart) {
      const dx = p.x - this.dragStart.x
      const dy = p.y - this.dragStart.y
      if (!this.dragged && Math.hypot(dx, dy) > 5) {
        this.dragged = true
        this.setHoverSat(null)
        this.setHoverAsteroid(null)
        this.canvas.classList.add('is-dragging')
      }
      if (this.dragged) {
        this.tween = null
        if (!this.focusKey) this.setCustomView(true)
        const now = performance.now()
        if (this.lastDragPoint) {
          const dt = Math.max(0.004, (now - this.lastDragPoint.time) / 1000)
          const stepYaw = -(p.x - this.lastDragPoint.x) * 0.0062
          const stepPitch = (p.y - this.lastDragPoint.y) * 0.0048
          this.velYaw = lerp(this.velYaw, clamp(stepYaw / dt, -4.5, 4.5), 0.45)
          this.velPitch = lerp(this.velPitch, clamp(stepPitch / dt, -3, 3), 0.45)
        }
        this.lastDragPoint = { x: p.x, y: p.y, time: now }
        this.targetCam = {
          ...this.targetCam,
          yaw: this.dragStart.yaw - dx * 0.0062,
          pitch: clamp(this.dragStart.pitch + dy * 0.0048, 0.05, 1.4)
        }
        this.dirty = true
      }
      return
    }

    // Hover (mouse only, no buttons pressed). Coalesce to one hit test per frame.
    this.hoverPoint = p
    this.scheduleHover()
  }

  private resolveAsteroidDropTarget(sx: number, sy: number): AsteroidDragTarget {
    const visiblePlanets = this.hitPlanets.filter((item) => item.visible).sort((a, b) => a.depth - b.depth)
    for (const p of visiblePlanets) {
      if (Math.hypot(p.x - sx, p.y - sy) <= Math.max(34, p.r + 18)) {
        return { kind: 'planet', planetKey: p.key, planetTitle: p.title }
      }
    }

    const hitPlane = screenToOrbitPlane(sx, sy, this.cam, this.renderViewport)
    if (hitPlane) {
      const r = Math.hypot(hitPlane.x, hitPlane.z)
      if (r >= 0.72 && r <= 1.18) {
        const angle = angleFromOrbitXZ(hitPlane.x, hitPlane.z)
        const startAt = angleToDayTimestamp(angle, this.data.dayStart, 15)
        return { kind: 'orbit', angle, startAt }
      }
    }

    return { kind: 'belt' }
  }

  private scheduleHover(): void {
    if (this.hoverRaf) return
    this.hoverRaf = requestAnimationFrame(() => {
      this.hoverRaf = 0
      const point = this.hoverPoint
      if (!point || !this.running) return
      const sat = this.hitSatellite(point.x, point.y)
      if (sat) {
        this.setHoverSat(sat)
        this.setHoverAsteroid(null)
        this.setHoverPlanet(null)
        return
      }
      this.setHoverSat(null)
      const ast = this.hitAsteroidObj(point.x, point.y)
      if (ast) {
        this.setHoverAsteroid(ast.id)
        this.setHoverPlanet(null)
        return
      }
      this.setHoverAsteroid(null)
      this.setHoverPlanet(this.hitPlanet(point.x, point.y))
    })
  }

  private onPointerUp(e: PointerEvent): void {
    const p = this.localPoint(e)
    this.pointers.delete(e.pointerId)
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId)

    if (this.dragAsteroid) {
      const state = this.dragAsteroid
      this.dragAsteroid = null
      this.canvas.classList.remove('is-dragging')
      this.callbacks.onAsteroidDragState?.(null)
      if (e.type !== 'pointercancel') {
        if (!state.moved) {
          this.callbacks.onClickAsteroid(state.id)
        } else if (state.target.kind === 'orbit') {
          const pt = project(orbitPoint(state.target.angle), this.cam, this.renderViewport)
          if (pt.visible) this.burst(pt.x, pt.y, '#FFE9FF', '#B99BFF', 20)
          this.goneAsteroids.add(state.id)
          this.callbacks.onAsteroidDropToOrbit(state.id, state.target.startAt)
        } else if (state.target.kind === 'planet') {
          const { planetKey } = state.target
          if (this.hitPlanets.some((p) => p.key === planetKey)) {
            this.goneAsteroids.add(state.id)
            this.callbacks.onAsteroidDropToPlanet(state.id, planetKey)
          }
        }
      }
      this.dirty = true
      return
    }

    const wasDrag = this.dragged
    if (this.pointers.size < 2) this.pinchStart = null
    if (this.pointers.size > 0) return
    this.dragStart = null
    this.dragged = false
    this.lastDragPoint = null
    this.canvas.classList.remove('is-dragging')
    this.dirty = true
    if (wasDrag || e.type === 'pointercancel') return

    const sat = this.hitSatellite(p.x, p.y)
    if (sat) {
      this.completeSatellite(sat)
      return
    }
    const ast = this.hitAsteroidObj(p.x, p.y)
    if (ast) {
      this.callbacks.onClickAsteroid(ast.id)
      return
    }
    const planet = this.hitPlanet(p.x, p.y)
    if (planet) {
      this.callbacks.onClickPlanet(planet)
      return
    }
    this.callbacks.onBackgroundClick()
  }

  private hitSatellite(x: number, y: number): string | null {
    let best: string | null = null
    let bestD = Infinity
    for (const s of this.hitSats) {
      const d = Math.hypot(s.x - x, s.y - y)
      if (d < Math.max(12, s.r + 8) && d < bestD) {
        best = s.id
        bestD = d
      }
    }
    return best
  }

  private hitAsteroidObj(x: number, y: number): AsteroidScreen | null {
    let best: AsteroidScreen | null = null
    let bestD = Infinity
    for (const a of this.hitAsteroids) {
      const d = Math.hypot(a.x - x, a.y - y)
      if (d < Math.max(15, a.r + 10) && d < bestD) {
        best = a
        bestD = d
      }
    }
    return best
  }

  private hitPlanet(x: number, y: number): string | null {
    const sorted = [...this.hitPlanets].filter((p) => p.visible).sort((a, b) => a.depth - b.depth)
    for (const p of sorted) {
      if (Math.hypot(p.x - x, p.y - y) <= Math.max(15, p.r + 7)) return p.key
    }
    return null
  }

  private setHoverSat(id: string | null): void {
    if (this.hoverSat === id) return
    this.hoverSat = id
    this.updatePointingClass()
    this.dirty = true
  }

  private setHoverAsteroid(id: string | null): void {
    if (this.hoverAsteroid === id) return
    this.hoverAsteroid = id
    this.updatePointingClass()
    this.dirty = true
  }

  private setHoverPlanet(key: string | null): void {
    if (this.hoverPlanet === key) return
    this.hoverPlanet = key
    this.updatePointingClass()
    this.callbacks.onHoverPlanet?.(key)
    this.dirty = true
  }

  private updatePointingClass(): void {
    this.canvas.classList.toggle(
      'is-pointing',
      this.hoverSat !== null || this.hoverAsteroid !== null || this.hoverPlanet !== null
    )
  }

  // ---------------------------------------------------------------- camera

  private liveNow(): number {
    return this.data.isToday ? Date.now() : this.data.now
  }

  private nowAngle(): number {
    return angleOfRatio(dayRatio(this.liveNow(), this.data.dayStart))
  }

  private presetFor(preset: ViewPreset): Camera {
    const base = presetCamera(preset, this.nowAngle())
    const vp = this.viewport
    if (preset === 'default' && isCompactViewport(vp.width)) return { ...base, pitch: 0.82 }
    if (preset !== 'top') return base
    const room = Math.min(vp.cy - 70, vp.height - vp.cy - 110, vp.width / 2 - 24)
    const neededDistance = room > 40 ? (vp.focal * 1.48) / room : base.distance
    return { ...base, distance: Math.max(base.distance, neededDistance) }
  }

  private flyTo(to: Camera, duration: number): void {
    if (this.reducedMotion) {
      this.tween = null
      this.cam = to
      this.targetCam = to
    } else {
      this.tween = { from: this.cam, to, start: performance.now(), duration }
      this.targetCam = to
    }
    this.dirty = true
  }

  private updateCamera(t: number, dt: number): Camera {
    if (this.tween) {
      const k = clamp((t - this.tween.start) / this.tween.duration, 0, 1)
      this.cam = lerpCamera(this.tween.from, this.tween.to, easeOutQuint(k))
      this.targetCam = this.cam
      if (k >= 1) this.tween = null
    } else {
      if (!this.dragStart && (Math.abs(this.velYaw) > 1e-4 || Math.abs(this.velPitch) > 1e-4)) {
        this.targetCam = {
          ...this.targetCam,
          yaw: this.targetCam.yaw + this.velYaw * dt,
          pitch: clamp(this.targetCam.pitch + this.velPitch * dt, 0.05, 1.4)
        }
        const damp = Math.exp(-dt * 6.5)
        this.velYaw *= damp
        this.velPitch *= damp
        if (Math.abs(this.velYaw) < 1e-4) this.velYaw = 0
        if (Math.abs(this.velPitch) < 1e-4) this.velPitch = 0
      }

      if (this.reducedMotion) {
        this.cam = this.targetCam
      } else {
        const k = 1 - Math.exp(-dt * 16)
        this.cam = lerpCamera(this.cam, this.targetCam, k)
      }
    }

    if (this.reducedMotion) return this.cam
    const idle = !this.dragStart && !this.focusKey && !this.tween && !this.customView && !this.dragAsteroid
    const sway = idle ? Math.sin(t * 0.00007) * 0.05 : 0
    return {
      ...this.cam,
      yaw: this.cam.yaw + sway + this.mouse.sx * 0.03,
      pitch: clamp(this.cam.pitch + this.mouse.sy * 0.02, 0.03, 1.45)
    }
  }

  private syncCorePerspective(cam: Camera): void {
    const el = this.coreEl
    if (!el) return
    const angleMode: 'default' | 'top' | 'side' = cam.pitch < 0.28 ? 'side' : cam.pitch > 0.92 ? 'top' : 'default'
    if (this.lastAngleMode !== angleMode) {
      this.lastAngleMode = angleMode
      el.dataset.angleMode = angleMode
    }
    if (this.reducedMotion || this.focusKey) {
      if (this.lastCoreSig !== 'neutral') {
        this.lastCoreSig = 'neutral'
        el.style.setProperty('--cam-rx', '0deg')
        el.style.setProperty('--cam-ry', '0deg')
        el.style.setProperty('--cam-shift-x', '0px')
        el.style.setProperty('--cam-shift-y', '0px')
        el.style.setProperty('--cam-scale', '1')
        el.style.setProperty('--cam-yaw', '0')
        el.style.setProperty('--cam-sheen', '50%')
      }
      return
    }
    const pitchNorm = clamp((cam.pitch - 0.14) / (1.24 - 0.14), 0, 1)
    const baseYaw = this.nowAngle() + 0.32
    const deltaYaw = Math.atan2(Math.sin(cam.yaw - baseYaw), Math.cos(cam.yaw - baseYaw))
    const yawTilt = Math.sin(deltaYaw)
    const zoomScale = clamp(Math.pow(DEFAULT_DISTANCE / Math.max(1.2, cam.distance), 0.32), 0.84, 1.14)
    const pitchDelta = pitchNorm - 0.327
    const rx = pitchDelta >= 0 ? pitchDelta * 26 : pitchDelta * 22
    const ry = -yawTilt * 14
    const shiftX = -yawTilt * 10
    const sideFactor = clamp((0.33 - pitchNorm) / 0.33, 0, 1)
    const topFactor = clamp((pitchNorm - 0.33) / 0.67, 0, 1)
    const shiftY = -sideFactor * 36 + topFactor * 6
    const sheen = clamp(50 + yawTilt * 44 + (pitchNorm - 0.33) * 28, 6, 94)
    const scale = zoomScale * (1 - topFactor * 0.12 + sideFactor * 0.03)
    const sig = `${rx.toFixed(1)},${ry.toFixed(1)},${shiftX.toFixed(1)},${shiftY.toFixed(1)},${scale.toFixed(3)},${sheen.toFixed(1)},${yawTilt.toFixed(2)}`
    if (sig === this.lastCoreSig) return
    this.lastCoreSig = sig
    el.style.setProperty('--cam-rx', `${rx.toFixed(1)}deg`)
    el.style.setProperty('--cam-ry', `${ry.toFixed(1)}deg`)
    el.style.setProperty('--cam-shift-x', `${shiftX.toFixed(1)}px`)
    el.style.setProperty('--cam-shift-y', `${shiftY.toFixed(1)}px`)
    el.style.setProperty('--cam-scale', scale.toFixed(3))
    el.style.setProperty('--cam-yaw', yawTilt.toFixed(3))
    el.style.setProperty('--cam-sheen', `${sheen.toFixed(1)}%`)
  }

  // ---------------------------------------------------------------- world helpers

  private planetByKey(key: string): PlanetModel | undefined {
    return this.data.planets.find((planet) => planet.key === key)
  }

  private planetWorld(planet: PlanetModel): Vec3 {
    return orbitPoint(planet.angle, planet.orbitRadius)
  }

  private satelliteBands(planet: PlanetModel): { tilt: number; node: number } {
    const seed = hashString(planet.key)
    return { tilt: 0.45 + ((seed >> 4) % 60) / 100, node: ((seed >> 12) % 628) / 100 }
  }

  private satellitesOf(key: string): SceneSatellite[] {
    return this.data.satellites.filter((sat) => sat.planetKey === key && !this.gone.has(sat.id))
  }

  private satelliteWorld(sat: SceneSatellite): Vec3 | null {
    const planet = this.planetByKey(sat.planetKey)
    if (!planet) return null
    const siblings = this.satellitesOf(planet.key)
    const index = Math.max(0, siblings.findIndex((item) => item.id === sat.id))
    const { tilt, node } = this.satelliteBands(planet)
    const band = index % 2
    const radius = planet.size * (2.2 + band * 0.8)
    const phase = this.satPhase.get(sat.id) ?? (index / Math.max(1, siblings.length)) * TAU
    return tiltedCirclePoint(this.planetWorld(planet), radius, tilt + band * 0.22, node, phase)
  }

  private asteroidOrbitParams(ast: SceneAsteroid): {
    radius: number
    bobPhase: number
    speedMult: number
    seed: number
  } {
    const seed = hashString(ast.id + ast.title)
    return {
      radius: 1.24 + ((seed >> 8) % 100) / 1250,
      bobPhase: seed % 7,
      speedMult: 0.86 + ((seed >> 4) % 34) / 100,
      seed
    }
  }

  private initialAsteroidAngle(ast: SceneAsteroid): number {
    const { seed } = this.asteroidOrbitParams(ast)
    const active = this.data.asteroids.filter((item) => !this.goneAsteroids.has(item.id))
    const index = Math.max(0, active.findIndex((item) => item.id === ast.id))
    const count = Math.max(1, active.length)
    return (index / count) * TAU + ((seed % 100) / 100) * (TAU / Math.max(5, count)) * 0.45
  }

  private asteroidWorld(ast: SceneAsteroid): Vec3 {
    const { radius, bobPhase } = this.asteroidOrbitParams(ast)
    const angle = this.astPhase.get(ast.id) ?? this.initialAsteroidAngle(ast)
    const bob = Math.sin(angle * 2 + bobPhase) * 0.042
    return { x: radius * Math.sin(angle), y: bob, z: radius * Math.cos(angle) }
  }

  private finishFlight(id: string): void {
    const flight = this.flights.get(id)
    this.flights.delete(id)
    this.gone.add(id)
    if (flight && this.knownPlanets.has(flight.planetKey)) {
      const now = performance.now()
      const planet = this.planetByKey(flight.planetKey)
      if (planet && !hasExpired(planet, this.liveNow(), this.data.isToday)) {
        this.energyBoosts.set(flight.planetKey, now)
        const p = project(this.planetWorld(planet), this.cam, this.viewport)
        if (p.visible) this.burst(p.x, p.y, planet.hue.light, planet.hue.base, 24)
        if (this.satellitesOf(planet.key).length === 0) {
          this.flashes.set(planet.key, now)
          this.waves.push({ planetKey: planet.key, start: now })
        }
      }
    }
    this.callbacks.onSatelliteDone(id)
  }

  private burst(x: number, y: number, light: string, base: string, count: number): void {
    if (this.reducedMotion) return
    const rand = Math.random
    for (let i = 0; i < count; i += 1) {
      const a = rand() * TAU
      const speed = 32 + rand() * 96
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 12,
        life: 0,
        max: 0.65 + rand() * 0.65,
        size: 0.9 + rand() * 1.9,
        color: rand() < 0.5 ? light : base
      })
    }
  }

  private meteorBurst(x: number, y: number, color: string): void {
    if (this.reducedMotion) return
    const angle = -Math.PI * 0.25 + (Math.random() - 0.5) * 0.6
    for (let i = 0; i < 14; i += 1) {
      const speed = 80 + i * 16
      this.particles.push({
        x: x - Math.cos(angle) * i * 2,
        y: y - Math.sin(angle) * i * 2,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        max: 0.45 + (14 - i) * 0.025,
        size: 1 + (14 - i) * 0.12,
        color
      })
    }
  }

  // ---------------------------------------------------------------- prebuilt layers

  private buildVignette(width: number, height: number): void {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, width)
    canvas.height = Math.max(1, height)
    const g = canvas.getContext('2d')
    if (g) {
      const grad = g.createRadialGradient(
        width / 2,
        height * 0.48,
        Math.min(width, height) * 0.3,
        width / 2,
        height * 0.48,
        Math.hypot(width, height) * 0.62
      )
      grad.addColorStop(0, 'rgba(3, 5, 16, 0)')
      grad.addColorStop(1, 'rgba(3, 5, 16, 0.72)')
      g.fillStyle = grad
      g.fillRect(0, 0, width, height)
    }
    this.vignetteLayer = canvas
  }

  private buildNebula(width: number, height: number): void {
    const scale = 0.5
    const w = Math.max(2, Math.round(width * 1.24 * scale))
    const h = Math.max(2, Math.round(height * 1.24 * scale))
    const rand = mulberry32(20261211)
    const maxDim = Math.max(w, h)
    const gauss = (): number => (rand() + rand() + rand() - 1.5) / 1.5
    const clusters = [
      { x: 0.26, y: 0.3, sx: 0.2, sy: 0.17, weight: 0.5 },
      { x: 0.8, y: 0.72, sx: 0.17, sy: 0.15, weight: 0.33 },
      { x: 0.55, y: 0.48, sx: 0.32, sy: 0.08, weight: 0.17 }
    ]
    const armPoint = (): { x: number; y: number; cluster: number } => {
      let pick = rand()
      let index = 0
      for (let i = 0; i < clusters.length; i += 1) {
        if (pick < clusters[i]!.weight) {
          index = i
          break
        }
        pick -= clusters[i]!.weight
      }
      const cluster = clusters[index]!
      return { x: (cluster.x + gauss() * cluster.sx) * w, y: (cluster.y + gauss() * cluster.sy) * h, cluster: index }
    }
    const makeLayer = (
      blobs: number,
      minR: number,
      maxR: number,
      palettes: readonly (readonly string[])[],
      alpha: number,
      stretch: number,
      dust: number
    ): HTMLCanvasElement => {
      const layer = document.createElement('canvas')
      layer.width = w
      layer.height = h
      const g = layer.getContext('2d')!
      g.globalCompositeOperation = 'lighter'
      for (let i = 0; i < blobs; i += 1) {
        const { x, y, cluster } = armPoint()
        const r = (minR + rand() * (maxR - minR)) * maxDim
        const colors = palettes[cluster] ?? palettes[0]!
        const color = colors[Math.floor(rand() * colors.length)]!
        g.save()
        g.translate(x, y)
        g.rotate(rand() * Math.PI)
        g.scale(1 + rand() * stretch, 1)
        const grad = g.createRadialGradient(0, 0, 0, 0, 0, r)
        grad.addColorStop(0, `rgba(${color}, ${alpha})`)
        grad.addColorStop(0.45, `rgba(${color}, ${alpha * 0.45})`)
        grad.addColorStop(1, `rgba(${color}, 0)`)
        g.fillStyle = grad
        g.beginPath()
        g.arc(0, 0, r, 0, TAU)
        g.fill()
        g.restore()
      }
      g.globalCompositeOperation = 'source-over'
      for (let i = 0; i < dust; i += 1) {
        const { x, y } = armPoint()
        const r = (0.05 + rand() * 0.1) * maxDim
        g.save()
        g.translate(x, y)
        g.rotate(-0.6 + rand() * 0.5)
        g.scale(2.6 + rand() * 2, 0.5)
        const grad = g.createRadialGradient(0, 0, 0, 0, 0, r)
        grad.addColorStop(0, 'rgba(6, 3, 18, 0.42)')
        grad.addColorStop(1, 'rgba(6, 3, 18, 0)')
        g.fillStyle = grad
        g.beginPath()
        g.arc(0, 0, r, 0, TAU)
        g.fill()
        g.restore()
      }
      return layer
    }
    this.nebulaLayers = [
      makeLayer(
        8,
        0.26,
        0.5,
        [
          ['22, 42, 108', '32, 34, 96'],
          ['16, 62, 106', '24, 44, 112'],
          ['44, 34, 102']
        ],
        0.36,
        0.6,
        4
      ),
      makeLayer(
        14,
        0.1,
        0.26,
        [
          ['68, 92, 196', '104, 72, 186', '152, 86, 152'],
          ['38, 134, 178', '58, 104, 212', '56, 162, 182'],
          ['94, 76, 198', '128, 86, 182']
        ],
        0.13,
        1.4,
        9
      ),
      makeLayer(
        16,
        0.03,
        0.1,
        [
          ['196, 164, 255', '224, 162, 204', '245, 214, 184'],
          ['136, 216, 246', '172, 204, 255', '214, 244, 255'],
          ['186, 172, 255', '228, 202, 255']
        ],
        0.075,
        2.6,
        0
      )
    ]
  }

  private buildStars(width: number, height: number): void {
    const rand = mulberry32(7331)
    const count = Math.round(clamp((width * height) / 4500, 100, 320))
    const tints = ['255, 255, 255', '206, 226, 255', '255, 234, 204', '244, 218, 242', '198, 244, 255']
    this.stars = Array.from({ length: count }, (_, i) => ({
      x: rand(),
      y: rand(),
      r: rand() < 0.08 ? 1.1 + rand() * 0.9 : 0.35 + rand() * 0.7,
      layer: i % 3,
      phase: rand() * TAU,
      speed: 0.4 + rand() * 1.4,
      tint: tints[Math.floor(rand() * tints.length)]!,
      flare: false
    }))
    for (let i = 0; i < Math.min(11, this.stars.length); i += 1) {
      const star = this.stars[Math.floor(rand() * this.stars.length)]!
      star.flare = true
      star.r = 1.3 + rand() * 0.8
    }
  }

  private buildDust(): void {
    const rand = mulberry32(99)
    const tints = ['226, 214, 255', '255, 200, 232', '190, 246, 255']
    this.dust = Array.from({ length: 220 }, () => {
      const a = rand() * TAU
      const r = 0.35 + Math.sqrt(rand()) * 1.48
      return {
        p: { x: Math.sin(a) * r, y: (rand() - 0.5) * 0.22 * (0.4 + r * 0.4), z: Math.cos(a) * r },
        r: 0.4 + rand() * 0.9,
        tint: tints[Math.floor(rand() * tints.length)]!
      }
    })
    const beltRand = mulberry32(2026)
    const beltTints = ['164, 232, 255', '214, 198, 255', '152, 244, 220']
    this.beltMotes = Array.from({ length: 36 }, (_, i) => ({
      angle: (i / 36) * TAU + beltRand() * (TAU / 36),
      radius: 1.21 + beltRand() * 0.14,
      bobPhase: beltRand() * TAU,
      speed: ASTEROID_ORBIT_SPEED * (0.55 + beltRand() * 0.7),
      r: 0.55 + beltRand() * 0.95,
      tint: beltTints[Math.floor(beltRand() * beltTints.length)]!
    }))
  }

  // ---------------------------------------------------------------- frame

  private reservedAreas(t: number): readonly ReservedArea[] {
    if (t - this.reservedCache.at > 240) {
      this.reservedCache = { at: t, areas: this.callbacks.getReservedAreas() }
    }
    return this.reservedCache.areas
  }

  private frame(t: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (t - this.lastFrame) / 1000))
    this.lastFrame = t
    this.lastPaint = t
    this.dirty = false
    const reduced = this.reducedMotion
    const ease = reduced ? 1 : 1 - Math.exp(-dt * 4)
    this.mouse.sx += (this.mouse.x - this.mouse.sx) * ease
    this.mouse.sy += (this.mouse.y - this.mouse.sy) * ease

    const cam = this.updateCamera(t, dt)
    this.syncCorePerspective(cam)
    const baseVp = this.viewport
    const targetFocusOffset = this.focusKey && baseVp.width >= 760 ? -Math.min(140, baseVp.width * 0.12) : 0
    this.focusOffsetX = reduced ? targetFocusOffset : lerp(this.focusOffsetX, targetFocusOffset, 1 - Math.exp(-dt * 10))
    const vp: Viewport = Math.abs(this.focusOffsetX) > 0.2 ? { ...baseVp, cx: baseVp.cx + this.focusOffsetX } : baseVp
    this.renderViewport = vp
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, vp.width, vp.height)

    this.drawNebula(t, cam)
    this.drawStars(t, cam)

    const reserved = this.reservedAreas(t)
    const centerRect = reserved.find((area) => area.center)?.rect
    const originP = project(ORIGIN, cam, vp)
    const depthRange = { near: cam.distance - 1.35, far: cam.distance + 1.35 }
    const fogOf = (depth: number): number => clamp((depth - depthRange.near) / (depthRange.far - depthRange.near), 0, 1)

    this.drawOrbitPlane(cam, vp, originP)
    this.drawDust(cam, vp, fogOf)
    this.drawAsteroidBeltRing(cam, vp, fogOf, t)
    this.drawOrbitPath(cam, vp, fogOf)
    if (
      this.dragAsteroid?.moved ||
      this.hoverAsteroid !== null ||
      this.labelHoverAsteroid !== null ||
      this.selectedAsteroidId !== null
    ) {
      this.drawOrbitGaps(cam, vp, fogOf, t)
    }
    this.drawHourMarks(cam, vp, fogOf, reserved)

    // advance satellite phases
    const speed = reduced ? 0 : TAU / SAT_PERIOD_S
    for (const sat of this.data.satellites) {
      const current = this.satPhase.get(sat.id)
      if (current === undefined) {
        const siblings = this.satellitesOf(sat.planetKey)
        const index = Math.max(0, siblings.findIndex((item) => item.id === sat.id))
        this.satPhase.set(sat.id, (index / Math.max(1, siblings.length)) * TAU + (hashString(sat.id) % 100) / 100)
      } else if (sat.id !== this.hoverSat && !this.flights.has(sat.id)) {
        this.satPhase.set(sat.id, current + speed * dt * (1 + (hashString(sat.id) % 7) / 20))
      }
    }

    // advance asteroid belt phases smoothly (pause smoothly on hover / select / drag)
    for (const ast of this.data.asteroids) {
      if (this.goneAsteroids.has(ast.id)) continue
      if (!this.astPhase.has(ast.id)) {
        this.astPhase.set(ast.id, this.initialAsteroidAngle(ast))
      }
      const prevFactor = this.astSpeedFactor.get(ast.id) ?? 1
      const paused =
        reduced ||
        this.isAsteroidHovered(ast.id) ||
        this.selectedAsteroidId === ast.id ||
        this.dragAsteroid?.id === ast.id
      const factor = reduced ? 0 : lerp(prevFactor, paused ? 0 : 1, 1 - Math.exp(-dt * 10))
      this.astSpeedFactor.set(ast.id, factor)
      if (!reduced && factor > 1e-4) {
        const { speedMult } = this.asteroidOrbitParams(ast)
        const current = this.astPhase.get(ast.id) ?? this.initialAsteroidAngle(ast)
        this.astPhase.set(ast.id, (current + ASTEROID_ORBIT_SPEED * speedMult * factor * dt) % TAU)
      }
    }

    const drawables: Drawable[] = []
    const planetScreens: PlanetScreen[] = []
    const exits = new Map<string, ExpiryFrame>()
    const satScreens: SatScreen[] = []
    const asteroidScreens: AsteroidScreen[] = []
    const nowTs = this.liveNow()

    drawables.push({ depth: originP.depth, draw: () => this.drawCore(originP, t) })

    for (const planet of this.data.planets) {
      let exit: ExpiryFrame | undefined
      if (hasExpired(planet, nowTs, this.data.isToday)) {
        exit = expiryFrame(reduced ? DUST_END_MS : nowTs - planet.endAt)
        exits.set(planet.key, exit)
        this.arrivals.delete(planet.key)
        if (this.hoverPlanet === planet.key) this.setHoverPlanet(null)
        if (exit.dust === 1) continue
      }
      const world = this.planetWorld(planet)
      let p = project(world, cam, vp)
      if (!p.visible) {
        planetScreens.push({
          key: planet.key,
          title: planet.title,
          x: p.x,
          y: p.y,
          r: 0,
          depth: p.depth,
          faded: true,
          visible: false,
          absorb: exit?.absorb
        })
        continue
      }
      let r = Math.max(4, planet.size * p.scale)
      let arrival = 1
      const arrivedAt = this.arrivals.get(planet.key)
      if (arrivedAt !== undefined) {
        arrival = reduced ? 1 : clamp((t - arrivedAt) / ARRIVAL_MS, 0, 1)
        const k = easeOutCubic(arrival)
        const fromX = vp.width / 2
        const fromY = vp.height - 64
        p = { ...p, x: lerp(fromX, p.x, k), y: lerp(fromY, p.y, k) - Math.sin(k * Math.PI) * vp.height * 0.12 }
        r *= lerp(0.35, 1, k)
        if (arrival >= 1) this.arrivals.delete(planet.key)
        else if (!reduced && Math.random() < 0.55) this.burst(p.x, p.y, planet.hue.light, planet.hue.base, 1)
      }
      const fog = fogOf(p.depth)
      const faded = centerRect !== undefined && rectsOverlap({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 }, centerRect, 6)
      // Use the unscaled radius for label clearance so the 10px absorption is independent of sphere size.
      const remaining = 1 - (exit?.absorb ?? 0)
      if (remaining > 0) {
        planetScreens.push({
          key: planet.key, title: planet.title, x: p.x, y: p.y, r, depth: p.depth, faded, visible: true, absorb: exit?.absorb
        })
        const satCount = this.satellitesOf(planet.key).length + this.flightsFor(planet.key)
        if (satCount > 0) this.pushSatelliteOrbit(drawables, planet, world, cam, vp, fog, faded, remaining)
        if (planet.hasRing) this.pushRing(drawables, planet, world, cam, vp, fog, faded, r, t, exit)
      }
      const projected = p
      const dropTargeted =
        !exit &&
        this.dragAsteroid?.moved &&
        this.dragAsteroid.target.kind === 'planet' &&
        this.dragAsteroid.target.planetKey === planet.key
      drawables.push({
        depth: p.depth,
        draw: () => {
          if (!exit || exit.bodyAlpha > 0) {
            this.drawPlanet(planet, projected, r * (exit?.scale ?? 1), originP, fog, faded, t, nowTs, Boolean(dropTargeted), exit)
          }
          if (exit && exit.collapse > 0) {
            this.drawExpiry(planet, projected, r, cam, vp, exit, (1 - fog * 0.4) * (faded ? 0.3 : 1))
          }
        }
      })
    }

    for (const sat of this.data.satellites) {
      if (this.gone.has(sat.id)) continue
      const flight = this.flights.get(sat.id)
      const planet = this.planetByKey(sat.planetKey)
      if (!planet) continue
      const exit = exits.get(planet.key)
      if (exit) {
        if (this.hoverSat === sat.id) this.setHoverSat(null)
        this.arrivals.delete(sat.id)
        if (exit.absorb === 1) {
          if (flight) this.finishFlight(sat.id)
          continue
        }
      }
      let world: Vec3 | null
      let shrink = 1
      if (flight) {
        const k = clamp((t - flight.start) / FLIGHT_MS, 0, 1)
        const target = this.planetWorld(planet)
        const e = easeInCubic(k)
        world = {
          x: lerp(flight.from.x, target.x, e),
          y: lerp(flight.from.y, target.y, e) + Math.sin(k * Math.PI) * planet.size * 1.2,
          z: lerp(flight.from.z, target.z, e)
        }
        shrink = 1 - k * 0.8
        if (k >= 1) {
          this.finishFlight(sat.id)
          continue
        }
      } else {
        world = this.satelliteWorld(sat)
      }
      if (!world) continue
      let p = project(world, cam, vp)
      if (!p.visible) continue
      const arrivedAt = this.arrivals.get(sat.id)
      if (arrivedAt !== undefined && !flight) {
        const k = reduced ? 1 : easeOutCubic(clamp((t - arrivedAt) / 720, 0, 1))
        p = { ...p, x: lerp(vp.width / 2, p.x, k), y: lerp(vp.height - 64, p.y, k) }
        if (k >= 1) this.arrivals.delete(sat.id)
      }
      const r = Math.max(2.6, 0.015 * p.scale) * shrink
      const fog = fogOf(p.depth)
      const hovered = this.hoverSat === sat.id
      const faded = centerRect !== undefined && rectsOverlap({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 }, centerRect, 4)
      if (!flight && !faded && !exit) {
        satScreens.push({ id: sat.id, title: sat.title, planetKey: sat.planetKey, x: p.x, y: p.y, r })
      }
      const projected = p
      drawables.push({
        depth: p.depth,
        draw: () => this.drawSatellite(projected, r, planet, fog, hovered, faded, !!flight, exit)
      })
    }

    // Peripheral asteroid belt
    for (const ast of this.data.asteroids) {
      if (this.goneAsteroids.has(ast.id)) continue
      if (this.dragAsteroid?.moved && this.dragAsteroid.id === ast.id) continue
      const world = this.asteroidWorld(ast)
      let p = project(world, cam, vp)
      if (!p.visible) continue
      const arrivedAt = this.arrivals.get(ast.id)
      if (arrivedAt !== undefined) {
        const k = reduced ? 1 : easeOutCubic(clamp((t - arrivedAt) / 720, 0, 1))
        p = { ...p, x: lerp(vp.width / 2, p.x, k), y: lerp(vp.height - 64, p.y, k) }
        if (k >= 1) this.arrivals.delete(ast.id)
      }
      const r = clamp(0.022 * p.scale, 5.5, 9.5)
      const fog = fogOf(p.depth)
      const faded = centerRect !== undefined && rectsOverlap({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 }, centerRect, 4)
      if (!faded) {
        asteroidScreens.push({
          id: ast.id,
          title: ast.title,
          estimatedMinutes: ast.estimatedMinutes ?? 30,
          x: p.x,
          y: p.y,
          r,
          depth: p.depth
        })
      }
      const hovered = this.isAsteroidHovered(ast.id)
      const selected = this.selectedAsteroidId === ast.id
      const speedFactor = this.astSpeedFactor.get(ast.id) ?? (reduced ? 0 : 1)
      const phase = this.astPhase.get(ast.id) ?? this.initialAsteroidAngle(ast)
      const { radius: orbitRadius, bobPhase } = this.asteroidOrbitParams(ast)
      const projected = p
      drawables.push({
        depth: p.depth,
        draw: () =>
          this.drawAsteroid(
            ast,
            projected,
            r,
            originP,
            fog,
            hovered,
            selected,
            faded,
            t,
            cam,
            vp,
            phase,
            orbitRadius,
            bobPhase,
            speedFactor
          )
      })
    }

    // AI auto-schedule capture flights
    for (const [id, flight] of this.captureFlights) {
      const k = clamp((t - flight.start) / CAPTURE_MS, 0, 1)
      const dest = orbitPoint(flight.targetAngle)
      const e = easeOutCubic(k)
      const world = {
        x: lerp(flight.from.x, dest.x, e),
        y: lerp(flight.from.y, dest.y, e) + Math.sin(k * Math.PI) * 0.22,
        z: lerp(flight.from.z, dest.z, e)
      }
      const p = project(world, cam, vp)
      if (p.visible) {
        drawables.push({
          depth: p.depth,
          draw: () => this.drawCaptureComet(p, flight.color, 1 - k * 0.3)
        })
      }
      if (k >= 1) {
        if (p.visible) this.burst(p.x, p.y, '#FFFFFF', flight.color, 18)
        this.captureFlights.delete(id)
      }
    }

    // the "now" spark (only on today's orbit)
    if (this.data.isToday) {
      const nowAngle = this.nowAngle()
      const nowP = project(orbitPoint(nowAngle), cam, vp)
      if (nowP.visible) drawables.push({ depth: nowP.depth, draw: () => this.drawNow(cam, vp, nowAngle, nowP, t) })
    }

    drawables.sort((a, b) => b.depth - a.depth)
    for (const item of drawables) item.draw()

    this.drawCompletionWaves(cam, vp, t)
    this.drawDragOverlay(cam, vp)
    this.drawParticles(dt)
    this.hitPlanets = exits.size ? planetScreens.filter((p) => !exits.has(p.key)) : planetScreens
    this.hitSats = satScreens
    this.hitAsteroids = asteroidScreens
    this.layoutLabels(planetScreens, asteroidScreens, reserved, fogOf)
    this.layoutFocusedSatellites(planetScreens, satScreens, reserved, t)
    this.positionTooltip(satScreens, asteroidScreens)
  }

  private flightsFor(planetKey: string): number {
    let n = 0
    for (const flight of this.flights.values()) if (flight.planetKey === planetKey) n += 1
    return n
  }

  // ---------------------------------------------------------------- background drawing

  private drawNebula(t: number, cam: Camera): void {
    const ctx = this.ctx
    const { width, height } = this.viewport
    const drift = this.reducedMotion ? 0 : t * 0.001
    const parallax = [7, 15, 26]
    const yawShift = Math.sin(cam.yaw) * 0.5
    this.nebulaLayers.forEach((layer, i) => {
      const amp = parallax[i] ?? 10
      const ox = -width * 0.12 - this.mouse.sx * amp - yawShift * amp * 1.6 + Math.sin(drift * (0.05 + i * 0.03) + i) * amp
      const oy = -height * 0.12 - this.mouse.sy * amp * 0.7 + Math.cos(drift * (0.04 + i * 0.025) + i * 2) * amp * 0.7
      const breathe = this.reducedMotion ? 0.9 : 0.82 + Math.sin(drift * 0.18 + i * 1.7) * 0.1
      ctx.globalAlpha = breathe * 0.24
      ctx.globalCompositeOperation = i === 0 ? 'source-over' : 'lighter'
      ctx.drawImage(layer, ox, oy, width * 1.24, height * 1.24)
    })
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    if (this.vignetteLayer) {
      ctx.globalAlpha = 0.3
      ctx.drawImage(this.vignetteLayer, 0, 0, width, height)
      ctx.globalAlpha = 1
    }
  }

  private drawStars(t: number, cam: Camera): void {
    const ctx = this.ctx
    const { width, height } = this.viewport
    const twinkleTime = this.reducedMotion ? 0 : t * 0.001
    const layerShift = [3, 7, 12]
    for (const star of this.stars) {
      const shift = layerShift[star.layer] ?? 4
      const yawOffset = (cam.yaw / TAU) * width * 0.05 * (star.layer + 1)
      let x = (star.x * width - this.mouse.sx * shift - yawOffset) % width
      if (x < 0) x += width
      const y = star.y * height - this.mouse.sy * shift
      const twinkle = this.reducedMotion ? 0.85 : 0.55 + 0.45 * Math.sin(twinkleTime * star.speed + star.phase)
      const alpha = (0.35 + star.layer * 0.2) * twinkle
      ctx.fillStyle = `rgba(${star.tint}, ${alpha})`
      if (star.r < 0.9) {
        ctx.fillRect(x, y, star.r * 1.6, star.r * 1.6)
      } else {
        ctx.beginPath()
        ctx.arc(x, y, star.r, 0, TAU)
        ctx.fill()
      }
      if (star.flare) {
        const glowR = star.r * 3.8
        const halo = ctx.createRadialGradient(x, y, 0, x, y, glowR)
        halo.addColorStop(0, `rgba(${star.tint}, ${0.18 * twinkle})`)
        halo.addColorStop(1, `rgba(${star.tint}, 0)`)
        ctx.fillStyle = halo
        ctx.beginPath()
        ctx.arc(x, y, glowR, 0, TAU)
        ctx.fill()

        const len = 5.5 + star.r * 5.2 * twinkle
        const diag = len * 0.35
        ctx.strokeStyle = `rgba(${star.tint}, ${0.42 * twinkle})`
        ctx.lineWidth = 0.75
        ctx.beginPath()
        ctx.moveTo(x - len, y)
        ctx.lineTo(x + len, y)
        ctx.moveTo(x, y - len)
        ctx.lineTo(x, y + len)
        ctx.moveTo(x - diag, y - diag)
        ctx.lineTo(x + diag, y + diag)
        ctx.moveTo(x - diag, y + diag)
        ctx.lineTo(x + diag, y - diag)
        ctx.stroke()
      }
    }
  }

  private drawOrbitPlane(cam: Camera, vp: Viewport, originP: Projected): void {
    const ctx = this.ctx
    const pts: Projected[] = []
    for (let i = 0; i <= 64; i += 1) pts.push(project(orbitPoint((i / 64) * TAU, 1.32), cam, vp))
    if (pts.some((p) => !p.visible)) return
    const radius = Math.max(...pts.map((p) => Math.hypot(p.x - originP.x, p.y - originP.y)))
    const g = ctx.createRadialGradient(originP.x, originP.y, 0, originP.x, originP.y, radius)
    g.addColorStop(0, 'rgba(104, 138, 245, 0.085)')
    g.addColorStop(0.55, 'rgba(82, 104, 210, 0.032)')
    g.addColorStop(1, 'rgba(60, 82, 180, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.fill()

    // Inner astrolabe frame subtly enclosing the central clock zone
    ctx.save()
    ctx.strokeStyle = 'rgba(196, 216, 255, 0.11)'
    ctx.lineWidth = 0.7
    let prev = project(orbitPoint(0, 0.46), cam, vp)
    ctx.beginPath()
    for (let i = 1; i <= 64; i += 1) {
      const pt = project(orbitPoint((i / 64) * TAU, 0.46), cam, vp)
      if (pt.visible && prev.visible) {
        ctx.moveTo(prev.x, prev.y)
        ctx.lineTo(pt.x, pt.y)
      }
      prev = pt
    }
    ctx.stroke()
    ctx.restore()
  }

  private drawDust(cam: Camera, vp: Viewport, fogOf: (depth: number) => number): void {
    const ctx = this.ctx
    for (const mote of this.dust) {
      const p = project(mote.p, cam, vp)
      if (!p.visible) continue
      const fog = fogOf(p.depth)
      const size = Math.max(0.4, mote.r * p.scale * 0.0016)
      ctx.fillStyle = `rgba(${mote.tint}, ${0.48 * (1 - fog * 0.75)})`
      ctx.fillRect(p.x, p.y, size, size)
    }
  }

  private drawAsteroidBeltRing(cam: Camera, vp: Viewport, fogOf: (depth: number) => number, t: number): void {
    if (this.data.asteroids.every((a) => this.goneAsteroids.has(a.id)) && !this.dragAsteroid) return
    const ctx = this.ctx
    const steps = 64
    const elapsed = this.reducedMotion ? 0 : t * 0.001
    const ringOffset = elapsed * BELT_RING_SPEED
    ctx.save()
    ctx.lineCap = 'round'

    for (const boundaryR of [1.225, 1.335]) {
      let prevB = project(orbitPoint(0, boundaryR), cam, vp)
      for (let i = 1; i <= steps; i += 1) {
        const p = project(orbitPoint((i / steps) * TAU, boundaryR), cam, vp)
        if (p.visible && prevB.visible) {
          const fog = fogOf((p.depth + prevB.depth) / 2)
          ctx.strokeStyle = `rgba(156, 216, 255, ${lerp(0.12, 0.03, fog)})`
          ctx.lineWidth = 0.6
          ctx.beginPath()
          ctx.moveTo(prevB.x, prevB.y)
          ctx.lineTo(p.x, p.y)
          ctx.stroke()
        }
        prevB = p
      }
    }

    ctx.setLineDash([2, 7])
    let prev = project(orbitPoint(ringOffset, 1.28), cam, vp)
    for (let i = 1; i <= steps; i += 1) {
      const p = project(orbitPoint(ringOffset + (i / steps) * TAU, 1.28), cam, vp)
      if (p.visible && prev.visible) {
        const fog = fogOf((p.depth + prev.depth) / 2)
        ctx.strokeStyle = `rgba(148, 220, 255, ${lerp(0.22, 0.05, fog)})`
        ctx.lineWidth = 0.9
        ctx.beginPath()
        ctx.moveTo(prev.x, prev.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      prev = p
    }
    ctx.setLineDash([])
    for (const mote of this.beltMotes) {
      const angle = mote.angle + elapsed * mote.speed
      const y = Math.sin(angle * 2 + mote.bobPhase) * 0.035
      const p = project({ x: mote.radius * Math.sin(angle), y, z: mote.radius * Math.cos(angle) }, cam, vp)
      if (!p.visible) continue
      const fog = fogOf(p.depth)
      const size = clamp(mote.r * p.scale * 0.0022, 0.7, 2.2)
      ctx.fillStyle = `rgba(${mote.tint}, ${lerp(0.56, 0.14, fog)})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, size, 0, TAU)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawOrbitPath(cam: Camera, vp: Viewport, fogOf: (depth: number) => number): void {
    const ctx = this.ctx
    const steps = 72
    const nowAngle = this.data.isToday ? this.nowAngle() : this.data.dayStart < Date.now() ? TAU : 0

    ctx.save()
    ctx.lineCap = 'round'

    // Concentric inner precision hairline
    let prevInner = project(orbitPoint(0, 0.945), cam, vp)
    for (let i = 1; i <= steps; i += 1) {
      const p = project(orbitPoint((i / steps) * TAU, 0.945), cam, vp)
      if (p.visible && prevInner.visible) {
        const fog = fogOf((p.depth + prevInner.depth) / 2)
        ctx.strokeStyle = `rgba(196, 216, 255, ${lerp(0.16, 0.04, fog)})`
        ctx.lineWidth = 0.6
        ctx.beginPath()
        ctx.moveTo(prevInner.x, prevInner.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      prevInner = p
    }

    // Pass 1: subtle atmospheric bloom underglow
    ctx.globalCompositeOperation = 'lighter'
    let prevBloom = project(orbitPoint(0), cam, vp)
    for (let i = 1; i <= steps; i += 1) {
      const angle = (i / steps) * TAU
      const p = project(orbitPoint(angle), cam, vp)
      if (p.visible && prevBloom.visible) {
        const fog = fogOf((p.depth + prevBloom.depth) / 2)
        const passed = angle <= nowAngle
        const bloomAlpha = lerp(0.11, 0.025, fog)
        ctx.strokeStyle = passed ? `rgba(236, 188, 216, ${bloomAlpha * 0.8})` : `rgba(198, 218, 255, ${bloomAlpha})`
        ctx.lineWidth = lerp(4.8, 2.0, fog)
        ctx.beginPath()
        ctx.moveTo(prevBloom.x, prevBloom.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      prevBloom = p
    }

    // Pass 2: crisp core orbital track
    ctx.globalCompositeOperation = 'source-over'
    let prev = project(orbitPoint(0), cam, vp)
    for (let i = 1; i <= steps; i += 1) {
      const angle = (i / steps) * TAU
      const p = project(orbitPoint(angle), cam, vp)
      if (p.visible && prev.visible) {
        const fog = fogOf((p.depth + prev.depth) / 2)
        const passed = angle <= nowAngle
        const alpha = lerp(0.62, 0.14, fog)
        ctx.strokeStyle = passed ? `rgba(236, 188, 216, ${alpha * 0.78})` : `rgba(198, 218, 255, ${alpha})`
        ctx.lineWidth = lerp(1.55, 0.75, fog)
        ctx.beginPath()
        ctx.moveTo(prev.x, prev.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      prev = p
    }
    ctx.restore()
  }

  private drawOrbitGaps(cam: Camera, vp: Viewport, fogOf: (depth: number) => number, t: number): void {
    if (this.data.gaps.length === 0) return
    const ctx = this.ctx
    const pulse = this.reducedMotion ? 0.55 : 0.48 + Math.sin(t * 0.005) * 0.18
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    for (const gap of this.data.gaps) {
      const span = gap.endAngle - gap.startAngle
      if (span <= 0.01) continue
      const segments = Math.max(4, Math.ceil((span / TAU) * 48))
      let prev = project(orbitPoint(gap.startAngle), cam, vp)
      for (let i = 1; i <= segments; i += 1) {
        const a = gap.startAngle + (i / segments) * span
        const p = project(orbitPoint(a), cam, vp)
        if (p.visible && prev.visible) {
          const fog = fogOf((p.depth + prev.depth) / 2)
          ctx.strokeStyle = `rgba(114, 230, 196, ${pulse * lerp(0.85, 0.3, fog)})`
          ctx.lineWidth = lerp(4.2, 2.2, fog)
          ctx.beginPath()
          ctx.moveTo(prev.x, prev.y)
          ctx.lineTo(p.x, p.y)
          ctx.stroke()
        }
        prev = p
      }
    }
    ctx.restore()
  }

  private drawHourMarks(cam: Camera, vp: Viewport, fogOf: (depth: number) => number, reserved: readonly ReservedArea[]): void {
    const ctx = this.ctx
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let h = 0; h < 24; h += 1) {
      const angle = (h / 24) * TAU
      const major = h % 6 === 0
      const pInner = project(orbitPoint(angle, major ? 0.945 : 0.97), cam, vp)
      const pOuter = project(orbitPoint(angle, major ? 1.032 : 1.0), cam, vp)
      if (pInner.visible && pOuter.visible) {
        const fog = fogOf((pInner.depth + pOuter.depth) / 2)
        ctx.strokeStyle = `rgba(218, 228, 255, ${lerp(major ? 0.78 : 0.36, 0.12, fog)})`
        ctx.lineWidth = major ? 1.15 : 0.75
        ctx.beginPath()
        ctx.moveTo(pInner.x, pInner.y)
        ctx.lineTo(pOuter.x, pOuter.y)
        ctx.stroke()
      }
      if (!major) continue
      const p = project(orbitPoint(angle), cam, vp)
      if (p.visible) {
        const fog = fogOf(p.depth)
        ctx.fillStyle = `rgba(236, 244, 255, ${lerp(0.92, 0.25, fog)})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, 1.8, 0, TAU)
        ctx.fill()
      }
      const lp = project(orbitPoint(angle, 1.12), cam, vp)
      if (!lp.visible) continue
      const fog = fogOf(lp.depth)
      const box = { x: lp.x - 16, y: lp.y - 8, w: 32, h: 16 }
      if (box.x < 4 || box.y < 4 || box.x + box.w > vp.width - 4 || box.y + box.h > vp.height - 4) continue
      if (reserved.some((area) => rectsOverlap(box, area.rect, 2))) continue
      ctx.font = `500 ${Math.round(lerp(11, 9, fog))}px ${this.clockFontFamily}`
      ctx.fillStyle = `rgba(218, 228, 255, ${lerp(0.74, 0.22, fog)})`
      ctx.fillText(`${String(h).padStart(2, '0')}:00`, lp.x, lp.y)
    }
  }

  // ---------------------------------------------------------------- object drawing

  private drawCore(p: Projected, t: number): void {
    if (!p.visible) return
    const ctx = this.ctx
    const pulse = this.reducedMotion ? 1 : 1 + Math.sin(t * 0.0012) * 0.06
    const r = Math.max(30, 0.32 * p.scale) * pulse
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r)
    g.addColorStop(0, 'rgba(235, 244, 255, 0.26)')
    g.addColorStop(0.32, 'rgba(148, 176, 255, 0.12)')
    g.addColorStop(1, 'rgba(110, 140, 235, 0)')
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, TAU)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
  }

  private tiltedSegments(
    center: Vec3,
    radius: number,
    tilt: number,
    node: number,
    cam: Camera,
    vp: Viewport,
    centerDepth: number,
    steps = 44
  ): { back: [Projected, Projected][]; front: [Projected, Projected][] } {
    const back: [Projected, Projected][] = []
    const front: [Projected, Projected][] = []
    let prev = project(tiltedCirclePoint(center, radius, tilt, node, 0), cam, vp)
    for (let i = 1; i <= steps; i += 1) {
      const p = project(tiltedCirclePoint(center, radius, tilt, node, (i / steps) * TAU), cam, vp)
      if (p.visible && prev.visible) {
        ;((p.depth + prev.depth) / 2 > centerDepth ? back : front).push([prev, p])
      }
      prev = p
    }
    return { back, front }
  }

  private strokeSegments(segments: readonly [Projected, Projected][], style: string | CanvasGradient, width: number): void {
    if (segments.length === 0) return
    const ctx = this.ctx
    ctx.strokeStyle = style
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const [a, b] of segments) {
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
    }
    ctx.stroke()
  }

  private pushRing(
    drawables: Drawable[],
    planet: PlanetModel,
    world: Vec3,
    cam: Camera,
    vp: Viewport,
    fog: number,
    faded: boolean,
    screenR: number,
    t: number,
    exit?: ExpiryFrame
  ): void {
    const centerDepth = project(world, cam, vp).depth
    const node = (hashString(planet.title) % 314) / 100
    const inner = this.tiltedSegments(world, planet.size * 1.56, planet.ringTilt, node, cam, vp, centerDepth)
    const mid = this.tiltedSegments(world, planet.size * 1.82, planet.ringTilt, node, cam, vp, centerDepth)
    const outer = this.tiltedSegments(world, planet.size * 2.08, planet.ringTilt, node, cam, vp, centerDepth)
    const dim = (exit ? 1 - exit.absorb : planet.state === 'past' ? 0.45 : 1) * (1 - fog * 0.6) * (faded ? 0.3 : 1)
    const width = clamp(screenR * 0.14, 0.9, 3.0)
    const isGoal = planet.ringKind === 'goal'
    const shimmer = isGoal && !this.reducedMotion ? 0.85 + Math.sin(t * 0.0025) * 0.15 : 1
    const innerColor = isGoal ? '248, 214, 152' : hexToRgb(planet.hue.light)
    const outerColor = isGoal ? '236, 174, 214' : planet.hue.glow
    const draw = (part: 'back' | 'front'): void => {
      this.strokeSegments(mid[part], `rgba(${outerColor}, ${0.22 * dim * shimmer})`, width * 1.6)
      this.strokeSegments(inner[part], `rgba(${innerColor}, ${0.68 * dim * shimmer})`, width)
      this.strokeSegments(outer[part], `rgba(${outerColor}, ${0.42 * dim * shimmer})`, width * 0.55)
    }
    drawables.push({ depth: centerDepth + 1e-4, draw: () => draw('back') })
    drawables.push({ depth: centerDepth - 1e-4, draw: () => draw('front') })
  }

  private pushSatelliteOrbit(
    drawables: Drawable[],
    planet: PlanetModel,
    world: Vec3,
    cam: Camera,
    vp: Viewport,
    fog: number,
    faded: boolean,
    remaining: number
  ): void {
    const centerDepth = project(world, cam, vp).depth
    const { tilt, node } = this.satelliteBands(planet)
    const band0 = this.tiltedSegments(world, planet.size * 2.2, tilt, node, cam, vp, centerDepth)
    const band1 =
      this.satellitesOf(planet.key).length > 1
        ? this.tiltedSegments(world, planet.size * 3.0, tilt + 0.22, node, cam, vp, centerDepth)
        : { back: [], front: [] }
    const focused = this.focusKey === planet.key
    const alpha = (focused ? 0.36 : 0.22) * (1 - fog * 0.6) * (faded ? 0.3 : 1) * remaining
    const draw = (part: 'back' | 'front'): void => {
      this.strokeSegments(band0[part], `rgba(${planet.hue.glow}, ${alpha})`, focused ? 0.9 : 0.7)
      this.strokeSegments(band1[part], `rgba(${planet.hue.glow}, ${alpha * 0.8})`, focused ? 0.75 : 0.6)
    }
    drawables.push({ depth: centerDepth + 2e-4, draw: () => draw('back') })
    drawables.push({ depth: centerDepth - 2e-4, draw: () => draw('front') })
  }

  private drawPlanet(
    planet: PlanetModel,
    p: Projected,
    r: number,
    originP: Projected,
    fog: number,
    faded: boolean,
    t: number,
    nowTs: number,
    dropTargeted: boolean,
    exit?: ExpiryFrame
  ): void {
    const ctx = this.ctx
    const { hue } = planet
    const state = exit ? 'current' : planet.state
    const past = state === 'past'
    const lit = state === 'next' || state === 'current'
    const flashAt = this.flashes.get(planet.key)
    let flash = 0
    if (flashAt !== undefined) {
      const k = (t - flashAt) / 1_300
      if (k >= 1) this.flashes.delete(planet.key)
      else flash = Math.sin(k * Math.PI)
    }
    const boostAt = this.energyBoosts.get(planet.key)
    let boost = 0
    if (boostAt !== undefined) {
      const k = (t - boostAt) / 2_200
      if (k >= 1) this.energyBoosts.delete(planet.key)
      else boost = 1 - k
    }
    const hovered = this.hoverPlanet === planet.key
    const alpha = (past ? 0.5 : 1) * (1 - fog * 0.45) * (faded ? 0.28 : 1) * (exit?.bodyAlpha ?? 1)
    const breathe = this.reducedMotion ? 0 : Math.sin(t * 0.0018 + planet.angle * 3)

    let lx = originP.x - p.x
    let ly = originP.y - p.y
    const len = Math.hypot(lx, ly)
    if (len < 1) {
      lx = -0.55
      ly = -0.83
    } else {
      lx /= len
      ly /= len
    }

    // halo
    ctx.globalCompositeOperation = 'lighter'
    const haloR = r * (lit ? 3.6 + breathe * 0.25 : 2.3) + (flash + boost * 0.6) * r * 1.8
    const halo = ctx.createRadialGradient(p.x, p.y, r * 0.5, p.x, p.y, haloR)
    const extraLight = exit ? -exit.collapse * alpha * 0.38 : flash * 0.5 + boost * 0.3 + (hovered ? 0.12 : 0)
    const haloA = (lit ? 0.5 : past ? 0.12 : 0.28) * alpha + extraLight
    halo.addColorStop(0, `rgba(${hue.glow}, ${haloA})`)
    halo.addColorStop(1, `rgba(${hue.glow}, 0)`)
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(p.x, p.y, haloR, 0, TAU)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'

    // sphere body
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, TAU)
    ctx.clip()
    const body = ctx.createRadialGradient(
      p.x + lx * r * 0.44,
      p.y + ly * r * 0.44,
      r * 0.05,
      p.x + lx * r * 0.14,
      p.y + ly * r * 0.14,
      r * 1.24
    )
    body.addColorStop(0, hue.light)
    body.addColorStop(0.32, hue.base)
    body.addColorStop(0.82, hue.deep)
    body.addColorStop(1, '#060918')
    ctx.fillStyle = body
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)

    // Subtle glassy latitude atmospheric bands
    const bandTilt = (hashString(planet.key) % 314) / 100
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(bandTilt)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.beginPath()
    ctx.ellipse(0, -r * 0.22, r * 1.05, r * 0.18, 0, 0, TAU)
    ctx.fill()
    ctx.fillStyle = `rgba(${hue.glow}, 0.14)`
    ctx.beginPath()
    ctx.ellipse(0, r * 0.2, r * 1.08, r * 0.22, 0, 0, TAU)
    ctx.fill()
    ctx.restore()

    // Night-side terminator crescent shadow
    const terminator = ctx.createRadialGradient(
      p.x - lx * r * 0.55,
      p.y - ly * r * 0.55,
      r * 0.1,
      p.x - lx * r * 0.55,
      p.y - ly * r * 0.55,
      r * 1.15
    )
    terminator.addColorStop(0, 'rgba(4, 7, 22, 0.52)')
    terminator.addColorStop(0.65, 'rgba(4, 7, 22, 0.2)')
    terminator.addColorStop(1, 'rgba(4, 7, 22, 0)')
    ctx.fillStyle = terminator
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)

    // Subsurface caustic glow on the lower-opposite rim
    const caustic = ctx.createRadialGradient(
      p.x - lx * r * 0.5,
      p.y - ly * r * 0.5,
      0,
      p.x - lx * r * 0.5,
      p.y - ly * r * 0.5,
      r * 0.72
    )
    caustic.addColorStop(0, `rgba(${hue.glow}, 0.34)`)
    caustic.addColorStop(1, `rgba(${hue.glow}, 0)`)
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = caustic
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)
    ctx.globalCompositeOperation = 'source-over'

    const veil = fog * 0.42 + (past ? 0.32 : 0)
    if (veil > 0.01) {
      ctx.fillStyle = `rgba(18, 22, 54, ${veil})`
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)
    }
    if (exit) {
      // Preserve a dark band between the blue-white limb and the concentrating core.
      const rim = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r)
      rim.addColorStop(0, '#dafbff')
      rim.addColorStop(0.38, '#408afa')
      rim.addColorStop(0.77, '#081445')
      rim.addColorStop(0.93, '#0c2866')
      rim.addColorStop(1, '#91f8ff')
      ctx.globalAlpha *= exit.collapse
      ctx.fillStyle = rim
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)
    }
    ctx.restore()

    // Two-layered Fresnel sunlit rim & dual-stage specular glint
    const lightAngle = Math.atan2(ly, lx)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.lineCap = 'round'
    ctx.strokeStyle = `rgba(${hue.glow}, ${past ? 0.22 : 0.45})`
    ctx.lineWidth = Math.max(1.6, r * 0.14)
    ctx.beginPath()
    ctx.arc(p.x, p.y, r - ctx.lineWidth * 0.45, lightAngle - 1.22, lightAngle + 1.22)
    ctx.stroke()

    ctx.strokeStyle = `rgba(255, 255, 255, ${past ? 0.28 : 0.72})`
    ctx.lineWidth = Math.max(0.8, r * 0.055)
    ctx.beginPath()
    ctx.arc(p.x, p.y, r - ctx.lineWidth / 2, lightAngle - 1.08, lightAngle + 1.08)
    ctx.stroke()

    const glintOffset = r * (1 - (exit?.absorb ?? 0))
    const sx = p.x + lx * glintOffset * 0.42
    const sy = p.y + ly * glintOffset * 0.42
    const spec = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.34)
    spec.addColorStop(0, `rgba(255, 255, 255, ${past ? 0.32 : 0.78})`)
    spec.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = spec
    ctx.beginPath()
    ctx.arc(sx, sy, r * 0.34, 0, TAU)
    ctx.fill()

    const px = p.x + lx * glintOffset * 0.46
    const py = p.y + ly * glintOffset * 0.46
    ctx.fillStyle = `rgba(255, 255, 255, ${past ? 0.38 : 0.92})`
    ctx.beginPath()
    ctx.arc(px, py, Math.max(0.8, r * 0.08), 0, TAU)
    ctx.fill()
    ctx.restore()

    if (state === 'current' && !faded) {
      ctx.save()
      ctx.globalAlpha = 1 - (exit?.absorb ?? 0)
      const k = clamp((nowTs - planet.startAt) / Math.max(1, planet.endAt - planet.startAt), 0, 1)
      ctx.strokeStyle = `rgba(${hue.glow}, 0.2)`
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 1.5, 0, TAU)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)'
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 1.5, -Math.PI / 2, -Math.PI / 2 + k * TAU)
      ctx.stroke()
      ctx.restore()
    } else if (state === 'next' && !faded) {
      ctx.strokeStyle = `rgba(${hue.glow}, ${0.4 + breathe * 0.14})`
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * (1.56 + breathe * 0.08), 0, TAU)
      ctx.stroke()
    }

    if (dropTargeted) {
      ctx.save()
      ctx.strokeStyle = 'rgba(114, 230, 196, 0.92)'
      ctx.lineWidth = 2
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 2.15 + Math.sin(t * 0.008) * 3, 0, TAU)
      ctx.stroke()
      ctx.restore()
    } else if (hovered) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
      ctx.lineWidth = 1
      ctx.setLineDash([2, 4])
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 1.85, 0, TAU)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  private drawExpiry(
    planet: PlanetModel,
    p: Projected,
    r: number,
    cam: Camera,
    vp: Viewport,
    exit: ExpiryFrame,
    alpha: number
  ): void {
    const ctx = this.ctx
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    if (exit.ringAlpha > 0) {
      const world = this.planetWorld(planet)
      const radius = (r / p.scale) * exit.ringScale
      const steps = clamp(Math.ceil(r * exit.ringScale), 44, 112)
      const ring = this.tiltedSegments(world, radius, 0, 0, cam, vp, p.depth, steps)
      // Two caustics travel around one coplanar ring. Project them in the same plane
      // as its vertices, so they stay attached even when the camera turns edge-on.
      const segments = [...ring.back, ...ring.front]
      ctx.globalAlpha = alpha * exit.ringAlpha
      drawOrbitGleam(ctx, planet, cam, vp, exit.pulse)
      this.strokeSegments(segments, 'rgba(95, 58, 255, 0.07)', clamp(r * 0.48, 5, 15))
      this.strokeSegments(segments, 'rgba(41, 101, 255, 0.14)', 4.6)
      this.strokeSegments(segments, 'rgba(60, 166, 255, 0.27)', 2.2)
      this.strokeSegments(ring.back, 'rgba(162, 166, 255, 0.68)', 0.7)
      this.strokeSegments(ring.front, '#b8f8ff', 0.9)
      for (const side of [0, Math.PI]) {
        const phase = side - cam.yaw + exit.pulse * 4.5
        const glint = project(tiltedCirclePoint(world, radius, 0, 0, phase), cam, vp)
        if (!glint.visible) continue
        const caustic = ctx.createRadialGradient(glint.x, glint.y, 0, glint.x, glint.y, r)
        caustic.addColorStop(0, '#ffffff')
        caustic.addColorStop(0.14, '#77f5ffb0')
        caustic.addColorStop(0.6, '#2385fc40')
        caustic.addColorStop(1, '#394bfa00')
        this.strokeSegments(segments, caustic, 1.6)
        ctx.save()
        ctx.globalAlpha *= 0.54
        this.strokeSegments(segments, caustic, 3.8)
        ctx.restore()
      }
    }
    ctx.translate(p.x, p.y)
    ctx.rotate(projectedTangent(planet, cam, vp))
    if (exit.bodyAlpha > 0) {
      ctx.globalAlpha = alpha * exit.absorb * exit.bodyAlpha
      drawChargingRim(ctx, r * exit.scale, exit)
    }
    ctx.globalAlpha = alpha
    drawCoreFlare(ctx, r, exit)
    if (exit.dust > 0) drawTangentDust(ctx, r, exit, mulberry32(hashString(planet.key)))
    ctx.restore()
  }

  private drawSatellite(
    p: Projected,
    r: number,
    planet: PlanetModel,
    fog: number,
    hovered: boolean,
    faded: boolean,
    flying: boolean,
    exit?: ExpiryFrame
  ): void {
    const ctx = this.ctx
    const alpha = (1 - fog * 0.55) * (faded ? 0.25 : 1) * (exit ? 1 - exit.absorb : planet.state === 'past' ? 0.75 : 1)
    const glowR = r * (hovered ? 4.4 : 3)
    ctx.globalCompositeOperation = 'lighter'
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR)
    g.addColorStop(0, `rgba(${planet.hue.glow}, ${(flying ? 0.85 : 0.45) * alpha})`)
    g.addColorStop(1, `rgba(${planet.hue.glow}, 0)`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y, glowR, 0, TAU)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
    const body = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.35, 0, p.x, p.y, r)
    body.addColorStop(0, `rgba(255, 255, 255, ${alpha})`)
    body.addColorStop(0.55, `rgba(${hexToRgb(planet.hue.light)}, ${alpha})`)
    body.addColorStop(1, `rgba(${hexToRgb(planet.hue.base)}, ${alpha})`)
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, TAU)
    ctx.fill()
    if (hovered) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 4, 0, TAU)
      ctx.stroke()
    }
  }

  private drawAsteroid(
    ast: SceneAsteroid,
    p: Projected,
    r: number,
    originP: Projected,
    fog: number,
    hovered: boolean,
    selected: boolean,
    faded: boolean,
    t: number,
    cam: Camera,
    vp: Viewport,
    phase: number,
    orbitRadius: number,
    bobPhase: number,
    speedFactor: number
  ): void {
    const ctx = this.ctx
    const hue = CATEGORY_HUES[ast.category ?? 'other']
    const alpha = (1 - fog * 0.45) * (faded ? 0.28 : 1)
    const seed = hashString(ast.id)
    const rot = (seed % 628) / 100 + (this.reducedMotion ? 0 : t * 0.0003 * ((seed % 2) * 2 - 1))
    const active = hovered || selected

    if (!this.reducedMotion && speedFactor > 0.06 && !faded) {
      const steps = 8
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.lineCap = 'round'
      const tailAngle0 = phase - steps * 0.022 * speedFactor
      let prev = project(
        { x: orbitRadius * Math.sin(tailAngle0), y: Math.sin(tailAngle0 * 2 + bobPhase) * 0.042, z: orbitRadius * Math.cos(tailAngle0) },
        cam,
        vp
      )
      for (let i = steps - 1; i >= 0; i -= 1) {
        const a = phase - i * 0.022 * speedFactor
        const pt =
          i === 0
            ? p
            : project(
                { x: orbitRadius * Math.sin(a), y: Math.sin(a * 2 + bobPhase) * 0.042, z: orbitRadius * Math.cos(a) },
                cam,
                vp
              )
        if (pt.visible && prev.visible) {
          const k = 1 - i / steps
          ctx.strokeStyle = `rgba(${hue.glow}, ${0.42 * k * k * alpha * speedFactor})`
          ctx.lineWidth = 0.6 + k * 2.0
          ctx.beginPath()
          ctx.moveTo(prev.x, prev.y)
          ctx.lineTo(pt.x, pt.y)
          ctx.stroke()
        }
        prev = pt
      }
      ctx.restore()
    }

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const glowR = r * (active ? 4.0 : 2.7)
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR)
    g.addColorStop(0, `rgba(${hue.glow}, ${(active ? 0.72 : 0.36) * alpha})`)
    g.addColorStop(1, `rgba(${hue.glow}, 0)`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y, glowR, 0, TAU)
    ctx.fill()
    ctx.restore()

    let lx = originP.visible ? originP.x - p.x : -0.6
    let ly = originP.visible ? originP.y - p.y : -0.8
    const len = Math.hypot(lx, ly)
    if (len < 1) {
      lx = -0.6
      ly = -0.8
    } else {
      lx /= len
      ly /= len
    }
    const cosNeg = Math.cos(-rot)
    const sinNeg = Math.sin(-rot)
    const localLx = lx * cosNeg - ly * sinNeg
    const localLy = lx * sinNeg + ly * cosNeg

    const sides = 6 + (seed % 2)
    const verts: { x: number; y: number }[] = []
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * TAU
      const rad = r * (0.76 + (((seed >> (i * 3)) & 7) / 7) * 0.38)
      verts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad })
    }

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(p.x, p.y)
    ctx.rotate(rot)
    ctx.beginPath()
    verts.forEach((v, i) => {
      if (i === 0) ctx.moveTo(v.x, v.y)
      else ctx.lineTo(v.x, v.y)
    })
    ctx.closePath()
    const bodyGrad = ctx.createRadialGradient(
      localLx * r * 0.35,
      localLy * r * 0.35,
      r * 0.04,
      0,
      0,
      r * 1.15
    )
    bodyGrad.addColorStop(0, '#FFFFFF')
    bodyGrad.addColorStop(0.24, hue.light)
    bodyGrad.addColorStop(0.68, hue.base)
    bodyGrad.addColorStop(1, hue.deep)
    ctx.fillStyle = bodyGrad
    ctx.fill()

    // Internal crystalline facets
    const apex = { x: localLx * r * 0.2, y: localLy * r * 0.2 }
    const v0 = verts[0]!
    const v1 = verts[1]!
    const v3 = verts[3 % sides]!
    const v4 = verts[4 % sides]!

    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)'
    ctx.beginPath()
    ctx.moveTo(apex.x, apex.y)
    ctx.lineTo(v0.x, v0.y)
    ctx.lineTo(v1.x, v1.y)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = 'rgba(6, 10, 28, 0.30)'
    ctx.beginPath()
    ctx.moveTo(apex.x, apex.y)
    ctx.lineTo(v3.x, v3.y)
    ctx.lineTo(v4.x, v4.y)
    ctx.closePath()
    ctx.fill()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 0.65
    ctx.beginPath()
    for (let i = 0; i < sides; i += 2) {
      const v = verts[i]!
      ctx.moveTo(apex.x, apex.y)
      ctx.lineTo(v.x, v.y)
    }
    ctx.stroke()

    ctx.beginPath()
    verts.forEach((v, i) => {
      if (i === 0) ctx.moveTo(v.x, v.y)
      else ctx.lineTo(v.x, v.y)
    })
    ctx.closePath()
    ctx.strokeStyle = hue.base
    ctx.lineWidth = active ? 1.8 : 1.2
    ctx.stroke()
    ctx.strokeStyle = active ? '#FFFFFF' : 'rgba(235, 246, 255, 0.58)'
    ctx.lineWidth = active ? 1.0 : 0.75
    ctx.stroke()

    // Subtle starlight glint on brightest sunlit vertex
    let glint = v0
    let bestDot = -Infinity
    for (const v of verts) {
      const dot = v.x * localLx + v.y * localLy
      if (dot > bestDot) {
        bestDot = dot
        glint = v
      }
    }
    ctx.restore()

    // Render crisp screen-aligned 4-point sparkle on the sunlit crystal corner
    if (!faded) {
      const cosR = Math.cos(rot)
      const sinR = Math.sin(rot)
      const gx = p.x + glint.x * cosR - glint.y * sinR
      const gy = p.y + glint.x * sinR + glint.y * cosR
      const glintR = active ? 3.8 : 2.6
      ctx.save()
      ctx.globalAlpha = alpha * (active ? 0.95 : 0.68)
      ctx.strokeStyle = '#FFFFFF'
      ctx.lineWidth = 0.7
      ctx.beginPath()
      ctx.moveTo(gx - glintR, gy)
      ctx.lineTo(gx + glintR, gy)
      ctx.moveTo(gx, gy - glintR)
      ctx.lineTo(gx, gy + glintR)
      ctx.stroke()
      ctx.restore()
    }

    if (selected) {
      const pulse = this.reducedMotion ? 0 : Math.sin(t * 0.005) * 1.5
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 6 + pulse, 0, TAU)
      ctx.stroke()
      ctx.strokeStyle = `rgba(${hue.glow}, 0.55)`
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 10 + pulse, 0, TAU)
      ctx.stroke()
      ctx.restore()
    } else if (hovered) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
      ctx.lineWidth = 1
      ctx.setLineDash([2, 3])
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 6, 0, TAU)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  private drawCaptureComet(p: Projected, color: string, alpha: number): void {
    const ctx = this.ctx
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 16)
    g.addColorStop(0, `rgba(255, 255, 255, ${0.95 * alpha})`)
    g.addColorStop(0.4, color)
    g.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y, 16, 0, TAU)
    ctx.fill()
    ctx.restore()
  }

  private drawCompletionWaves(cam: Camera, vp: Viewport, t: number): void {
    if (this.waves.length === 0) return
    const ctx = this.ctx
    const nextWaves: CompletionWave[] = []
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const wave of this.waves) {
      const k = (t - wave.start) / WAVE_MS
      if (k >= 1) continue
      nextWaves.push(wave)
      const planet = this.planetByKey(wave.planetKey)
      if (!planet) continue
      const p = project(this.planetWorld(planet), cam, vp)
      if (!p.visible) continue
      const baseR = Math.max(6, planet.size * p.scale)
      const radius = baseR * (1.3 + easeOutCubic(k) * 3.4)
      ctx.strokeStyle = `rgba(${planet.hue.glow}, ${(1 - k) * 0.78})`
      ctx.lineWidth = 2.4 * (1 - k * 0.6)
      ctx.beginPath()
      ctx.arc(p.x, p.y, radius, 0, TAU)
      ctx.stroke()
    }
    ctx.restore()
    this.waves = nextWaves
  }

  private drawDragOverlay(cam: Camera, vp: Viewport): void {
    const drag = this.dragAsteroid
    if (!drag || !drag.moved) return
    const ctx = this.ctx

    ctx.save()
    if (drag.target.kind === 'orbit') {
      const targetP = project(orbitPoint(drag.target.angle), cam, vp)
      if (targetP.visible) {
        ctx.strokeStyle = 'rgba(114, 230, 196, 0.55)'
        ctx.lineWidth = 1.3
        ctx.setLineDash([4, 4])
        ctx.beginPath()
        ctx.moveTo(drag.currentX, drag.currentY)
        ctx.lineTo(targetP.x, targetP.y)
        ctx.stroke()
        ctx.setLineDash([])

        ctx.globalCompositeOperation = 'lighter'
        const r = clamp(0.05 * targetP.scale, 8, 20)
        const grad = ctx.createRadialGradient(targetP.x, targetP.y, 0, targetP.x, targetP.y, r * 2)
        grad.addColorStop(0, 'rgba(220, 255, 245, 0.95)')
        grad.addColorStop(0.5, 'rgba(114, 230, 196, 0.5)')
        grad.addColorStop(1, 'rgba(114, 230, 196, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(targetP.x, targetP.y, r * 2, 0, TAU)
        ctx.fill()
      }
    }

    ctx.globalCompositeOperation = 'lighter'
    const g = ctx.createRadialGradient(drag.currentX, drag.currentY, 0, drag.currentX, drag.currentY, 18)
    g.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
    g.addColorStop(0.45, 'rgba(167, 123, 255, 0.65)')
    g.addColorStop(1, 'rgba(167, 123, 255, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(drag.currentX, drag.currentY, 18, 0, TAU)
    ctx.fill()
    ctx.restore()
  }

  private drawNow(cam: Camera, vp: Viewport, angle: number, head: Projected, t: number): void {
    const ctx = this.ctx
    const tail = 32
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    let prev = project(orbitPoint(angle - tail * 0.009), cam, vp)
    for (let i = tail - 1; i >= 0; i -= 1) {
      const p = i === 0 ? head : project(orbitPoint(angle - i * 0.009), cam, vp)
      if (p.visible && prev.visible) {
        const k = 1 - i / tail
        const r = Math.round(lerp(182, 240, k))
        const g = Math.round(lerp(222, 248, k))
        ctx.strokeStyle = `rgba(${r}, ${g}, 255, ${0.46 * k * k})`
        ctx.lineWidth = 0.6 + k * 2.5
        ctx.beginPath()
        ctx.moveTo(prev.x, prev.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      prev = p
    }
    const pulse = this.reducedMotion ? 1 : 1 + Math.sin(t * 0.004) * 0.16
    const glowR = 16 * pulse
    const g = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, glowR)
    g.addColorStop(0, 'rgba(236, 250, 255, 0.96)')
    g.addColorStop(0.28, 'rgba(148, 224, 255, 0.48)')
    g.addColorStop(1, 'rgba(148, 224, 255, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(head.x, head.y, glowR, 0, TAU)
    ctx.fill()

    // Crisp 4-point star flare pointer
    const flareR = 8 * (this.reducedMotion ? 1 : 0.94 + Math.sin(t * 0.004) * 0.06)
    ctx.strokeStyle = 'rgba(232, 248, 255, 0.88)'
    ctx.lineWidth = 0.85
    ctx.beginPath()
    ctx.moveTo(head.x - flareR, head.y)
    ctx.lineTo(head.x + flareR, head.y)
    ctx.moveTo(head.x, head.y - flareR)
    ctx.lineTo(head.x, head.y + flareR)
    ctx.stroke()

    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.arc(head.x, head.y, 2.5, 0, TAU)
    ctx.fill()
  }

  private drawParticles(dt: number): void {
    if (this.particles.length === 0) return
    const ctx = this.ctx
    ctx.globalCompositeOperation = 'lighter'
    this.particles = this.particles.filter((pt) => {
      pt.life += dt
      if (pt.life >= pt.max) return false
      pt.vx *= 1 - dt * 1.8
      pt.vy *= 1 - dt * 1.8
      pt.x += pt.vx * dt
      pt.y += pt.vy * dt
      const k = 1 - pt.life / pt.max
      ctx.fillStyle = pt.color
      ctx.globalAlpha = k * 0.9
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, pt.size * (0.5 + k * 0.5), 0, TAU)
      ctx.fill()
      return true
    })
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }

  // ---------------------------------------------------------------- DOM overlays

  private layoutLabels(
    screens: readonly PlanetScreen[],
    asteroids: readonly AsteroidScreen[],
    reserved: readonly ReservedArea[],
    fogOf: (depth: number) => number
  ): void {
    const requests: LabelRequest[] = []
    for (const s of screens) {
      const size = this.labelSizes.get(s.key)
      if (!size || !s.visible || s.faded || s.key === this.focusKey) continue
      // A close-up or a crowded orbit may already have hidden this label.
      if (s.absorb !== undefined && this.labelStyle.get(s.key) === 'hidden') continue
      requests.push({
        key: s.key,
        anchorX: s.x,
        anchorY: s.y,
        gap: s.r,
        width: size.w,
        height: size.h,
        priority: s.depth - (s.key === this.hoverPlanet ? 10 : 0)
      })
    }

    if (!this.focusKey) {
      for (const a of asteroids) {
        const size = this.astLabelSizes.get(a.id)
        if (!size) continue
        const boosted = this.isAsteroidHovered(a.id) || a.id === this.selectedAsteroidId ? 20 : 0
        requests.push({
          key: `ast:${a.id}`,
          anchorX: a.x,
          anchorY: a.y,
          gap: a.r,
          width: size.w,
          height: size.h,
          priority: a.depth + 40 - boosted
        })
      }
    }

    const vp = this.viewport
    const placements = placeLabels(
      requests,
      { x: 0, y: 0, w: vp.width, h: vp.height },
      reserved.map((area) => area.rect),
      6,
      this.labelPreferredDir
    )
    const byKey = new Map(placements.map((item) => [item.key, item]))
    for (const item of placements) {
      if (item.visible) this.labelPreferredDir.set(item.key, item.dirIndex)
    }

    for (const [key, el] of this.labelEls) {
      const placement = byKey.get(key)
      const screen = screens.find((s) => s.key === key)
      const absorb = screen?.absorb ?? 0
      let style: string
      if (!placement || !placement.visible || !screen) {
        style = 'hidden'
      } else {
        const fog = fogOf(screen.depth)
        const centerX = placement.x + (this.labelSizes.get(key)?.w ?? 0) / 2
        const dx = clamp(screen.x - centerX, -10, 10) * absorb
        const opacity = (1 - fog * 0.4) * (1 - absorb)
        style = `${(Math.round(placement.x) + dx).toFixed(2)},${Math.round(placement.y)},${opacity.toFixed(2)}`
      }
      const hoverFlag = key === this.hoverPlanet ? 'true' : 'false'
      if (el.dataset.hover !== hoverFlag) el.dataset.hover = hoverFlag
      if (this.labelStyle.get(key) === style) continue
      this.labelStyle.set(key, style)
      el.style.filter = absorb ? `blur(${(absorb * 2.4).toFixed(2)}px)` : ''
      if (style === 'hidden') {
        el.style.opacity = '0'
        el.style.visibility = 'hidden'
      } else {
        const [x, y, o] = style.split(',')
        el.style.visibility = 'visible'
        el.style.opacity = o ?? '1'
        el.style.transform = `translate3d(${x}px, ${y}px, 0)`
      }
    }

    for (const [id, el] of this.astLabelEls) {
      const placement = byKey.get(`ast:${id}`)
      const screen = asteroids.find((a) => a.id === id)
      let style: string
      if (this.focusKey || !placement || !placement.visible || !screen) {
        style = 'hidden'
      } else {
        const fog = fogOf(screen.depth)
        style = `${placement.x.toFixed(1)},${placement.y.toFixed(1)},${(0.92 - fog * 0.35).toFixed(2)}`
      }
      const activeFlag = this.isAsteroidHovered(id) || id === this.selectedAsteroidId ? 'true' : 'false'
      if (el.dataset.active !== activeFlag) el.dataset.active = activeFlag
      if (this.astLabelStyle.get(id) === style) continue
      this.astLabelStyle.set(id, style)
      if (style === 'hidden') {
        el.style.opacity = '0'
        el.style.visibility = 'hidden'
      } else {
        const [x, y, o] = style.split(',')
        el.style.visibility = 'visible'
        el.style.opacity = o ?? '0.9'
        el.style.transform = `translate3d(${x}px, ${y}px, 0)`
      }
    }
  }

  private layoutFocusedSatellites(
    planetScreens: readonly PlanetScreen[],
    satScreens: readonly SatScreen[],
    reserved: readonly ReservedArea[],
    t: number
  ): void {
    const focused = this.focusKey ? planetScreens.find((p) => p.key === this.focusKey && p.visible) : undefined
    const ready = focused !== undefined && (!this.tween || (t - this.tween.start) / this.tween.duration > 0.45)

    if (!focused || !ready) {
      for (const [id, el] of this.satLabelEls) {
        if (this.satLabelStyle.get(id) !== 'hidden') {
          this.satLabelStyle.set(id, 'hidden')
          el.style.opacity = '0'
          el.style.visibility = 'hidden'
        }
      }
      return
    }

    const activeSats = satScreens.filter((s) => s.planetKey === focused.key)
    const vp = this.viewport
    const ctx = this.ctx
    const placed: Rect[] = [
      ...reserved.map((area) => area.rect),
      {
        x: focused.x - focused.r * 1.15,
        y: focused.y - focused.r * 1.15,
        w: focused.r * 2.3,
        h: focused.r * 2.3
      }
    ]

    for (const [id, el] of this.satLabelEls) {
      const sat = activeSats.find((s) => s.id === id)
      if (!sat) {
        if (this.satLabelStyle.get(id) !== 'hidden') {
          this.satLabelStyle.set(id, 'hidden')
          el.style.opacity = '0'
          el.style.visibility = 'hidden'
        }
        continue
      }

      const w = Math.max(72, el.offsetWidth || 110)
      const h = Math.max(24, el.offsetHeight || 26)
      const dx = sat.x - focused.x
      const dy = sat.y - focused.y
      const dist = Math.hypot(dx, dy) || 1
      const nx = dx / dist
      const ny = dy / dist
      let cx = sat.x + nx * 16 - (nx < 0 ? w : 0)
      let cy = sat.y + ny * 12 - h / 2

      for (let step = 0; step < 8; step += 1) {
        const box = {
          x: clamp(cx, 12, Math.max(12, vp.width - w - 12)),
          y: clamp(cy, 66, Math.max(66, vp.height - h - 92)),
          w,
          h
        }
        if (!placed.some((other) => rectsOverlap(box, other, 6))) {
          cx = box.x
          cy = box.y
          placed.push(box)
          break
        }
        if (step % 2 === 0) {
          cy += ny >= 0 ? h + 6 : -(h + 6)
        } else {
          cx -= w * 0.45
        }
        cx = clamp(cx, 12, Math.max(12, vp.width - w - 12))
        cy = clamp(cy, 66, Math.max(66, vp.height - h - 92))
        if (step === 7) placed.push({ x: cx, y: cy, w, h })
      }

      const anchorX = sat.x < cx ? cx : sat.x > cx + w ? cx + w : cx + w / 2
      const anchorY = cy + h / 2
      ctx.save()
      const grad = ctx.createLinearGradient(sat.x, sat.y, anchorX, anchorY)
      grad.addColorStop(0, 'rgba(226, 214, 255, 0.45)')
      grad.addColorStop(1, 'rgba(226, 214, 255, 0.14)')
      ctx.strokeStyle = grad
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(sat.x, sat.y)
      ctx.lineTo(anchorX, anchorY)
      ctx.stroke()
      ctx.restore()

      const style = `${Math.round(cx)},${Math.round(cy)}`
      if (this.satLabelStyle.get(id) !== style) {
        this.satLabelStyle.set(id, style)
        el.style.visibility = 'visible'
        el.style.opacity = '1'
        el.style.transform = `translate3d(${Math.round(cx)}px, ${Math.round(cy)}px, 0)`
      }
    }
  }

  private positionTooltip(sats: readonly SatScreen[], asteroids: readonly AsteroidScreen[]): void {
    const el = this.tooltipEl
    if (!el) return
    if (this.dragAsteroid?.moved) {
      if (el.dataset.open !== 'false') {
        el.dataset.open = 'false'
        el.style.opacity = '0'
      }
      return
    }
    const hoveredSat = this.hoverSat && !this.focusKey ? sats.find((s) => s.id === this.hoverSat) : undefined
    const hoveredAst = !hoveredSat && this.hoverAsteroid ? asteroids.find((a) => a.id === this.hoverAsteroid) : undefined
    const target = hoveredSat
      ? { x: hoveredSat.x, y: hoveredSat.y, r: hoveredSat.r, text: `${hoveredSat.title} · 点击完成`, kind: 'sat' }
      : hoveredAst
        ? {
            x: hoveredAst.x,
            y: hoveredAst.y,
            r: hoveredAst.r,
            text: `${hoveredAst.title} · 点击查看 / 拖拽入轨`,
            kind: 'ast'
          }
        : undefined

    if (!target) {
      if (el.dataset.open !== 'false') {
        el.dataset.open = 'false'
        el.style.opacity = '0'
      }
      return
    }
    if (el.textContent !== target.text) el.textContent = target.text
    el.dataset.kind = target.kind
    el.dataset.open = 'true'
    el.style.opacity = '1'
    const w = el.offsetWidth
    const x = clamp(target.x - w / 2, 8, this.viewport.width - w - 8)
    const y = Math.max(8, target.y - target.r - 36)
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
  }
}

export { DAY_MS }
