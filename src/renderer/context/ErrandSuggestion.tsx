import { createContext, useContext, useState } from 'react'
import type { ErrandPlan } from '@shared/context/errand-slots'
import { formatDateShort, formatTime, isToday } from '@shared/time-kit'
import { useNavigationStore } from '../stores/navigation-store'
import { useScheduleStore } from '../stores/schedule-store'
import Icon from '../components/Icon'

export const ErrandPlans = createContext<ReadonlyMap<string, ErrandPlan>>(new Map())

export function errandTime(time: number) {
  return (isToday(time) ? '今天' : formatDateShort(time)) + ' ' + formatTime(time)
}

export function ErrandSuggestion({ id }: { id: string }) {
  const plan = useContext(ErrandPlans).get(id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!plan) return null
  if (plan.kind === 'full') return <div className="errand-suggestion">近期没有合适空档</div>
  if (plan.kind === 'booked') return <div className="errand-suggestion">
    <button type="button" onClick={() => void useScheduleStore.getState().openDetail(plan.event.eventId)}>
      <Icon name="checkCircle" size={14} />已安排 · {errandTime(plan.event.startAt)}
    </button>
  </div>
  if (plan.kind === 'route') return <div className="errand-suggestion">
    <button type="button" onClick={() => useNavigationStore.getState().showPanel('trip')}>
      <Icon name="pin" size={14} />{errandTime(plan.depart)} 出发，去{plan.destination}时顺路办
      <Icon name="chevronRight" size={14} />
    </button>
  </div>
  const { booking, after } = plan
  async function book() {
    setBusy(true)
    setError('')
    try {
      await window.pa.schedule.bookErrand(booking)
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') : '安排失败，请稍后重试。')
    } finally { setBusy(false) }
  }
  return <div className="errand-suggestion">
    <span><Icon name="spark" size={14} />AI 建议 {errandTime(booking.startAt)}–{formatTime(booking.endAt)}</span>
    <span>{after ? '「' + after + '」结束后' : '日程空档'}</span>
    <button type="button" disabled={busy} onClick={() => void book()}>{busy ? '正在添加…' : '加入日程'}</button>
    {error && <span role="alert">{error}</span>}
  </div>
}
