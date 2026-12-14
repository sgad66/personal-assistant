import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import Icon from '../components/Icon'
import { categories, completionDate, levels, type Achievement } from './achievements'
import type { Appearance, View, Mode } from './appearance'
import { blendPose, firstRecord, formationAt, morphMesh, poseAt } from './morph'
import { cameraMove, strataMesh, layersOf, viewpoint } from './strata'
import { createRenderer, project, rotate, type Renderer, type Frame } from './renderer'
import { RecordList, Sheet } from './ProfileDialog'

interface Props {
  canvas: RefObject<HTMLCanvasElement>
  mode: Mode
  view: View
  appearance: Appearance
  rows: Achievement[]
  pending: { id: string; title: string }[]
  goalRate?: number
  paused: boolean
  selectedId?: string
  inspect: (row: Achievement) => void
  empty: string
  emptyButton: string
  onEmpty: () => void
}

export function useReducedMotion() {
  const [reduced, set] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => set(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  return reduced
}

export default function Exhibit({ rows, view, mode, appearance, canvas, paused, selectedId, inspect,
  pending, goalRate, empty, emptyButton, onEmpty }: Props) {
  const reduced = useReducedMotion()
  const [running, setRunning] = useState(!reduced && !!rows.length)
  const [day, setDay] = useState('')
  const [sliceList, setSliceList] = useState(false)
  const [pin, setPin] = useState<string>()
  const [cursor, setCursor] = useState(running ? 0 : rows.length - 1)
  const [unavailable, setUnavailable] = useState(false)
  const label = useRef<HTMLButtonElement>(null)
  const guide = useRef<SVGPathElement>(null)
  const ruler = useRef<HTMLInputElement>(null)
  const marker = useRef<HTMLElement>(null)
  const progress = useRef(running ? 0 : 1)
  const renderer = useRef<Renderer>()
  const layers = useMemo(() => layersOf(rows), [rows])
  const cut = mode === '剖切'
  const layer = layers.find(d => d.date === day) ?? layers.at(-1)
  const items = useMemo(() => cut && layer && layer.end < rows.length ? rows.slice(0, layer.end) : rows, [cut, layer, rows])
  const terrain = view === 'strata'
  const mesh = useMemo(() => terrain ? strataMesh(items) : morphMesh(items, pending),
    [items, terrain, pending])
  const total = items.length
  const forming = mode === '实体' && total > 0
  const current = items.find(r => r.id === (selectedId ?? pin)) ?? items[Math.min(cursor, total-1)]
  const currentIndex = current ? items.indexOf(current) : -1
  const selected = items.findIndex(row => row.id === selectedId)
  const idle = paused || sliceList
  const playing = running && !idle
  const pointer = useRef<[number, number]>([9,9])
  const camera = useRef(viewpoint(mode))
  const move = useRef<ReturnType<typeof cameraMove>>()
  const previousMode = useRef(mode)
  const sculpture = useRef(poseAt(mode, progress.current))
  const startPose = useRef(sculpture.current)
  const visible = useRef(progress.current)
  const drag = useRef<{ x: number; y: number; moved: boolean }>()
  const renderNow = useRef<(pick?: [number, number]) => number>()
  const clock = useRef(0)
  const [generation, setGeneration] = useState(0)
  const displayed = useRef(currentIndex)
  useLayoutEffect(() => { displayed.current = currentIndex }, [currentIndex])

  useLayoutEffect(() => {
    const target = canvas.current!
    function restore() { setGeneration(g => g + 1) }
    function lost(e: Event) { e.preventDefault(); setUnavailable(true) }
    target.addEventListener('webglcontextrestored', restore)
    target.addEventListener('webglcontextlost', lost)
    try { renderer.current = createRenderer(target); setUnavailable(false) }
    catch (error) { console.error(error); setUnavailable(true) }
    return () => {
      target.removeEventListener('webglcontextrestored', restore)
      target.removeEventListener('webglcontextlost', lost)
      renderer.current?.dispose()
      renderer.current = undefined
    }
  }, [canvas, generation])

  useLayoutEffect(() => {
    renderer.current?.upload(mesh)
  }, [mesh, generation])

  useLayoutEffect(() => {
    const target = viewpoint(mode)
    const from = camera.current
    const changed = previousMode.current !== mode
    previousMode.current = mode
    if (changed && !reduced) {
      startPose.current = sculpture.current
      move.current = cameraMove({ ...from }, target, visible.current)
    } else {
      move.current = undefined
      camera.current = target
    }
    if (changed && mode === '实体') {
      progress.current = 1
      setRunning(false)
    }
  }, [mode, reduced])

  useLayoutEffect(() => {
    setPin(undefined)
    if (!total || cut || reduced || mode === '解剖' || mode === '俯视') {
      progress.current = 1
      setCursor(total - 1)
      setRunning(false)
    } else if (mode === '时间') {
      progress.current = 0
      setCursor(0)
      setRunning(true)
    } else if (progress.current === 1) setCursor(total - 1)
  }, [mesh, mode, total, cut, reduced])

  useLayoutEffect(() => {
    const target = canvas.current!, painter = renderer.current
    if (!painter || unavailable) return
    const duration = Math.min(7200, (forming ? 3200 : 2000) + total * 105)
    const guideLine = guide.current
    let id = 0
    let lastFraction = -1
    let last = performance.now()
    const start = last
    const update = (pick?: [number,number], advancing = false) => {
      const ratio = target.width / target.height
      const sx = Math.min(terrain ? .84 : .85, (terrain ? 1.07 : 1.03) / ratio) * (terrain && !total ? .59 : 1)
      const flight = move.current
      visible.current = forming ? formationAt(progress.current).progress : progress.current
      const targetPose = poseAt(mode, progress.current)
      sculpture.current = targetPose
      if (flight) {
        const { yaw, pitch, cut, t } = flight.sample()
        if (!flight.manual) Object.assign(camera.current, { yaw, pitch })
        camera.current.cut = cut
        if (!terrain) sculpture.current = blendPose(startPose.current, targetPose, t)
        if (progress.current === 1) visible.current = flight.start + (1 - flight.start) * t
        if (t === 1) move.current = undefined
      }
      const { yaw, pitch } = camera.current
      const pose = terrain ? undefined : sculpture.current
      const fraction = visible.current
      const wobble = reduced || !pose ? 0 : .18 * Math.sin(clock.current * .32) * (1 - pose.anatomy - pose.timeline)
      const rotation = rotate(yaw + wobble, pitch)
      const growth = fraction * total
      const step = Math.min(total - 1, Math.floor(growth))
      if (advancing && step !== displayed.current) setCursor(step)
      const active = items[step]
      const frame: Frame = {
        rotation, scale: [sx, sx * ratio], appearance, time: reduced ? 0 : clock.current, selected, pose,
        reveal: reduced ? 1 : 1 - Math.pow(1 - Math.min(1, (performance.now()-start)/470), 3),
        pointer: reduced ? [9,9] : [(pointer.current[0]*2 - 1)/sx, (1-pointer.current[1]*2)/(sx*ratio)],
        bands: cut ? layers.findIndex(d => d === layer) + 1 : layers.length, cut: camera.current.cut, growth,
        burst: !reduced && playing && (active?.level === '挑战' || active?.kind === '目标')
          ? Math.sin((growth % 1) * Math.PI) * Math.min(1, 16 / total) : 0
      }
      const hit = painter.draw(frame, pick)
      const anchor = mesh.anchors[displayed.current]
      const guideTarget = label.current
      if (anchor && guideTarget && guideLine && !cut && !playing && !flight && mode !== '解剖') {
        const [x, y] = project(anchor, frame)
        const left = target.offsetLeft + x * target.clientWidth
        const top = target.offsetTop + y * target.clientHeight
        const tx = guideTarget.offsetLeft-8, ty = guideTarget.offsetTop+12
        guideLine.setAttribute('d', 'M' + left + ',' + top +
          'L' + (tx-27) + ',' + ty + 'H' + tx)
      } else if (guideLine?.hasAttribute('d')) guideLine.removeAttribute('d')
      const position = Math.ceil(growth - 1e-8)
      if (ruler.current && ruler.current.valueAsNumber !== position) ruler.current.value = String(position)
      if (marker.current && fraction !== lastFraction) {
        marker.current.style.left = (100 * fraction) + '%'
        lastFraction = fraction
      }
      // The silver spine and bedrock are shared. Resolve those pixels to their nearest deposit.
      if (pick && hit === -1) {
        let nearest = -1, min = Infinity
        for (let i = 0; i < Math.ceil(growth); i++) {
          const [x, y] = project(mesh.anchors[i], frame)
          const distance = ((x-pick[0])*ratio)**2 + (y-pick[1])**2
          if (distance < min) { min = distance; nearest = i }
        }
        return nearest
      }
      return hit
    }
    renderNow.current = update
    const resize = () => {
      const dpr = Math.min(Math.max(devicePixelRatio, 1.1), 1.6)
      const width = Math.max(1, Math.round(target.clientWidth*dpr))
      const height = Math.max(1, Math.round(target.clientHeight*dpr))
      if (target.width === width && target.height === height) return
      target.width = width
      target.height = height
      update()
    }
    const tick = (now: number) => {
      if (!idle || now - start < 500) id = requestAnimationFrame(tick)
      // Follow the display cadence. A fixed minimum interval drops alternate frames at 60 Hz.
      if (document.hidden || now <= last) return
      const elapsed = Math.min(130, now-last)
      last = now
      clock.current += elapsed / 1000
      if (move.current) move.current.elapsed += elapsed
      if (playing) {
        progress.current = Math.min(1,progress.current + elapsed / duration)
        if (progress.current === 1) setRunning(false)
      }
      update(undefined, playing)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(target)
    update()
    if ((!idle && (playing || !reduced)) || (selected >= 0 && !reduced)) id = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(id)
      observer.disconnect()
      renderNow.current = undefined
    }
  }, [appearance, canvas, cut, forming, generation, idle, items, layer, layers, mesh, mode,
    playing, reduced, selected, terrain, total, unavailable])

  function scrub(n: number) {
    setRunning(false)
    setPin(undefined)
    progress.current = forming && n > 0 ? firstRecord + (1 - firstRecord) * (n / total) : n / total
    if (move.current) move.current.start = progress.current
    setCursor(n - 1)
    displayed.current = n - 1
    renderNow.current?.()
  }
  function toggle() {
    setPin(undefined)
    if (!running && progress.current === 1) {
      progress.current = 0
      setCursor(0)
    }
    setRunning(!running)
  }
  function rotateBy(dx: number, dy: number) {
    if (move.current) move.current.manual = true
    camera.current.yaw += dx
    if (dy) camera.current.pitch = Math.min(1.57, Math.max(terrain ? .08 : -1.57, camera.current.pitch + dy))
    if (reduced || idle) renderNow.current?.()
  }
  return <>
    <canvas ref={canvas} className="art-canvas" data-empty={!total} aria-label={terrain ? '时间地质三维地形' : '自演化数字造物'}
      title={total ? '拖动旋转，点击结构查看完成记录' : '拖动旋转'} tabIndex={0}
      onKeyDown={event => {
        if (event.key === 'Enter' && current) inspect(current)
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          rotateBy(event.key === 'ArrowLeft' ? -.14 : .14, 0)
        }
      }}
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, y: event.clientY, moved: false }
      }}
      onPointerMove={event => {
        const p = drag.current
        if (p) {
          const dx = event.clientX - p.x, dy = event.clientY - p.y
          if (!p.moved && Math.abs(dx)+Math.abs(dy) < 4) return
          p.moved = true
          p.x = event.clientX
          p.y = event.clientY
          rotateBy(dx * .009, dy * .009)
        } else pointer.current = [event.nativeEvent.offsetX / event.currentTarget.clientWidth,
          event.nativeEvent.offsetY / event.currentTarget.clientHeight]
      }}
      onPointerUp={event => {
        const p = drag.current
        drag.current = undefined
        if (!p || p.moved || !total) return
        const rect = event.currentTarget.getBoundingClientRect()
        const hit = renderNow.current?.([(event.clientX-rect.left)/rect.width, (event.clientY-rect.top)/rect.height])
        if (hit !== undefined && items[hit]) { setPin(items[hit].id); inspect(items[hit]) }
      }}
      onPointerCancel={() => { drag.current = undefined }}
      onPointerLeave={() => { pointer.current = [9,9] }} />
    <svg className="art-guide" aria-hidden="true">
      <defs><marker id="art-dot" markerWidth="9" markerHeight="9" refX="4" refY="4">
        <circle cx="4" cy="4" r="3.6" fill="white"/></marker></defs>
      <path ref={guide} fill="none" stroke="#fff" strokeOpacity=".75" markerStart="url(#art-dot)"
        strokeWidth="1" strokeLinecap="round" />
    </svg>
    {unavailable && <div role="alert" className="art-empty">三维画布暂不可用，可从完成记录查阅。</div>}
    {!total && !unavailable && <div className="art-empty">{empty}<button onClick={onEmpty}>{emptyButton}</button></div>}
    {current && mode !== '解剖' && <button className="art-label" ref={label} title={current.title} onClick={() => inspect(current)}>
      <span>{current.title}</span><time>{completionDate(current)}</time>
    </button>}
    {mode === '解剖' && total > 0 && <div className="art-analysis">
      <div>{categories.map((name, i) => <span key={name} style={{color: appearance.colors[i]}}>
        {name} {items.filter(r => r.category === name).length}　</span>)}</div>
      <div>{levels.map(l => l + ' ' + items.filter(r => r.level === l).length).join('　')}
        {goalRate !== undefined && '　全部目标完成率 ' + goalRate + '%'}</div>
    </div>}
    {cut && layer && <div className="art-slice">
      <select aria-label="选择地层日期" value={layer.date} onChange={e => setDay(e.target.value)}>
        {layers.map(l => <option key={l.date}>{l.date}</option>)}
      </select>
      <button onClick={() => setSliceList(true)}>本层 {layer.end - layer.start} 件</button>
      {sliceList && <Sheet title={layer.date} close={() => setSliceList(false)}>
        <RecordList rows={rows.slice(layer.start, layer.end)} open={row => { setSliceList(false); inspect(row) }} />
      </Sheet>}
    </div>}
    {total > 0 && <footer className="art-player">
      <button onClick={toggle}><Icon name={running ? 'pause' : 'play'} />
        {running ? '暂停' : progress.current < 1 ? '继续' : '回放'}</button>
      <time>{completionDate(items[0])}</time>
      <div className="art-ruler"><i ref={marker} />
        <input ref={ruler} type="range" min={0} max={total} step={1} defaultValue={total}
          aria-label="完成时间轴" aria-valuetext={current ? completionDate(current,true) + ' ' + current.title : ''}
          onChange={e => scrub(Number(e.target.value))} />
      </div>
      <time>{completionDate(items[total - 1])}</time>
    </footer>}
  </>
}
