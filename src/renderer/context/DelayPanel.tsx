import { useEffect, useState } from 'react'
import { causeLabels, delayPlan, extractDelay, mobilityLabels, type AgendaItem, type Cause, type DraftRequest } from '@shared/context/travel'
import type { Mobility } from '@shared/domain/types'
import { formatTime, isSameDay, MINUTE_MS } from '@shared/time-kit'
import Icon from '../components/Icon'
import { useNavigationStore } from '../stores/navigation-store'
import { dateTime, readableError, sampleDay, useAgenda } from './planner'

const transport = {
  traffic: '堵车时可优先看地铁班次，比较到站步行和剩余车程，再决定是否换乘。',
  rain: '暴雨时优先考虑有遮蔽的公共交通，避开积水路段。若无法安全出行，可先联系对方改为线上。',
  late: '短距离可比较步行和骑行时间，长距离优先看直达公交或地铁。'
}

function MobilityEditor({ event }: { event: AgendaItem }) {
  const current = event.mobility ?? 'fixed'
  const [choice, choose] = useState<Mobility>(current)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function apply() {
    setBusy(true)
    setError('')
    try {
      await window.pa.schedule.update({ eventId: event.eventId, mobility: choice })
    } catch (err) { setError(readableError(err)) }
    finally { setBusy(false) }
  }
  return <li className="ctx-mobility">
    <div><strong>{event.title}</strong><small>{dateTime(event.startAt)}</small></div>
    <select aria-label={event.title + '的调整权限'} disabled={busy} value={choice} onChange={e => choose(e.target.value as Mobility)}>
      {Object.entries(mobilityLabels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
    {choice !== current && <div className="ctx-actions">
      <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void apply()}>确认标记</button>
      <button className="ctx-link" disabled={busy} onClick={() => choose(current)}>取消</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </li>
}

function Report({ cause, minutes, incoming, demo }: DraftRequest & { demo: boolean }) {
  const [text, setText] = useState(incoming ? '收到，我按晚到 ' + minutes + ' 分钟调整一下安排。路上注意安全！' :
    '抱歉，路上遇到' + causeLabels[cause] + '，我预计会晚到 ' + minutes + ' 分钟。有变化我再告诉你。')
  const [friends, setFriends] = useState<{ name: string; id: string }[]>([])
  const [peer, setPeer] = useState('')
  const [review, setReview] = useState(false)
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    if (demo || !window.pa.social) return
    let live = true
    void window.pa.social({ op: 'view' }).then(view => {
      if (live && view.online) setFriends(view.friends.map(f => ({ id: f.pubkey, name: f.remark || f.nickname })))
    }).catch(() => { if (live) setInfo('好友列表不可用，仍可复制草稿。') })
    return () => { live = false }
  }, [demo])

  async function act(kind: 'copy' | 'send' | 'draft') {
    if (demo || busy) return
    setBusy(true)
    setInfo('')
    try {
      if (kind === 'copy') {
        await navigator.clipboard.writeText(text.trim())
        setInfo('已复制，尚未发送。')
      } else if (kind === 'draft') {
        setText(await window.pa.schedule.draft({ cause, minutes, incoming }))
        setInfo('已生成新草稿，请核对原因和时间。')
      } else if (peer && review && !sent) {
        await window.pa.social({ op: 'send', peer, draft: { type: 'chat', payload: { text: text.trim() } } })
        setSent(true)
        setReview(false)
        setInfo('已交给好友互联发送，可在好友页查看投递状态。')
      }
    } catch (err) { setInfo(readableError(err)) }
    finally { setBusy(false) }
  }
  return <section className="ctx-card">
    <h3><Icon name="bubble" size={18} />同行报备</h3>
    <textarea aria-label="报备草稿" rows={3} disabled={busy || review || sent || demo} value={text} maxLength={500}
      onChange={e => setText(e.target.value)} />
    {!demo && !sent && !review && <>
      <div className="ctx-actions">
        <button className="btn btn-secondary btn-sm" disabled={busy || !text.trim()} onClick={() => void act('copy')}>复制草稿</button>
        <button className="ctx-link" disabled={busy} onClick={() => void act('draft')}>AI 润色</button>
      </div>
      <small>润色只提供延误原因、时长和报备方向。</small>
      {friends.length ? <>
        <label>发送给<select value={peer} onChange={e => setPeer(e.target.value)}>
          <option value="">选择同行好友</option>
          {friends.map(f => <option key={f.id} value={f.id}>{f.name} · {f.id.slice(-6)}</option>)}
        </select></label>
        <button className="btn btn-primary btn-sm" disabled={busy || !peer || !text.trim()} onClick={() => setReview(true)}>核对后发送</button>
      </> : <small>开启好友互联并添加好友后，可在这里确认发送。</small>}
    </>}
    {review && <div className="ctx-review">
      <strong>向 {friends.find(f => f.id === peer)?.name} · {peer.slice(-6)} 发送这条消息？</strong>
      <p>{text}</p>
      <div className="ctx-actions">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void act('send')}>确认发送</button>
        <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setReview(false)}>返回编辑</button>
      </div>
    </div>}
    {info && <p role="status">{info}</p>}
  </section>
}

