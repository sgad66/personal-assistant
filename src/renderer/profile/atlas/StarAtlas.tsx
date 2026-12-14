import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { OpenGoal } from '@shared/ipc-contracts'
import Icon from '../../components/Icon'
import { completionDate, type Achievement } from '../achievements'
import { Sheet } from '../ProfileDialog'
import { useReducedMotion } from '../Exhibit'
import { chart, guide, types, visibleAt, type Star } from './atlas'
import { StarIcon } from './StarIcon'
import { createScene, type Animation } from './scene'
import '../../styles/profile-atlas.css'

interface Props {
  canvas: RefObject<HTMLCanvasElement>
  rows: Achievement[]
  pending: OpenGoal[]
  paused: boolean
  inspect: (row: Achievement) => void
  selectedId?: string
  filtered: boolean
  onEmpty: () => void
}

export const sampleGoals = [{ id: 'preview', title: '完成摄影集', progress: 45 }]
const overview = () => ({ x: 0, y: 0, zoom: 1 })

export default function StarAtlas({ canvas, rows, pending, paused, selectedId, inspect, filtered, onEmpty }: Props) {
  const reduced = useReducedMotion()
  const stars = useMemo(() => chart(rows, pending), [rows, pending])
  const entries = useMemo(() => types.map(type => ({
    type, amount: stars.filter(s => s.type === type).length
  })), [stars])
  const field = useRef<HTMLDivElement>(null)
  const scene = useRef<ReturnType<typeof createScene>>()
  const marker = useRef<HTMLElement>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const [goal, setGoal] = useState<string>()
  const [hover, setHover] = useState<string>()
  const [pin, setPin] = useState<string>()
  const [running, setRunning] = useState(!reduced && !!rows.length)
  const [step, setStep] = useState<number | null>(running ? 0 : null)
  const [zoom, setZoom] = useState(1)
  const progress = useRef(running ? 0 : 1)
  const frame = useRef<Animation>({ camera: overview(), count: running ? 0 : rows.length, time: 0, births: new Map() })
  const previous = useRef(stars)
  const drag = useRef<{ x: number; y: number; moved: boolean }>()
  const total = rows.length
  const count = Math.min(total, step ?? total)
  const embryo = goal ? stars.find(s => s.id === goal && s.index === null) : undefined
  const idle = paused || guideOpen || !!embryo
  const focusId = selectedId ?? hover ?? pin
  const focus = focusId ? stars.find(s => s.id === focusId && visibleAt(s, count)) : undefined
  const current = focus ?? stars[count - 1] ?? stars[total]

  useLayoutEffect(() => {
    const painter = createScene(canvas.current!, field.current!)
    scene.current = painter
    const observer = new ResizeObserver(() => {
      painter.resize()
      painter.draw(previous.current, frame.current)
    })
    observer.observe(field.current!)
    observer.observe(canvas.current!)
    return () => { observer.disconnect(); scene.current = undefined }
  }, [canvas])

  useLayoutEffect(() => {
    const state = frame.current
    if (reduced || !total) {
      setRunning(false)
      setStep(null)
      state.births.clear()
      progress.current = 1
      state.count = total
    }
  }, [reduced, total])

  useLayoutEffect(() => {
    const state = frame.current
    if (previous.current !== stars) {
      // Live goal completion and undo also work while the page stays open.
      const before = new Map(previous.current.map(s => [s.id, s.type]))
      state.births.clear()
      if (!reduced && progress.current === 1) {
        for (const s of stars) {
          if (s.index !== null && before.get(s.id) !== s.type) state.births.set(s.id, state.time)
        }
      }
      previous.current = stars
      state.count = Math.ceil(total * progress.current)
      setStep(progress.current === 1 ? null : state.count)
      setPin(undefined)
      setHover(undefined)
      setGoal(id => stars.some(s => s.id === id && s.index === null) ? id : undefined)
    }
    const duration = Math.min(8, 2.1 + total * .128)
    let id = 0, then = performance.now()
    const update = (now: number) => {
      const dt = Math.max(0, Math.min(.1, (now - then) / 1000))
      then = now
      if (!document.hidden) {
        if (!reduced) state.time += dt
        if (running && total) {
          progress.current = Math.min(1, progress.current + dt / duration)
          const next = Math.ceil(progress.current * total)
          if (!reduced) {
            for (let i = state.count; i < next; i++) state.births.set(stars[i].id, state.time)
          }
          if (state.count !== next) setStep(next)
          state.count = next
          if (marker.current) marker.current.style.left = (progress.current * 100) + '%'
          if (progress.current === 1) { setRunning(false); setStep(null) }
        }
        scene.current?.draw(stars, state)
      }
      id = requestAnimationFrame(update)
    }
    if (!idle && (running || (!reduced && stars.length))) id = requestAnimationFrame(update)
    return () => cancelAnimationFrame(id)
  }, [stars, reduced, total, running, idle])

  useLayoutEffect(() => {
    frame.current.focus = current?.id
    if (marker.current) marker.current.style.left = (progress.current * 100) + '%'
    // The animation loop already renders each frame. Refresh a stationary view on demand.
    if (idle || reduced || !stars.length) scene.current?.draw(stars, frame.current)
  }, [current, stars, count, idle, reduced])

  function scrub(n: number) {
    setHover(undefined)
    setPin(undefined)
    setRunning(false)
    setStep(n === total ? null : n)
    const state = frame.current
    state.births.clear()
    state.count = n
    progress.current = n / total
    if (marker.current) marker.current.style.left = (progress.current * 100) + '%'
    scene.current?.draw(stars, state)
  }
  function toggle() {
    if (running) { setRunning(false); return }
    if (progress.current === 1) scrub(0)
    setPin(undefined)
    setRunning(true)
  }
  function open(s?: Star) {
    if (!s) return
    setPin(s.id)
    if (s.index === null) setGoal(s.id)
    else inspect(rows[s.index])
  }
  function move(dx: number, dy: number, factor = 1) {
    const state = frame.current
    const old = state.camera
    const z = Math.max(1, Math.min(4, old.zoom * factor))
    const bound = (value: number, edge: number) => Math.min(edge, Math.max(-edge, value))
    state.camera = {
      zoom: z,
      x: bound(old.x * z / old.zoom + dx, field.current!.clientWidth * z * .5),
      y: bound(old.y * z / old.zoom + dy, field.current!.clientHeight * z * .5)
    }
    setZoom(z)
    scene.current?.draw(stars, state)
  }
  function reset() {
    frame.current.camera = overview()
    setZoom(1)
    scene.current?.draw(stars, frame.current)
  }
  return <>
    <div ref={field} className="atlas-field" aria-hidden="true" />
    <canvas ref={canvas} className="art-canvas" tabIndex={0} aria-label="成就星图"
      title="拖动平移，滚轮缩放，点选星体查看记录。方向键切换，回车查看"
      onKeyDown={e => {
        if (e.key === 'Enter') { open(current); return }
        if (e.key === 'Home') { e.preventDefault(); reset(); return }
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
        e.preventDefault()
        const visible = stars.filter(s => visibleAt(s, count))
        if (!visible.length) return
        const index = current ? visible.indexOf(current) : 0
        setHover(undefined)
        setPin(visible[(index + (e.key === 'ArrowLeft' ? -1 : 1) + visible.length) % visible.length].id)
      }}
      onWheel={e => move(0, 0, Math.exp(-e.deltaY * .0016))}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY, moved: false }
      }}
      onPointerMove={e => {
        const p = drag.current
        if (!p) {
          const hit = scene.current?.pick(e.nativeEvent.offsetX, e.nativeEvent.offsetY)
          setHover(hit?.id)
          e.currentTarget.style.cursor = hit ? 'pointer' : 'grab'
          return
        }
        const dx = e.clientX - p.x, dy = e.clientY - p.y
        if (!p.moved && Math.abs(dx) + Math.abs(dy) < 4) return
        p.moved = true
        p.x = e.clientX
        p.y = e.clientY
        move(dx, dy)
      }}
      onPointerUp={e => {
        if (drag.current && !drag.current.moved) {
          const star = scene.current?.pick(e.nativeEvent.offsetX, e.nativeEvent.offsetY)
          if (star) open(star)
          else setPin(undefined)
        }
        drag.current = undefined
      }}
      onPointerCancel={() => { drag.current = undefined }}
      onPointerLeave={() => setHover(undefined)} />
    <button className="atlas-key" aria-label="星图图鉴" onClick={() => setGuideOpen(true)}>
      <strong>星图图鉴 <i>?</i></strong>
      {entries.map(({ type, amount }) => <span key={type} data-star={type}>
        <StarIcon type={type} />{type}<b>{amount}</b>
      </span>)}
    </button>
    {!!stars.length && <div className="atlas-zoom">
      <button aria-label="缩小星图" disabled={zoom <= 1} onClick={() => move(0, 0, .8)}>−</button>
      <button aria-label="重置星图" title="回到星图中心" onClick={reset}><Icon name="target" size={17} /></button>
      <button aria-label="放大星图" disabled={zoom >= 4} onClick={() => move(0, 0, 1.25)}>+</button>
    </div>}
    {!stars.length && <div className="art-empty">
      {filtered ? '当前筛选下还没有星体' : '完成第一件事，点亮你的星图'}
      <button onClick={onEmpty}>{filtered ? '清除筛选' : '预览演化'}</button>
    </div>}
    {current && <button className="art-label" data-star={current.type} title={current.title} onClick={() => open(current)}>
      <b style={{ color: guide[current.type][2] }}>{current.type}</b><span>{current.title}</span>
      <time>{current.index === null ? '目标进度 ' + current.progress + '%' : completionDate(rows[current.index])}</time>
    </button>}
    {total > 0 && <footer className="art-player">
      <button onClick={toggle}><Icon name={running ? 'pause' : 'play'} />
        {running ? '暂停' : step !== null ? '继续' : '回放'}</button>
      <time>{completionDate(rows[0])}</time>
      <div className="art-ruler"><i ref={marker} />
        <input type="range" min={0} max={total} step={1} value={count}
          aria-label="完成时间轴" aria-valuetext={count ? completionDate(rows[count - 1], true) + ' ' + rows[count - 1].title : '尚未点亮'}
          onChange={e => scrub(Number(e.target.value))} />
      </div>
      <time>{completionDate(rows[total - 1])}</time>
    </footer>}
    {guideOpen && <Sheet title="星图图鉴" close={() => setGuideOpen(false)}>
      <ul className="atlas-catalog">{entries.map(({ type, amount }) => <li key={type}>
        <StarIcon type={type} />
        <div><h3>{type} · {guide[type][0]} <b>{amount}</b></h3><small>{guide[type][1]}</small></div>
      </li>)}</ul>
      {pending.map(g => <button className="atlas-goal" key={g.id} onClick={() => {
        setGuideOpen(false); open(stars.find(s => s.id === 'goal:' + g.id))
      }}><StarIcon type="胚星" progress={g.progress} />{g.title}<b>{g.progress}%</b></button>)}
    </Sheet>}
    {embryo && <Sheet title="目标进度" close={() => setGoal(undefined)}>
      <div className="atlas-progress">
        <StarIcon type="胚星" progress={embryo.progress} />
        <h3>{embryo.title}</h3><b>胚星 · {embryo.progress}%</b>
        <progress aria-label="目标完成进度" value={embryo.progress} max={100}/>
        <small>目标完成后，胚星将凝成星体或奇点。</small>
      </div>
    </Sheet>}
  </>
}
