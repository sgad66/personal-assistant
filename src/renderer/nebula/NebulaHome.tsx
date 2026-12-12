import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatDateShort, formatTime, getWeekStart, startOfDay } from '@shared/time-kit'
import Mascot, { type MascotMood } from '../components/Mascot'
import Icon from '../components/Icon'
import { useScheduleStore } from '../stores/schedule-store'
import { NebulaScene, type ReservedArea, type SceneSatellite, type ViewPreset } from './nebula-scene'
import {
  anchorPlanetKey,
  buildPlanets,
  planetSourcesFromItems,
  type PlanetModel,
  type Rect
} from './orbit-math'
import { useNebulaStore, samplePlanets } from './nebula-store'
import { SCREENSHOT_SAMPLES, VOICE_SAMPLES, classifyNebulaInput, type NebulaIntent } from './nebula-input'

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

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

function rectOf(el: Element | null): Rect | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (r.width === 0 || r.height === 0) return null
  return { x: r.left, y: r.top, w: r.width, h: r.height }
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
}

interface PlanetNote {
  readonly key: string
  readonly note?: string
}

function previewText(intent: NebulaIntent, now: number, anchorTitle: string | undefined): string | null {
  if (intent.kind === 'empty') return null
  if (intent.kind === 'planet') {
    const sameDay = startOfDay(intent.startAt) === startOfDay(now)
    const when = sameDay ? `今天 ${formatTime(intent.startAt)}` : `${formatDateShort(intent.startAt)} ${formatTime(intent.startAt)}`
    return `行星 · ${when} · ${intent.title}`
  }
  return anchorTitle ? `卫星 · 绕「${anchorTitle}」转 · ${intent.title}` : `卫星 · ${intent.title}`
}