function range(start: number, end: number) {
  return dateTime(start) + ' – ' + (isSameDay(start, end) ? formatTime(end) : dateTime(end))
}

export function DelayPanel() {
  const hint = useNavigationStore(s => s.delayHint)
  const { now, agenda, error, loaded } = useAgenda()
  const [demo, setDemo] = useState(false)
  const [example] = useState(() => sampleDay(Date.now()))
  const [selected, setSelected] = useState('')
  const [cause, setCause] = useState<Cause>(hint?.cause ?? 'traffic')
  const [minutes, setMinutes] = useState(String(hint?.minutes ?? 20))
  const [incoming, setIncoming] = useState(!!hint?.incoming)
  const [review, setReview] = useState('')
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')
  const [applied, setApplied] = useState(false)
  const [message, setMessage] = useState('')
  const clock = demo ? example.agenda[0].startAt - 50 * MINUTE_MS : now
  const events = demo ? example.agenda : agenda
  const choices = events.filter(e => e.endAt > clock && !e.isDeadlineOnly)
  const anchor = choices.find(e => e.eventId === selected) ?? choices[0]
  const plan = anchor && delayPlan(events, anchor.eventId, Number(minutes), clock)
  const navigate = useNavigationStore(s => s.navigate)
  function reset() {
    setReview('')
    setInfo('')
    setApplied(false)
  }
  function simulate(kind: Cause, value: string) {
    reset()
    setIncoming(false)
    setCause(kind)
    setMinutes(value)
  }
  function fromText() {
    const match = extractDelay(message)
    if (!match) {
      setInfo('没有识别出延误时长，请直接填写分钟数。')
      return
    }
    simulate(match.cause, String(match.minutes))
    setMessage('')
  }
  async function apply() {
    if (demo || !plan || !anchor || review !== plan.fingerprint || busy || applied) return
    setBusy(true)
    try {
      await window.pa.schedule.delay({ anchorId: anchor.eventId, minutes: Number(minutes), fingerprint: plan.fingerprint })
      setApplied(true)
      setInfo('已顺延 ' + plan.moves.length + ' 项并重排提醒。报备需单独发送。')
    } catch (err) { setInfo(readableError(err)) }
    finally { setBusy(false); setReview('') }
  }

  return <div className="ctx-stack">
    <div className="ctx-row"><h2>联动调整</h2>
      <button className="ctx-link" disabled={busy} onClick={() => { reset(); setDemo(!demo); setSelected('') }}>{demo ? '退出示例' : '模拟一组日程'}</button>
    </div>
    {demo && <p className="ctx-hint">当前使用示例，调整和报备仅供预览。</p>}
    {!demo && incoming && <p className="ctx-hint">已从好友消息读取延误时长。请核对受影响的日程，原消息留在好友对话中。</p>}
    {error && <p role="alert">{error}</p>}
    {!loaded && !error && !demo && <p>正在读取日程…</p>}
    {!anchor && loaded && <section className="ctx-card ctx-plan">
      <h3>近期没有可推演的安排</h3>
      <p>完成日程录入后，可从本周和下周选一项开始推演。也可以先模拟一次上课迟到。</p>
      <button className="btn btn-primary btn-sm" onClick={() => navigate('week')}>去添加日程</button>
    </section>}
    {anchor && <div className="ctx-grid">
      <div className="ctx-stack">
        <section className="ctx-card">
          <fieldset className="ctx-stack" disabled={busy}>
            <label>从哪一项开始受影响
              <select value={anchor.eventId} onChange={e => { reset(); setSelected(e.target.value) }}>
                {choices.map(e => <option key={e.eventId} value={e.eventId}>{dateTime(e.startAt)}　{e.title}</option>)}
              </select>
            </label>
            <div className="ctx-choice">
              <button aria-pressed={cause === 'traffic'} onClick={() => simulate('traffic', '20')}>我堵车了</button>
              <button aria-pressed={cause === 'rain'} onClick={() => simulate('rain', '30')}>模拟暴雨</button>
              <button aria-pressed={cause === 'late'} onClick={() => simulate('late', '20')}>晚了 20 分钟</button>
            </div>
            <label>预计延误（1 至 360 分钟）
              <input type="number" min={1} max={360} value={minutes} onChange={e => { reset(); setMinutes(e.target.value) }} />
            </label>
            <details><summary>从延误消息提取</summary>
              <textarea rows={2} aria-label="延误消息" placeholder="如：列车晚点 25 分钟" maxLength={500} value={message} onChange={e => setMessage(e.target.value)} />
              <button className="ctx-link" disabled={!message.trim()} onClick={fromText}>在本机识别</button>
            </details>
          </fieldset>
          <p className="ctx-hint">{transport[cause]}</p>
          <small>按所选情境估算，不读取实时天气和路况。</small>
        </section>
        {!demo && <details className="ctx-card ctx-permissions">
          <summary>设置固定与弹性日程</summary>
          <p>只有标记为弹性的日程可以顺延。低优先级弹性还会参与节奏缓冲。截止事项、已开始事项和顺路行程不可移动。</p>
          <ul>{choices.filter(e => !e.tripFor && e.startAt > clock).map(e => <MobilityEditor key={e.eventId + e.mobility} event={e} />)}</ul>
        </details>}
      </div>
      <div className="ctx-stack">
        <section className="ctx-card ctx-plan">
          <h3>接下来会怎样</h3>
          {applied ? <button className="ctx-link" onClick={reset}>按新时间重新推演</button> : plan ? <>
            <p>按先后顺序推演接下来 24 小时。空档会抵消延误，固定安排只标出风险。</p>
            <ol className="ctx-line">
              {plan.impacts.map(({ event, start, reason, moved }) => <li key={event.eventId}>
                <strong>{event.title} · {moved ? '顺延 ' + Math.round((start - event.startAt) / MINUTE_MS) + ' 分钟' : '保持原定'}</strong>
                <small>{range(event.startAt, event.endAt)}</small>
                {moved ? <b>改至 {range(start, start + event.endAt - event.startAt)}</b>
                  : !event.isDeadlineOnly && <b>预计结束 {dateTime(start + event.endAt - event.startAt)}</b>}
                <small>{reason}</small>
              </li>)}
            </ol>
            {!plan.moves.length ? <p>没有需要顺延的弹性日程。</p> : demo ? null : review === plan.fingerprint ?
              <section className="ctx-review" aria-label="确认联动调整">
                <h3>确认修改以上 {plan.moves.length} 项弹性日程？</h3>
                <p>提醒会同步更新。固定事项不动，不会发出消息。</p>
                <div className="ctx-actions">
                  <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void apply()}>确认顺延</button>
                  <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setReview('')}>保留原计划</button>
                </div>
              </section> : <button className="btn btn-primary" onClick={() => setReview(plan.fingerprint)}>调整 {plan.moves.length} 项日程</button>}
          </> : <p>请在左侧填写有效的延误分钟数。</p>}
          {info && <p role="status">{info}</p>}
        </section>
        {plan && <Report key={[anchor.eventId, cause, minutes, incoming].join('-')} cause={cause} minutes={Number(minutes)} incoming={incoming && !demo} demo={demo} />}
      </div>
    </div>}
  </div>
}
