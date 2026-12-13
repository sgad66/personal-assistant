import { useCallback, useEffect, useRef, useState } from 'react'
import type { GatherAction, GatherDraft, GatherPlan, GatherSession, GatherView } from '@shared/gather'
import './gather.css'

function nextDay(days: number): string {
  const time = new Date()
  time.setDate(time.getDate() + days)
  time.setHours(18, 0, 0, 0)
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function dateText(time: number): string {
  return new Date(time).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
  })
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method .*?: Error: /, '') : '读取邀请失败，请重试。'
}

type VenueField = { name: string; cost: string; description: string }
const emptyVenue: VenueField = { name: '', cost: '', description: '' }

function GatherForm({ addresses, pending, start }: {
  addresses: string[]
  pending: boolean
  start: (address: string, draft: GatherDraft) => void
}) {
  const [title, setTitle] = useState('')
  const [duration, setDuration] = useState('90')
  const [slots, setSlots] = useState(() => [nextDay(1), nextDay(2)])
  const [venues, setVenues] = useState([emptyVenue, emptyVenue])
  const [address, setAddress] = useState(addresses[0])
  function sample() {
    setTitle('朋友聚餐')
    setVenues([
      { name: '南门小馆', cost: '48', description: '江浙菜，有素食' },
      { name: '湖边食堂', cost: '32', description: '简餐，可选不辣' },
      { name: '西街火锅', cost: '75', description: '牛油锅底，偏辣' }
    ])
  }
  function changeVenue(index: number, patch: Partial<VenueField>) {
    setVenues(list => list.map((venue, i) => index === i ? { ...venue, ...patch } : venue))
  }
  return (
    <form className="gather-stack" onSubmit={event => {
      event.preventDefault()
      start(address, {
        title, duration: Number(duration), slots: slots.map(slot => new Date(slot).getTime()),
        venues: venues.map(v => ({ ...v, cost: Number(v.cost), description: v.description.trim() }))
      })
    }}>
      <div className="gather-line">
        <h3>发起活动</h3>
        <button type="button" className="btn btn-ghost btn-sm" onClick={sample}
          disabled={!!title || venues.some(v => v.name || v.description || v.cost)}>填入聚餐示例</button>
      </div>
      <p>列出备选时间和地点，朋友通过链接填写预算、偏好和预计通勤。助手会避开你的日程冲突，推荐最多三个大家都能参加的方案。</p>
      <div className="gather-base">
        <label>活动名称<input required maxLength={50} placeholder="如周末聚餐" value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label>时长（分钟）<input required type="number" min={15} max={1440} value={duration} onChange={e => setDuration(e.target.value)} /></label>
      </div>
      <section className="gather-stack">
        <div className="gather-line">
          <h4>候选时间</h4>
          <button type="button" className="btn btn-quiet btn-sm" disabled={slots.length >= 8}
            onClick={() => setSlots([...slots, ''])}>＋ 添加时间</button>
        </div>
        <div className="gather-times">
          {slots.map((slot, index) => <div className="gather-actions" key={index}>
            <input aria-label={'候选时间 ' + (index + 1)} type="datetime-local" required value={slot}
              onChange={e => setSlots(slots.map((t, i) => i === index ? e.target.value : t))} />
            {slots.length > 1 && <button type="button" className="btn btn-quiet btn-sm" aria-label={'移除时间 ' + (index + 1)}
              onClick={() => setSlots(slots.filter((_, i) => i !== index))}>移除</button>}
          </div>)}
        </div>
      </section>
      <section className="gather-stack">
        <div className="gather-line">
          <h4>地点和人均费用</h4>
          <button type="button" className="btn btn-quiet btn-sm" disabled={venues.length >= 6}
            onClick={() => setVenues([...venues, emptyVenue])}>＋ 添加地点</button>
        </div>
        {venues.map((venue, i) => <div key={i} className="gather-venue">
          <input aria-label={'地点 ' + (i + 1)} placeholder="地点名称" required maxLength={80}
            value={venue.name} onChange={e => changeVenue(i, { name: e.target.value })} />
          <input aria-label={'人均费用 ' + (i + 1)} placeholder="元/人" type="number" min={0} max={100000} required
            value={venue.cost} onChange={e => changeVenue(i, { cost: e.target.value })} />
          <input aria-label={'地点说明 ' + (i + 1)} placeholder="特色、食材或交通" maxLength={80}
            value={venue.description} onChange={e => changeVenue(i, { description: e.target.value })} />
          {venues.length > 1 && <button type="button" className="btn btn-quiet btn-sm" aria-label={'移除地点 ' + (i + 1)}
            onClick={() => setVenues(venues.filter((_, j) => j !== i))}>移除</button>}
        </div>)}
      </section>
      <section className="gather-box gather-stack">
        <label>谁可以打开链接
          <select value={address} onChange={e => setAddress(e.target.value)}>
            {addresses.map(ip => <option key={ip} value={ip}>
              {ip === '127.0.0.1' ? '仅本机 · 试用' : '同一局域网 · ' + ip}
            </option>)}
          </select>
        </label>
        <p>点击后在本机临时开启网页，拿到链接的人可查看活动和提交偏好。使用明文 HTTP，请仅在可信网络分享。退出应用、关闭邀请或 24 小时后链接失效，回复随即清除。</p>
        <div className="gather-actions">
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? '正在生成…' : '生成邀请链接'}</button>
          <small>朋友用浏览器填写，无需安装应用。</small>
        </div>
      </section>
    </form>
  )
}

