import { useState } from 'react'
import { formatTime, MINUTE_MS } from '@shared/time-kit'
import { planTrip, type AgendaItem, type Route, type Errand } from '@shared/context/travel'
import Icon from '../components/Icon'
import AssignmentTodos from '../components/home/AssignmentTodos'
import { useNavigationStore } from '../stores/navigation-store'
import { useScheduleStore } from '../stores/schedule-store'
import { AmapControls } from './AmapControls'
import { dateTime, destinations, nextTrip, readRoutes, readableError, replaceRoute, sampleDay, useAgenda, useErrands } from './planner'

function RouteEditor({ destination, route, tasks, save }: {
  destination: string
  route?: Route
  tasks: Errand[]
  save: (value?: Route) => void
}) {
  const [origin, setOrigin] = useState(route?.origin ?? '')
  const [via, setVia] = useState(route?.stops.map(s => s.name).join('、') ?? '')
  const [minutes, setMinutes] = useState(String(route?.minutes ?? 12))
  const [city, setCity] = useState('')
  const [map, setMap] = useState(route?.source === 'amap')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const places = Array.from(new Set(via.split(/[、,，\n]/).map(s => s.trim()).filter(Boolean)))
  const hints = Array.from(new Set(tasks.filter(t => !t.done && t.location).map(t => t.location!)))
    .filter(name => !places.includes(name) && name !== destination && name !== origin.trim())

  async function submit() {
    if (busy) return
    if (!origin.trim() || places.length > 8 || places.some(s => s.length > 100)) {
      setError('请检查起点，并填写最多 8 个地点，每个不超过 100 字。')
      return
    }
    setBusy(true)
    setError('')
    try {
      const ends = { origin: origin.trim(), destination }
      const value: Route = map ? await window.pa.schedule.route({ ...ends, city: city.trim(), places }) : {
        ...ends, minutes: Number(minutes), source: 'manual',
        stops: places.map((name, index) => ({ name, position: (index + 1) / (places.length + 1), meters: 0 }))
      }
      save(value)
    } catch (err) {
      setError(readableError(err))
    } finally {
      setBusy(false)
    }
  }

  return <form className="ctx-card" onSubmit={e => {
    e.preventDefault()
    // Only the explicit consent button may send places to Amap.
    if (!map) void submit()
  }}>
    <div className="ctx-row"><h3>常用路线</h3>
      {route && <button className="ctx-link" type="button" disabled={busy} onClick={() => {
        try { save() } catch (err) { setError(readableError(err)) }
      }}>移除此路线</button>}</div>
    <fieldset className="ctx-stack" disabled={busy}>
      <div className="ctx-choice">
        <button type="button" aria-pressed={!map} onClick={() => { setMap(false); setError('') }}>手填路线</button>
        <button type="button" aria-pressed={map} onClick={() => { setMap(true); setError('') }}>高德步行</button>
      </div>
      <div className="ctx-pair">
        <label>从哪里出发<input maxLength={100} required placeholder="宿舍" value={origin} onChange={e => setOrigin(e.target.value)} /></label>
        <label>目的地<input value={destination} disabled /></label>
      </div>
      <label>{map ? '待查地点' : '沿途经过（按顺序）'}
        <input placeholder="南门驿站、打印店" value={via} maxLength={810} onChange={e => setVia(e.target.value)} />
      </label>
      {!!hints.length && <div className="ctx-actions">
        {hints.slice(0, 8).map(name => <button className="ctx-chip" type="button" key={name}
          onClick={() => setVia([...places, name].join('、'))}>＋ {name}</button>)}
      </div>}
      {map ? <>
        <label>所在城市<input required placeholder="北京市" maxLength={60} value={city} onChange={e => setCity(e.target.value)} /></label>
        <AmapControls setError={setError}>
          <button className="btn btn-primary" type="button" disabled={!origin.trim() || !city.trim() || busy} onClick={() => void submit()}>
            {busy ? '正在规划…' : '同意查询并保存路线'}
          </button>
        </AmapControls>
      </> : <>
        <label>直接步行时间（分钟）<input type="number" min={1} max={240} value={minutes} required onChange={e => setMinutes(e.target.value)} /></label>
        <p>途经地点用顿号分隔，视为就在路上。保存后，去同一目的地时会自动复用。</p>
        <button className="btn btn-primary" type="submit" disabled={!origin.trim() || busy}>保存路线</button>
      </>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </form>
}

function TimeBreakdown({ plan, route, start }: { plan: ReturnType<typeof planTrip>; route: Route; start: number }) {
  const walk = route.minutes
  const stay = plan.visits.reduce((total, visit) => total + visit.stay, 0)
  const detour = plan.extra - stay
  const total = walk + plan.extra
  const items = [['步行', walk], ['绕行', detour], ['办理', stay]] as const
  return <section className="ctx-card">
    <div className="ctx-row"><h3>出发时间对比</h3><span>直达 {formatTime(start - walk * MINUTE_MS)}</span></div>
    <div className="ctx-bars" aria-hidden="true">
      <div><span style={{ width: (walk / total) * 100 + '%' }} /></div>
      <div>{items.map(([name, n]) => <span key={name} style={{ width: (n / total) * 100 + '%' }} />)}</div>
    </div>
    <div className="ctx-row ctx-times">{items.map(([name, n]) => <span key={name}>{name} {n} 分钟</span>)}</div>
    <small>本次可用 {plan.available} 分钟，走完全程需 {total} 分钟。{route.source === 'amap' && '绕行按步行往返估算，实际路况可能不同。'}</small>
  </section>
}

function Itinerary({ route, anchor, plan, demo }: {
  route: Route; anchor: AgendaItem; plan: ReturnType<typeof planTrip>; demo: boolean
}) {
  const [review, setReview] = useState('')
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')
  const { visits, depart, extra, skipped, booked, available } = plan
  const errands = visits.flatMap(s => s.errands.map(e => ({ id: e.id, title: e.title, location: s.name })))
  const booking = { origin: route.origin, depart, errands, anchor: {
    eventId: anchor.eventId, title: anchor.title, location: anchor.location!, startAt: anchor.startAt
  } }
  const signature = JSON.stringify(booking)
  async function book() {
    if (review !== signature || demo || busy) return
    setBusy(true)
    try {
      await window.pa.schedule.bookTrip(booking)
      setInfo('已加入日程。办完后，请在待办清单勾选完成。')
    } catch (err) { setInfo(readableError(err)) }
    finally { setBusy(false); setReview('') }
  }

  return <section className="ctx-card ctx-plan" aria-label="顺路方案">
    <div className="ctx-row"><h3>{demo ? '校园示例' : '建议出发时间'}</h3><small>{route.source === 'amap' ? '高德步行 · 已保存' : '手填路线 · 离线估算'}</small></div>
    {booked ? <h2>这趟行程已安排</h2> : visits.length ? <>
      <div className="ctx-hero"><strong>{formatTime(depart)}</strong><span>出发</span></div>
      <p>提前 <b>{extra} 分钟</b>，路上可以办 <b>{errands.length} 件事</b>。直接步行 {route.minutes} 分钟，全程约 {route.minutes + extra} 分钟。</p>
      <ol className="ctx-line">
        <li><strong>{route.origin}</strong><small>{dateTime(depart)} 出发</small></li>
        {visits.map((visit, i) => <li key={i}>
          <strong>{visit.name}</strong>
          <small>{visit.errands.map(e => e.title).join('、')} · 办理 {visit.stay} 分钟</small>
          {visit.detour > 0 && <small>偏离路线约 {visit.meters} 米，往返约 {visit.detour} 分钟</small>}
        </li>)}
        <li><strong>{route.destination} · {anchor.title}</strong><small>{dateTime(anchor.startAt)} 开始</small></li>
      </ol>
      {!demo && (review === signature ? <section className="ctx-review" aria-label="确认出发安排">
        <h3>添加这段出发安排？</h3>
        <p>{dateTime(depart)} 至 {dateTime(anchor.startAt)}，新建一条含以上清单和提醒的日程。「{anchor.title}」时间保持不变。</p>
        <div className="ctx-actions">
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void book()}>确认加入日程</button>
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setReview('')}>取消</button>
        </div>
      </section> : <button className="btn btn-primary" onClick={() => { setInfo(''); setReview(signature) }}>安排出发提醒</button>)}
    </> : <p>{available < route.minutes ? '当前空档连直接步行都不够，请检查上一项日程或换一种出行方式。' :
      '暂时没有顺路待办。把下方待办的地点填成沿途地点，即可参与匹配。'}</p>}
    {info && <p role="status">{info}</p>}
    {!booked && skipped.length > 0 && <details><summary>未安排 {skipped.length} 项</summary>
      {skipped.map(({ task, reason }) => <p key={task.id}>{task.title} · {reason}</p>)}</details>}
    {!booked && <details><summary>怎么算的？</summary>
      <p>先扣除已有日程，按截止顺序尝试待办，保留 1 分钟确认时间。高德路线取 200 米内的地点，绕行按每分钟 75 米估算。同一站只算一次绕行，单趟最多 20 件，额外用时不超过 2 小时。</p>
    </details>}
  </section>
}

