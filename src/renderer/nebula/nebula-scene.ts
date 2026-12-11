import {
  DAY_MS,
  ORIGIN,
  angleOfRatio,
  clamp,
  closeUpCamera,
  dayRatio,
  easeInCubic,
  easeInOutCubic,
  easeOutCubic,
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
  tiltedCirclePoint,
  type Camera,
  type LabelRequest,
  type PlanetModel,
  type Projected,
  type Rect,
  type Vec3,
  type Viewport
} from './orbit-math'

export interface SceneSatellite {
  readonly id: string
  readonly title: string
  readonly planetKey: string
}

export interface SceneData {
  readonly planets: readonly PlanetModel[]
  readonly satellites: readonly SceneSatellite[]
  readonly now: number
  readonly dayStart: number
}

export interface ReservedArea {
  readonly rect: Rect
  /** The clock/核心 area: planets crossing it are faded so the text stays readable. */
  readonly center?: boolean
}

export interface SceneCallbacks {
  readonly onClickPlanet: (key: string) => void
  readonly onBackgroundClick: () => void
  readonly onSatelliteDone: (id: string) => void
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

interface SatScreen {
  readonly id: string
  readonly title: string
  readonly x: number
  readonly y: number
  readonly r: number
}

interface PlanetScreen {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly r: number
  readonly depth: number
  readonly faded: boolean
  readonly visible: boolean
}

type Drawable = { readonly depth: number; readonly draw: () => void }

const TAU = Math.PI * 2
const IDLE_RETURN_MS = 6_500
const FLIGHT_MS = 680
const ARRIVAL_MS = 1_400
const SAT_PERIOD_S = 46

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
  private dpr = 1
  private nebulaLayers: HTMLCanvasElement[] = []
  private stars: StarDot[] = []
  private dust: DustMote[] = []
  private particles: Particle[] = []

  private data: SceneData = { planets: [], satellites: [], now: Date.now(), dayStart: Date.now() }
  private knownPlanets = new Set<string>()
  private knownSatellites = new Set<string>()
  private hasData = false
  private arrivals = new Map<string, number>()
  private satPhase = new Map<string, number>()
  private flights = new Map<string, Flight>()
  private gone = new Set<string>()
  private flashes = new Map<string, number>()

  private cam: Camera = presetCamera('default', 0)
  private preset: ViewPreset = 'default'
  private tween: { from: Camera; to: Camera; start: number; duration: number } | null = null
  private focusKey: string | null = null
  private lastInteraction = -Infinity

  private pointers = new Map<number, { x: number; y: number }>()
  private dragStart: { x: number; y: number; yaw: number; pitch: number } | null = null
  private dragged = false
  private pinchStart: { dist: number; distance: number } | null = null
  private mouse = { x: 0, y: 0, sx: 0, sy: 0 }
  private hoverSat: string | null = null
  private hoverPlanet: string | null = null
  private hoverPoint: { x: number; y: number } | null = null
  private hoverRaf = 0
  private canvasOrigin = { left: 0, top: 0 }

  private hitPlanets: PlanetScreen[] = []
  private hitSats: SatScreen[] = []
  private labelEls = new Map<string, HTMLElement>()
  private labelSizes = new Map<string, { w: number; h: number }>()
  private labelStyle = new Map<string, string>()
  private tooltipEl: HTMLElement | null = null
  private reservedCache: { at: number; areas: readonly ReservedArea[] } = { at: -Infinity, areas: [] }

  private raf = 0
  private lastFrame = 0
  private lastPaint = 0
  private dirty = true
  private running = false
  private resizeObserver: ResizeObserver
  private resizeTimer: number | null = null
  private readonly cleanups: (() => void)[] = []