function Plan({ plan, draft }: { plan: GatherPlan; draft: GatherDraft }) {
  const venue = draft.venues[plan.venue]
  return <>
    <div className="gather-line"><strong>{venue.name}</strong><b>¥{venue.cost} / 人</b></div>
    <div>{dateText(draft.slots[plan.slot])} · {draft.duration} 分钟</div>
    {venue.description && <p>{venue.description}</p>}
    <p>{plan.likedBy.length ? plan.likedBy.join('、') + ' 喜欢这里' : '大家都能接受'}</p>
    <p>自报通勤 · {plan.travel.map(t => t.alias + ' ' + t.minutes + ' 分钟').join('，')}</p>
  </>
}

function Invite({ session: s, run, pending }: { session: GatherSession; run: (action: GatherAction) => void; pending: boolean }) {
  const [review, setReview] = useState<{ plan: GatherPlan; revision: number }>()
  const [closing, setClosing] = useState(false)
  const [message, setMessage] = useState('')
  const selected = review?.revision === s.revision &&
    s.plans.find(p => p.slot === review.plan.slot && p.venue === review.plan.venue)
  async function copy() {
    try { await navigator.clipboard.writeText(s.url); setMessage('链接已复制') }
    catch { setMessage('请选中上方链接手动复制。') }
  }
  async function open() {
    try {
      const result = await window.pa.desktop.openExternal(s.url)
      setMessage(result.opened ? '' : '请复制链接到浏览器打开。')
    } catch { setMessage('请复制链接到浏览器打开。') }
  }
  return <div className="gather-stack">
    <div className="gather-line">
      <h3>{s.draft.title}</h3>
      <button className="btn btn-ghost btn-sm" onClick={() => setClosing(true)}>关闭邀请</button>
    </div>
    {closing && <section className="gather-box gather-stack" aria-label="关闭邀请确认">
      <strong>关闭后链接和订阅失效，所有回复将被清除。已添加的日程会保留。</strong>
      <div className="gather-actions">
        <button className="btn btn-danger" disabled={pending} onClick={() => run({ type: 'stop', sessionId: s.sessionId })}>确认关闭</button>
        <button className="btn btn-ghost" onClick={() => setClosing(false)}>取消</button>
      </div>
    </section>}
    <div className="gather-share gather-box">
      {!s.url.startsWith('http://127.') && <img src={s.qr} alt="扫描打开邀请" width="128" height="128" />}
      <div className="gather-stack">
        <p>{s.url.startsWith('http://127.') ? '仅本机浏览器可用' : '同一局域网扫码或打开链接'} · 最晚于 {dateText(s.expiresAt)} 关闭</p>
        <input readOnly aria-label="邀请链接" value={s.url} onFocus={event => event.currentTarget.select()} />
        <div className="gather-actions">
          <button className="btn btn-primary btn-sm" onClick={copy}>复制链接</button>
          <button className="btn btn-ghost btn-sm" onClick={open}>{s.confirmed ? '打开定稿页' : '我也填写'}</button>
          <small role="status">{message}</small>
        </div>
      </div>
    </div>
    {!s.confirmed && <details className="gather-box">
      <summary>查看邀请内容 · {s.draft.duration} 分钟</summary>
      <p>{s.draft.slots.map(dateText).join('、')}</p>
      {s.draft.venues.map(v => <p key={v.name}>{v.name} · ¥{v.cost} / 人{v.description && ' · ' + v.description}</p>)}
    </details>}
    {s.confirmed ? <section className="gather-box gather-stack">
      <h4>已定稿并添加到我的日程</h4>
      <Plan plan={s.confirmed} draft={s.draft} />
      <p>请保持应用和邀请开启。朋友可从原链接加入日历，订阅者按日历的刷新周期获取定稿。之后手动改动个人日程不会更新本次定稿。</p>
    </section> : <>
      <h4>已收到 {s.responses.length} 份回复</h4>
      {s.responses.length > 0 && <div>{s.responses.join('、')}</div>}
      <p>{s.reason}</p>
      {review && !selected && <p role="status">回复或方案有变化，请重新选择。</p>}
      {selected ? <section className="gather-box gather-stack" aria-label="定稿确认">
        <h4>确认「{s.draft.title}」的最终方案</h4>
        <Plan plan={selected} draft={s.draft} />
        <p>定稿后将停止接收回复，写入你的日程，并向持有链接的人公布时间、地点和费用。不会下单或付款。</p>
        <div className="gather-actions">
          <button className="btn btn-primary" disabled={pending} onClick={() => run({
            type: 'confirm', sessionId: s.sessionId, revision: s.revision, slot: selected.slot, venue: selected.venue
          })}>确认定稿并添加日程</button>
          <button className="btn btn-ghost" onClick={() => setReview(undefined)}>返回方案</button>
        </div>
      </section> : <div className="gather-options">
        {s.plans.map(plan => <div className="gather-stack gather-box" key={plan.slot + '-' + plan.venue}>
          <Plan plan={plan} draft={s.draft} />
          <button className="btn btn-ghost" onClick={() => setReview({ plan, revision: s.revision })}>选择此方案</button>
        </div>)}
      </div>}
    </>}
  </div>
}

