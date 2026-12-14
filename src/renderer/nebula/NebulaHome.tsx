import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { addDays, formatDateShort, formatTime, getWeekStart, MINUTE_MS, startOfDay } from '@shared/time-kit'
import { ErrandPlans, ErrandSuggestion } from '../context/ErrandSuggestion'
import Mascot, { type MascotMood } from '../components/Mascot'
import Icon from '../components/Icon'
import { IMAGE_ACCEPT, readChatAttachment } from '../chat-attachment'
import { transcodeAudioBlobToWav } from '../audio-wav'
import { registerLocalMediaPreview } from '../media-preview-cache'
import { useAppStore } from '../stores/app-store'
import { useAgentStore } from '../stores/agent-store'
import { useGoalStore } from '../stores/goal-store'
import { useNavigationStore } from '../stores/navigation-store'
import { usePageDraft } from '../use-page-draft'
import { useScheduleStore } from '../stores/schedule-store'
import { NebulaScene, type AsteroidDragHud, type ReservedArea, type SceneAsteroid, type SceneSatellite, type ViewPreset } from './nebula-scene'
import {
  anchorPlanetKey,
  angleOfRatio,
  buildPlanets,
  CATEGORY_HUES,
  CATEGORY_META,
  clamp,
  computeOrbitGaps,
  DAY_MS,
  dayRatio,
  planetSourcesFromItems,
  type PlanetCategory,
  type PlanetModel,
  type PlanetSource,
  type Rect
} from './orbit-math'
import { useNebulaStore, samplePlanets, createDemoSandbox, type Asteroid, type Satellite } from './nebula-store'
import { DUST_END_MS, planetTimeline } from './planet-expiry'
import { classifyNebulaInput, NEBULA_QUICK_HINTS, planAsteroidAutoSchedule, type NebulaIntent } from './nebula-input'

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const CATEGORIES: readonly PlanetCategory[] = ['work', 'study', 'life', 'play', 'other']
const DURATION_OPTIONS = [15, 30, 45, 60] as const
const MAX_RECORD_MS = 60_000

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function countdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

function rectOf(el: Element | null, origin: DOMRect): Rect | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (r.width === 0 || r.height === 0) return null
  return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height }
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!query) return
    const onChange = (): void => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

interface Toast {
  readonly id: number
  readonly text: string
  readonly tone: 'ok' | 'warn'
  readonly actionLabel?: string
  readonly onAction?: () => void
}

interface PlanetNote {
  readonly key: string
  readonly note?: string
}

interface NebulaHomeProps {
  readonly onOpenSettings?: () => void
}

interface DemoSandbox {
  readonly dayStart: number
  readonly planets: readonly PlanetSource[]
  readonly satellites: readonly Satellite[]
  readonly asteroids: readonly Asteroid[]
}

interface ClockCoreProps {
  readonly coreRef: React.RefObject<HTMLElement>
  readonly hidden: boolean
  readonly selectedDayStart: number
  readonly dayOffset: number
  readonly planets: readonly PlanetModel[]
  readonly nextPlanet: PlanetModel | undefined
  readonly openSats: number
  readonly openAsteroids: number
  readonly doneToday: number
  readonly canOpenDemo: boolean
  readonly onFlyToNext: () => void
  readonly onPrevDay: () => void
  readonly onNextDay: () => void
  readonly onToday: () => void
  readonly onOpenDemo: () => void
}

