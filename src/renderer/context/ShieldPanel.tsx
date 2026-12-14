import { useState } from 'react'
import { formatDateShort, formatRange, formatTime } from '@shared/time-kit'
import type { ShieldAction } from '@shared/shield'
import type { Mobility } from '@shared/domain/types'
import { mobilityLabels, type AgendaItem } from '@shared/context/travel'
import { useAgenda, dateTime, readableError } from './planner'
import Icon from '../components/Icon'
import { useNavigationStore } from '../stores/navigation-store'
import { useShieldStore } from '../stores/shield-store'
import './shield.css'

function duration(minutes: number): string {
  return minutes < 60 ? `${minutes} 分钟` : `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ' ' + minutes % 60 + ' 分钟' : ''}`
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

function MobilitySettings() {
  const { now, agenda, error, loaded } = useAgenda()
  const choices = agenda.filter(e => e.startAt > now && !e.isDeadlineOnly && !e.tripFor)
  return <details className="ctx-card">
    <summary>设置固定与弹性日程</summary>
    <p>本周和下周的安排中，只有低优先级弹性日程参与节奏缓冲。</p>
    {error ? <p role="alert">{error}</p> : choices.length
      ? <ul>{choices.map(e => <MobilityEditor key={e.eventId + e.mobility} event={e} />)}</ul>
      : <p>{loaded ? '暂无可标记的安排。' : '正在读取日程…'}</p>}
  </details>
}

export function ShieldPanel({ rhythm = false }: { rhythm?: boolean }) {
  const { view, error, busy, act } = useShieldStore()
  const [result, setResult] = useState('')
  if (!view) return <p role="status">{error || '正在读取护盾状态…'}</p>
  const { active, enabled, reason, pausedUntil, digest, proposal, manualUntil, buffer, loadMinutes } = view
  const run = async (action: ShieldAction): Promise<void> => {
    setResult('')
    if (!await act(action)) return
    if (action.kind === 'confirm') setResult('已更新日程和提醒时间。')
    if (action.kind === 'dismiss') setResult('保留原计划，今天不再建议。')
  }
  const toggle = (kind: 'buffer' | 'enabled', label: string, checked: boolean) => (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="shield-toggle"
      disabled={busy} onClick={() => void run({ kind, value: !checked })}>
      <span aria-hidden="true" />
    </button>
  )
  return (
    <div className="shield-panel">
      {!rhythm && <section aria-label="专注护盾">
        <header>
          <h3><Icon name="shield" size={19} />自动收起普通通知</h3>
          {toggle('enabled', '专注护盾', enabled)}
        </header>
        <p>上课、开会、赶 DDL、休息或启动专注计时时，收起助手的普通通知。日程提醒、截止提醒和紧急消息照常送达。</p>
        {enabled && (
          <div className="shield-status" data-active={active}>
            <strong role="status">
              {pausedUntil ? `暂停至 ${formatTime(pausedUntil)}` : active ? `正在保护 · ${reason}` : '等待专注计时或匹配日程'}
            </strong>
            {active && <p>已静默收纳 {view.pending} 条，结束时合并为一份摘要。</p>}
            <div className="shield-actions">
              {pausedUntil ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
                  onClick={() => void run({ kind: 'resume' })}>恢复护盾</button>
              ) : (
                <>
                  {(!active || manualUntil) && (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
                      onClick={() => void run({ kind: manualUntil ? 'stop' : 'start' })}>
                      {manualUntil ? '结束手动保护' : '立即保护 25 分钟'}
                    </button>
                  )}
                  <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                    onClick={() => void run({ kind: 'pause' })}>暂停 30 分钟</button>
                </>
              )}
            </div>
          </div>
        )}
        <details>
          <summary>哪些通知会收起？</summary>
          <p>按日程标题在本机识别情境。收纳好友消息、管家提示、目标跟进、回顾、桌面助手和灵感更新。只记录来源与数量，结束或暂停保护时按查看入口合并为最多三条摘要。管家收集箱另设的免打扰规则仍然有效。</p>
        </details>
      </section>}

      {!rhythm && digest && (
        <section aria-label="最近的专注摘要">
          <header>
            <h3><Icon name="history" size={18} />专注摘要 · {digest.count} 条</h3>
            <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
              onClick={() => void run({ kind: 'clear' })}>清除摘要</button>
          </header>
          <p>{formatDateShort(digest.at)} {formatTime(digest.at)} 汇总</p>
          {digest.lines.map(line => (
            <button className="shield-link" type="button" key={line.target}
              onClick={() => useNavigationStore.getState().navigate(line.target)}>
              <span>{line.text}</span><Icon name="chevronRight" size={16} />
            </button>
          ))}
        </section>
      )}

      {rhythm && <section aria-label="节奏缓冲">
        <header>
          <h3><Icon name="clock" size={18} />忙碌时建议改期</h3>
          {toggle('buffer', '节奏缓冲', buffer)}
        </header>
        <p>连续两天日程排满，或深夜仍在频繁使用助手时，建议把明天的低优先级弹性事项移到后天的空档。确认后才会改期。</p>
        {loadMinutes && (
          <div className="shield-load">
            {loadMinutes.map((minutes, i) => (
              <div key={i}>
                <span>{i ? '今天' : '昨天'}</span>
                <progress aria-label={(i ? '今天' : '昨天') + '日程负荷'} max="480" value={Math.min(minutes, 480)} />
                <strong>{duration(minutes)}</strong>
              </div>
            ))}
          </div>
        )}
        {proposal && (
          <div className="shield-plan" key={proposal.id}>
            <strong>给明天留一点空闲</strong>
            <p>{proposal.reason}。以下 {proposal.moves.length} 项已避开已排日程，时长保持不变。</p>
            {proposal.moves.map(move => (
              <div className="shield-move" key={move.eventId}>
                <strong>{move.title}</strong>
                <span>{formatDateShort(move.from)} {formatRange(move.from, move.endAt)}</span>
                <span>→ {formatDateShort(move.to)} {formatRange(move.to, move.to + move.endAt - move.from)}</span>
              </div>
            ))}
            <div className="shield-actions">
              <button className="btn btn-primary btn-sm" type="button" disabled={busy}
                onClick={() => void run({ kind: 'confirm', id: proposal.id })}>确认改期</button>
              <button className="btn btn-quiet btn-sm" type="button" disabled={busy}
                onClick={() => void run({ kind: 'dismiss', id: proposal.id })}>今天不调整</button>
            </div>
          </div>
        )}
        {buffer && !proposal && !result && <p>当前没有改期建议。可在下方标记低优先级弹性日程。</p>}
        {result && <strong role="status">{result}</strong>}
        <details>
          <summary>如何判断节奏？</summary>
          <p>昨天、今天的日程各满 8 小时才算连续排满，重叠时间只算一次，排除休息和截止事项。23:00 至 05:00，在 15 分钟内操作 12 次即视为频繁，每 5 秒最多计一次。仅在开启后统计助手主窗口的点击与按键，不记录输入内容。</p>
        </details>
      </section>}
      {rhythm && <MobilitySettings />}
      {(error || view.saveFailed) && <p role="alert">{error || '未能读写护盾记录，重启后设置可能无法保留。'}</p>}
    </div>
  )
}