export function TripPanel() {
  const { now, agenda, loaded, error } = useAgenda()
  const tasks = useErrands()
  const [routes, setRoutes] = useState(readRoutes)
  const [example] = useState(() => sampleDay(Date.now()))
  const [demo, setDemo] = useState(false)
  const [selected, setSelected] = useState('')
  const [editing, setEditing] = useState('')
  const [routeError, setRouteError] = useState('')
  const choices = destinations(agenda, now)
  const next = nextTrip(agenda, now, tasks, routes)
  const anchor = demo ? example.agenda[0] : choices.find(c => c.eventId === selected) ?? next?.anchor ?? choices[0]
  const route = demo ? example.route : routes.find(r => r.destination === anchor?.location)
  const plan = route && anchor ? planTrip(anchor, demo ? example.agenda : agenda, demo ? example.tasks : tasks, route,
    demo ? example.agenda[0].startAt - 50 * MINUTE_MS : now) : undefined
  const trips = agenda.filter(e => e.tripFor && e.endAt > now)
  const navigate = useNavigationStore(s => s.navigate)
  return <div className="ctx-stack">
    <div className="ctx-row">
      <h2>顺路任务链</h2>
      <button className="ctx-link" onClick={() => setDemo(!demo)}>{demo ? '退出示例' : '查看校园示例'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {demo && <p className="ctx-hint">演示数据仅供预览，不会写入个人日程。</p>}
    {!loaded && !error && !demo && <p>正在读取近期日程…</p>}
    {anchor ? <div className="ctx-grid">
      <div className="ctx-stack">
        {!demo && <section className="ctx-card">
          <label>目的日程 · 本周与下周的固定安排
            <select value={anchor.eventId} onChange={e => { setSelected(e.target.value); setEditing('') }}>
              {choices.map(c => <option key={c.eventId} value={c.eventId}>{dateTime(c.startAt)}　{c.title} · {c.location}</option>)}
            </select>
          </label>
          {route && editing !== anchor.eventId && <>
            <p>{route.origin} → {[...route.stops].sort((a, b) => a.position - b.position).map(s => s.name + ' → ')}{route.destination}</p>
            <button className="ctx-link" onClick={() => setEditing(anchor.eventId)}>编辑路线</button>
          </>}
        </section>}
        {route && plan && !plan.booked && !!plan.visits.length && editing !== anchor.eventId &&
          <TimeBreakdown route={route} plan={plan} start={anchor.startAt} />}
        {demo ? <section className="ctx-card">
          <h3>前往教三楼</h3><p>从宿舍到教三楼步行 12 分钟。南门驿站距路线约 60 米，打印店就在路边。</p>
          <p>两处办事共 7 分钟，加上往返驿站的 2 分钟，比平时早 9 分钟出发就能赶上课。</p>
          <button className="ctx-link" onClick={() => setDemo(false)}>用我的待办规划</button>
        </section> : (!route || editing === anchor.eventId) && <RouteEditor key={anchor.eventId} destination={anchor.location!} route={route} tasks={tasks}
          save={value => { setRoutes(replaceRoute(anchor.location!, value)); setEditing(''); setSelected(anchor.eventId) }} />}
      </div>
      {route && plan ? <Itinerary key={anchor.eventId} route={route} anchor={anchor} plan={plan} demo={demo} /> :
        <section className="ctx-card ctx-plan"><h3>去{anchor.location}的路上</h3>
          <p>填好起点和途经地点，就能看到提前多久出门、能办哪些事。出发前 45 分钟内，首页也会显示可行的建议。</p>
          <p>可在下面直接记下「去南门驿站取快递」或「打印资料」，再核对地点和办理时长。</p>
        </section>}
    </div> : loaded && <section className="ctx-card ctx-plan">
      <h3><Icon name="pin" />先选一个要去的地方</h3>
      <p>本周和下周还没有带地点的固定日程。先给上课、聚餐等日程填上地点，或先把要顺手办的事记在下方。</p>
      <button className="btn btn-primary btn-sm" onClick={() => navigate('week')}>去日程添加地点</button>
    </section>}
    {!demo && !!trips.length && <section className="ctx-card">
      <h3>已安排的出发清单</h3>
      {trips.map(t => {
        const parent = agenda.find(e => e.eventId === t.tripFor)
        return <div key={t.eventId} className="ctx-row">
          <div><strong>{t.title}</strong><small>{dateTime(t.startAt)} → {formatTime(t.endAt)}</small>
            {parent?.startAt !== t.endAt && <p role="alert">目的日程已变动，请核对这条出发提醒。</p>}
          </div>
          <button className="ctx-link" onClick={() => void useScheduleStore.getState().openDetail(t.eventId, true)}>查看清单与来源</button>
        </div>
      })}
    </section>}
    {!demo && <div className="ctx-card ctx-tasks"><AssignmentTodos embedded now={now} /></div>}
    {!demo && !!routes.length && <details className="ctx-card"><summary>已存常用路线 · {routes.length}</summary>
      {routes.map(r => <div className="ctx-row" key={r.destination}><span>{r.origin} → {r.destination} · {r.minutes} 分钟</span>
        <button className="ctx-link" onClick={() => {
          try { setRoutes(replaceRoute(r.destination)); setRouteError('') }
          catch (error) { setRouteError(readableError(error)) }
        }}>移除</button></div>)}
      {routeError && <p role="alert">{routeError}</p>}
    </details>}
  </div>
}
