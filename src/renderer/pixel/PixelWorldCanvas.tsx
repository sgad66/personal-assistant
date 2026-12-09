import React, { useEffect, useRef } from 'react'
import type { Page } from '../stores/navigation-store'
import { playSFX } from './sfx'
import { getSkyBands, skyModeOfHour } from './sky-math'
import { pixelEvents, usePixelStore } from './pixel-store'

interface PixelWorldCanvasProps {
  readonly currentPage: Page
}

type AnimalLayer = 'ground' | 'sky'
type AnimalTrait = 'friendly' | 'shy'
type AnimalState =
  | 'roam'
  | 'nap'
  | 'petted'
  | 'dragged'
  | 'falling'
  | 'perched'
  | 'flee'
  | 'leaving'
  | 'ufoFloat'

interface AnimalSpec {
  readonly layer: AnimalLayer
  readonly trait: AnimalTrait
  readonly canNap: boolean
  readonly speed: number
  readonly w: number
  readonly h: number
  readonly bubbles: readonly string[]
}

interface UiPlatform {
  readonly id: string
  readonly kind: 'nav' | 'input' | 'cloud' | 'solar' | 'word'
  readonly el: HTMLElement
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

interface PixelAnimal {
  type: keyof typeof ANIMAL_SPECS
  variant: number
  layer: AnimalLayer
  trait: AnimalTrait
  canNap: boolean
  x: number
  y: number
  baseY: number
  dir: number
  speed: number
  w: number
  h: number
  phase: number
  vx: number
  vy: number
  state: AnimalState
  stateTimer: number
  platform: UiPlatform | null
  petAccum: number
  petCooldown: number
  bubbleCooldown: number
  nudgeCooldown: number
  mascotCooldown: number
  ufoAlertCooldown: number
}

interface PixelUfo {
  x: number
  y: number
  tx: number
  ty: number
  exitX: number
  exitY: number
  state: 'enter' | 'hover' | 'exit'
  timer: number
  beamAlpha: number
  abductY: number
}

interface ClickMeteor {
  x: number
  y: number
  vx: number
  vy: number
  col: string
  life: number
}

interface FireworkSpark {
  x: number
  y: number
  vx: number
  vy: number
  col: string
  life: number
}

interface AnimalBubble {
  x: number
  y: number
  text: string
  color: string
  life: number
}

const PIXEL_SCALE = 4
const MAX_ANIMALS = 4

const ANIMAL_SPECS: Record<string, AnimalSpec> = {
  cat: { layer: 'ground', trait: 'friendly', canNap: true, speed: 0.22, w: 12, h: 9, bubbles: ['喵~', '♥', '♪'] },
  corgi: { layer: 'ground', trait: 'friendly', canNap: true, speed: 0.30, w: 13, h: 9, bubbles: ['汪!', '♥', '★'] },
  rabbit: { layer: 'ground', trait: 'shy', canNap: false, speed: 0.28, w: 9, h: 10, bubbles: ['♥', '♪', '★'] },
  penguin: { layer: 'ground', trait: 'friendly', canNap: false, speed: 0.19, w: 9, h: 10, bubbles: ['♪', '♥', '嘎!'] },
  fox: { layer: 'ground', trait: 'shy', canNap: true, speed: 0.34, w: 14, h: 9, bubbles: ['★', '♥', '嗷~'] },
  frog: { layer: 'ground', trait: 'shy', canNap: false, speed: 0.24, w: 9, h: 7, bubbles: ['呱!', '♪', '♥'] },
  duck: { layer: 'ground', trait: 'friendly', canNap: false, speed: 0.20, w: 11, h: 9, bubbles: ['嘎!', '♪', '♥'] },
  duckling: { layer: 'ground', trait: 'friendly', canNap: false, speed: 0.20, w: 7, h: 6, bubbles: ['叽!', '♥'] },
  dino: { layer: 'ground', trait: 'friendly', canNap: false, speed: 0.25, w: 12, h: 12, bubbles: ['吼!', '★', '♥'] },
  bird: { layer: 'sky', trait: 'shy', canNap: false, speed: 0.42, w: 10, h: 7, bubbles: ['啾~', '♪', '★'] },
  butterfly: { layer: 'sky', trait: 'shy', canNap: false, speed: 0.26, w: 8, h: 7, bubbles: ['★', '♥', '♪'] },
  owl: { layer: 'sky', trait: 'shy', canNap: false, speed: 0.32, w: 10, h: 9, bubbles: ['咕~', '★', '♪'] }
}

function triggerUIBounce(el: HTMLElement | null): void {
  if (!el) return
  el.classList.remove('px-ui-bounce')
  void el.offsetWidth
  el.classList.add('px-ui-bounce')
}

function triggerWordNudge(el: HTMLElement | null): void {
  if (!el) return
  el.classList.remove('px-word-nudge')
  void el.offsetWidth
  el.classList.add('px-word-nudge')
}

export default function PixelWorldCanvas({ currentPage }: PixelWorldCanvasProps): React.ReactElement {
  const skyCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)
  const crtEnabled = usePixelStore((state) => state.crtEnabled)

  const skyMode = skyModeOfHour(minutesOfDay / 60)

  useEffect(() => {
    document.documentElement.dataset.skyMode = skyMode
  }, [skyMode])

  useEffect(() => {
    document.body.classList.toggle('crt-on', crtEnabled)
    return () => {
      document.body.classList.remove('crt-on')
    }
  }, [crtEnabled])

  useEffect(() => {
    const syncTimer = window.setInterval(() => {
      usePixelStore.getState().syncRealTime()
    }, 30_000)
    return () => window.clearInterval(syncTimer)
  }, [])