export function GatherPanel() {
  const [view, setView] = useState<GatherView>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  const mutating = useRef(false)
  const run = useCallback(async (action: GatherAction) => {
    if (mutating.current) return
    const version = ++request.current
    const update = action.type !== 'view'
    if (update) {
      mutating.current = true
      setPending(true)
      setError('')
    }
    try {
      const data = await window.pa.gather(action)
      if (request.current === version) setView(data)
    } catch (err) {
      if (request.current === version) setError(errorMessage(err))
    } finally {
      if (update) {
        mutating.current = false
        setPending(false)
      }
    }
  }, [])
  useEffect(() => {
    void run({ type: 'view' })
    return () => { request.current++ }
  }, [run])
  useEffect(() => {
    if (!view?.session || pending) return
    const timer = window.setInterval(() => {
      if (!document.hidden) void run({ type: 'view' })
    }, 3000)
    return () => window.clearInterval(timer)
  }, [pending, view?.session?.sessionId, run])
  return <div className="gather-panel">
    {view?.session ? <Invite key={view.session.sessionId} session={view.session} pending={pending} run={run} />
      : view ? <GatherForm addresses={view.addresses} pending={pending}
          start={(address, draft) => void run({ type: 'start', address, draft })} />
        : !error && <p>正在检查邀请…</p>}
    {error && <div role="alert" className="gather-actions">
      {error}<button className="btn btn-ghost btn-sm" disabled={pending} onClick={() => {
        setError('')
        void run({ type: 'view' })
      }}>刷新</button>
    </div>}
  </div>
}
