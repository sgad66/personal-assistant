import { useMemo, useState } from 'react'
import { formatTime, MINUTE_MS } from '@shared/time-kit'
import { useShieldStore } from '../stores/shield-store'
import { useNavigationStore } from '../stores/navigation-store'
import Icon from '../components/Icon'
import { nextTrip, readRoutes, useAgenda, useErrands } from './planner'
import './notice.css'

export function ContextNotice() {
  const active = useShieldStore(s => s.view?.active)
  const proposal = useShieldStore(s => s.view?.proposal)
  const [routes] = useState(readRoutes)
  const [dismissed, setDismissed] = useState<string[]>([])
  const tasks = useErrands()
  const { now, agenda } = useAgenda(routes.length > 0 && tasks.some(t => !t.done && t.location))
  const trip = useMemo(() => nextTrip(agenda, now, tasks, routes), [agenda, now, tasks, routes])
  const navigate = useNavigationStore(s => s.navigate)
  if (active) return null
  const showTrip = trip && trip.plan.depart - now <= 45 * MINUTE_MS && !dismissed.includes(trip.anchor.eventId)
  if (!showTrip && (!proposal || dismissed.includes(proposal.id))) return null
  const notice = showTrip
    ? { id: trip.anchor.eventId, tab: 'trip' as const, text: formatTime(trip.plan.depart) + ' 出发 · 去' + trip.anchor.location +
      '可顺路办 ' + trip.plan.visits.flatMap(v => v.errands).length + ' 件事，提前 ' + trip.plan.extra + ' 分钟' }
    : { id: proposal!.id, tab: 'shield' as const, text: '给明天留些空闲 · 有 ' + proposal!.moves.length + ' 项低优先级安排可挪到后天' }
  return <aside className="context-notice">
    <button onClick={() => navigate('context', { contextTab: notice.tab })}><Icon name="orbit" size={16} />
      <span>{notice.text}</span><Icon name="chevronRight" size={14} /></button>
    <button aria-label="收起建议" onClick={() => setDismissed(ids => [...ids, notice.id])}><Icon name="close" size={14} /></button>
  </aside>
}