  useEffect(() => {
    const skyCanvas = skyCanvasRef.current
    const fxCanvas = fxCanvasRef.current
    if (!skyCanvas || !fxCanvas) return undefined
    const skyCtx = skyCanvas.getContext('2d')
    const fxCtx = fxCanvas.getContext('2d')
    if (!skyCtx || !fxCtx) return undefined

    let PW = 320
    let PH = 180
    let firstBlankClick = true
    let draggedAnimal: PixelAnimal | null = null
    let suppressNextBlankClick = false
    let uiPlatforms: UiPlatform[] = []
    let mascotRectPx: { cx: number; cy: number } | null = null
    let lastPlatformScan = 0

    const mouse = {
      x: 160,
      y: 90,
      lastX: 160,
      lastY: 90,
      speed: 0,
      stillTime: 0,
      active: false,
      isDown: false,
      downTime: 0,
      downX: 0,
      downY: 0
    }

    const ufos: PixelUfo[] = []
    const clickMeteors: ClickMeteor[] = []
    const fireworks: FireworkSpark[] = []
    const animals: PixelAnimal[] = []
    const animalBubbles: AnimalBubble[] = []

    const stars = Array.from({ length: 95 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.65,
      big: Math.random() < 0.25,
      phase: Math.random() * 6.28
    }))

    const clouds = Array.from({ length: 7 }, (_, i) => ({
      x: Math.random(),
      y: 0.14 + (i % 4) * 0.11,
      w: 18 + Math.floor(Math.random() * 16),
      speed: 0.000025 + Math.random() * 0.00003
    }))

    const buildings: Array<{
      x: number
      w: number
      h: number
      windows: Array<{ wx: number; wy: number; phase: number }>
    }> = []
    for (let bx = 0; bx < 120; ) {
      const bw = 5 + Math.floor(Math.random() * 8)
      const bh = 10 + Math.floor(Math.random() * 24)
      const windows: Array<{ wx: number; wy: number; phase: number }> = []
      for (let wy = 3; wy < bh - 3; wy += 4) {
        for (let wx = 1; wx < bw - 1; wx += 3) {
          if (Math.random() < 0.55) windows.push({ wx, wy, phase: Math.random() * 10 })
        }
      }
      buildings.push({ x: bx, w: bw, h: bh, windows })
      bx += bw + Math.floor(Math.random() * 2)
    }

    const sfxOn = (): boolean => usePixelStore.getState().sfxEnabled

    const spawnBubble = (x: number, y: number, text: string, color = '#FFFFFF'): void => {
      animalBubbles.push({ x, y, text, color, life: 1 })
    }

    const getPixelPalette = (): readonly string[] => {
      const h = usePixelStore.getState().minutesOfDay / 60
      if (h >= 7.2 && h < 15.5) return ['#FFFFFF', '#FDE047', '#38BDF8', '#FF6B35']
      if ((h >= 5.2 && h < 7.2) || (h >= 15.5 && h < 18.8)) return ['#FFCA3A', '#FF6B35', '#FF8FA3', '#FFF3E2']
      return ['#38BDF8', '#4ADE80', '#FACC15', '#C084FC']
    }

    const resizeCanvases = (): void => {
      const w = window.innerWidth
      const h = window.innerHeight
      PW = Math.max(180, Math.ceil(w / PIXEL_SCALE))
      PH = Math.max(120, Math.ceil(h / PIXEL_SCALE))
      skyCanvas.width = PW
      skyCanvas.height = PH
      fxCanvas.width = PW
      fxCanvas.height = PH
      skyCtx.imageSmoothingEnabled = false
      fxCtx.imageSmoothingEnabled = false
    }

    const refreshUIPlatforms = (force = false): void => {
      const now = performance.now()
      if (!force && now - lastPlatformScan < 320) return
      lastPlatformScan = now

      const list: UiPlatform[] = []
      const addEl = (id: string, kind: UiPlatform['kind'], elOverride?: HTMLElement): void => {
        const el = elOverride ?? document.getElementById(id)
        if (!el || el.offsetParent === null) return
        const r = el.getBoundingClientRect()
        if (r.width < 20 || r.height < 10 || r.bottom < 0 || r.top > window.innerHeight) return
        list.push({
          id,
          kind,
          el,
          left: r.left / PIXEL_SCALE,
          right: r.right / PIXEL_SCALE,
          top: r.top / PIXEL_SCALE,
          bottom: r.bottom / PIXEL_SCALE
        })
      }

      addEl('top-nav-bar', 'nav')
      addEl('main-input-bar', 'input')
      addEl('word-cloud-stage', 'cloud')
      addEl('solar-arc-container', 'solar')

      document.querySelectorAll<HTMLElement>('.focus-node').forEach((nodeEl, idx) => {
        if (idx % 2 === 0) addEl(`word_${idx}`, 'word', nodeEl)
      })
      uiPlatforms = list

      const mascotEl = document.getElementById('ai-mascot')
      if (mascotEl && mascotEl.offsetParent !== null) {
        const mr = mascotEl.getBoundingClientRect()
        if (mr.width > 0 && mr.height > 0) {
          mascotRectPx = {
            cx: (mr.left + mr.width / 2) / PIXEL_SCALE,
            cy: (mr.top + mr.height / 2) / PIXEL_SCALE
          }
          return
        }
      }
      mascotRectPx = null
    }

    const createAnimal = (
      type: keyof typeof ANIMAL_SPECS,
      opts: { dir?: number; x?: number; y?: number; speed?: number; variant?: number } = {}
    ): PixelAnimal | null => {
      if (animals.length >= MAX_ANIMALS) return null
      const spec = ANIMAL_SPECS[type] ?? ANIMAL_SPECS.cat!
      const dir = opts.dir !== undefined ? opts.dir : Math.random() < 0.5 ? 1 : -1
      const startX = opts.x !== undefined ? opts.x : dir === 1 ? -12 : PW + 12
      const baseY =
        opts.y !== undefined
          ? opts.y
          : spec.layer === 'sky'
            ? Math.floor(PH * (0.14 + Math.random() * 0.28))
            : PH - 4

      const animal: PixelAnimal = {
        type,
        variant: opts.variant !== undefined ? opts.variant : Math.floor(Math.random() * 3),
        layer: spec.layer,
        trait: spec.trait,
        canNap: spec.canNap,
        x: startX,
        y: baseY,
        baseY,
        dir,
        speed: (opts.speed ?? spec.speed) * (0.9 + Math.random() * 0.2),
        w: spec.w,
        h: spec.h,
        phase: Math.random() * 10,
        vx: 0,
        vy: 0,
        state: 'roam',
        stateTimer: 0,
        platform: null,
        petAccum: 0,
        petCooldown: 0,
        bubbleCooldown: 0,
        nudgeCooldown: 0,
        mascotCooldown: 0,
        ufoAlertCooldown: 0
      }
      animals.push(animal)
      return animal
    }

    const spawnRandomAnimalEvent = (isManual = false): void => {
      const hour = usePixelStore.getState().minutesOfDay / 60
      const isNight = hour < 6.2 || hour > 18.4

      if (!isManual) {
        if (animals.length >= 2) return
      } else {
        playSFX('coin', sfxOn())
        if (animals.length >= MAX_ANIMALS) {
          const oldest = animals.find((a) => a.state !== 'leaving' && a !== draggedAnimal) ?? animals[0]
          if (oldest) {
            spawnBubble(oldest.x, oldest.y - oldest.h - 2, '拜拜~', '#CBD5E1')
            const idx = animals.indexOf(oldest)
            if (idx !== -1) animals.splice(idx, 1)
          }
        }
      }

      const dir = Math.random() < 0.5 ? 1 : -1
      const groundPool = isNight
        ? ['cat', 'corgi', 'fox', 'rabbit', 'penguin', 'frog', 'dino']
        : ['cat', 'corgi', 'rabbit', 'penguin', 'fox', 'frog', 'duck', 'dino']
      const skyPool = isNight ? ['owl'] : ['bird', 'butterfly']

      if (!isManual && Math.random() < 0.15 && animals.length <= MAX_ANIMALS - 2 && !isNight) {
        const sx = dir === 1 ? -12 : PW + 12
        createAnimal('duck', { dir, x: sx, y: PH - 4, speed: 0.2 })
        createAnimal('duckling', { dir, x: sx - dir * 13, y: PH - 3, speed: 0.2 })
        return
      }

      const wantSky = Math.random() < 0.35
      const pool = wantSky ? skyPool : groundPool
      const pick = pool[Math.floor(Math.random() * pool.length)]!
      createAnimal(pick, { dir })
    }

    const summonUFOAt = (clientX: number, clientY: number): void => {
      const tx = Math.floor(clientX / PIXEL_SCALE)
      const ty = Math.floor(clientY / PIXEL_SCALE)
      const fromLeft = tx > PW * 0.5
      ufos.push({
        x: fromLeft ? -30 : PW + 30,
        y: Math.max(16, ty - 28),
        tx: Math.max(24, Math.min(PW - 24, tx)),
        ty: Math.max(24, Math.min(PH - 50, ty - 14)),
        exitX: fromLeft ? PW + 40 : -40,
        exitY: -20,
        state: 'enter',
        timer: 0,
        beamAlpha: 0,
        abductY: 34
      })
      playSFX('ufo', sfxOn())
      pixelEvents.pokeMascot(false)
    }

    const summonPixelMeteors = (clientX: number, clientY: number): void => {
      const tx = Math.floor(clientX / PIXEL_SCALE)
      const ty = Math.floor(clientY / PIXEL_SCALE)
      const pal = getPixelPalette()
      for (let i = 0; i < 6; i += 1) {
        clickMeteors.push({
          x: tx - 30 - i * 10,
          y: ty - 35 - i * 5,
          vx: 2.5 + Math.random() * 1.2,
          vy: 1.5 + Math.random() * 0.8,
          col: pal[i % pal.length]!,
          life: 1
        })
      }
      playSFX('coin', sfxOn())
    }

    const summonPixelFirework = (clientX: number, clientY: number): void => {
      const tx = Math.floor(clientX / PIXEL_SCALE)
      const ty = Math.floor(clientY / PIXEL_SCALE)
      const pal = getPixelPalette()
      for (let i = 0; i < 24; i += 1) {
        const ang = (Math.PI * 2 * i) / 24
        const spd = 0.8 + Math.random() * 1.4
        fireworks.push({
          x: tx,
          y: ty,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          col: pal[i % pal.length]!,
          life: 1
        })
      }
      playSFX('boom', sfxOn())
    }

    const drawDitherBand = (
      ctx: CanvasRenderingContext2D,
      yStart: number,
      height: number,
      colA: readonly number[],
      colB: readonly number[]
    ): void => {
      ctx.fillStyle = `rgb(${colA.join(',')})`
      ctx.fillRect(0, yStart, PW, height)
      ctx.fillStyle = `rgb(${colB.join(',')})`
      for (let row = 0; row < 4; row += 1) {
        const y = yStart + height - 4 + row
        const step = row < 2 ? 4 : 2
        const offset = (row % 2) * (step / 2)
        for (let x = offset; x < PW; x += step) {
          ctx.fillRect(x, y, 1, 1)
        }
      }
    }

    const drawPixelSky = (time: number): void => {
      const hour = usePixelStore.getState().minutesOfDay / 60
      const bands = getSkyBands(hour)
      const bandH = Math.ceil(PH / 4)

      for (let i = 0; i < 4; i += 1) {
        const nextCol = bands[Math.min(3, i + 1)]!
        drawDitherBand(skyCtx, i * bandH, bandH + 1, bands[i]!, nextCol)
      }

      let nightAlpha = 0
      if (hour < 5.0 || hour > 19.5) nightAlpha = 1
      else if (hour >= 5.0 && hour < 6.8) nightAlpha = 1 - (hour - 5.0) / 1.8
      else if (hour >= 17.8 && hour <= 19.5) nightAlpha = (hour - 17.8) / 1.7

      if (nightAlpha > 0.08) {
        skyCtx.save()
        skyCtx.globalAlpha = nightAlpha * 0.45
        for (let x = 0; x < PW; x += 2) {
          const wy = Math.floor(PH * 0.22 + Math.sin(x * 0.06 + time * 0.0012) * 8)
          skyCtx.fillStyle = '#2DD4BF'
          skyCtx.fillRect(x, wy, 2, 6)
          skyCtx.fillStyle = '#818CF8'
          skyCtx.fillRect(x, wy + 6, 2, 5)
        }
        skyCtx.restore()

        stars.forEach((s) => {
          const tw = Math.sin(time * 0.003 + s.phase)
          if (tw < -0.3) return
          const sx = Math.floor(s.x * PW)
          const sy = Math.floor(s.y * PH)
          skyCtx.fillStyle = `rgba(255, 255, 240, ${(nightAlpha * (0.5 + tw * 0.5)).toFixed(2)})`
          skyCtx.fillRect(sx, sy, 1, 1)
          if (s.big && tw > 0.35) {
            skyCtx.fillRect(sx - 1, sy, 3, 1)
            skyCtx.fillRect(sx, sy - 1, 1, 3)
          }
        })
      }

      if (hour >= 5.3 && hour <= 18.7) {
        const sunProg = (hour - 5.5) / 13.0
        const ang = Math.PI * (1 - sunProg)
        const sx = Math.floor(PW * 0.5 + Math.cos(ang) * (PW * 0.42))
        const sy = Math.floor(PH * 0.72 - Math.sin(ang) * (PH * 0.56))
        const isGolden = hour < 7.5 || hour > 15.8

        const rayDist = 11 + (Math.floor(time / 350) % 2) * 2
        skyCtx.fillStyle = isGolden ? '#FF9F1C' : '#FDE047'
        for (let r = 0; r < 8; r += 1) {
          const ra = (Math.PI * 2 * r) / 8 + (Math.floor(time / 700) % 2) * 0.2
          const rx = sx + Math.round(Math.cos(ra) * rayDist)
          const ry = sy + Math.round(Math.sin(ra) * rayDist)
          skyCtx.fillRect(rx - 1, ry - 1, 2, 2)
        }

        skyCtx.fillStyle = isGolden ? '#FF6B35' : '#FACC15'
        skyCtx.fillRect(sx - 6, sy - 8, 12, 16)
        skyCtx.fillRect(sx - 8, sy - 6, 16, 12)
        skyCtx.fillStyle = isGolden ? '#FFCA3A' : '#FEF08A'
        skyCtx.fillRect(sx - 5, sy - 6, 10, 12)
        skyCtx.fillRect(sx - 6, sy - 5, 12, 10)
        skyCtx.fillStyle = '#FFFFFF'
        skyCtx.fillRect(sx - 3, sy - 4, 4, 4)
      }

      if (hour >= 17.8 || hour <= 6.2) {
        const mh = hour >= 17.8 ? hour - 18.0 : hour + 6.0
        const ang = Math.PI * (1 - mh / 12.0)
        const mx = Math.floor(PW * 0.5 + Math.cos(ang) * (PW * 0.40))
        const my = Math.floor(PH * 0.68 - Math.sin(ang) * (PH * 0.52))

        skyCtx.fillStyle = 'rgba(186, 230, 253, 0.16)'
        skyCtx.fillRect(mx - 10, my - 10, 20, 20)
        skyCtx.fillStyle = '#E2E8F0'
        skyCtx.fillRect(mx - 5, my - 7, 10, 14)
        skyCtx.fillRect(mx - 7, my - 5, 14, 10)
        skyCtx.fillStyle = '#FFFFFF'
        skyCtx.fillRect(mx - 4, my - 5, 7, 7)
        skyCtx.fillStyle = '#94A3B8'
        skyCtx.fillRect(mx - 3, my - 2, 2, 2)
        skyCtx.fillRect(mx + 1, my + 1, 3, 2)
        skyCtx.fillRect(mx + 2, my - 4, 2, 1)
      }

      const cloudMain = nightAlpha > 0.65 ? '#262C56' : hour > 15.5 && hour < 18.6 ? '#FFB59E' : '#FFFFFF'
      const cloudSub = nightAlpha > 0.65 ? '#1B2042' : hour > 15.5 && hour < 18.6 ? '#E07A7A' : '#CBD5E1'
      clouds.forEach((c) => {
        c.x = (c.x + c.speed) % 1.2
        const cx = Math.floor((c.x - 0.1) * PW)
        const cy = Math.floor(c.y * PH)
        skyCtx.fillStyle = cloudSub
        skyCtx.fillRect(cx, cy + 3, c.w, 4)
        skyCtx.fillStyle = cloudMain
        skyCtx.fillRect(cx + 2, cy, c.w - 4, 5)
        skyCtx.fillRect(cx + 5, cy - 3, Math.floor(c.w * 0.5), 4)
      })

      const mountCol = nightAlpha > 0.5 ? '#151B3B' : hour > 15.5 && hour < 18.6 ? '#4C2A59' : '#5B7DB1'
      skyCtx.fillStyle = mountCol
      for (let x = 0; x < PW; x += 2) {
        const mh = Math.floor(14 + Math.sin(x * 0.035) * 9 + Math.cos(x * 0.08) * 5)
        skyCtx.fillRect(x, PH - mh - 10, 2, mh + 10)
      }

      const cityCol = nightAlpha > 0.5 ? '#0B0F24' : hour > 15.5 && hour < 18.6 ? '#261433' : '#2C3E50'
      const scaleX = PW / 120
      buildings.forEach((b) => {
        const bx = Math.floor(b.x * scaleX)
        const bw = Math.max(4, Math.ceil(b.w * scaleX))
        const by = PH - b.h
        skyCtx.fillStyle = cityCol
        skyCtx.fillRect(bx, by, bw, b.h)

        if (nightAlpha > 0.35 || hour > 17.2) {
          skyCtx.fillStyle = '#FACC15'
          b.windows.forEach((win) => {
            if (Math.sin(time * 0.0005 + win.phase) > -0.7) {
              skyCtx.fillRect(bx + win.wx, by + win.wy, 1, 2)
            }
          })
        }
      })
    }

    const drawPixelAnimal = (a: PixelAnimal, time: number): void => {
      const frameMs = a.state === 'dragged' ? 160 : a.state === 'flee' ? 95 : 190
      const f = Math.floor(time / frameMs + a.phase) % 2
      const ax = Math.round(a.x)
      const ay = Math.round(a.y)

      fxCtx.save()
      fxCtx.translate(ax, ay)
      if (a.dir < 0) fxCtx.scale(-1, 1)

      if (a.layer === 'ground' && a.state !== 'dragged' && a.state !== 'falling' && a.state !== 'ufoFloat') {
        fxCtx.fillStyle = 'rgba(0,0,0,0.28)'
        fxCtx.fillRect(-4, 0, 8, 1)
      }
      if (a.state === 'petted') fxCtx.translate(0, 1)

      const napping = a.state === 'nap'

      if (a.type === 'cat') {
        const bodyCol = a.variant === 0 ? '#FB923C' : a.variant === 1 ? '#F8FAFC' : '#94A3B8'
        const patchCol = a.variant === 0 ? '#EA580C' : a.variant === 1 ? '#FB923C' : '#475569'
        if (napping) {
          fxCtx.fillStyle = bodyCol
          fxCtx.fillRect(-4, -4, 9, 4)
          fxCtx.fillStyle = patchCol
          fxCtx.fillRect(-2, -4, 3, 2)
          fxCtx.fillRect(3, -5, 1, 1)
          fxCtx.fillRect(5, -5, 1, 1)
          fxCtx.fillStyle = '#0F172A'
          fxCtx.fillRect(4, -2, 2, 1)
        } else {
          fxCtx.fillStyle = patchCol
          fxCtx.fillRect(-6, -6 - f, 2, 2)
          fxCtx.fillRect(-5, -4, 2, 1)
          fxCtx.fillStyle = bodyCol
          fxCtx.fillRect(-4, -5, 7, 4)
          fxCtx.fillStyle = patchCol
          fxCtx.fillRect(-2, -5, 2, 2)
          fxCtx.fillStyle = bodyCol
          fxCtx.fillRect(2, -8, 4, 4)
          fxCtx.fillRect(2, -9, 1, 1)
          fxCtx.fillRect(5, -9, 1, 1)
          fxCtx.fillStyle = '#0F172A'
          fxCtx.fillRect(4, -7, 1, 1)
          fxCtx.fillStyle = bodyCol
          fxCtx.fillRect(-3 + f, -1, 1, 2)
          fxCtx.fillRect(1 - f, -1, 1, 2)
        }
      } else if (a.type === 'corgi') {
        if (napping) {
          fxCtx.fillStyle = '#F59E0B'
          fxCtx.fillRect(-5, -4, 10, 3)
          fxCtx.fillRect(3, -6, 3, 3)
          fxCtx.fillStyle = '#FFFFFF'
          fxCtx.fillRect(-4, -1, 8, 1)
          fxCtx.fillStyle = '#0F172A'
          fxCtx.fillRect(5, -4, 1, 1)
        } else {
          fxCtx.fillStyle = '#F59E0B'
          fxCtx.fillRect(-5, -5, 8, 3)
          fxCtx.fillRect(2, -8, 4, 4)
          fxCtx.fillRect(2, -10 + f, 1, 2)
          fxCtx.fillRect(5, -10 + (1 - f), 1, 2)
          fxCtx.fillStyle = '#FFFFFF'
          fxCtx.fillRect(-4, -2, 7, 1)
          fxCtx.fillRect(4, -6, 3, 2)
          fxCtx.fillStyle = '#0F172A'
          fxCtx.fillRect(6, -6, 1, 1)
          fxCtx.fillRect(4, -7, 1, 1)
          fxCtx.fillStyle = '#FFFFFF'
          fxCtx.fillRect(-4 + f, -1, 1, 2)
          fxCtx.fillRect(-1 - f, -1, 1, 2)
          fxCtx.fillRect(1 + f, -1, 1, 2)
        }
      } else if (a.type === 'rabbit') {
        fxCtx.fillStyle = '#FFFFFF'
        fxCtx.fillRect(-3, -5, 6, 4)
        fxCtx.fillRect(1, -8, 4, 4)
        fxCtx.fillStyle = '#E2E8F0'
        fxCtx.fillRect(0, -8, 2, 3)
        fxCtx.fillStyle = '#FDA4AF'
        fxCtx.fillRect(1, -7, 1, 2)
        fxCtx.fillStyle = '#FFFFFF'
        fxCtx.fillRect(-4, -4, 1, 2)
        fxCtx.fillStyle = '#F43F5E'
        fxCtx.fillRect(3, -7, 1, 1)
        fxCtx.fillStyle = '#E2E8F0'
        fxCtx.fillRect(-2 + f, -1, 2, 1)
        fxCtx.fillRect(2 - f, -1, 2, 1)
      } else if (a.type === 'penguin') {
        fxCtx.fillStyle = '#1E293B'
        fxCtx.fillRect(-3, -8, 6, 7)
        fxCtx.fillStyle = '#FFFFFF'
        fxCtx.fillRect(-1, -6, 3, 5)
        fxCtx.fillStyle = '#FB923C'
        fxCtx.fillRect(3, -6, 2, 1)
        fxCtx.fillRect(-2 + f, -1, 2, 1)
        fxCtx.fillRect(1 - f, -1, 2, 1)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(1, -7, 1, 1)
      } else if (a.type === 'fox') {
        if (napping) {
          fxCtx.fillStyle = '#EA580C'
          fxCtx.fillRect(-5, -4, 10, 4)
          fxCtx.fillStyle = '#FFFFFF'
          fxCtx.fillRect(-6, -3, 3, 2)
          fxCtx.fillStyle = '#0F172A'
          fxCtx.fillRect(4, -2, 1, 1)
        } else {
          fxCtx.fillStyle = '#EA580C'
          fxCtx.fillRect(-8, -5 - f, 4, 2)
          fxCtx.fillStyle = '#FFFFFF'
          fxCtx.fillRect(-9, -5 - f, 2, 2)
          fxCtx.fillStyle = '#EA580C'
          fxCtx.fillRect(-4, -5, 7, 3)
          fxCtx.fillRect(2, -8, 4, 4)
          fxCtx.fillRect(2, -9, 1, 1)
          fxCtx.fillRect(5, -9, 1, 1)
          fxCtx.fillStyle = '#FFFFFF'
          fxCtx.fillRect(4, -5, 3, 1)
          fxCtx.fillStyle = '#0F172A'
          fxCtx.fillRect(6, -6, 1, 1)
          fxCtx.fillRect(4, -7, 1, 1)
          fxCtx.fillRect(-3 + f, -2, 1, 3)
          fxCtx.fillRect(1 - f, -2, 1, 3)
        }
      } else if (a.type === 'frog') {
        fxCtx.fillStyle = '#22C55E'
        fxCtx.fillRect(-3, -4, 6, 3)
        fxCtx.fillRect(-2, -6, 2, 2)
        fxCtx.fillRect(1, -6, 2, 2)
        fxCtx.fillStyle = '#BBF7D0'
        fxCtx.fillRect(-2, -2, 4, 1)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(-1, -5, 1, 1)
        fxCtx.fillRect(2, -5, 1, 1)
        fxCtx.fillStyle = '#15803D'
        fxCtx.fillRect(-4 + f, -1, 2, 1)
        fxCtx.fillRect(2 - f, -1, 2, 1)
      } else if (a.type === 'duck') {
        fxCtx.fillStyle = '#FFFFFF'
        fxCtx.fillRect(-4, -5, 7, 4)
        fxCtx.fillRect(1, -8, 4, 4)
        fxCtx.fillStyle = '#F59E0B'
        fxCtx.fillRect(5, -6, 2, 1)
        fxCtx.fillRect(-1 + f, -1, 2, 1)
        fxCtx.fillRect(1 - f, -1, 2, 1)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(3, -7, 1, 1)
      } else if (a.type === 'duckling') {
        fxCtx.fillStyle = '#FACC15'
        fxCtx.fillRect(-2, -4, 4, 3)
        fxCtx.fillRect(0, -6, 3, 2)
        fxCtx.fillStyle = '#F97316'
        fxCtx.fillRect(3, -5, 1, 1)
        fxCtx.fillRect(-1 + f, -1, 1, 1)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(2, -5, 1, 1)
      } else if (a.type === 'dino') {
        fxCtx.fillStyle = '#10B981'
        fxCtx.fillRect(-6, -4, 3, 2)
        fxCtx.fillRect(-3, -6, 5, 5)
        fxCtx.fillRect(0, -10, 5, 4)
        fxCtx.fillStyle = '#A7F3D0'
        fxCtx.fillRect(0, -5, 2, 3)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(3, -9, 1, 1)
        fxCtx.fillStyle = '#059669'
        fxCtx.fillRect(-2 + f, -1, 2, 2)
        fxCtx.fillRect(1 - f, -1, 2, 2)
      } else if (a.type === 'bird') {
        const col = a.variant === 0 ? '#38BDF8' : a.variant === 1 ? '#D97706' : '#F8FAFC'
        fxCtx.fillStyle = col
        fxCtx.fillRect(-3, -3, 6, 3)
        fxCtx.fillRect(2, -5, 3, 3)
        if (a.state !== 'perched') fxCtx.fillRect(-1, f === 0 ? -6 : -1, 3, 3)
        fxCtx.fillStyle = '#FACC15'
        fxCtx.fillRect(5, -4, 2, 1)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(4, -4, 1, 1)
      } else if (a.type === 'butterfly') {
        const col = a.variant === 0 ? '#F472B6' : a.variant === 1 ? '#FACC15' : '#38BDF8'
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(0, -3, 1, 4)
        fxCtx.fillStyle = col
        if (a.state === 'perched' || f === 1) {
          fxCtx.fillRect(-2, -4, 2, 3)
          fxCtx.fillRect(1, -4, 2, 3)
        } else {
          fxCtx.fillRect(-3, -5, 3, 3)
          fxCtx.fillRect(1, -5, 3, 3)
          fxCtx.fillRect(-2, -1, 2, 2)
          fxCtx.fillRect(1, -1, 2, 2)
        }
      } else if (a.type === 'owl') {
        fxCtx.fillStyle = '#92400E'
        fxCtx.fillRect(-3, -5, 6, 5)
        if (a.state !== 'perched') {
          fxCtx.fillRect(-6, f === 0 ? -6 : -3, 3, 3)
          fxCtx.fillRect(3, f === 0 ? -6 : -3, 3, 3)
        }
        fxCtx.fillStyle = '#FEF3C7'
        fxCtx.fillRect(-2, -4, 2, 2)
        fxCtx.fillRect(1, -4, 2, 2)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillRect(-1, -3, 1, 1)
        fxCtx.fillRect(1, -3, 1, 1)
      }

      fxCtx.restore()
    }

    const hitTestAnimal = (px: number, py: number): PixelAnimal | null => {
      for (let i = animals.length - 1; i >= 0; i -= 1) {
        const a = animals[i]!
        if (Math.abs(px - a.x) < a.w * 0.85 && Math.abs(py - (a.y - a.h * 0.5)) < a.h * 0.95) {
          return a
        }
      }
      return null
    }

    const updateAndDrawAnimals = (time: number): void => {
      refreshUIPlatforms()

      if (mouse.speed < 0.35 && mouse.active) mouse.stillTime += 16
      else mouse.stillTime = 0
      mouse.speed *= 0.72

      let hoveringAny = false

      for (let i = animals.length - 1; i >= 0; i -= 1) {
        const a = animals[i]!
        if (a.ufoAlertCooldown > 0) a.ufoAlertCooldown -= 16
        if (a.bubbleCooldown > 0) a.bubbleCooldown -= 16
        if (a.nudgeCooldown > 0) a.nudgeCooldown -= 16
        if (a.mascotCooldown > 0) a.mascotCooldown -= 16
        if (a.petCooldown > 0) a.petCooldown -= 16

        if (a.state === 'dragged') {
          a.x += (mouse.x - a.x) * 0.32
          a.y += (mouse.y + 5 - a.y) * 0.32
          if (a.bubbleCooldown <= 0) {
            spawnBubble(a.x, a.y - a.h - 3, '!?', '#FACC15')
            a.bubbleCooldown = 900
          }
          drawPixelAnimal(a, time)
          continue
        }

        if (ufos.length > 0 && a.state !== 'leaving') {
          for (const u of ufos) {
            const dxUfo = Math.abs(u.x - a.x)
            if (u.beamAlpha > 0.35 && dxUfo < 14 && a.y > u.y && a.y - u.y < 52) {
              a.state = 'ufoFloat'
              a.platform = null
              a.y -= 0.38
              if (a.ufoAlertCooldown <= 0) {
                spawnBubble(a.x, a.y - a.h - 2, '!', '#22D3EE')
                a.ufoAlertCooldown = 1800
              }
            } else if (a.ufoAlertCooldown <= 0 && dxUfo < 22 && u.y < a.y) {
              spawnBubble(a.x, a.y - a.h - 2, '!', '#FACC15')
              a.ufoAlertCooldown = 2600
            }
          }
        }
        if (a.state === 'ufoFloat') {
          const stillInBeam = ufos.some((u) => u.beamAlpha > 0.35 && Math.abs(u.x - a.x) < 15)
          if (!stillInBeam) {
            a.state = a.layer === 'ground' ? 'falling' : 'roam'
            a.vy = 0
          }
          drawPixelAnimal(a, time)
          continue
        }

        const distMouse = Math.hypot(mouse.x - a.x, mouse.y - (a.y - a.h * 0.5))
        const isHover =
          mouse.active &&
          Math.abs(mouse.x - a.x) < a.w * 0.85 &&
          Math.abs(mouse.y - (a.y - a.h * 0.5)) < a.h * 0.95
        if (isHover) {
          hoveringAny = true
          if (mouse.speed > 0.4 && mouse.speed < 4.5 && !mouse.isDown) {
            a.petAccum += mouse.speed
            if (a.petAccum > 5 && a.petCooldown <= 0) {
              a.state = 'petted'
              a.stateTimer = 700
              a.petAccum = 0
              a.petCooldown = 550
              spawnBubble(a.x, a.y - a.h - 2, '♥', '#FF4D6D')
              playSFX('purr', sfxOn())
            }
          }
        } else {
          a.petAccum = Math.max(0, a.petAccum - 0.2)
        }

        let holdNearMouse = false
        if (mouse.active && a.state !== 'leaving' && a.state !== 'falling' && a.state !== 'petted') {
          if (a.trait === 'shy' && distMouse < 26 && mouse.speed > 3.6) {
            a.state = 'flee'
            a.stateTimer = 950
            a.platform = null
            a.dir = a.x >= mouse.x ? 1 : -1
            if (a.layer === 'ground') a.vy = -1.6
            if (a.bubbleCooldown <= 0) {
              spawnBubble(a.x, a.y - a.h - 2, '!', '#FACC15')
              a.bubbleCooldown = 1200
            }
          } else if (a.trait === 'friendly' && a.layer === 'ground' && distMouse < 30 && a.state === 'roam') {
            const dxToMouse = mouse.x - a.x
            if (Math.abs(dxToMouse) > 8) {
              a.dir = dxToMouse > 0 ? 1 : -1
            } else {
              holdNearMouse = true
            }
            if (distMouse > 12 && mouse.speed > 0.25 && mouse.speed < 3.5) {
              a.x += a.dir * a.speed * 0.9
            }
            if (a.bubbleCooldown <= 0) {
              spawnBubble(a.x, a.y - a.h - 2, Math.random() < 0.5 ? '?' : '♥', '#FACC15')
              a.bubbleCooldown = 2600
            }
          }
        }

        if (mascotRectPx && a.mascotCooldown <= 0 && Math.hypot(a.x - mascotRectPx.cx, a.y - mascotRectPx.cy) < 22) {
          a.mascotCooldown = 4500
          spawnBubble(a.x, a.y - a.h - 2, '♥♥', '#FF4D6D')
          pixelEvents.pokeMascot(false)
        }

        if (a.layer === 'ground') {
          if (a.state === 'falling') {
            const prevY = a.y
            a.vy += 0.14
            a.x += a.vx
            a.y += a.vy
            a.vx *= 0.96

            let landed = false
            if (a.vy > 0) {
              for (const p of uiPlatforms) {
                if (p.kind === 'word') continue
                if (a.x >= p.left + 2 && a.x <= p.right - 2 && prevY <= p.top + 3 && a.y >= p.top) {
                  a.y = p.top
                  a.vy = 0
                  a.vx = 0
                  a.platform = p
                  a.state = 'roam'
                  triggerUIBounce(p.el)
                  playSFX('blip', sfxOn())
                  landed = true
                  break
                }
              }
            }
            if (!landed && a.y >= PH - 4) {
              a.y = PH - 4
              a.vy = 0
              a.vx = 0
              a.platform = null
              a.state = 'roam'
            }
          } else if (a.state === 'petted') {
            a.stateTimer -= 16
            if (a.stateTimer <= 0) a.state = 'roam'
          } else if (a.state === 'nap') {
            a.stateTimer -= 16
            if (a.bubbleCooldown <= 0) {
              spawnBubble(a.x + 2, a.y - a.h - 1, 'Zzz', '#93C5FD')
              a.bubbleCooldown = 1600
            }
            if (a.stateTimer <= 0) a.state = 'roam'
          } else if (a.state === 'flee') {
            a.stateTimer -= 16
            a.x += a.dir * a.speed * 2.1
            if (a.vy < 0 || a.y < PH - 4) {
              a.vy += 0.14
              a.y = Math.min(PH - 4, a.y + a.vy)
            }
            if (a.stateTimer <= 0) a.state = 'roam'
          } else if (a.state === 'leaving') {
            a.x += a.dir * a.speed * 1.8
          } else {
            if (!holdNearMouse) {
              a.x += a.dir * a.speed
            }

            if (a.platform) {
              if (a.x < a.platform.left + 4 || a.x > a.platform.right - 4) {
                if (Math.random() < 0.65) {
                  a.dir *= -1
                  a.x = Math.max(a.platform.left + 4, Math.min(a.platform.right - 4, a.x))
                } else {
                  a.platform = null
                  a.state = 'falling'
                  a.vy = -0.8
                }
              } else if (a.canNap && a.platform.kind === 'input' && Math.random() < 0.004) {
                a.state = 'nap'
                a.stateTimer = 4500 + Math.random() * 3500
              }
            } else if (Math.random() < 0.0028) {
              const target = uiPlatforms.find(
                (p) =>
                  (p.kind === 'input' || p.kind === 'cloud') &&
                  a.x > p.left + 6 &&
                  a.x < p.right - 6 &&
                  a.y - p.top > 8 &&
                  a.y - p.top < 85
              )
              if (target) {
                a.platform = target
                a.y = target.top
                triggerUIBounce(target.el)
                spawnBubble(a.x, a.y - a.h - 2, '♪', '#FACC15')
              }
            }

            if (a.nudgeCooldown <= 0) {
              for (const p of uiPlatforms) {
                if (
                  p.kind === 'word' &&
                  Math.abs(a.x - (p.left + p.right) / 2) < 10 &&
                  Math.abs(a.y - p.bottom) < 12
                ) {
                  triggerWordNudge(p.el)
                  spawnBubble(a.x, a.y - a.h - 2, '?', '#38BDF8')
                  a.nudgeCooldown = 3200
                  break
                }
              }
            }
          }
        } else {
          if (a.state === 'perched') {
            a.stateTimer -= 16
            if (a.stateTimer <= 0 || (mouse.speed > 3.5 && distMouse < 22)) {
              a.state = 'roam'
              a.platform = null
            }
          } else if (a.state === 'flee') {
            a.stateTimer -= 16
            a.x += a.dir * a.speed * 2.2
            a.y = Math.max(10, a.y - 0.35)
            if (a.stateTimer <= 0) a.state = 'roam'
          } else if (a.state === 'leaving') {
            a.x += a.dir * a.speed * 1.9
            a.y -= 0.25
          } else if (mouse.stillTime > 2000 && distMouse < 55 && distMouse > 8) {
            const dx = mouse.x + 6 - a.x
            const dy = mouse.y - 4 - a.y
            if (Math.abs(dx) > 4) a.dir = dx >= 0 ? 1 : -1
            a.x += dx * 0.04
            a.y += dy * 0.04
            if (Math.hypot(dx, dy) < 3) {
              a.state = 'perched'
              a.stateTimer = 2600
              spawnBubble(a.x, a.y - a.h - 2, '♥', '#FF8FA3')
            }
          } else {
            if (!holdNearMouse) {
              a.x += a.dir * a.speed
            }
            a.y = a.baseY + Math.sin(time * 0.004 + a.phase) * (a.type === 'butterfly' ? 4 : 2)

            if (Math.random() < 0.005) {
              const perch = uiPlatforms.find(
                (p) =>
                  (p.kind === 'nav' || p.kind === 'solar' || p.kind === 'word') &&
                  a.x > p.left + 4 &&
                  a.x < p.right - 4 &&
                  Math.abs(a.y - p.top) < 16
              )
              if (perch) {
                a.y = perch.top
                a.platform = perch
                a.state = 'perched'
                a.stateTimer = 2800 + Math.random() * 2400
                triggerUIBounce(perch.el)
              }
            }
          }
        }

        if ((a.dir === 1 && a.x > PW + 22) || (a.dir === -1 && a.x < -22) || a.y < -20) {
          animals.splice(i, 1)
          continue
        }
        drawPixelAnimal(a, time)
      }

      document.body.classList.toggle('hover-animal', hoveringAny || draggedAnimal !== null)

      fxCtx.font = 'bold 6px "DotGothic16", monospace'
      fxCtx.textAlign = 'center'
      for (let i = animalBubbles.length - 1; i >= 0; i -= 1) {
        const b = animalBubbles[i]!
        b.y -= 0.18
        b.life -= 0.018
        if (b.life <= 0) {
          animalBubbles.splice(i, 1)
          continue
        }
        fxCtx.globalAlpha = Math.min(1, b.life * 1.4)
        fxCtx.fillStyle = '#0F172A'
        fxCtx.fillText(b.text, Math.round(b.x) + 1, Math.round(b.y) + 1)
        fxCtx.fillStyle = b.color
        fxCtx.fillText(b.text, Math.round(b.x), Math.round(b.y))
      }
      fxCtx.globalAlpha = 1
    }

    const drawPixelUFO = (u: PixelUfo, time: number): void => {
      const ux = Math.round(u.x)
      const uy = Math.round(u.y)

      if (u.beamAlpha > 0.05) {
        fxCtx.save()
        fxCtx.globalAlpha = u.beamAlpha * 0.45
        fxCtx.fillStyle = '#22D3EE'
        for (let row = 0; row < 36; row += 2) {
          const halfW = 4 + Math.floor(row * 0.45)
          fxCtx.fillRect(ux - halfW, uy + 4 + row, halfW * 2, 2)
        }
        fxCtx.globalAlpha = u.beamAlpha
        u.abductY -= 0.45
        if (u.abductY < 6) u.abductY = 34
        const ay = Math.round(uy + u.abductY)
        fxCtx.fillStyle = '#FFFFFF'
        fxCtx.fillRect(ux - 2, ay, 4, 2)
        fxCtx.fillRect(ux - 1, ay - 1, 2, 4)
        fxCtx.restore()
      }

      fxCtx.fillStyle = '#7DD3FC'
      fxCtx.fillRect(ux - 5, uy - 7, 10, 5)
      fxCtx.fillRect(ux - 3, uy - 9, 6, 2)
      fxCtx.fillStyle = '#4ADE80'
      fxCtx.fillRect(ux - 2, uy - 6, 4, 3)
      const waveY = Math.floor(time / 200) % 2
      fxCtx.fillRect(ux + 2, uy - 5 - waveY, 2, 1)
      fxCtx.fillStyle = '#0F172A'
      fxCtx.fillRect(ux - 1, uy - 5, 1, 1)
      fxCtx.fillRect(ux + 1, uy - 5, 1, 1)

      fxCtx.fillStyle = '#1E293B'
      fxCtx.fillRect(ux - 11, uy - 2, 22, 5)
      fxCtx.fillStyle = '#CBD5E1'
      fxCtx.fillRect(ux - 10, uy - 2, 20, 3)
      fxCtx.fillStyle = '#FFFFFF'
      fxCtx.fillRect(ux - 7, uy - 2, 14, 1)

      const lit = Math.floor(time / 120) % 5
      for (let i = 0; i < 5; i += 1) {
        fxCtx.fillStyle = i === lit ? '#FACC15' : '#F43F5E'
        fxCtx.fillRect(ux - 8 + i * 4, uy, 2, 1)
      }
    }

    const drawPixelEffects = (time: number): void => {
      fxCtx.clearRect(0, 0, PW, PH)
      updateAndDrawAnimals(time)

      for (let i = ufos.length - 1; i >= 0; i -= 1) {
        const u = ufos[i]!
        if (u.state === 'enter') {
          u.x += (u.tx - u.x) * 0.08
          u.y += (u.ty - u.y) * 0.08
          if (Math.hypot(u.tx - u.x, u.ty - u.y) < 2) {
            u.state = 'hover'
            u.timer = 150
          }
        } else if (u.state === 'hover') {
          u.y = u.ty + Math.sin(time * 0.008) * 1.6
          u.beamAlpha = Math.min(1, u.beamAlpha + 0.06)
          u.timer -= 1
          if (u.timer <= 0) u.state = 'exit'
        } else if (u.state === 'exit') {
          u.beamAlpha = Math.max(0, u.beamAlpha - 0.1)
          u.x += (u.exitX - u.x) * 0.06
          u.y += (u.exitY - u.y) * 0.06
          if (u.x < -36 || u.x > PW + 36 || u.y < -24) {
            ufos.splice(i, 1)
            continue
          }
        }
        drawPixelUFO(u, time)
      }

      for (let i = clickMeteors.length - 1; i >= 0; i -= 1) {
        const m = clickMeteors[i]!
        m.x += m.vx
        m.y += m.vy
        m.life -= 0.022
        if (m.life <= 0) {
          clickMeteors.splice(i, 1)
          continue
        }
        fxCtx.save()
        fxCtx.globalAlpha = Math.max(0, m.life)
        fxCtx.fillStyle = m.col
        fxCtx.fillRect(Math.round(m.x), Math.round(m.y), 2, 2)
        fxCtx.fillRect(Math.round(m.x - m.vx * 1.5), Math.round(m.y - m.vy * 1.5), 2, 1)
        fxCtx.fillStyle = '#FFFFFF'
        fxCtx.fillRect(Math.round(m.x), Math.round(m.y), 1, 1)
        fxCtx.restore()
      }

      for (let i = fireworks.length - 1; i >= 0; i -= 1) {
        const f = fireworks[i]!
        f.x += f.vx
        f.y += f.vy
        f.vy += 0.04
        f.vx *= 0.97
        f.life -= 0.024
        if (f.life <= 0) {
          fireworks.splice(i, 1)
          continue
        }
        fxCtx.save()
        fxCtx.globalAlpha = Math.max(0, f.life)
        fxCtx.fillStyle = f.col
        fxCtx.fillRect(Math.round(f.x), Math.round(f.y), 2, 2)
        fxCtx.restore()
      }
    }

    const releaseDraggedAnimal = (clientX?: number, clientY?: number): void => {
      document.body.classList.remove('mouse-down')
      mouse.isDown = false

      if (!draggedAnimal) return
      const a = draggedAnimal
      draggedAnimal = null
      const heldMs = performance.now() - mouse.downTime
      const movedDist =
        clientX !== undefined && clientY !== undefined
          ? Math.hypot(clientX - mouse.downX, clientY - mouse.downY)
          : 999
      suppressNextBlankClick = true

      if (heldMs < 220 && movedDist < 8) {
        a.state = 'falling'
        a.vy = -1.6
        const spec = ANIMAL_SPECS[a.type] ?? ANIMAL_SPECS.cat!
        const msg = spec.bubbles[Math.floor(Math.random() * spec.bubbles.length)]!
        spawnBubble(a.x, a.y - a.h - 2, msg, msg === '♥' ? '#FF4D6D' : '#FACC15')
        playSFX('pet', sfxOn())
      } else {
        a.state = 'falling'
        a.vy = 0.2
        a.vx = Math.max(-1.2, Math.min(1.2, (mouse.x - mouse.lastX) * 0.35))
      }
    }

    const onPointerDown = (e: PointerEvent): void => {
      document.body.classList.add('mouse-down')
      mouse.isDown = true
      mouse.downTime = performance.now()
      mouse.downX = e.clientX
      mouse.downY = e.clientY

      const px = e.clientX / PIXEL_SCALE
      const py = e.clientY / PIXEL_SCALE
      mouse.x = px
      mouse.y = py
      mouse.lastX = px
      mouse.lastY = py
      const hit = hitTestAnimal(px, py)
      if (hit && hit.layer === 'ground') {
        e.preventDefault()
        draggedAnimal = hit
        hit.state = 'dragged'
        hit.platform = null
        playSFX('pickup', sfxOn())
      }
    }

    const onPointerUp = (e: PointerEvent): void => {
      releaseDraggedAnimal(e.clientX, e.clientY)
    }

    const onPointerCancel = (): void => {
      releaseDraggedAnimal()
    }

    const onWindowBlur = (): void => {
      releaseDraggedAnimal()
    }

    const onPointerMove = (e: PointerEvent): void => {
      if (draggedAnimal && (e.buttons & 1) === 0) {
        releaseDraggedAnimal(e.clientX, e.clientY)
      }
      const nx = e.clientX / PIXEL_SCALE
      const ny = e.clientY / PIXEL_SCALE
      mouse.speed = Math.hypot(nx - mouse.x, ny - mouse.y)
      mouse.lastX = mouse.x
      mouse.lastY = mouse.y
      mouse.x = nx
      mouse.y = ny
      mouse.active = true

      const mascot = document.getElementById('ai-mascot')
      const eyes = document.getElementById('mascot-eyes')
      if (mascot && eyes) {
        const r = mascot.getBoundingClientRect()
        const dx = Math.max(-1, Math.min(1, Math.round((e.clientX - (r.left + r.width / 2)) / 140)))
        const dy = Math.max(-1, Math.min(1, Math.round((e.clientY - (r.top + r.height / 2)) / 140)))
        eyes.setAttribute('transform', `translate(${dx}, ${dy})`)
      }
    }

    const onWindowClick = (e: MouseEvent): void => {
      if (suppressNextBlankClick) {
        suppressNextBlankClick = false
        return
      }
      const target = e.target as HTMLElement | null
      if (
        target?.closest(
          'button, input, textarea, select, nav, a, [role="button"], .pixel-panel, .modal-layer, #solar-arc-container, #word-cloud-stage, #ai-mascot'
        )
      ) {
        return
      }

      const px = e.clientX / PIXEL_SCALE
      const py = e.clientY / PIXEL_SCALE
      const hit = hitTestAnimal(px, py)
      if (hit) {
        const spec = ANIMAL_SPECS[hit.type] ?? ANIMAL_SPECS.bird!
        const msg = spec.bubbles[Math.floor(Math.random() * spec.bubbles.length)]!
        spawnBubble(hit.x, hit.y - hit.h - 2, msg, '#FACC15')
        playSFX('pet', sfxOn())
        return
      }

      if (firstBlankClick) {
        firstBlankClick = false
        summonUFOAt(e.clientX, e.clientY)
      } else {
        const r = Math.random()
        if (r < 0.58) summonUFOAt(e.clientX, e.clientY)
        else if (r < 0.8) summonPixelMeteors(e.clientX, e.clientY)
        else summonPixelFirework(e.clientX, e.clientY)
      }
    }

    const onResize = (): void => {
      resizeCanvases()
      refreshUIPlatforms(true)
    }

    const unsubscribeEvents = pixelEvents.subscribe((ev) => {
      if (ev.type === 'summon_ufo') {
        summonUFOAt(
          ev.x ?? window.innerWidth * (0.28 + Math.random() * 0.44),
          ev.y ?? window.innerHeight * (0.22 + Math.random() * 0.2)
        )
      } else if (ev.type === 'summon_animal') {
        spawnRandomAnimalEvent(true)
      } else if (ev.type === 'typing') {
        animals.forEach((a) => {
          if (a.platform?.kind === 'input') {
            if (a.state === 'nap') {
              a.state = 'roam'
              spawnBubble(a.x, a.y - a.h - 2, '!', '#FACC15')
              playSFX('blip', sfxOn())
            } else if (Math.random() < 0.25 && a.bubbleCooldown <= 0) {
              spawnBubble(a.x, a.y - a.h - 2, '♪', '#38BDF8')
              a.bubbleCooldown = 1200
            }
          }
        })
      } else if (ev.type === 'submit') {
        animals.forEach((a) => {
          if (a.platform?.kind === 'input') {
            a.state = 'roam'
            spawnBubble(a.x, a.y - a.h - 2, '★', '#FACC15')
          }
        })
      } else if (ev.type === 'refresh_platforms') {
        animals.forEach((a) => {
          if (a.platform && a.platform.kind !== 'nav') {
            a.platform = null
            a.state = a.layer === 'ground' ? 'falling' : 'roam'
            a.vy = 0
          }
        })
        window.setTimeout(() => refreshUIPlatforms(true), 60)
      }
    })

    resizeCanvases()
    refreshUIPlatforms(true)
    createAnimal('cat', { x: PW * 0.28, dir: 1 })
    createAnimal('bird', { x: PW * 0.68, dir: -1 })

    const animalTimer = window.setInterval(() => spawnRandomAnimalEvent(false), 14_000)

    let rafId = 0
    const masterLoop = (time: number): void => {
      const t = Number.isFinite(time) ? time : performance.now()
      const store = usePixelStore.getState()
      if (store.isTimeLapsePlaying) {
        store.stepTimeLapse(2.5)
      }
      drawPixelSky(t)
      drawPixelEffects(t)
      rafId = window.requestAnimationFrame(masterLoop)
    }
    rafId = window.requestAnimationFrame(masterLoop)

    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('click', onWindowClick)
    window.addEventListener('resize', onResize)

    return () => {
      unsubscribeEvents()
      window.cancelAnimationFrame(rafId)
      window.clearInterval(animalTimer)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('click', onWindowClick)
      window.removeEventListener('resize', onResize)
      document.body.classList.remove('mouse-down', 'hover-animal')
    }
  }, [])

  useEffect(() => {
    pixelEvents.refreshPlatforms()
  }, [currentPage])

  return (
    <>
      <canvas id="sky-canvas" ref={skyCanvasRef} aria-hidden="true" />
      <canvas id="fx-canvas" ref={fxCanvasRef} aria-hidden="true" />
      <div id="crt-overlay" aria-hidden="true" />
    </>
  )
}
