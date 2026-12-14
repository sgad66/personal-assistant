import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import Icon from '../../components/Icon'
import { usePixelStore } from '../../pixel/pixel-store'
import { skyModeOfHour } from '../../pixel/sky-math'
import { completionDate, type Achievement } from '../achievements'
import { useReducedMotion } from '../Exhibit'
import { buildWorld, describe, seasonAt, seasons, skies, weatherAt, type Season, type Weather } from './world'
import { createScene } from './scene'

interface Props {
  canvas: RefObject<HTMLCanvasElement>
  rows: Achievement[]
  paused: boolean
  inspect: (row: Achievement) => void
  selectedId?: string
  filtered: boolean
  onEmpty: () => void
}

function ClimatePicker<T extends string>({ label, options, value, actual, choose }: {
  label: string; options: readonly T[]; value: T | ''; actual: T; choose: (next: T | '') => void
}) {
  return <label title={label + (value ? ' · 手动' : ' · 自动')}>
    {actual}<Icon name="chevronRight" size={12} />
    <select aria-label={label} value={value} onChange={event => choose(event.target.value as T | '')}>
      <option value="">自动 · {label}</option>
      {options.map(item => <option key={item}>{item}</option>)}
    </select>
  </label>
}

export default function PixelWorld({ canvas, rows, paused, inspect, selectedId, filtered, onEmpty }: Props) {
  const world = useMemo(() => buildWorld(rows), [rows])
  const reduced = useReducedMotion()
  const total = rows.length
  const [running, setRunning] = useState(!reduced && total > 0)
  const [count, setCount] = useState(running ? 0 : total)
  const [hover, setHover] = useState(-1)
  const [pin, setPin] = useState(-1)
  const [seasonOverride, setSeason] = useState<Season | ''>('')
  const [weatherOverride, setWeather] = useState<Weather | ''>('')
  const [now, setNow] = useState(Date.now)
  const light = usePixelStore(s => skyModeOfHour(s.minutesOfDay / 60))
  const visible = Math.min(count, total)
  const island = world.entries[visible - 1]?.island ?? 0
  const focus = selectedId ? rows.findIndex(r => r.id === selectedId) : hover >= 0 ? hover : pin
  const active = focus >= world.islands[island].start && focus < visible ? focus : visible - 1
  const current = rows[active]
  const season = seasonOverride || seasonAt(visible < total || filtered ? rows[visible - 1]?.at ?? now : now)
  const weather = weatherOverride || weatherAt(now, season)
  const scene = useRef<ReturnType<typeof createScene>>()
  const render = useRef<() => void>()
  const marker = useRef<HTMLElement>(null)
  const amount = useRef(count)
  const time = useRef(0)
  const previous = useRef(rows)

  useEffect(() => {
    const tick = () => { usePixelStore.getState().syncRealTime(); setNow(Date.now()) }
    tick()
    const timer = window.setInterval(tick, 15_000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => { document.documentElement.dataset.skyMode = light }, [light])

  useLayoutEffect(() => {
    const painter = createScene(canvas.current!)
    scene.current = painter
    const observer = new ResizeObserver(() => { painter.resize(); render.current?.() })
    observer.observe(canvas.current!)
    painter.resize()
    return () => { observer.disconnect(); scene.current = undefined }
  }, [canvas, world])

  useLayoutEffect(() => {
    if (previous.current === rows && !reduced) return
    const prior = previous.current
    previous.current = rows
    const append = !reduced && prior.length < total && prior.every((r, i) => r.id === rows[i].id)
    amount.current = append ? prior.length : total
    setCount(amount.current)
    setRunning(append)
    setHover(-1)
    setPin(-1)
  }, [rows, reduced, total])

  useLayoutEffect(() => {
    const painter = scene.current!
    const climate = { light, season, weather }
    render.current = () => {
      painter.draw(world, climate, amount.current, time.current, active)
      if (marker.current && total) marker.current.style.left = amount.current / total * 100 + '%'
    }
    render.current()
  }, [world, light, season, weather, active, total, visible, running])

  useLayoutEffect(() => {
    if (paused || (reduced && !running)) return
    let frame = 0, last = performance.now(), shown = Math.ceil(amount.current)
    const duration = Math.min(12000, 1400 + total * 195)
    function tick(stamp: number) {
      frame = requestAnimationFrame(tick)
      if (document.hidden || stamp <= last) return
      const elapsed = Math.min(100, stamp - last)
      last = stamp
      if (!reduced) time.current += elapsed / 1000
      if (running) {
        amount.current = Math.min(total, amount.current + elapsed * total / duration)
        const next = Math.ceil(amount.current)
        if (next !== shown) { shown = next; setCount(next) }
        if (amount.current >= total) setRunning(false)
      }
      render.current?.()
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [running, paused, reduced, total])

  function scrub(n: number) {
    amount.current = n
    setCount(n)
    setRunning(false)
    setPin(-1)
    setHover(-1)
  }
  function toggle() {
    if (!running && amount.current >= total) scrub(0)
    setRunning(!running)
  }
  function visit(index: number) {
    const target = world.islands[index]
    if (target) scrub(target.start + target.residents.length)
  }
  return <>
    <canvas className="art-canvas" ref={canvas} tabIndex={0} aria-label="像素世界"
      data-hover={hover >= 0} data-count={visible} data-season={season} data-weather={weather}
      title="点选动物或地形查看记录，方向键逐件回看"
      onKeyDown={e => {
        if (e.key === 'Enter' && current) inspect(current)
        if (e.key === 'ArrowLeft') scrub(Math.max(0, visible - 1))
        if (e.key === 'ArrowRight') scrub(Math.min(total, visible + 1))
      }}
      onPointerMove={e => setHover(scene.current?.pick(e.clientX, e.clientY) ?? -1)}
      onPointerLeave={() => setHover(-1)}
      onClick={e => {
        const hit = scene.current?.pick(e.clientX, e.clientY) ?? -1
        if (rows[hit]) { setPin(hit); setHover(-1); inspect(rows[hit]) }
      }} />
    <div className="world-climate">
      <Icon name={weather === '晴朗' ? light === 'night' ? 'moon' : 'sun' : 'cloud'} size={18}/>
      <ClimatePicker label="季节" options={seasons} value={seasonOverride} actual={season} choose={setSeason} />
      <ClimatePicker label="天气" options={skies} value={weatherOverride} actual={weather} choose={setWeather} />
    </div>
    {!total ? <div className="art-empty">
      {filtered ? '当前筛选下还没有完成记录' : '完成第一件事，改变这片平原'}
      <button onClick={onEmpty}>{filtered ? '清除筛选' : '预览演化'}</button>
    </div> : <>
      <div className="world-log">
        {current && <button className="art-label" title={current.title} onClick={() => inspect(current)}>
          <b>{describe(current)}</b><span>{current.title}</span><time>{completionDate(current)}</time>
          <Icon name="chevronRight" size={16} />
        </button>}
        {world.islands.length > 1 && <div className="world-islands">
          <button aria-label="上一座岛" disabled={!island} onClick={() => visit(island - 1)}><Icon name="chevronLeft"/></button>
          岛 {island + 1} / {world.islands.length}
          <button aria-label="下一座岛" disabled={island === world.islands.length - 1} onClick={() => visit(island + 1)}><Icon name="chevronRight"/></button>
        </div>}
      </div>
      <footer className="art-player">
        <button onClick={toggle}><Icon name={running ? 'pause' : 'play'} />
          {running ? '暂停' : amount.current < total ? '继续' : '回放'}</button>
        <time>{completionDate(rows[0])}</time>
        <div className="art-ruler"><i ref={marker} />
          <input type="range" min={0} max={total} step={1} value={visible} aria-label="完成时间轴"
            aria-valuetext={visible ? completionDate(rows[visible - 1], true) + ' ' + rows[visible - 1].title : '初始平原'}
            onChange={e => scrub(Number(e.target.value))} />
        </div>
        <time>{completionDate(rows[total - 1])}</time>
        <output>{visible} / {total}</output>
      </footer>
    </>}
  </>
}