  constructor(canvas: HTMLCanvasElement, callbacks: SceneCallbacks, options: { reducedMotion: boolean }) {
    this.canvas = canvas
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
    }
    this.knownPlanets = new Set(data.planets.map((planet) => planet.key))
    this.knownSatellites = new Set(data.satellites.map((sat) => sat.id))
    for (const id of [...this.gone]) if (!this.knownSatellites.has(id)) this.gone.delete(id)
    this.data = data
    if (!this.hasData) {
      this.hasData = true
      this.cam = this.presetFor('default')
    }
    if (this.focusKey && !this.knownPlanets.has(this.focusKey)) this.clearFocus()
    this.dirty = true
  }

  setLabelElement(key: string, el: HTMLElement | null): void {
    if (el) {
      this.labelEls.set(key, el)
      this.labelSizes.set(key, { w: el.offsetWidth, h: el.offsetHeight })
    } else {
      this.labelEls.delete(key)
      this.labelSizes.delete(key)
      this.labelStyle.delete(key)
    }
    this.dirty = true
  }

  setTooltipElement(el: HTMLElement | null): void {
    this.tooltipEl = el
  }

  remeasureLabels(): void {
    for (const [key, el] of this.labelEls) this.labelSizes.set(key, { w: el.offsetWidth, h: el.offsetHeight })
    this.dirty = true
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced
    this.dirty = true
  }

  setPreset(preset: ViewPreset): void {
    this.preset = preset
    this.focusKey = null
    this.flyTo(this.presetFor(preset), 1_250)
  }

  focusPlanet(key: string): void {
    const planet = this.data.planets.find((item) => item.key === key)
    if (!planet) return
    this.focusKey = key
    this.flyTo(closeUpCamera(planet.angle, planet.orbitRadius), 1_350)
  }

  clearFocus(): void {
    if (!this.focusKey) return
    this.focusKey = null
    this.flyTo(this.presetFor(this.preset), 1_150)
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
      const animating =
        this.tween !== null || this.flights.size > 0 || this.particles.length > 0 || this.arrivals.size > 0 || this.dragged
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
      this.setHoverPlanet(null)
    }
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      this.interact()
      this.tween = null
      const factor = Math.exp(e.deltaY * 0.0012)
      this.cam = { ...this.cam, distance: clamp(this.cam.distance * factor, this.focusKey ? 0.55 : 1.5, 6) }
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
    this.buildStars(width, height)
    this.buildDust()
    this.reservedCache.at = -Infinity
    this.remeasureLabels()
  }

  // ---------------------------------------------------------------- input

  private interact(): void {
    this.lastInteraction = performance.now()
    this.dirty = true
  }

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
    this.interact()
    if (this.pointers.size === 1) {
      this.dragStart = { x: p.x, y: p.y, yaw: this.cam.yaw, pitch: this.cam.pitch }
      this.dragged = false
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      this.pinchStart = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), distance: this.cam.distance }
      this.dragged = true
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const p = this.localPoint(e)
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p)

    if (this.pointers.size === 2 && this.pinchStart) {
      const [a, b] = [...this.pointers.values()]
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      if (dist > 0) {
        this.tween = null
        this.cam = {
          ...this.cam,
          distance: clamp((this.pinchStart.distance * this.pinchStart.dist) / dist, this.focusKey ? 0.55 : 1.5, 6)
        }
        this.interact()
      }
      return
    }

    if (this.pointers.size === 1 && this.dragStart) {
      const dx = p.x - this.dragStart.x
      const dy = p.y - this.dragStart.y
      if (!this.dragged && Math.hypot(dx, dy) > 5) {
        this.dragged = true
        this.setHoverSat(null)
        this.canvas.classList.add('is-dragging')
      }
      if (this.dragged) {
        this.tween = null
        this.cam = {
          ...this.cam,
          yaw: this.dragStart.yaw - dx * 0.0062,
          pitch: clamp(this.dragStart.pitch + dy * 0.0048, 0.05, 1.4)
        }
        this.interact()
      }
      return
    }

    // Hover (mouse only, no buttons pressed). Coalesce to one hit test per frame so a
    // high-polling-rate mouse cannot flood the render loop and stutter on hover.
    this.hoverPoint = p
    this.scheduleHover()
  }

  private scheduleHover(): void {
    if (this.hoverRaf) return
    this.hoverRaf = requestAnimationFrame(() => {
      this.hoverRaf = 0
      const point = this.hoverPoint
      if (!point || !this.running) return
      const sat = this.hitSatellite(point.x, point.y)
      this.setHoverSat(sat)
      this.setHoverPlanet(sat ? null : this.hitPlanet(point.x, point.y))
    })
  }

  private onPointerUp(e: PointerEvent): void {
    const p = this.localPoint(e)
    const wasDrag = this.dragged
    this.pointers.delete(e.pointerId)
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId)
    if (this.pointers.size < 2) this.pinchStart = null
    if (this.pointers.size > 0) return
    this.dragStart = null
    this.dragged = false
    this.canvas.classList.remove('is-dragging')
    this.interact()
    if (wasDrag || e.type === 'pointercancel') return

    const sat = this.hitSatellite(p.x, p.y)
    if (sat) {
      this.completeSatellite(sat)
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
      if (d < Math.max(11, s.r + 7) && d < bestD) {
        best = s.id
        bestD = d
      }
    }
    return best
  }

  private hitPlanet(x: number, y: number): string | null {
    // nearest-to-camera first
    const sorted = [...this.hitPlanets].filter((p) => p.visible).sort((a, b) => a.depth - b.depth)
    for (const p of sorted) {
      if (Math.hypot(p.x - x, p.y - y) <= Math.max(14, p.r + 6)) return p.key
    }
    return null
  }

  private setHoverSat(id: string | null): void {
    if (this.hoverSat === id) return
    this.hoverSat = id
    this.canvas.classList.toggle('is-pointing', id !== null || this.hoverPlanet !== null)
    this.dirty = true
  }

  private setHoverPlanet(key: string | null): void {
    if (this.hoverPlanet === key) return
    this.hoverPlanet = key
    this.canvas.classList.toggle('is-pointing', key !== null || this.hoverSat !== null)
    this.callbacks.onHoverPlanet?.(key)
    this.dirty = true
  }

  // ---------------------------------------------------------------- camera

  private nowAngle(): number {
    return angleOfRatio(dayRatio(this.data.now, this.data.dayStart))
  }

  /** Preset camera, pulled back when needed so the whole orbit fits between header and capsule. */
  private presetFor(preset: ViewPreset): Camera {
    const base = presetCamera(preset, this.nowAngle())
    const vp = this.viewport
    // On a phone the orbit opens up into a taller ellipse so the core fits inside it.
    if (preset === 'default' && isCompactViewport(vp.width)) return { ...base, pitch: 0.82 }
    if (preset !== 'top') return base
    const room = Math.min(vp.cy - 70, vp.height - vp.cy - 110, vp.width / 2 - 24)
    // 1.3 = outer lane (1.24) plus a planet's radius
    const neededDistance = room > 40 ? (vp.focal * 1.3) / room : base.distance
    return { ...base, distance: Math.max(base.distance, neededDistance) }
  }

  private flyTo(to: Camera, duration: number): void {
    this.lastInteraction = -Infinity
    if (this.reducedMotion) {
      this.tween = null
      this.cam = to
    } else {
      this.tween = { from: this.cam, to, start: performance.now(), duration }
    }
    this.dirty = true
  }

  private updateCamera(t: number, dt: number): Camera {
    if (this.tween) {
      const k = clamp((t - this.tween.start) / this.tween.duration, 0, 1)
      this.cam = lerpCamera(this.tween.from, this.tween.to, easeInOutCubic(k))
      if (k >= 1) this.tween = null
    } else if (!this.dragStart && !this.focusKey && t - this.lastInteraction > IDLE_RETURN_MS) {
      const goal = this.presetFor(this.preset)
      const k = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 0.9)
      this.cam = lerpCamera(this.cam, goal, k)
    }
    if (this.reducedMotion) return this.cam
    // Parallax + a slow breathing sway; applied only at render time.
    const idle = !this.dragStart && !this.focusKey && !this.tween
    const sway = idle ? Math.sin(t * 0.00007) * 0.07 : 0
    return {
      ...this.cam,
      yaw: this.cam.yaw + sway + this.mouse.sx * 0.035,
      pitch: clamp(this.cam.pitch + this.mouse.sy * 0.022, 0.03, 1.45)
    }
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
    const radius = planet.size * (2.15 + band * 0.75)
    const phase = this.satPhase.get(sat.id) ?? (index / Math.max(1, siblings.length)) * TAU
    return tiltedCirclePoint(this.planetWorld(planet), radius, tilt + band * 0.22, node, phase)
  }

  private finishFlight(id: string): void {
    const flight = this.flights.get(id)
    this.flights.delete(id)
    this.gone.add(id)
    if (flight) {
      const planet = this.planetByKey(flight.planetKey)
      if (planet) {
        const p = project(this.planetWorld(planet), this.cam, this.viewport)
        if (p.visible) this.burst(p.x, p.y, planet.hue.light, planet.hue.base, 22)
        if (this.satellitesOf(planet.key).length === 0) this.flashes.set(planet.key, performance.now())
      }
    }
    this.callbacks.onSatelliteDone(id)
  }

  private burst(x: number, y: number, light: string, base: string, count: number): void {
    if (this.reducedMotion) return
    const rand = Math.random
    for (let i = 0; i < count; i += 1) {
      const a = rand() * TAU
      const speed = 30 + rand() * 90
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 12,
        life: 0,
        max: 0.7 + rand() * 0.7,
        size: 0.8 + rand() * 1.8,
        color: rand() < 0.5 ? light : base
      })
    }
  }

  // ---------------------------------------------------------------- prebuilt layers

  private buildNebula(width: number, height: number): void {
    const scale = 0.5
    const w = Math.max(2, Math.round(width * 1.24 * scale))
    const h = Math.max(2, Math.round(height * 1.24 * scale))
    const rand = mulberry32(20261211)
    const maxDim = Math.max(w, h)
    const gauss = (): number => (rand() + rand() + rand() - 1.5) / 1.5
    // Gas gathers in two luminous regions joined by a faint bridge, leaving dark space
    // around the core — closer to a telescope photograph than a uniform glow.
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
    /** One palette per region: warm rose/magenta, cool cyan/blue, violet bridge. */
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
          ['70, 22, 96', '52, 20, 110'],
          ['16, 48, 104', '24, 34, 110'],
          ['46, 24, 108']
        ],
        0.38,
        0.6,
        4
      ),
      makeLayer(
        14,
        0.1,
        0.26,
        [
          ['200, 58, 150', '150, 52, 206', '224, 70, 120'],
          ['40, 160, 206', '64, 104, 230', '50, 190, 200'],
          ['110, 70, 220', '150, 60, 190']
        ],
        0.15,
        1.4,
        9
      ),
      makeLayer(
        16,
        0.03,
        0.1,
        [
          ['255, 120, 186', '255, 90, 140', '255, 196, 230'],
          ['100, 226, 240', '140, 190, 255', '200, 250, 255'],
          ['180, 140, 255', '230, 170, 255']
        ],
        0.1,
        2.6,
        0
      )
    ]
  }

  private buildStars(width: number, height: number): void {
    const rand = mulberry32(7331)
    const count = Math.round(clamp((width * height) / 4200, 110, 380))
    const tints = ['255, 255, 255', '214, 226, 255', '255, 222, 240', '206, 255, 250']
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
    for (let i = 0; i < Math.min(7, this.stars.length); i += 1) {
      const star = this.stars[Math.floor(rand() * this.stars.length)]!
      star.flare = true
      star.r = 1.3 + rand() * 0.8
    }
  }

  private buildDust(): void {
    const rand = mulberry32(99)
    const tints = ['226, 214, 255', '255, 200, 232', '190, 246, 255']
    this.dust = Array.from({ length: 240 }, () => {
      const a = rand() * TAU
      const r = 0.35 + Math.sqrt(rand()) * 1.45
      return {
        p: { x: Math.sin(a) * r, y: (rand() - 0.5) * 0.22 * (0.4 + r * 0.4), z: Math.cos(a) * r },
        r: 0.4 + rand() * 0.9,
        tint: tints[Math.floor(rand() * tints.length)]!
      }
    })
  }

  // ---------------------------------------------------------------- frame

  private reservedAreas(t: number): readonly ReservedArea[] {
    if (t - this.reservedCache.at > 240) {
      this.reservedCache = { at: t, areas: this.callbacks.getReservedAreas() }
    }
    return this.reservedCache.areas
  }

  private frame(t: number): void {
    const dt = Math.min(0.05, Math.max(0, (t - this.lastFrame) / 1000))
    this.lastFrame = t
    this.lastPaint = t
    this.dirty = false
    const reduced = this.reducedMotion
    const ease = reduced ? 1 : 1 - Math.exp(-dt * 3)
    this.mouse.sx += (this.mouse.x - this.mouse.sx) * ease
    this.mouse.sy += (this.mouse.y - this.mouse.sy) * ease

    const cam = this.updateCamera(t, dt)
    const vp = this.viewport
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, vp.width, vp.height)

    this.drawNebula(t, cam)
    this.drawStars(t, cam)

    const reserved = this.reservedAreas(t)
    const centerRect = reserved.find((area) => area.center)?.rect
    const originP = project(ORIGIN, cam, vp)
    const depthRange = { near: cam.distance - 1.2, far: cam.distance + 1.2 }
    const fogOf = (depth: number): number => clamp((depth - depthRange.near) / (depthRange.far - depthRange.near), 0, 1)

    this.drawOrbitPlane(cam, originP)
    this.drawDust(cam, fogOf)
    this.drawOrbitPath(cam, fogOf)
    this.drawHourMarks(cam, fogOf, reserved)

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

    const drawables: Drawable[] = []
    const planetScreens: PlanetScreen[] = []
    const satScreens: SatScreen[] = []
    const nowTs = this.data.now

    drawables.push({ depth: originP.depth, draw: () => this.drawCore(originP, t) })

    for (const planet of this.data.planets) {
      const world = this.planetWorld(planet)
      let p = project(world, cam, vp)
      if (!p.visible) {
        planetScreens.push({ key: planet.key, x: p.x, y: p.y, r: 0, depth: p.depth, faded: true, visible: false })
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
        else if (!reduced && Math.random() < 0.7) this.burst(p.x, p.y, planet.hue.light, planet.hue.base, 1)
      }
      const fog = fogOf(p.depth)
      const faded = centerRect !== undefined && rectsOverlap({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 }, centerRect, 6)
      planetScreens.push({ key: planet.key, x: p.x, y: p.y, r, depth: p.depth, faded, visible: true })

      const satCount = this.satellitesOf(planet.key).length + this.flightsFor(planet.key)
      if (satCount > 0) this.pushSatelliteOrbit(drawables, planet, world, cam, fog, faded)
      if (planet.hasRing) this.pushRing(drawables, planet, world, cam, fog, faded, r)
      const projected = p
      drawables.push({
        depth: p.depth,
        draw: () => this.drawPlanet(planet, projected, r, originP, fog, faded, t, nowTs)
      })
    }

    for (const sat of this.data.satellites) {
      if (this.gone.has(sat.id)) continue
      const flight = this.flights.get(sat.id)
      const planet = this.planetByKey(sat.planetKey)
      if (!planet) continue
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
        const k = reduced ? 1 : easeOutCubic(clamp((t - arrivedAt) / 1_000, 0, 1))
        p = { ...p, x: lerp(vp.width / 2, p.x, k), y: lerp(vp.height - 64, p.y, k) }
        if (k >= 1) this.arrivals.delete(sat.id)
      }
      const r = Math.max(2.4, 0.014 * p.scale) * shrink
      const fog = fogOf(p.depth)
      const hovered = this.hoverSat === sat.id
      const faded = centerRect !== undefined && rectsOverlap({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 }, centerRect, 4)
      if (!flight && !faded) satScreens.push({ id: sat.id, title: sat.title, x: p.x, y: p.y, r })
      const projected = p
      drawables.push({
        depth: p.depth,
        draw: () => this.drawSatellite(projected, r, planet, fog, hovered, faded, !!flight)
      })
    }

    // the "now" spark
    const nowAngle = this.nowAngle()
    const nowP = project(orbitPoint(nowAngle), cam, vp)
    if (nowP.visible) drawables.push({ depth: nowP.depth, draw: () => this.drawNow(cam, nowAngle, nowP, t) })

    drawables.sort((a, b) => b.depth - a.depth)
    for (const item of drawables) item.draw()

    this.drawParticles(dt)
    this.hitPlanets = planetScreens
    this.hitSats = satScreens
    this.layoutLabels(planetScreens, reserved, fogOf)
    this.positionTooltip(satScreens)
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
      ctx.globalAlpha = breathe
      ctx.globalCompositeOperation = i === 0 ? 'source-over' : 'lighter'
      ctx.drawImage(layer, ox, oy, width * 1.24, height * 1.24)
    })
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    // Lens vignette: keeps the edges deep and the eye on the orbit.
    const vignette = ctx.createRadialGradient(
      width / 2,
      height * 0.48,
      Math.min(width, height) * 0.3,
      width / 2,
      height * 0.48,
      Math.hypot(width, height) * 0.62
    )
    vignette.addColorStop(0, 'rgba(4, 2, 14, 0)')
    vignette.addColorStop(1, 'rgba(4, 2, 14, 0.62)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, width, height)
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
        const len = 5 + star.r * 5 * twinkle
        const g = ctx.createRadialGradient(x, y, 0, x, y, len)
        g.addColorStop(0, `rgba(${star.tint}, ${0.55 * twinkle})`)
        g.addColorStop(1, `rgba(${star.tint}, 0)`)
        ctx.strokeStyle = g
        ctx.lineWidth = 0.8
        ctx.beginPath()
        ctx.moveTo(x - len, y)
        ctx.lineTo(x + len, y)
        ctx.moveTo(x, y - len)
        ctx.lineTo(x, y + len)
        ctx.stroke()
      }
    }
  }

  private drawOrbitPlane(cam: Camera, originP: Projected): void {
    const ctx = this.ctx
    const pts: Projected[] = []
    for (let i = 0; i <= 96; i += 1) pts.push(project(orbitPoint((i / 96) * TAU, 1.34), cam, this.viewport))
    if (pts.some((p) => !p.visible)) return
    const radius = Math.max(...pts.map((p) => Math.hypot(p.x - originP.x, p.y - originP.y)))
    const g = ctx.createRadialGradient(originP.x, originP.y, 0, originP.x, originP.y, radius)
    g.addColorStop(0, 'rgba(150, 120, 255, 0.10)')
    g.addColorStop(0.55, 'rgba(120, 90, 220, 0.045)')
    g.addColorStop(1, 'rgba(90, 60, 200, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.fill()
  }

  private drawDust(cam: Camera, fogOf: (depth: number) => number): void {
    const ctx = this.ctx
    for (const mote of this.dust) {
      const p = project(mote.p, cam, this.viewport)
      if (!p.visible) continue
      const fog = fogOf(p.depth)
      const size = Math.max(0.4, mote.r * p.scale * 0.0016)
      ctx.fillStyle = `rgba(${mote.tint}, ${0.5 * (1 - fog * 0.75)})`
      ctx.fillRect(p.x, p.y, size, size)
    }
  }

  private drawOrbitPath(cam: Camera, fogOf: (depth: number) => number): void {
    const ctx = this.ctx
    const steps = 240
    const nowAngle = this.nowAngle()
    let prev = project(orbitPoint(0), cam, this.viewport)
    ctx.lineCap = 'round'
    for (let i = 1; i <= steps; i += 1) {
      const angle = (i / steps) * TAU
      const p = project(orbitPoint(angle), cam, this.viewport)
      if (p.visible && prev.visible) {
        const fog = fogOf((p.depth + prev.depth) / 2)
        const passed = angle <= nowAngle
        const alpha = lerp(0.62, 0.14, fog)
        ctx.strokeStyle = passed ? `rgba(255, 176, 222, ${alpha * 0.75})` : `rgba(206, 192, 255, ${alpha})`
        ctx.lineWidth = lerp(1.6, 0.7, fog)
        ctx.beginPath()
        ctx.moveTo(prev.x, prev.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      prev = p
    }
  }

  private drawHourMarks(cam: Camera, fogOf: (depth: number) => number, reserved: readonly ReservedArea[]): void {
    const ctx = this.ctx
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let h = 0; h < 24; h += 1) {
      const angle = (h / 24) * TAU
      const p = project(orbitPoint(angle), cam, this.viewport)
      if (!p.visible) continue
      const fog = fogOf(p.depth)
      const major = h % 6 === 0
      ctx.fillStyle = `rgba(226, 216, 255, ${lerp(major ? 0.9 : 0.5, 0.15, fog)})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, major ? 1.9 : 1.1, 0, TAU)
      ctx.fill()
      if (!major) continue
      const lp = project(orbitPoint(angle, 1.16), cam, this.viewport)
      if (!lp.visible) continue
      const box = { x: lp.x - 16, y: lp.y - 8, w: 32, h: 16 }
      const vp = this.viewport
      if (box.x < 4 || box.y < 4 || box.x + box.w > vp.width - 4 || box.y + box.h > vp.height - 4) continue
      if (reserved.some((area) => rectsOverlap(box, area.rect, 2))) continue
      ctx.font = `500 ${Math.round(lerp(11, 9, fog))}px "Cormorant Garamond", "Noto Serif SC", Georgia, serif`
      ctx.fillStyle = `rgba(226, 216, 255, ${lerp(0.7, 0.22, fog)})`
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
    g.addColorStop(0, 'rgba(255, 244, 252, 0.34)')
    g.addColorStop(0.3, 'rgba(214, 176, 255, 0.16)')
    g.addColorStop(1, 'rgba(140, 100, 255, 0)')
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
    centerDepth: number
  ): { back: [Projected, Projected][]; front: [Projected, Projected][] } {
    const back: [Projected, Projected][] = []
    const front: [Projected, Projected][] = []
    const steps = 56
    let prev = project(tiltedCirclePoint(center, radius, tilt, node, 0), cam, this.viewport)
    for (let i = 1; i <= steps; i += 1) {
      const p = project(tiltedCirclePoint(center, radius, tilt, node, (i / steps) * TAU), cam, this.viewport)
      if (p.visible && prev.visible) {
        ;((p.depth + prev.depth) / 2 > centerDepth ? back : front).push([prev, p])
      }
      prev = p
    }
    return { back, front }
  }

  private strokeSegments(segments: readonly [Projected, Projected][], style: string, width: number): void {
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
    fog: number,
    faded: boolean,
    screenR: number
  ): void {
    const centerDepth = project(world, cam, this.viewport).depth
    const node = (hashString(planet.title) % 314) / 100
    const inner = this.tiltedSegments(world, planet.size * 1.62, planet.ringTilt, node, cam, centerDepth)
    const outer = this.tiltedSegments(world, planet.size * 2.05, planet.ringTilt, node, cam, centerDepth)
    const dim = (planet.state === 'past' ? 0.45 : 1) * (1 - fog * 0.6) * (faded ? 0.3 : 1)
    const rgb = hexToRgb(planet.hue.light)
    const width = clamp(screenR * 0.16, 1, 3.2)
    const draw = (part: 'back' | 'front'): void => {
      this.strokeSegments(inner[part], `rgba(${rgb}, ${0.55 * dim})`, width)
      this.strokeSegments(outer[part], `rgba(${planet.hue.glow}, ${0.3 * dim})`, width * 0.6)
    }
    drawables.push({ depth: centerDepth + 1e-4, draw: () => draw('back') })
    drawables.push({ depth: centerDepth - 1e-4, draw: () => draw('front') })
  }

  private pushSatelliteOrbit(
    drawables: Drawable[],
    planet: PlanetModel,
    world: Vec3,
    cam: Camera,
    fog: number,
    faded: boolean
  ): void {
    const centerDepth = project(world, cam, this.viewport).depth
    const { tilt, node } = this.satelliteBands(planet)
    const band0 = this.tiltedSegments(world, planet.size * 2.15, tilt, node, cam, centerDepth)
    const band1 =
      this.satellitesOf(planet.key).length > 1
        ? this.tiltedSegments(world, planet.size * 2.9, tilt + 0.22, node, cam, centerDepth)
        : { back: [], front: [] }
    const alpha = 0.22 * (1 - fog * 0.6) * (faded ? 0.3 : 1)
    const draw = (part: 'back' | 'front'): void => {
      this.strokeSegments(band0[part], `rgba(${planet.hue.glow}, ${alpha})`, 0.7)
      this.strokeSegments(band1[part], `rgba(${planet.hue.glow}, ${alpha * 0.8})`, 0.6)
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
    nowTs: number
  ): void {
    const ctx = this.ctx
    const { hue, state } = planet
    const past = state === 'past'
    const lit = state === 'next' || state === 'current'
    const flashAt = this.flashes.get(planet.key)
    let flash = 0
    if (flashAt !== undefined) {
      const k = (t - flashAt) / 1_300
      if (k >= 1) this.flashes.delete(planet.key)
      else flash = Math.sin(k * Math.PI)
    }
    const hovered = this.hoverPlanet === planet.key
    const alpha = (past ? 0.5 : 1) * (1 - fog * 0.45) * (faded ? 0.28 : 1)
    const breathe = this.reducedMotion ? 0 : Math.sin(t * 0.0016 + planet.angle * 3)

    // light comes from the core (团子 is the day's sun)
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
    const haloR = r * (lit ? 3.6 + breathe * 0.25 : 2.3) + flash * r * 2
    const halo = ctx.createRadialGradient(p.x, p.y, r * 0.5, p.x, p.y, haloR)
    const haloA = (lit ? 0.5 : past ? 0.12 : 0.26) * alpha + flash * 0.5 + (hovered ? 0.12 : 0)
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
    const body = ctx.createRadialGradient(p.x + lx * r * 0.45, p.y + ly * r * 0.45, r * 0.05, p.x + lx * r * 0.15, p.y + ly * r * 0.15, r * 1.2)
    body.addColorStop(0, hue.light)
    body.addColorStop(0.32, hue.base)
    body.addColorStop(0.82, hue.deep)
    body.addColorStop(1, '#0B0520')
    ctx.fillStyle = body
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)
    // inner caustic: light passing through the gem pools on the far side
    const caustic = ctx.createRadialGradient(p.x - lx * r * 0.5, p.y - ly * r * 0.5, 0, p.x - lx * r * 0.5, p.y - ly * r * 0.5, r * 0.7)
    caustic.addColorStop(0, `rgba(${hue.glow}, 0.42)`)
    caustic.addColorStop(1, `rgba(${hue.glow}, 0)`)
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = caustic
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)
    ctx.globalCompositeOperation = 'source-over'
    // fog / past veil
    const veil = fog * 0.42 + (past ? 0.32 : 0)
    if (veil > 0.01) {
      ctx.fillStyle = `rgba(28, 18, 66, ${veil})`
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)
    }
    ctx.restore()

    // rim light on the lit edge
    const lightAngle = Math.atan2(ly, lx)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = `rgba(255, 255, 255, ${past ? 0.25 : 0.6})`
    ctx.lineWidth = Math.max(0.8, r * 0.06)
    ctx.beginPath()
    ctx.arc(p.x, p.y, r - ctx.lineWidth / 2, lightAngle - 1.15, lightAngle + 1.15)
    ctx.stroke()
    // specular glint
    const sx = p.x + lx * r * 0.42
    const sy = p.y + ly * r * 0.42
    const spec = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.3)
    spec.addColorStop(0, `rgba(255, 255, 255, ${past ? 0.35 : 0.85})`)
    spec.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = spec
    ctx.beginPath()
    ctx.arc(sx, sy, r * 0.3, 0, TAU)
    ctx.fill()
    ctx.restore()

    // in-progress arc for the current event; breathing ring for the next one
    if (state === 'current' && !faded) {
      const k = clamp((nowTs - planet.startAt) / Math.max(1, planet.endAt - planet.startAt), 0, 1)
      ctx.strokeStyle = `rgba(${hue.glow}, 0.18)`
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 1.5, 0, TAU)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 1.5, -Math.PI / 2, -Math.PI / 2 + k * TAU)
      ctx.stroke()
    } else if (state === 'next' && !faded) {
      ctx.strokeStyle = `rgba(${hue.glow}, ${0.38 + breathe * 0.12})`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * (1.55 + breathe * 0.08), 0, TAU)
      ctx.stroke()
    }
    if (hovered) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
      ctx.lineWidth = 1
      ctx.setLineDash([2, 4])
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 1.85, 0, TAU)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  private drawSatellite(
    p: Projected,
    r: number,
    planet: PlanetModel,
    fog: number,
    hovered: boolean,
    faded: boolean,
    flying: boolean
  ): void {
    const ctx = this.ctx
    const alpha = (1 - fog * 0.55) * (faded ? 0.25 : 1) * (planet.state === 'past' ? 0.75 : 1)
    const glowR = r * (hovered ? 4.4 : 3)
    ctx.globalCompositeOperation = 'lighter'
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR)
    g.addColorStop(0, `rgba(${planet.hue.glow}, ${(flying ? 0.8 : 0.45) * alpha})`)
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

  private drawNow(cam: Camera, angle: number, head: Projected, t: number): void {
    const ctx = this.ctx
    // Comet tail: a continuous tapered stroke, so it stays smooth even in close-up.
    const tail = 40
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    let prev = project(orbitPoint(angle - tail * 0.0075), cam, this.viewport)
    for (let i = tail - 1; i >= 0; i -= 1) {
      const p = i === 0 ? head : project(orbitPoint(angle - i * 0.0075), cam, this.viewport)
      if (p.visible && prev.visible) {
        const k = 1 - i / tail
        ctx.strokeStyle = `rgba(190, 240, 255, ${0.42 * k * k})`
        ctx.lineWidth = 0.6 + k * 2.6
        ctx.beginPath()
        ctx.moveTo(prev.x, prev.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      prev = p
    }
    const pulse = this.reducedMotion ? 1 : 1 + Math.sin(t * 0.004) * 0.18
    const glowR = 15 * pulse
    const g = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, glowR)
    g.addColorStop(0, 'rgba(220, 250, 255, 0.95)')
    g.addColorStop(0.25, 'rgba(120, 226, 255, 0.45)')
    g.addColorStop(1, 'rgba(120, 226, 255, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(head.x, head.y, glowR, 0, TAU)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.arc(head.x, head.y, 2.6, 0, TAU)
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
    reserved: readonly ReservedArea[],
    fogOf: (depth: number) => number
  ): void {
    const requests: LabelRequest[] = []
    for (const s of screens) {
      const size = this.labelSizes.get(s.key)
      if (!size || !s.visible || s.faded || s.key === this.focusKey) continue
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
    const vp = this.viewport
    const placements = placeLabels(
      requests,
      { x: 0, y: 0, w: vp.width, h: vp.height },
      reserved.map((area) => area.rect)
    )
    const byKey = new Map(placements.map((item) => [item.key, item]))
    for (const [key, el] of this.labelEls) {
      const placement = byKey.get(key)
      const screen = screens.find((s) => s.key === key)
      let style: string
      if (!placement || !placement.visible || !screen) {
        style = 'hidden'
      } else {
        const fog = fogOf(screen.depth)
        style = `${Math.round(placement.x)},${Math.round(placement.y)},${(1 - fog * 0.45).toFixed(2)}`
      }
      const hoverFlag = key === this.hoverPlanet ? 'true' : 'false'
      if (el.dataset.hover !== hoverFlag) el.dataset.hover = hoverFlag
      if (this.labelStyle.get(key) === style) continue
      this.labelStyle.set(key, style)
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
  }

  private positionTooltip(sats: readonly SatScreen[]): void {
    const el = this.tooltipEl
    if (!el) return
    const hovered = this.hoverSat ? sats.find((s) => s.id === this.hoverSat) : undefined
    if (!hovered) {
      if (el.dataset.open !== 'false') {
        el.dataset.open = 'false'
        el.style.opacity = '0'
      }
      return
    }
    if (el.textContent !== hovered.title) el.textContent = hovered.title
    el.dataset.open = 'true'
    el.style.opacity = '1'
    const w = el.offsetWidth
    const x = clamp(hovered.x - w / 2, 8, this.viewport.width - w - 8)
    const y = Math.max(8, hovered.y - hovered.r - 34)
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
  }
}

export { DAY_MS }