export default function NebulaHome(): React.ReactElement {
  const week = useScheduleStore((s) => s.week)
  const load = useScheduleStore((s) => s.load)
  const createEvent = useScheduleStore((s) => s.createEvent)
  const openDetail = useScheduleStore((s) => s.openDetail)
  const satellitesAll = useNebulaStore((s) => s.satellites)
  const samplesDismissed = useNebulaStore((s) => s.samplesDismissed)
  const addSatellite = useNebulaStore((s) => s.addSatellite)
  const completeSatelliteInStore = useNebulaStore((s) => s.completeSatellite)
  const ensureSampleSatellites = useNebulaStore((s) => s.ensureSampleSatellites)
  const dismissSamples = useNebulaStore((s) => s.dismissSamples)
  const reducedMotion = usePrefersReducedMotion()

  const [now, setNow] = useState(() => Date.now())
  const [text, setText] = useState('')
  const [toast, setToast] = useState<Toast | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [preset, setPreset] = useState<ViewPreset>('default')
  const [planetNote, setPlanetNote] = useState<PlanetNote | null>(null)
  const [newChore, setNewChore] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<NebulaScene | null>(null)
  const coreRef = useRef<HTMLElement>(null)
  const capsuleRef = useRef<HTMLFormElement>(null)
  const viewsRef = useRef<HTMLElement>(null)
  const detailRef = useRef<HTMLElement>(null)
  const sampleRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const labelEls = useRef(new Map<string, HTMLElement>())
  const labelRefCache = useRef(new Map<string, (el: HTMLButtonElement | null) => void>())
  const voiceIdx = useRef(0)
  const shotIdx = useRef(0)
  const toastTimer = useRef<number | null>(null)

  // ---------------------------------------------------------------- time & data

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const dayStart = startOfDay(now)
  const minute = Math.floor(now / 60_000)
  const currentWeekStart = getWeekStart(now)

  useEffect(() => {
    if (!week || week.weekStart !== currentWeekStart) void load(currentWeekStart)
  }, [week, currentWeekStart, load])

  const realSources = useMemo(() => {
    const today = week?.days.find((day) => day.date === dayStart)
    return today ? planetSourcesFromItems(today.items, dayStart) : []
  }, [week, dayStart])

  const sampleMode = week !== undefined && realSources.length === 0 && !samplesDismissed

  useEffect(() => {
    if (sampleMode) ensureSampleSatellites()
  }, [sampleMode, ensureSampleSatellites])

  // Minute granularity is enough for past / next states.
  const planets: PlanetModel[] = useMemo(
    () => buildPlanets(sampleMode ? samplePlanets(dayStart) : realSources, dayStart, minute * 60_000),
    [sampleMode, realSources, dayStart, minute]
  )
  const planetKeys = useMemo(() => new Set(planets.map((planet) => planet.key)), [planets])
  const anchorKey = anchorPlanetKey(planets)

  const satellites: SceneSatellite[] = useMemo(() => {
    return satellitesAll
      .filter((sat) => !sat.doneAt && (sampleMode || !sat.sample))
      .map((sat) => {
        const planetKey = planetKeys.has(sat.planetKey) ? sat.planetKey : anchorKey
        return planetKey ? { id: sat.id, title: sat.title, planetKey } : null
      })
      .filter((sat): sat is SceneSatellite => sat !== null)
  }, [satellitesAll, sampleMode, planetKeys, anchorKey])

  const satCount = useMemo(() => {
    const map = new Map<string, number>()
    for (const sat of satellites) map.set(sat.planetKey, (map.get(sat.planetKey) ?? 0) + 1)
    return map
  }, [satellites])

  const doneToday = satellitesAll.filter((sat) => sat.doneAt !== undefined && sat.doneAt >= dayStart).length
  const nextPlanet = planets.find((planet) => planet.state === 'current') ?? planets.find((planet) => planet.state === 'next')
  const focusedPlanet = focusKey ? planets.find((planet) => planet.key === focusKey) : undefined
  const anchorTitle = planets.find((planet) => planet.key === anchorKey)?.title
  const intent = useMemo(() => classifyNebulaInput(text, now), [text, now])
  const preview = previewText(intent, now, anchorTitle)

  // ---------------------------------------------------------------- scene

  const callbacksRef = useRef({
    onClickPlanet: (_key: string) => {},
    onBackgroundClick: () => {},
    onSatelliteDone: (_id: string) => {}
  })
  callbacksRef.current = {
    onClickPlanet: (key) => setFocusKey((current) => (current === key ? current : key)),
    onBackgroundClick: () => setFocusKey(null),
    onSatelliteDone: (id) => completeSatelliteInStore(id)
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
          onBackgroundClick: () => callbacksRef.current.onBackgroundClick(),
          onSatelliteDone: (id) => callbacksRef.current.onSatelliteDone(id),
          getReservedAreas: () => {
            const areas: ReservedArea[] = []
            const core = rectOf(coreRef.current)
            if (core && coreRef.current?.dataset.hidden !== 'true') areas.push({ rect: core, center: true })
            for (const el of [
              capsuleRef.current,
              viewsRef.current,
              detailRef.current,
              sampleRef.current,
              document.querySelector('.nebula-topbar')
            ]) {
              const rect = rectOf(el)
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
    for (const [key, el] of labelEls.current) scene.setLabelElement(key, el)
    return () => {
      scene.destroy()
      sceneRef.current = null
    }
    // Created once; later changes flow in through the setters below.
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

  useEffect(() => {
    sceneRef.current?.setReducedMotion(reducedMotion)
  }, [reducedMotion])

  useEffect(() => {
    sceneRef.current?.setData({ planets, satellites, now, dayStart })
  }, [planets, satellites, now, dayStart])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    if (focusKey) scene.focusPlanet(focusKey)
    else scene.clearFocus()
  }, [focusKey])

  useEffect(() => {
    if (focusKey && !planetKeys.has(focusKey)) setFocusKey(null)
  }, [focusKey, planetKeys])

  useEffect(() => {
    sceneRef.current?.remeasureLabels()
  }, [satCount, planets])

  // Note text for real events lives in the detail record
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

  useEffect(() => {
    if (!focusKey) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing) setFocusKey(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focusKey])

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    },
    []
  )

  // ---------------------------------------------------------------- actions

  const showToast = useCallback((textValue: string, tone: Toast['tone'] = 'ok') => {
    setToast({ id: Date.now(), text: textValue, tone })
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 4_200)
  }, [])

  const choosePreset = (next: ViewPreset): void => {
    setFocusKey(null)
    setPreset(next)
    sceneRef.current?.setPreset(next)
  }

  const flyToNext = (): void => {
    if (nextPlanet) setFocusKey(nextPlanet.key)
    else showToast('今天没有接下来的行星了', 'warn')
  }

  const submit = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault()
    if (submitting) return
    const current = classifyNebulaInput(text, Date.now())
    if (current.kind === 'empty') {
      inputRef.current?.focus()
      return
    }
    if (current.kind === 'satellite') {
      const key = anchorKey ?? 'pending'
      addSatellite(current.title, key)
      setText('')
      showToast(
        anchorTitle ? `新卫星「${current.title}」开始绕「${anchorTitle}」转` : `已记下「${current.title}」，会绕今天的第一颗行星转`
      )
      return
    }
    setSubmitting(true)
    try {
      const outcome = await createEvent({ title: current.title, startAt: current.startAt, endAt: current.endAt })
      if (!outcome) {
        showToast('这颗行星没能入轨，请稍后再试', 'warn')
        return
      }
      setText('')
      const sameDay = startOfDay(current.startAt) === dayStart
      showToast(
        sameDay
          ? `新行星「${current.title}」已入轨 · ${formatTime(current.startAt)}`
          : `已排到 ${formatDateShort(current.startAt)} ${formatTime(current.startAt)}（不在今天的轨道上）`
      )
    } finally {
      setSubmitting(false)
    }
  }

  const fillSample = (kind: 'voice' | 'shot'): void => {
    const pool = kind === 'voice' ? VOICE_SAMPLES : SCREENSHOT_SAMPLES
    const ref = kind === 'voice' ? voiceIdx : shotIdx
    const sentence = pool[ref.current % pool.length]!
    ref.current += 1
    setText(sentence)
    showToast(kind === 'voice' ? '语音演示：已转成文字，按回车入轨' : '截图演示：已识别出一句话，按回车入轨')
    inputRef.current?.focus()
  }

  const addChoreToFocused = (event: React.FormEvent): void => {
    event.preventDefault()
    const title = newChore.trim()
    if (!title || !focusedPlanet) return
    addSatellite(title.slice(0, 40), focusedPlanet.key)
    setNewChore('')
  }

  // ---------------------------------------------------------------- render data

  const d = new Date(now)
  const hours = d.getHours()
  const mood: MascotMood = hours >= 23 || hours < 6 ? 'sleepy' : nextPlanet?.state === 'current' ? 'thinking' : 'happy'
  const openSats = satellites.length
  const remainingPlanets = planets.filter((planet) => planet.state !== 'past').length
  const ritual =
    hours < 11
      ? `今日计划 · ${planets.length} 颗行星 · ${openSats} 颗卫星待清`
      : hours >= 20
        ? `晚间回顾 · 今天清掉 ${doneToday} 颗卫星，还剩 ${openSats} 颗`
        : `还有 ${remainingPlanets} 颗行星 · ${openSats} 颗卫星在转`

  let nextLine: React.ReactNode
  if (!nextPlanet) {
    nextLine = <span className="nebula-next-empty">今天的轨道已经走完</span>
  } else if (nextPlanet.state === 'current') {
    nextLine = (
      <>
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

  const focusedSats = focusedPlanet ? satellites.filter((sat) => sat.planetKey === focusedPlanet.key) : []

  return (
    <main className={`page nebula-home ${focusKey ? 'is-focused' : ''}`}>
      <canvas ref={canvasRef} className="nebula-canvas" aria-hidden="true" />

      <div className="nebula-label-layer">
        {planets.map((planet) => (
          <button
            key={planet.key}
            ref={labelRef(planet.key)}
            type="button"
            className="nebula-label"
            data-state={planet.state}
            style={{ ['--gem' as string]: planet.hue.base }}
            onClick={() => setFocusKey(planet.key)}
            aria-label={`${formatTime(planet.startAt)} ${planet.title}${satCount.get(planet.key) ? `，${satCount.get(planet.key)} 件小事` : ''}`}
          >
            <span className="nebula-label-time">{formatTime(planet.startAt)}</span>
            <span className="nebula-label-title">{planet.title}</span>
            {(satCount.get(planet.key) ?? 0) > 0 && <span className="nebula-label-count">{satCount.get(planet.key)}</span>}
          </button>
        ))}
      </div>
      <div ref={tooltipRef} className="nebula-tooltip" role="tooltip" data-open="false" />

      <section ref={coreRef} className="nebula-core" data-hidden={focusKey ? 'true' : 'false'} aria-label="此刻">
        <div className="nebula-mascot">
          <Mascot mood={mood} size={46} label="团子" />
        </div>
        <div className="nebula-clock" aria-label={`现在 ${formatTime(now)}`}>
          {pad(hours)}
          <span className="nebula-colon">:</span>
          {pad(d.getMinutes())}
          <span className="nebula-seconds">{pad(d.getSeconds())}</span>
        </div>
        <div className="nebula-date">
          {d.getMonth() + 1}月{d.getDate()}日 · {WEEKDAYS[d.getDay()]}
        </div>
        <button type="button" className="nebula-next" onClick={flyToNext} disabled={!nextPlanet}>
          {nextLine}
        </button>
        <p className="nebula-ritual">{ritual}</p>
      </section>

      <nav ref={viewsRef} className="nebula-views" aria-label="视角">
        {(
          [
            ['default', '默认'],
            ['top', '俯视'],
            ['side', '侧视']
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={preset === value && !focusKey ? 'is-active' : ''}
            onClick={() => choosePreset(value)}
          >
            {label}
          </button>
        ))}
        <button type="button" className={focusKey && focusKey === nextPlanet?.key ? 'is-active' : ''} onClick={flyToNext}>
          近看下一颗
        </button>
      </nav>

      {sampleMode && (
        <div ref={sampleRef} className="nebula-sample">
          <span>示例轨道 · 录入第一件带时间的事后换成你的今天</span>
          <button type="button" onClick={dismissSamples}>
            隐藏示例
          </button>
        </div>
      )}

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
              placeholder="加一颗卫星…"
              aria-label="为这颗行星添加小事"
            />
            <button type="submit" disabled={!newChore.trim()} aria-label="添加">
              <Icon name="plus" size={14} />
            </button>
          </form>
          {!focusedPlanet.sample && (
            <button type="button" className="nebula-detail-link" onClick={() => void openDetail(focusedPlanet.key)}>
              在日程里编辑
            </button>
          )}
        </aside>
      )}

      <form ref={capsuleRef} className="nebula-capsule" onSubmit={(e) => void submit(e)}>
        {preview && (
          <div className={`nebula-preview is-${intent.kind}`} aria-live="polite">
            {preview}
          </div>
        )}
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="说一句话，日程自己排好…"
          aria-label="说一句话，日程自己排好"
          maxLength={120}
        />
        <button type="button" className="nebula-icon-btn" onClick={() => fillSample('voice')} aria-label="语音录入（演示）" title="语音">
          <Icon name="mic" size={16} />
        </button>
        <button type="button" className="nebula-icon-btn" onClick={() => fillSample('shot')} aria-label="截图录入（演示）" title="截图">
          <Icon name="image" size={16} />
        </button>
        <button type="submit" className="nebula-send" disabled={!text.trim() || submitting} aria-label="入轨">
          <Icon name="arrowUp" size={16} />
        </button>
      </form>

      {toast && (
        <div key={toast.id} className={`nebula-toast is-${toast.tone}`} role="status">
          {toast.text}
        </div>
      )}
    </main>
  )
}