function NebulaClockCore({
  coreRef,
  hidden,
  selectedDayStart,
  dayOffset,
  planets,
  nextPlanet,
  openSats,
  openAsteroids,
  doneToday,
  canOpenDemo,
  onFlyToNext,
  onPrevDay,
  onNextDay,
  onToday,
  onOpenDemo
}: ClockCoreProps): React.ReactElement {
  const [now, setNow] = useState(() => Date.now())
  const prevDayOffsetRef = useRef(dayOffset)
  const dayDirRef = useRef<'next' | 'prev' | 'none'>('none')
  if (dayOffset !== prevDayOffsetRef.current) {
    dayDirRef.current = dayOffset > prevDayOffsetRef.current ? 'next' : 'prev'
    prevDayOffsetRef.current = dayOffset
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const d = new Date(now)
  const hours = d.getHours()
  const mins = d.getMinutes()
  const secs = d.getSeconds()
  const mood: MascotMood = hours >= 23 || hours < 6 ? 'sleepy' : nextPlanet?.state === 'current' ? 'thinking' : 'happy'
  const remainingPlanets = planets.filter((planet) => planet.state !== 'past').length

  const displayDate = new Date(selectedDayStart)
  const dayLabel = dayOffset === 0 ? '今天 · ' : dayOffset === -1 ? '昨天 · ' : dayOffset === 1 ? '明天 · ' : ''
  const ritual =
    dayOffset !== 0
      ? `${planets.length} 颗行星 · ${openSats} 颗卫星 · ${openAsteroids} 颗小行星`
      : hours < 11
        ? `今日 · ${planets.length} 颗行星 · ${openSats} 颗卫星 · ${openAsteroids} 颗小行星`
        : hours >= 20
          ? `晚间 · 已清 ${doneToday} 项 · 余 ${remainingPlanets} 颗行星`
          : `余 ${remainingPlanets} 颗行星 · ${openSats} 颗卫星 · ${openAsteroids} 颗小行星`

  const isLive = dayOffset === 0 && nextPlanet?.state === 'current'
  const liveProgress = isLive && nextPlanet
    ? clamp((now - nextPlanet.startAt) / Math.max(1, nextPlanet.endAt - nextPlanet.startAt), 0, 1)
    : 0

  let nextLine: React.ReactNode
  if (!nextPlanet) {
    nextLine = canOpenDemo ? (
      <span className="nebula-next-demo">今天暂无日程 · 开启演示星系</span>
    ) : (
      <span className="nebula-next-empty">{dayOffset === 0 ? '今天的轨道已经走完' : '这一天暂无待办行星'}</span>
    )
  } else if (dayOffset !== 0) {
    nextLine = (
      <>
        <span className="nebula-next-label">{formatTime(nextPlanet.startAt)}</span>
        <span className="nebula-next-title">{nextPlanet.title}</span>
        <strong className="nebula-countdown">{dayOffset > 0 ? '首颗' : '回顾'}</strong>
      </>
    )
  } else if (nextPlanet.state === 'current') {
    nextLine = (
      <>
        <span className="nebula-live-dot" aria-hidden="true" />
        <span className="nebula-next-label">进行中</span>
        <span className="nebula-next-title">{nextPlanet.title}</span>
        <strong className="nebula-countdown">还剩 {countdown(nextPlanet.endAt - now)}</strong>
      </>
    )
  } else {
    nextLine = (
      <>
        <span className="nebula-next-label">{formatTime(nextPlanet.startAt)}</span>
        <span className="nebula-next-title">{nextPlanet.title}</span>
        <strong className="nebula-countdown">{countdown(nextPlanet.startAt - now)}</strong>
      </>
    )
  }

  return (
    <section ref={coreRef} className="nebula-core" data-hidden={hidden ? 'true' : 'false'} aria-label="此刻">
      <div className="nebula-mascot">
        <span className="nebula-mascot-bob">
          <Mascot mood={mood} size={40} label="团子" />
        </span>
      </div>
      <div className="nebula-clock" aria-label={`现在 ${formatTime(now)}`}>
        <span className="nebula-clock-hm">{pad(hours)}</span>
        <span className="nebula-colon">:</span>
        <span key={mins} className="nebula-clock-min">{pad(mins)}</span>
        <span key={secs} className="nebula-seconds">{pad(secs)}</span>
      </div>
      <div className="nebula-date-row">
        <button type="button" className="nebula-date-btn" onClick={onPrevDay} aria-label="前一天" title="前一天">
          <Icon name="chevronLeft" size={16} />
        </button>
        <div key={dayOffset} className="nebula-date" data-dir={dayDirRef.current}>
          {dayLabel}
          {displayDate.getMonth() + 1}月{displayDate.getDate()}日 · {WEEKDAYS[displayDate.getDay()]}
        </div>
        <button type="button" className="nebula-date-btn" onClick={onNextDay} aria-label="后一天" title="后一天">
          <Icon name="chevronRight" size={16} />
        </button>
        {dayOffset !== 0 && (
          <button type="button" className="nebula-date-today" onClick={onToday}>
            回今天
          </button>
        )}
      </div>
      <button
        type="button"
        className={`nebula-next ${!nextPlanet && canOpenDemo ? 'is-demo-cta' : ''} ${isLive ? 'is-live' : ''}`}
        style={isLive ? { ['--live-progress' as string]: `${(liveProgress * 100).toFixed(1)}%` } : undefined}
        onClick={nextPlanet ? onFlyToNext : canOpenDemo ? onOpenDemo : undefined}
        disabled={!nextPlanet && !canOpenDemo}
      >
        {nextLine}
      </button>
      <p className="nebula-ritual">{ritual}</p>
    </section>
  )
}

function previewText(intent: NebulaIntent, now: number, anchorTitle: string | undefined): string | null {
  if (intent.kind === 'empty') return null
  if (intent.kind === 'auto_schedule') {
    return 'AI 见缝插针 · 自动把外围小行星排入今日空档'
  }
  if (intent.kind === 'ask_ai') {
    return '转交 AI 对话 · 深入分析与解答'
  }
  if (intent.kind === 'planet') {
    const sameDay = startOfDay(intent.startAt) === startOfDay(now)
    const when = sameDay ? `今天 ${formatTime(intent.startAt)}` : `${formatDateShort(intent.startAt)} ${formatTime(intent.startAt)}`
    const extras: string[] = []
    if (intent.satellites.length > 0) extras.push(`${intent.satellites.length} 颗卫星`)
    if (intent.asteroids.length > 0) extras.push(`${intent.asteroids.length} 颗小行星`)
    const suffix = extras.length > 0 ? `（含 ${extras.join(' + ')}）` : ''
    return `大行星 · ${when} · ${intent.title}${suffix}`
  }
  if (intent.kind === 'asteroid') {
    const mins = intent.estimatedMinutes ? ` · 约 ${intent.estimatedMinutes} 分钟` : ''
    return `小行星 · 落入外围待办带 · ${intent.title}${mins}`
  }
  return anchorTitle ? `卫星 · 绕「${anchorTitle}」转 · ${intent.title}` : `卫星 · ${intent.title}`
}

export default function NebulaHome({ onOpenSettings }: NebulaHomeProps): React.ReactElement {
  const week = useScheduleStore((s) => s.week)
  const load = useScheduleStore((s) => s.load)
  const createEvent = useScheduleStore((s) => s.createEvent)
  const updateEvent = useScheduleStore((s) => s.updateEvent)
  const cancelEvent = useScheduleStore((s) => s.cancelEvent)
  const openDetail = useScheduleStore((s) => s.openDetail)

  const goals = useGoalStore((s) => s.goals)
  const initGoals = useGoalStore((s) => s.init)
  const errandPlans = React.useContext(ErrandPlans)
  const navigate = useNavigationStore((s) => s.navigate)
  const aiChannelStates = useAppStore((s) => s.home?.aiChannelStates)

  const satellitesAll = useNebulaStore((s) => s.satellites)
  const asteroidsAll = useNebulaStore((s) => s.asteroids)
  const categoryOverrides = useNebulaStore((s) => s.categoryOverrides)
  const samplesDismissed = useNebulaStore((s) => s.samplesDismissed)
  const addSatellite = useNebulaStore((s) => s.addSatellite)
  const completeSatelliteInStore = useNebulaStore((s) => s.completeSatellite)
  const addAsteroid = useNebulaStore((s) => s.addAsteroid)
  const updateAsteroidInStore = useNebulaStore((s) => s.updateAsteroid)
  const completeAsteroidInStore = useNebulaStore((s) => s.completeAsteroid)
  const restoreAsteroidInStore = useNebulaStore((s) => s.restoreAsteroid)
  const removeAsteroidInStore = useNebulaStore((s) => s.removeAsteroid)
  const convertAsteroidToSatellite = useNebulaStore((s) => s.convertAsteroidToSatellite)
  const setCategoryOverride = useNebulaStore((s) => s.setCategoryOverride)
  const ensureSampleSatellites = useNebulaStore((s) => s.ensureSampleSatellites)
  const dismissSamples = useNebulaStore((s) => s.dismissSamples)
  const reducedMotion = usePrefersReducedMotion()

  const [{ nowMs, todayStart }, setOrbitTime] = useState(() => {
    const nowMs = Date.now()
    return { nowMs, todayStart: startOfDay(nowMs) }
  })
  const [dayOffset, setDayOffset] = useState(0)
  const [text, setText] = usePageDraft()
  const [preferKind, setPreferKind] = useState<'asteroid' | 'satellite' | undefined>(undefined)
  const [toast, setToast] = useState<Toast | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [selectedAsteroidId, setSelectedAsteroidId] = useState<string | null>(null)
  const [preset, setPreset] = useState<ViewPreset>('default')
  const [customView, setCustomView] = useState(false)
  const [beltOpen, setBeltOpen] = useState(false)
  const [newBeltText, setNewBeltText] = useState('')
  const [dragHud, setDragHud] = useState<AsteroidDragHud | null>(null)
  const [planetNote, setPlanetNote] = useState<PlanetNote | null>(null)
  const [newChore, setNewChore] = useState('')
  const [confirmCancelKey, setConfirmCancelKey] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [demoSandbox, setDemoSandbox] = useState<DemoSandbox | null>(null)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<NebulaScene | null>(null)
  const coreRef = useRef<HTMLElement>(null)
  const capsuleRef = useRef<HTMLFormElement>(null)
  const viewsRef = useRef<HTMLElement>(null)
  const detailRef = useRef<HTMLElement>(null)
  const beltDockRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const labelEls = useRef(new Map<string, HTMLElement>())
  const labelRefCache = useRef(new Map<string, (el: HTMLButtonElement | null) => void>())
  const astLabelEls = useRef(new Map<string, HTMLElement>())
  const astLabelRefCache = useRef(new Map<string, (el: HTMLButtonElement | null) => void>())
  const satLabelEls = useRef(new Map<string, HTMLElement>())
  const satLabelRefCache = useRef(new Map<string, (el: HTMLButtonElement | null) => void>())
  const toastTimer = useRef<number | null>(null)
  const hintIdx = useRef(0)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordStartRef = useRef(0)
  const recordTimerRef = useRef<number | null>(null)

  // ---------------------------------------------------------------- time & data

  useEffect(() => {
    void initGoals()
  }, [initGoals])

  const selectedDayStart = addDays(todayStart, dayOffset)
  const isToday = dayOffset === 0
  const targetWeekStart = getWeekStart(selectedDayStart)

  useEffect(() => {
    if (!week || week.weekStart !== targetWeekStart) void load(targetWeekStart)
  }, [week, targetWeekStart, load])

  const recurringTitles = useMemo(() => {
    const counts = new Map<string, number>()
    for (const day of week?.days ?? []) {
      for (const item of day.items) {
        const key = item.title.trim().toLowerCase()
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
    return counts
  }, [week])

  const activeGoals = useMemo(() => goals.filter((g) => g.status === 'active'), [goals])

  const realSources: PlanetSource[] = useMemo(() => {
    const day = week?.days.find((d) => d.date === selectedDayStart)
    if (!day) return []
    return planetSourcesFromItems(day.items, selectedDayStart).map((src) => {
      const normalized = src.title.trim().toLowerCase()
      const override = categoryOverrides[src.key]
      const isRecurring =
        (recurringTitles.get(normalized) ?? 0) >= 2 || /(例会|周会|晨会|每日|每天|每周|复盘)/.test(src.title)
      const matchedGoal = activeGoals.find((g) => {
        const gt = g.title.trim().toLowerCase()
        return gt.length >= 2 && (normalized.includes(gt) || gt.includes(normalized))
      })
      return {
        ...src,
        ...(override ? { category: override } : {}),
        ...(isRecurring ? { isRecurring: true } : {}),
        ...(matchedGoal ? { linkedGoalTitle: matchedGoal.title } : {})
      }
    })
  }, [week, selectedDayStart, categoryOverrides, recurringTitles, activeGoals])

  const sampleMode = !demoSandbox && isToday && week !== undefined && realSources.length === 0 && !samplesDismissed

  useEffect(() => {
    if (sampleMode) ensureSampleSatellites()
  }, [sampleMode, ensureSampleSatellites])

  const effectiveSources: readonly PlanetSource[] = useMemo(() => {
    if (demoSandbox) {
      return demoSandbox.planets.map((src) => {
        const override = categoryOverrides[src.key]
        return override ? { ...src, category: override } : src
      })
    }
    return sampleMode ? samplePlanets(selectedDayStart) : realSources
  }, [demoSandbox, sampleMode, selectedDayStart, realSources, categoryOverrides])

  const dayPlanets = useMemo(
    () => buildPlanets(effectiveSources, demoSandbox?.dayStart ?? selectedDayStart, nowMs, demoSandbox ? true : isToday),
    [effectiveSources, demoSandbox, selectedDayStart, nowMs, isToday]
  )
  const { active: planets, visible: scenePlanets, canvas: canvasPlanets, refreshAt } = useMemo(
    () => planetTimeline(dayPlanets, nowMs, isToday, reducedMotion),
    [dayPlanets, nowMs, isToday, reducedMotion]
  )
  // React only changes the roster at time boundaries. Canvas handles the frames in between.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = Date.now()
      const day = startOfDay(now)
      // Let a midnight exit finish before replacing the entire orbit with the next day.
      const finishing = isToday && !reducedMotion && day > todayStart &&
        canvasPlanets.some(p => !p.sample && p.endAt <= day && p.endAt + DUST_END_MS > now)
      setOrbitTime({ nowMs: now, todayStart: finishing ? todayStart : day })
    }, Math.max(0, refreshAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [refreshAt, todayStart, isToday, reducedMotion, canvasPlanets])

  const planetKeys = useMemo(() => new Set(planets.map((planet) => planet.key)), [planets])
  const anchorKey = anchorPlanetKey(planets)

  const satellitesSource = demoSandbox ? demoSandbox.satellites : satellitesAll
  const asteroidsSource = demoSandbox ? demoSandbox.asteroids : asteroidsAll

  const satellites: SceneSatellite[] = useMemo(() => {
    const visibleKeys = new Set(scenePlanets.map((planet) => planet.key))
    return satellitesSource
      .filter((sat) => !sat.doneAt && (demoSandbox !== null || sampleMode || !sat.sample))
      .map((sat) => {
        const planetKey = visibleKeys.has(sat.planetKey) ? sat.planetKey : anchorKey
        return planetKey ? { id: sat.id, title: sat.title, planetKey } : null
      })
      .filter((sat): sat is SceneSatellite => sat !== null)
  }, [satellitesSource, demoSandbox, sampleMode, scenePlanets, anchorKey])

  const asteroids: SceneAsteroid[] = useMemo(() => {
    return asteroidsSource
      .filter((ast) => !ast.doneAt && (demoSandbox !== null || sampleMode || !ast.sample))
      .map((ast) => ({
        id: ast.id,
        title: ast.title,
        ...(ast.estimatedMinutes !== undefined ? { estimatedMinutes: ast.estimatedMinutes } : {}),
        ...(ast.category !== undefined ? { category: ast.category } : {})
      }))
  }, [asteroidsSource, demoSandbox, sampleMode])

  const gaps = useMemo(
    () => computeOrbitGaps(dayPlanets, demoSandbox?.dayStart ?? selectedDayStart, nowMs, demoSandbox ? true : isToday, 20),
    [dayPlanets, demoSandbox, selectedDayStart, nowMs, isToday]
  )

  const satCount = useMemo(() => {
    const map = new Map<string, number>()
    for (const sat of satellites) map.set(sat.planetKey, (map.get(sat.planetKey) ?? 0) + 1)
    return map
  }, [satellites])

  const doneSatsToday = satellitesSource.filter((sat) => sat.doneAt !== undefined && sat.doneAt >= todayStart).length
  const doneAstsToday = asteroidsSource.filter((ast) => ast.doneAt !== undefined && ast.doneAt >= todayStart).length
  const doneToday = doneSatsToday + doneAstsToday
  const nextPlanet = planets.find((planet) => planet.state === 'current') ?? planets.find((planet) => planet.state === 'next')
  const focusedPlanet = focusKey ? planets.find((planet) => planet.key === focusKey) : undefined
  const anchorTitle = planets.find((planet) => planet.key === (focusedPlanet?.key ?? anchorKey))?.title
  const intent = useMemo(
    () => classifyNebulaInput(text, selectedDayStart + (new Date().getHours() * 60 + new Date().getMinutes()) * MINUTE_MS, {
      focusedPlanetKey: focusKey,
      ...(preferKind ? { preferKind } : {})
    }),
    [text, selectedDayStart, focusKey, preferKind]
  )
  const preview = previewText(intent, nowMs, anchorTitle)

  useEffect(() => {
    if (!text.trim() && preferKind) setPreferKind(undefined)
  }, [text, preferKind])

  // ---------------------------------------------------------------- toasts & helpers

  const showToast = useCallback(
    (textValue: string, tone: Toast['tone'] = 'ok', action?: { label: string; onAction: () => void }) => {
      setToast({
        id: Date.now(),
        text: textValue,
        tone,
        ...(action ? { actionLabel: action.label, onAction: action.onAction } : {})
      })
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
      toastTimer.current = window.setTimeout(() => setToast(null), 4_800)
    },
    []
  )

  const toggleDemoSandbox = useCallback(() => {
    setFocusKey(null)
    setSelectedAsteroidId(null)
    setBeltOpen(false)
    sceneRef.current?.resetTransientState()
    if (demoSandbox) {
      setDemoSandbox(null)
      showToast('已退出演示星系，回到你的真实日程')
    } else {
      const seed = createDemoSandbox(selectedDayStart)
      setDemoSandbox({ dayStart: selectedDayStart, ...seed })
      showToast('已进入演示星系沙盒，点击或拖拽天体体验')
    }
  }, [demoSandbox, selectedDayStart, showToast])

  const openPlanetFocus = useCallback((key: string) => {
    setConfirmCancelKey(null)
    setSelectedAsteroidId(null)
    setBeltOpen(false)
    setFocusKey(key)
  }, [])

  const openAsteroidDetail = useCallback((id: string) => {
    setConfirmCancelKey(null)
    setFocusKey(null)
    setBeltOpen(false)
    setSelectedAsteroidId(id)
  }, [])

  const updateAsteroid = useCallback(
    (id: string, patch: { estimatedMinutes?: number; category?: PlanetCategory }) => {
      if (demoSandbox) {
        setDemoSandbox((curr) =>
          curr
            ? {
                ...curr,
                asteroids: curr.asteroids.map((item) =>
                  item.id === id
                    ? {
                        ...item,
                        ...(patch.estimatedMinutes !== undefined ? { estimatedMinutes: patch.estimatedMinutes } : {}),
                        ...(patch.category !== undefined ? { category: patch.category } : {})
                      }
                    : item
                )
              }
            : curr
        )
        return
      }
      updateAsteroidInStore(id, patch)
    },
    [demoSandbox, updateAsteroidInStore]
  )

  const handleCompleteSatellite = useCallback(
    (id: string) => {
      if (demoSandbox) {
        setDemoSandbox((curr) =>
          curr
            ? {
                ...curr,
                satellites: curr.satellites.map((item) =>
                  item.id === id && !item.doneAt ? { ...item, doneAt: Date.now() } : item
                )
              }
            : curr
        )
        return
      }
      completeSatelliteInStore(id)
    },
    [demoSandbox, completeSatelliteInStore]
  )

  const handleDropAsteroidToOrbit = useCallback(
    async (asteroidId: string, startAt: number) => {
      const pool = demoSandbox ? demoSandbox.asteroids : asteroidsAll
      const ast = pool.find((a) => a.id === asteroidId)
      if (!ast) return
      const mins = ast.estimatedMinutes ?? 30
      const activeDayStart = demoSandbox?.dayStart ?? selectedDayStart
      const endAt = Math.min(activeDayStart + DAY_MS - MINUTE_MS, startAt + mins * MINUTE_MS)
      if (demoSandbox) {
        const key = `demo:ast:${Date.now().toString(36)}`
        setDemoSandbox((curr) =>
          curr
            ? {
                ...curr,
                asteroids: curr.asteroids.filter((item) => item.id !== asteroidId),
                planets: [
                  ...curr.planets,
                  {
                    key,
                    title: ast.title,
                    startAt,
                    endAt,
                    ...(ast.category ? { category: ast.category } : {}),
                    sample: true
                  }
                ]
              }
            : curr
        )
        showToast(`演示小行星「${ast.title}」已入轨 · ${formatTime(startAt)}`)
        return
      }
      if (ast.sample) {
        const seedPlanets = samplePlanets(activeDayStart)
        const nextSats = satellitesAll.filter((s) => s.sample && !s.doneAt)
        const nextAsts = asteroidsAll.filter((a) => a.sample && !a.doneAt && a.id !== asteroidId)
        const key = `demo:ast:${Date.now().toString(36)}`
        setDemoSandbox({
          dayStart: activeDayStart,
          planets: [
            ...seedPlanets,
            {
              key,
              title: ast.title,
              startAt,
              endAt,
              ...(ast.category ? { category: ast.category } : {}),
              sample: true
            }
          ],
          satellites: nextSats,
          asteroids: nextAsts
        })
        showToast(`演示小行星「${ast.title}」已入轨 · ${formatTime(startAt)}`)
        return
      }
      const outcome = await createEvent({ title: ast.title, startAt, endAt })
      if (!outcome) {
        sceneRef.current?.restoreAsteroidVisual(asteroidId)
        showToast('未能入轨，请稍后再试', 'warn')
        return
      }
      removeAsteroidInStore(asteroidId)
      showToast(`小行星「${ast.title}」已入轨 · ${formatTime(startAt)}`)
    },
    [demoSandbox, satellitesAll, asteroidsAll, selectedDayStart, createEvent, removeAsteroidInStore, showToast]
  )

  const handleDropAsteroidToPlanet = useCallback(
    (asteroidId: string, planetKey: string) => {
      const targetPlanet = planets.find((p) => p.key === planetKey)
      if (demoSandbox) {
        const found = demoSandbox.asteroids.find((item) => item.id === asteroidId && !item.doneAt)
        if (!found) return
        setDemoSandbox((curr) =>
          curr
            ? {
                ...curr,
                asteroids: curr.asteroids.filter((item) => item.id !== asteroidId),
                satellites: [
                  ...curr.satellites,
                  { id: `demo_sat_${Date.now().toString(36)}`, title: found.title, planetKey, createdAt: Date.now(), sample: true }
                ]
              }
            : curr
        )
        showToast(
          targetPlanet
            ? `「${found.title}」已被「${targetPlanet.title}」捕获为卫星`
            : `「${found.title}」已转化为卫星`
        )
        return
      }
      const created = convertAsteroidToSatellite(asteroidId, planetKey)
      if (!created) return
      showToast(
        targetPlanet
          ? `「${created.title}」已被「${targetPlanet.title}」捕获为卫星`
          : `「${created.title}」已转化为卫星`
      )
    },
    [demoSandbox, planets, convertAsteroidToSatellite, showToast]
  )

  const handleCompleteAsteroid = useCallback(
    (id: string) => {
      const pool = demoSandbox ? demoSandbox.asteroids : asteroidsAll
      const ast = pool.find((a) => a.id === id)
      if (demoSandbox) {
        setDemoSandbox((curr) =>
          curr
            ? {
                ...curr,
                asteroids: curr.asteroids.map((item) =>
                  item.id === id && !item.doneAt ? { ...item, doneAt: Date.now() } : item
                )
              }
            : curr
        )
      } else {
        completeAsteroidInStore(id)
      }
      if (ast) {
        showToast(`清掉小行星「${ast.title}」`, 'ok', {
          label: '撤销',
          onAction: () => {
            if (demoSandbox) {
              setDemoSandbox((curr) =>
                curr
                  ? {
                      ...curr,
                      asteroids: curr.asteroids.map((item) => {
                        if (item.id !== id) return item
                        const { doneAt: _ignored, ...rest } = item
                        return rest
                      })
                    }
                  : curr
              )
            } else {
              restoreAsteroidInStore(id)
            }
            sceneRef.current?.restoreAsteroidVisual(id)
          }
        })
      }
    },
    [demoSandbox, asteroidsAll, completeAsteroidInStore, restoreAsteroidInStore, showToast]
  )

  const handleRemoveAsteroid = useCallback(
    (id: string) => {
      if (demoSandbox) {
        setDemoSandbox((curr) =>
          curr ? { ...curr, asteroids: curr.asteroids.filter((item) => item.id !== id) } : curr
        )
        return
      }
      removeAsteroidInStore(id)
    },
    [demoSandbox, removeAsteroidInStore]
  )

  const runAutoSchedule = useCallback(
    async (targetIds?: readonly string[]) => {
      const pool = asteroids.filter(a => (!targetIds || targetIds.includes(a.id)) &&
        (demoSandbox || errandPlans.get('nebula-' + a.id)?.kind !== 'booked'))
      if (pool.length === 0) {
        showToast('小行星带已经很清爽了，没有待排小事', 'warn')
        return
      }
      const activeDayStart = demoSandbox?.dayStart ?? selectedDayStart
      const plan = planAsteroidAutoSchedule(pool, dayPlanets, activeDayStart, Date.now(), demoSandbox ? true : isToday)
      if (plan.scheduled.length === 0) {
        showToast('今天剩余轨道空档不足（需至少 20 分钟连续空隙）', 'warn')
        return
      }
      if (demoSandbox) {
        const scheduledIds = new Set(plan.scheduled.map((s) => s.asteroidId))
        for (const slot of plan.scheduled) {
          const angle = angleOfRatio(dayRatio(slot.startAt, activeDayStart))
          sceneRef.current?.captureAsteroidToOrbit(slot.asteroidId, angle)
        }
        setDemoSandbox((curr) =>
          curr
            ? {
                ...curr,
                asteroids: curr.asteroids.filter((a) => !scheduledIds.has(a.id)),
                planets: [
                  ...curr.planets,
                  ...plan.scheduled.map((slot, idx) => ({
                    key: `demo:gap:${Date.now().toString(36)}:${idx}`,
                    title: slot.title,
                    startAt: slot.startAt,
                    endAt: slot.endAt,
                    sample: true
                  }))
                ]
              }
            : curr
        )
        showToast(`已将 ${plan.scheduled.length} 颗小行星见缝插针排入演示轨道`)
        return
      }
      if (sampleMode) {
        const scheduledIds = new Set(plan.scheduled.map((s) => s.asteroidId))
        for (const slot of plan.scheduled) {
          const angle = angleOfRatio(dayRatio(slot.startAt, selectedDayStart))
          sceneRef.current?.captureAsteroidToOrbit(slot.asteroidId, angle)
        }
        setDemoSandbox({
          dayStart: selectedDayStart,
          planets: [
            ...samplePlanets(selectedDayStart),
            ...plan.scheduled.map((slot, idx) => ({
              key: `demo:gap:${Date.now().toString(36)}:${idx}`,
              title: slot.title,
              startAt: slot.startAt,
              endAt: slot.endAt,
              sample: true
            }))
          ],
          satellites: satellitesAll.filter((s) => s.sample && !s.doneAt),
          asteroids: asteroidsAll.filter((a) => a.sample && !a.doneAt && !scheduledIds.has(a.id))
        })
        showToast(`已将 ${plan.scheduled.length} 颗小行星见缝插针排入演示轨道`)
        return
      }
      let okCount = 0
      for (const slot of plan.scheduled) {
        const angle = angleOfRatio(dayRatio(slot.startAt, selectedDayStart))
        sceneRef.current?.captureAsteroidToOrbit(slot.asteroidId, angle)
        const outcome = await createEvent({ title: slot.title, startAt: slot.startAt, endAt: slot.endAt })
        if (outcome) {
          removeAsteroidInStore(slot.asteroidId)
          okCount += 1
        } else {
          sceneRef.current?.restoreAsteroidVisual(slot.asteroidId)
        }
      }
      if (okCount > 0) {
        const remainMsg = plan.unscheduled.length > 0 ? `，另有 ${plan.unscheduled.length} 项空档不足暂留小行星带` : ''
        showToast(`已将 ${okCount} 颗小行星见缝插针排入轨道${remainMsg}`)
      }
    },
    [demoSandbox, errandPlans, asteroids, satellitesAll, asteroidsAll, dayPlanets, selectedDayStart, isToday, sampleMode, createEvent, removeAsteroidInStore, showToast]
  )

  // ---------------------------------------------------------------- scene

  const callbacksRef = useRef({
    onClickPlanet: (_key: string) => {},
    onClickAsteroid: (_id: string) => {},
    onBackgroundClick: () => {},
    onSatelliteDone: (_id: string) => {},
    onAsteroidDone: (_id: string) => {},
    onAsteroidDropToOrbit: (_id: string, _startAt: number) => {},
    onAsteroidDropToPlanet: (_id: string, _planetKey: string) => {},
    onAsteroidDragState: (_hud: AsteroidDragHud | null) => {},
    onViewCustomChange: (_custom: boolean) => {}
  })
  callbacksRef.current = {
    onClickPlanet: (key) => openPlanetFocus(key),
    onClickAsteroid: (id) => openAsteroidDetail(id),
    onBackgroundClick: () => {
      setConfirmCancelKey(null)
      setFocusKey(null)
      setSelectedAsteroidId(null)
      setBeltOpen(false)
    },
    onSatelliteDone: (id) => handleCompleteSatellite(id),
    onAsteroidDone: (id) => handleCompleteAsteroid(id),
    onAsteroidDropToOrbit: (id, startAt) => void handleDropAsteroidToOrbit(id, startAt),
    onAsteroidDropToPlanet: (id, planetKey) => handleDropAsteroidToPlanet(id, planetKey),
    onAsteroidDragState: (hud) => setDragHud(hud),
    onViewCustomChange: (custom) => setCustomView(custom)
  }

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let scene: NebulaScene
    try {
      scene = new NebulaScene(
        canvas,
        {
          onClickPlanet: (key) => callbacksRef.current.onClickPlanet(key),
          onClickAsteroid: (id) => callbacksRef.current.onClickAsteroid(id),
          onBackgroundClick: () => callbacksRef.current.onBackgroundClick(),
          onSatelliteDone: (id) => callbacksRef.current.onSatelliteDone(id),
          onAsteroidDone: (id) => callbacksRef.current.onAsteroidDone(id),
          onAsteroidDropToOrbit: (id, startAt) => callbacksRef.current.onAsteroidDropToOrbit(id, startAt),
          onAsteroidDropToPlanet: (id, planetKey) => callbacksRef.current.onAsteroidDropToPlanet(id, planetKey),
          onAsteroidDragState: (hud) => callbacksRef.current.onAsteroidDragState(hud),
          onViewCustomChange: (custom) => callbacksRef.current.onViewCustomChange(custom),
          getReservedAreas: () => {
            // Projected orbits use canvas coordinates, even when the dock offsets the viewport.
            const origin = canvas.getBoundingClientRect()
            const areas: ReservedArea[] = []
            const coreHost = coreRef.current
            if (coreHost && coreHost.dataset.hidden !== 'true') {
              const target =
                coreHost.dataset.angleMode === 'side'
                  ? coreHost.querySelector<HTMLElement>('.nebula-clock') ?? coreHost
                  : coreHost
              const core = rectOf(target, origin)
              if (core) areas.push({ rect: core, center: true })
            }
            for (const el of [
              capsuleRef.current,
              viewsRef.current,
              detailRef.current,
              beltDockRef.current,
              document.querySelector('.nebula-topbar')
            ]) {
              const rect = rectOf(el, origin)
              if (rect) areas.push({ rect })
            }
            return areas
          }
        },
        { reducedMotion }
      )
    } catch {
      return
    }
    sceneRef.current = scene
    scene.setTooltipElement(tooltipRef.current)
    scene.setCoreElement(coreRef.current)
    for (const [key, el] of labelEls.current) scene.setLabelElement(key, el)
    for (const [id, el] of astLabelEls.current) scene.setAsteroidLabelElement(id, el)
    for (const [id, el] of satLabelEls.current) scene.setSatLabelElement(id, el)
    return () => {
      scene.setCoreElement(null)
      scene.destroy()
      sceneRef.current = null
    }
  }, [])

  const labelRef = useCallback((key: string) => {
    let fn = labelRefCache.current.get(key)
    if (!fn) {
      fn = (el: HTMLButtonElement | null) => {
        if (el) labelEls.current.set(key, el)
        else {
          labelEls.current.delete(key)
          labelRefCache.current.delete(key)
        }
        sceneRef.current?.setLabelElement(key, el)
      }
      labelRefCache.current.set(key, fn)
    }
    return fn
  }, [])

  const astLabelRef = useCallback((id: string) => {
    let fn = astLabelRefCache.current.get(id)
    if (!fn) {
      fn = (el: HTMLButtonElement | null) => {
        if (el) astLabelEls.current.set(id, el)
        else {
          astLabelEls.current.delete(id)
          astLabelRefCache.current.delete(id)
        }
        sceneRef.current?.setAsteroidLabelElement(id, el)
      }
      astLabelRefCache.current.set(id, fn)
    }
    return fn
  }, [])

  const satLabelRef = useCallback((id: string) => {
    let fn = satLabelRefCache.current.get(id)
    if (!fn) {
      fn = (el: HTMLButtonElement | null) => {
        if (el) satLabelEls.current.set(id, el)
        else {
          satLabelEls.current.delete(id)
          satLabelRefCache.current.delete(id)
        }
        sceneRef.current?.setSatLabelElement(id, el)
      }
      satLabelRefCache.current.set(id, fn)
    }
    return fn
  }, [])

  useEffect(() => {
    sceneRef.current?.setReducedMotion(reducedMotion)
  }, [reducedMotion])

  useEffect(() => {
    sceneRef.current?.setData({
      planets: canvasPlanets,
      satellites,
      asteroids,
      gaps,
      now: nowMs,
      dayStart: selectedDayStart,
      isToday
    })
  }, [canvasPlanets, satellites, asteroids, gaps, nowMs, selectedDayStart, isToday])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    if (focusKey) scene.focusPlanet(focusKey)
    else scene.clearFocus()
  }, [focusKey])

  useEffect(() => {
    sceneRef.current?.selectAsteroid(selectedAsteroidId)
  }, [selectedAsteroidId])

  useEffect(() => {
    if (selectedAsteroidId && !asteroids.some((a) => a.id === selectedAsteroidId)) {
      setSelectedAsteroidId(null)
    }
  }, [selectedAsteroidId, asteroids])

  useEffect(() => {
    if (focusKey && !planetKeys.has(focusKey)) setFocusKey(null)
  }, [focusKey, planetKeys])

  useEffect(() => {
    sceneRef.current?.remeasureLabels()
  }, [satCount, scenePlanets, asteroids])

  useEffect(() => {
    if (!focusedPlanet || focusedPlanet.sample) {
      setPlanetNote(null)
      return
    }
    let cancelled = false
    const key = focusedPlanet.key
    void window.pa.schedule
      .detail({ eventId: key })
      .then((detail) => {
        if (!cancelled) setPlanetNote(detail?.note ? { key, note: detail.note } : { key })
      })
      .catch(() => {
        if (!cancelled) setPlanetNote({ key })
      })
    return () => {
      cancelled = true
    }
  }, [focusedPlanet])

  const choosePreset = useCallback((next: ViewPreset): void => {
    setFocusKey(null)
    setSelectedAsteroidId(null)
    setPreset(next)
    sceneRef.current?.setPreset(next)
  }, [])

  const resetView = useCallback((): void => {
    setFocusKey(null)
    setSelectedAsteroidId(null)
    sceneRef.current?.resetView()
  }, [])

  const flyToNext = useCallback((): void => {
    if (nextPlanet) openPlanetFocus(nextPlanet.key)
    else showToast(isToday ? '今天没有接下来的行星了' : '这一天还没有行星', 'warn')
  }, [nextPlanet, isToday, openPlanetFocus, showToast])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('dialog')) return
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (event.key === 'Escape') {
        if (beltOpen) setBeltOpen(false)
        else if (selectedAsteroidId) setSelectedAsteroidId(null)
        else if (focusKey) setFocusKey(null)
        return
      }
      if (inInput) return
      if (event.key === '1') choosePreset('default')
      else if (event.key === '2') choosePreset('top')
      else if (event.key === '3') choosePreset('side')
      else if (event.key === 'n' || event.key === 'N') flyToNext()
      else if (event.key === 'r' || event.key === 'R') resetView()
      else if (event.key === '/') {
        event.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [beltOpen, selectedAsteroidId, focusKey, choosePreset, flyToNext, resetView])

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current)
      const rec = recorderRef.current
      if (rec && rec.state !== 'inactive') rec.stop()
      streamRef.current?.getTracks().forEach((track) => track.stop())
    },
    []
  )

  // ---------------------------------------------------------------- actions

  const submit = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault()
    if (submitting) return
    if (intent.kind === 'empty') {
      inputRef.current?.focus()
      return
    }
    if (intent.kind === 'auto_schedule') {
      setText('')
      await runAutoSchedule()
      return
    }
    if (intent.kind === 'ask_ai') {
      const q = intent.query
      setText('')
      void useAgentStore.getState().init()
      navigate('agent')
      void useAgentStore.getState().sendParts([{ kind: 'text', text: q }])
      return
    }
    if (intent.kind === 'asteroid') {
      if (demoSandbox) {
        const newAst: Asteroid = {
          id: `demo_ast_${Date.now().toString(36)}`,
          title: intent.title,
          category: intent.category,
          createdAt: Date.now(),
          sample: true,
          ...(intent.estimatedMinutes !== undefined ? { estimatedMinutes: intent.estimatedMinutes } : {})
        }
        setDemoSandbox((curr) => (curr ? { ...curr, asteroids: [...curr.asteroids, newAst] } : curr))
        setText('')
        setPreferKind(undefined)
        showToast(`小行星「${newAst.title}」已飞入演示小行星带`)
        return
      }
      if (sampleMode) dismissSamples()
      const created = addAsteroid(intent.title, {
        category: intent.category,
        ...(intent.estimatedMinutes !== undefined ? { estimatedMinutes: intent.estimatedMinutes } : {})
      })
      setText('')
      setPreferKind(undefined)
      showToast(`小行星「${created.title}」已飞入外围待办带`)
      return
    }
    if (intent.kind === 'satellite') {
      const key = focusKey ?? anchorKey ?? 'pending'
      if (demoSandbox) {
        const newSat: Satellite = {
          id: `demo_sat_${Date.now().toString(36)}`,
          title: intent.title,
          planetKey: key,
          createdAt: Date.now(),
          sample: true
        }
        setDemoSandbox((curr) => (curr ? { ...curr, satellites: [...curr.satellites, newSat] } : curr))
        setText('')
        setPreferKind(undefined)
        showToast(anchorTitle ? `演示卫星「${intent.title}」开始绕「${anchorTitle}」转` : `已记下「${intent.title}」`)
        return
      }
      addSatellite(intent.title, key)
      setText('')
      setPreferKind(undefined)
      showToast(
        anchorTitle ? `新卫星「${intent.title}」开始绕「${anchorTitle}」转` : `已记下「${intent.title}」`
      )
      return
    }

    if (demoSandbox) {
      const key = `demo:input:${Date.now().toString(36)}`
      const nowTime = Date.now()
      const newSats: Satellite[] = intent.satellites.map((title, idx) => ({
        id: `demo_sat_${nowTime.toString(36)}_${idx}`,
        title,
        planetKey: key,
        createdAt: nowTime,
        sample: true
      }))
      const newAsts: Asteroid[] = intent.asteroids.map((title, idx) => ({
        id: `demo_ast_${nowTime.toString(36)}_${idx}`,
        title,
        createdAt: nowTime,
        sample: true
      }))
      setDemoSandbox((curr) =>
        curr
          ? {
              ...curr,
              planets: [
                ...curr.planets,
                {
                  key,
                  title: intent.title,
                  startAt: intent.startAt,
                  endAt: intent.endAt,
                  category: intent.category,
                  sample: true
                }
              ],
              satellites: [...curr.satellites, ...newSats],
              asteroids: [...curr.asteroids, ...newAsts]
            }
          : curr
      )
      setText('')
      setPreferKind(undefined)
      showToast(`演示行星「${intent.title}」已入轨 · ${formatTime(intent.startAt)}`)
      return
    }

    setSubmitting(true)
    try {
      const outcome = await createEvent({ title: intent.title, startAt: intent.startAt, endAt: intent.endAt })
      if (!outcome) {
        showToast('这颗行星没能入轨，请稍后再试', 'warn')
        return
      }
      if (intent.category !== 'other') {
        setCategoryOverride(outcome.event.eventId, intent.category)
      }
      for (const satTitle of intent.satellites) {
        addSatellite(satTitle, outcome.event.eventId)
      }
      for (const astTitle of intent.asteroids) {
        addAsteroid(astTitle)
      }
      setText('')
      setPreferKind(undefined)
      const sameDay = startOfDay(intent.startAt) === selectedDayStart
      const extraBits: string[] = []
      if (intent.satellites.length > 0) extraBits.push(`${intent.satellites.length} 颗卫星`)
      if (intent.asteroids.length > 0) extraBits.push(`${intent.asteroids.length} 颗小行星`)
      const extraStr = extraBits.length > 0 ? ` + ${extraBits.join('、')}` : ''
      showToast(
        sameDay
          ? `大行星「${intent.title}」已入轨 · ${formatTime(intent.startAt)}${extraStr}`
          : `已排到 ${formatDateShort(intent.startAt)} ${formatTime(intent.startAt)}${extraStr}`
      )
    } finally {
      setSubmitting(false)
    }
  }

  const toggleVoice = async (): Promise<void> => {
    if (recording) {
      const rec = recorderRef.current
      if (rec && rec.state !== 'inactive') rec.stop()
      return
    }
    if (aiChannelStates && aiChannelStates.asr !== 'available') {
      showToast('尚未配置语音识别 API，可先使用文字录入或前往配置', 'warn',
        onOpenSettings ? { label: '去配置', onAction: onOpenSettings } : undefined
      )
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('当前环境不支持麦克风录音', 'warn')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const recorder = new MediaRecorder(stream)
      recorderRef.current = recorder
      chunksRef.current = []
      recordStartRef.current = Date.now()
      setRecordSeconds(0)
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current)
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds(Math.floor((Date.now() - recordStartRef.current) / 1000))
      }, 400)
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      recorder.onstop = () => {
        const dur = Date.now() - recordStartRef.current
        const chunks = chunksRef.current
        const mime = recorder.mimeType
        chunksRef.current = []
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current)
          recordTimerRef.current = null
        }
        stream.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        recorderRef.current = null
        setRecording(false)
        setRecordSeconds(0)
        if (chunks.length === 0) {
          showToast('没有录到声音，请再试一次', 'warn')
          return
        }
        void (async () => {
          try {
            const blob = new Blob(chunks, { type: mime || 'audio/webm' })
            const wavBytes = await transcodeAudioBlobToWav(blob)
            const playableBlob = wavBytes ? new Blob([wavBytes], { type: 'audio/wav' }) : blob
            const staged = await window.pa.agent.stageTempFile(
              wavBytes
                ? { fileName: 'voice.wav', mimeType: 'audio/wav', bytes: wavBytes }
                : { fileName: 'voice.webm', mimeType: mime || 'audio/webm', bytes: await blob.arrayBuffer() }
            )
            registerLocalMediaPreview(staged.tempFilePath, URL.createObjectURL(playableBlob))
            void useAgentStore.getState().init()
            navigate('agent')
            void useAgentStore.getState().sendParts([
              {
                kind: 'voice',
                tempFilePath: staged.tempFilePath,
                durationMs: Math.max(1_000, Math.min(MAX_RECORD_MS, dur))
              }
            ])
          } catch {
            showToast('语音保存失败，请改用文字或检查配置', 'warn')
          }
        })()
      }
      recorder.start(200)
      setRecording(true)
      window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop()
      }, MAX_RECORD_MS)
    } catch {
      setRecording(false)
      showToast('无法访问麦克风，请检查系统权限', 'warn')
    }
  }

  const onChooseImage = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (aiChannelStates && aiChannelStates.vision !== 'available') {
      showToast('尚未配置图片识别 API，配置后即可截图自动入轨', 'warn',
        onOpenSettings ? { label: '去配置', onAction: onOpenSettings } : undefined
      )
      return
    }
    try {
      const part = await readChatAttachment(file, 'image')
      if (part.kind === 'image') {
        registerLocalMediaPreview(part.tempFilePath, URL.createObjectURL(file))
      }
      void useAgentStore.getState().init()
      navigate('agent')
      void useAgentStore.getState().sendParts([part])
    } catch (err) {
      showToast(err instanceof Error ? err.message : '图片读取失败', 'warn')
    }
  }

  const fillQuickHint = (): void => {
    const sentence = NEBULA_QUICK_HINTS[hintIdx.current % NEBULA_QUICK_HINTS.length]!
    hintIdx.current += 1
    setText(sentence)
    inputRef.current?.focus()
  }

  const addChoreToFocused = (event: React.FormEvent): void => {
    event.preventDefault()
    const chore = newChore.trim()
    if (!chore || !focusedPlanet) return
    if (demoSandbox) {
      setDemoSandbox((curr) =>
        curr
          ? {
              ...curr,
              satellites: [
                ...curr.satellites,
                {
                  id: `demo_sat_${Date.now().toString(36)}`,
                  title: chore.slice(0, 40),
                  planetKey: focusedPlanet.key,
                  createdAt: Date.now(),
                  sample: true
                }
              ]
            }
          : curr
      )
      setNewChore('')
      return
    }
    addSatellite(chore.slice(0, 40), focusedPlanet.key)
    setNewChore('')
  }

  const addBeltItem = (event: React.FormEvent): void => {
    event.preventDefault()
    const item = newBeltText.trim()
    if (!item) return
    const parsed = classifyNebulaInput(item, nowMs)
    const mins = parsed.kind === 'asteroid' ? parsed.estimatedMinutes : undefined
    const title = parsed.kind === 'asteroid' ? parsed.title : item.slice(0, 40)
    if (demoSandbox) {
      setDemoSandbox((curr) =>
        curr
          ? {
              ...curr,
              asteroids: [
                ...curr.asteroids,
                {
                  id: `demo_ast_${Date.now().toString(36)}`,
                  title,
                  createdAt: Date.now(),
                  sample: true,
                  ...(mins !== undefined ? { estimatedMinutes: mins } : {})
                }
              ]
            }
          : curr
      )
      setNewBeltText('')
      return
    }
    if (sampleMode) dismissSamples()
    addAsteroid(title, mins !== undefined ? { estimatedMinutes: mins } : undefined)
    setNewBeltText('')
  }

  const delayFocusedPlanet = async (minutes: number): Promise<void> => {
    if (!focusedPlanet || focusedPlanet.sample) return
    const delta = minutes * MINUTE_MS
    const nextStart = focusedPlanet.startAt + delta
    const nextEnd = focusedPlanet.endAt + delta
    const outcome = await updateEvent({ eventId: focusedPlanet.key, startAt: nextStart, endAt: nextEnd })
    if (outcome) {
      showToast(`「${focusedPlanet.title}」已顺延至 ${formatTime(nextStart)}`)
    }
  }

  const handleCancelFocusedPlanet = async (): Promise<void> => {
    if (!focusedPlanet || focusedPlanet.sample) return
    if (confirmCancelKey !== focusedPlanet.key) {
      setConfirmCancelKey(focusedPlanet.key)
      return
    }
    const title = focusedPlanet.title
    const ok = await cancelEvent(focusedPlanet.key)
    if (ok) {
      setConfirmCancelKey(null)
      setFocusKey(null)
      showToast(`已取消「${title}」`)
    }
  }

  const openSats = satellites.length
  const openAsteroids = asteroids.length
  const focusedSats = focusedPlanet ? satellites.filter((sat) => sat.planetKey === focusedPlanet.key) : []
  const selectedAsteroid = selectedAsteroidId ? asteroids.find((ast) => ast.id === selectedAsteroidId) : undefined
  const attachTargets = planets.filter((p) => p.state !== 'past').slice(0, 3)
  const canToggleKind = intent.kind === 'asteroid' || intent.kind === 'satellite'

  const dragHudText = (() => {
    if (!dragHud) return null
    if (dragHud.target.kind === 'orbit') {
      return `松手入轨 · ${formatTime(dragHud.target.startAt)}（${dragHud.estimatedMinutes}分钟）`
    }
    if (dragHud.target.kind === 'planet') {
      return `捕获为「${dragHud.target.planetTitle}」的卫星`
    }
    return '拖到主轨道定时，或拖到行星旁变卫星'
  })()

  return (
    <main className={`page nebula-home ${focusKey ? 'is-focused' : ''}`}>
      <canvas ref={canvasRef} className="nebula-canvas" aria-hidden="true" />

      {/* Planet labels */}
      <div className="nebula-label-layer">
        {scenePlanets.map((planet) => (
          <button
            key={planet.key}
            ref={labelRef(planet.key)}
            type="button"
            className="nebula-label"
            disabled={!planetKeys.has(planet.key)}
            data-state={planetKeys.has(planet.key) ? planet.state : 'expiring'}
            style={{ ['--gem' as string]: planet.hue.base }}
            onClick={() => openPlanetFocus(planet.key)}
            aria-label={`${formatTime(planet.startAt)} ${planet.title}${satCount.get(planet.key) ? `，${satCount.get(planet.key)} 颗卫星` : ''}`}
          >
            <span className="nebula-label-time">{formatTime(planet.startAt)}</span>
            <span className="nebula-label-title">{planet.title}</span>
            {(satCount.get(planet.key) ?? 0) > 0 && <span className="nebula-label-count">{satCount.get(planet.key)}</span>}
          </button>
        ))}
      </div>

      {/* Outer asteroid belt labels */}
      <div className="nebula-ast-layer" aria-hidden={Boolean(focusedPlanet)}>
        {asteroids.map((ast) => (
          <button
            key={ast.id}
            ref={astLabelRef(ast.id)}
            type="button"
            className="nebula-ast-label"
            style={{ ['--gem' as string]: CATEGORY_HUES[ast.category ?? 'other'].base }}
            onMouseEnter={() => sceneRef.current?.setLabelHoverAsteroid(ast.id)}
            onMouseLeave={() => sceneRef.current?.setLabelHoverAsteroid(null)}
            onClick={() => {
              sceneRef.current?.setLabelHoverAsteroid(null)
              openAsteroidDetail(ast.id)
            }}
            aria-label={`小行星 ${ast.title}`}
          >
            <span className="nebula-ast-gem" aria-hidden="true" />
            <span>{ast.title}</span>
          </button>
        ))}
      </div>

      {/* Focused planet's radial satellite chips */}
      <div className="nebula-sat-layer" aria-hidden={!focusedPlanet}>
        {focusedSats.map((sat) => (
          <button
            key={sat.id}
            ref={satLabelRef(sat.id)}
            type="button"
            className="nebula-sat-chip"
            style={{ ['--gem' as string]: focusedPlanet?.hue.base ?? '#A77BFF' }}
            onClick={() => sceneRef.current?.completeSatellite(sat.id)}
            title="点击完成这颗卫星"
          >
            <span className="nebula-sat-dot" aria-hidden="true" />
            <span>{sat.title}</span>
          </button>
        ))}
      </div>

      <div ref={tooltipRef} className="nebula-tooltip" role="tooltip" data-open="false" />

      {/* Top-right Asteroid Belt dock */}
      <div ref={beltDockRef} className={`nebula-belt-dock ${beltOpen ? 'is-open' : ''}`}>
        <button
          type="button"
          className="nebula-belt-toggle"
          onClick={() => {
            const next = !beltOpen
            if (next) {
              setFocusKey(null)
              setSelectedAsteroidId(null)
            }
            setBeltOpen(next)
          }}
          aria-expanded={beltOpen}
        >
          <span className="nebula-belt-dot" aria-hidden="true" />
          小行星带 <strong>{openAsteroids}</strong>
        </button>

        {beltOpen && (
          <div className="nebula-belt-panel" role="region" aria-label="外围小行星带">
            <div className="nebula-belt-head">
              <div>
                <h3>碎片待办 · 小行星带</h3>
                <p>点击消散打卡，或在星空中拖入主轨道 / 行星旁</p>
              </div>
              {!demoSandbox && <button type="button" className="btn btn-quiet btn-sm"
                onClick={() => useNavigationStore.getState().showPanel('trip')}>顺路安排</button>}
              <button type="button" className="nebula-icon-btn" onClick={() => setBeltOpen(false)} aria-label="收起">
                <Icon name="close" size={14} />
              </button>
            </div>

            <form className="nebula-add-chore" onSubmit={addBeltItem}>
              <input
                value={newBeltText}
                onChange={(e) => setNewBeltText(e.target.value)}
                placeholder="加一颗随手小事（如：取快递 15分钟）"
                aria-label="添加小行星待办"
              />
              <button type="submit" disabled={!newBeltText.trim()} aria-label="添加">
                <Icon name="plus" size={14} />
              </button>
            </form>

            {asteroids.length === 0 ? (
              <p className="nebula-detail-empty">外围星域很安静，没有积压的碎片小事。</p>
            ) : (
              <ul className="nebula-belt-list">
                {asteroids.map((ast) => (
                  <li key={ast.id}>
                    <button
                      type="button"
                      className="nebula-belt-done"
                      onClick={() => openAsteroidDetail(ast.id)}
                      title="点击选中查看详情"
                    >
                      <span className="nebula-check" aria-hidden="true" />
                      <span className="nebula-belt-title">{ast.title}</span>
                      {ast.estimatedMinutes && <span className="nebula-belt-mins">{ast.estimatedMinutes}m</span>}
                    </button>
                    <div className="nebula-belt-actions">
                      {gaps.length > 0 && (demoSandbox || !errandPlans.has('nebula-' + ast.id)) && (
                        <button
                          type="button"
                          onClick={() => void runAutoSchedule([ast.id])}
                          title="自动排入最近空档"
                        >
                          入轨
                        </button>
                      )}
                      {(focusedPlanet ?? nextPlanet) && (
                        <button
                          type="button"
                          onClick={() => handleDropAsteroidToPlanet(ast.id, (focusedPlanet ?? nextPlanet)!.key)}
                          title={`挂到「${(focusedPlanet ?? nextPlanet)!.title}」旁作卫星`}
                        >
                          变卫星
                        </button>
                      )}
                      <button
                        type="button"
                        className="is-danger"
                        onClick={() => handleRemoveAsteroid(ast.id)}
                        aria-label={`移除 ${ast.title}`}
                      >
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                    {!demoSandbox && <ErrandSuggestion id={'nebula-' + ast.id} />}
                  </li>
                ))}
              </ul>
            )}

            {asteroids.length > 0 && (
              <button
                type="button"
                className="nebula-belt-cta"
                onClick={() => void runAutoSchedule()}
                disabled={gaps.length === 0}
              >
                {gaps.length > 0 ? `一键见缝插针（今日有 ${gaps.length} 段空档）` : '今日暂无连续空档'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Center clock core (isolated 1s tick) */}
      <NebulaClockCore
        coreRef={coreRef}
        hidden={Boolean(focusKey)}
        selectedDayStart={selectedDayStart}
        dayOffset={dayOffset}
        planets={planets}
        nextPlanet={nextPlanet}
        openSats={openSats}
        openAsteroids={openAsteroids}
        doneToday={doneToday}
        canOpenDemo={!demoSandbox && !sampleMode}
        onFlyToNext={flyToNext}
        onPrevDay={() => setDayOffset((d) => d - 1)}
        onNextDay={() => setDayOffset((d) => d + 1)}
        onToday={() => setDayOffset(0)}
        onOpenDemo={toggleDemoSandbox}
      />

      {/* Bottom-left view presets */}
      <nav ref={viewsRef} className="nebula-views" aria-label="视角">
        {(
          [
            ['default', '默认', '1'],
            ['top', '俯视', '2'],
            ['side', '侧视', '3']
          ] as const
        ).map(([value, label, keyHint]) => (
          <button
            key={value}
            type="button"
            aria-pressed={preset === value && !focusKey && !customView}
            onClick={() => choosePreset(value)}
            title={`${label}视角 (${keyHint})`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={!!focusKey && focusKey === nextPlanet?.key}
          onClick={flyToNext}
          title="近看下一颗 (N)"
        >
          近看下一颗
        </button>
        {customView && !focusKey && (
          <button type="button" className="is-reset" onClick={resetView} title="回到当前视角预设 (R)">
            归位 · R
          </button>
        )}
        <button
          type="button"
          className="is-demo"
          aria-pressed={!!demoSandbox || sampleMode}
          onClick={sampleMode && !demoSandbox ? dismissSamples : toggleDemoSandbox}
          title={demoSandbox ? '退出演示星系' : sampleMode ? '隐藏示例星系' : '开启演示星系'}
        >
          {demoSandbox ? '退出演示' : sampleMode ? '示例星系 · 隐藏' : '演示星系'}
        </button>
      </nav>

      {/* Asteroid detail drawer */}
      {selectedAsteroid && !focusedPlanet && (
        <aside
          ref={detailRef}
          className="nebula-detail is-asteroid"
          style={{ ['--gem' as string]: CATEGORY_HUES[selectedAsteroid.category ?? 'other'].base }}
          aria-label={`小行星 ${selectedAsteroid.title}`}
        >
          <header>
            <span className="nebula-detail-gem is-shard" aria-hidden="true" />
            <div>
              <h2>{selectedAsteroid.title}</h2>
              <p>外围小行星 · 约 {selectedAsteroid.estimatedMinutes ?? 30} 分钟</p>
            </div>
            <button
              type="button"
              className="nebula-icon-btn"
              onClick={() => setSelectedAsteroidId(null)}
              aria-label="关闭详情"
            >
              <Icon name="close" size={14} />
            </button>
          </header>

          <div className="nebula-detail-cats" role="group" aria-label="小行星分类">
            {CATEGORIES.map((cat) => {
              const meta = CATEGORY_META[cat]
              const active = (selectedAsteroid.category ?? 'other') === cat
              return (
                <button
                  key={cat}
                  type="button"
                  className={active ? 'is-active' : ''}
                  style={{ ['--cat' as string]: meta.hue.base }}
                  onClick={() => updateAsteroid(selectedAsteroid.id, { category: cat })}
                >
                  <span className="nebula-cat-dot" aria-hidden="true" />
                  {meta.label}
                </button>
              )
            })}
          </div>

          <div className="nebula-ast-durations" role="group" aria-label="预计耗时">
            <span className="nebula-ast-meta-label">预计耗时</span>
            {DURATION_OPTIONS.map((mins) => (
              <button
                key={mins}
                type="button"
                className={(selectedAsteroid.estimatedMinutes ?? 30) === mins ? 'is-active' : ''}
                onClick={() => updateAsteroid(selectedAsteroid.id, { estimatedMinutes: mins })}
              >
                {mins}m
              </button>
            ))}
          </div>

          <button
            type="button"
            className="nebula-ast-complete-btn"
            onClick={() => {
              const targetId = selectedAsteroid.id
              setSelectedAsteroidId(null)
              sceneRef.current?.completeAsteroid(targetId)
            }}
          >
            <Icon name="check" size={15} />
            完成打卡（流星消散）
          </button>

          <div className="nebula-ast-convert">
            <div className="nebula-ast-convert-head">转化 / 安排</div>
            <div className="nebula-ast-convert-btns">
              {gaps.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selectedAsteroid.id
                    setSelectedAsteroidId(null)
                    void runAutoSchedule([targetId])
                  }}
                >
                  ↗ 排入最近空档
                </button>
              )}
              {attachTargets.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    const targetId = selectedAsteroid.id
                    setSelectedAsteroidId(null)
                    handleDropAsteroidToPlanet(targetId, p.key)
                  }}
                >
                  ◎ 挂到「{p.title}」
                </button>
              ))}
            </div>
            <p className="nebula-ast-tip">提示：也可以直接按住星空中的小行星拖进 24 小时主轨道</p>
          </div>

          <div className="nebula-detail-actions">
            <button
              type="button"
              className="is-danger"
              onClick={() => {
                const targetId = selectedAsteroid.id
                setSelectedAsteroidId(null)
                handleRemoveAsteroid(targetId)
              }}
            >
              移除小行星
            </button>
          </div>
        </aside>
      )}

      {/* Planet detail drawer */}
      {focusedPlanet && (
        <aside
          ref={detailRef}
          className="nebula-detail"
          style={{ ['--gem' as string]: focusedPlanet.hue.base }}
          aria-label={`${focusedPlanet.title} 详情`}
        >
          <header>
            <span className="nebula-detail-gem" aria-hidden="true" />
            <div>
              <h2>{focusedPlanet.title}</h2>
              <p>
                {formatTime(focusedPlanet.startAt)} – {formatTime(focusedPlanet.endAt)}
                {focusedPlanet.state === 'past' && ' · 已过去'}
                {focusedPlanet.state === 'current' && ' · 进行中'}
                {focusedPlanet.state === 'next' && ' · 下一颗'}
              </p>
            </div>
            <button type="button" className="nebula-icon-btn" onClick={() => setFocusKey(null)} aria-label="返回轨道">
              <Icon name="close" size={14} />
            </button>
          </header>

          {/* Category & rings */}
          <div className="nebula-detail-cats" role="group" aria-label="星球分类">
            {CATEGORIES.map((cat) => {
              const meta = CATEGORY_META[cat]
              const active = focusedPlanet.category === cat
              return (
                <button
                  key={cat}
                  type="button"
                  className={active ? 'is-active' : ''}
                  style={{ ['--cat' as string]: meta.hue.base }}
                  onClick={() => setCategoryOverride(focusedPlanet.key, cat)}
                >
                  <span className="nebula-cat-dot" aria-hidden="true" />
                  {meta.label}
                </button>
              )
            })}
          </div>

          {focusedPlanet.hasRing && (
            <div className="nebula-detail-badge">
              {focusedPlanet.ringKind === 'goal'
                ? `◎ 关联目标：${focusedPlanet.linkedGoalTitle}`
                : '↻ 周期性 / 重复日程'}
            </div>
          )}

          <dl>
            <div>
              <dt>地点</dt>
              <dd>{focusedPlanet.location ?? '未填写'}</dd>
            </div>
            <div>
              <dt>备注</dt>
              <dd>
                {focusedPlanet.sample
                  ? '示例行星'
                  : planetNote?.key === focusedPlanet.key
                    ? (planetNote.note ?? '无')
                    : '…'}
              </dd>
            </div>
          </dl>

          <h3>
            卫星 <span>{focusedSats.length}</span>
          </h3>
          {focusedSats.length === 0 ? (
            <p className="nebula-detail-empty">这颗行星周围很清爽。</p>
          ) : (
            <ul className="nebula-chores">
              {focusedSats.map((sat) => (
                <li key={sat.id}>
                  <button type="button" onClick={() => sceneRef.current?.completeSatellite(sat.id)}>
                    <span className="nebula-check" aria-hidden="true" />
                    {sat.title}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form className="nebula-add-chore" onSubmit={addChoreToFocused}>
            <input
              value={newChore}
              onChange={(e) => setNewChore(e.target.value)}
              placeholder="加一颗前置准备 / 子任务卫星…"
              aria-label="为这颗行星添加卫星"
            />
            <button type="submit" disabled={!newChore.trim()} aria-label="添加">
              <Icon name="plus" size={14} />
            </button>
          </form>

          {!focusedPlanet.sample && (
            <div className="nebula-detail-actions">
              <button type="button" onClick={() => void delayFocusedPlanet(30)}>
                顺延 30m
              </button>
              <button type="button" onClick={() => void openDetail(focusedPlanet.key)}>
                完整编辑
              </button>
              <button
                type="button"
                className={confirmCancelKey === focusedPlanet.key ? 'is-danger is-confirming' : 'is-danger'}
                onClick={() => void handleCancelFocusedPlanet()}
              >
                {confirmCancelKey === focusedPlanet.key ? '确认取消？' : '取消'}
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Asteroid drag floating HUD */}
      {dragHud && dragHudText && (
        <div
          className={`nebula-drag-hud is-${dragHud.target.kind}`}
          style={{ left: dragHud.x, top: dragHud.y }}
          role="status"
        >
          <strong>{dragHud.title}</strong>
          <span>{dragHudText}</span>
        </div>
      )}

      {/* Bottom capsule */}
      <form ref={capsuleRef} className="nebula-capsule" onSubmit={(e) => void submit(e)}>
        {preview && (
          <div className={`nebula-preview is-${intent.kind}`} aria-live="polite">
            <span>{preview}</span>
            {canToggleKind && (
              <button
                type="button"
                className="nebula-preview-switch"
                onClick={() => setPreferKind(intent.kind === 'asteroid' ? 'satellite' : 'asteroid')}
              >
                {intent.kind === 'asteroid' ? '改作卫星' : '改入小行星带'}
              </button>
            )}
          </div>
        )}
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            recording
              ? `正在聆听 ${recordSeconds}s… 再次点击麦克风结束`
              : '记下日程或待办…'
          }
          aria-label="星云快速指令输入框"
          maxLength={140}
        />
        <input
          ref={imageInputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          hidden
          onChange={(e) => void onChooseImage(e)}
        />
        <button
          type="button"
          className="nebula-icon-btn"
          onClick={fillQuickHint}
          aria-label="填入示例口令"
          title="试试三体口令示例"
        >
          <Icon name="orbit" size={18} />
        </button>
        <button
          type="button"
          className={`nebula-icon-btn ${recording ? 'is-recording' : ''}`}
          onClick={() => void toggleVoice()}
          aria-label={recording ? '停止录音' : '语音录入'}
          title={recording ? '点击结束录音' : '语音录入'}
        >
          <Icon name="mic" size={16} />
        </button>
        <button
          type="button"
          className="nebula-icon-btn"
          onClick={() => imageInputRef.current?.click()}
          aria-label="截图识别"
          title="上传截图识别日程"
        >
          <Icon name="image" size={16} />
        </button>
        <button type="submit" className="nebula-send" disabled={!text.trim() || submitting} aria-label="入轨">
          <Icon name="arrowUp" size={19} strokeWidth={2} />
        </button>
      </form>

      {toast && (
        <div key={toast.id} className={`nebula-toast is-${toast.tone}`} role="status">
          <span>{toast.text}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              className="nebula-toast-action"
              onClick={() => {
                toast.onAction?.()
                setToast(null)
              }}
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </main>
  )
}
