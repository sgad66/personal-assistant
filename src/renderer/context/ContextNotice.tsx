import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatTime, MINUTE_MS } from '@shared/time-kit'
import { useShieldStore } from '../stores/shield-store'
import { useNavigationStore } from '../stores/navigation-store'
import Icon from '../components/Icon'
import { nextTrip, readRoutes, useAgenda, useErrands } from './planner'
import { planErrands } from '@shared/context/errand-slots'
import { ErrandPlans } from './ErrandSuggestion'
import './notice.css'

export function HomePlanning({ children, showNotice = true }: { children: ReactNode; showNotice?: boolean }) {
  const active = useShieldStore(s => s.view?.active)
  const proposal = useShieldStore(s => s.view?.proposal)
  const [routes, setRoutes] = useState(readRoutes)
  useEffect(() => {
    const refresh = () => setRoutes(readRoutes())
    window.addEventListener('pa:routes', refresh)
    return () => window.removeEventListener('pa:routes', refresh)
  }, [])
  const [dismissed, setDismissed] = useState<string[]>([])
  const tasks = useErrands()
  const enabled = tasks.some(t => !t.done && t.location)
  const { now, agenda, loaded, error } = useAgenda(enabled)
  const trip = useMemo(() => nextTrip(agenda, now, tasks, routes), [agenda, now, tasks, routes])
  const navigate = useNavigationStore(s => s.navigate)
  const plans = useMemo(() => enabled && loaded && !error ? planErrands(agenda, tasks, now, trip) : new Map(),
    [enabled, loaded, error, agenda, tasks, now, trip])
  const showTrip = trip && trip.plan.depart - now <= 45 * MINUTE_MS && !dismissed.includes(trip.anchor.eventId)
  const notice = showTrip
    ? { id: trip.anchor.eventId, tab: 'trip' as const, text: formatTime(trip.plan.depart) + ' 出发 · 去' + trip.anchor.location +
      '可顺路办 ' + trip.plan.visits.flatMap(v => v.errands).length + ' 件事，提前 ' + trip.plan.extra + ' 分钟' }
    : proposal && !dismissed.includes(proposal.id)
      ? { id: proposal.id, tab: 'buffer' as const, text: '给明天留些空闲 · 有 ' + proposal.moves.length + ' 项低优先级安排可挪到后天' }
      : undefined
  return <ErrandPlans.Provider value={plans}>
    {showNotice && !active && notice && <aside className="context-notice">
      <button onClick={() => {
        if (notice.tab === 'buffer') navigate('week')
        useNavigationStore.getState().showPanel(notice.tab)
      }}><Icon name="orbit" size={16} />
        <span>{notice.text}</span><Icon name="chevronRight" size={14} /></button>
      <button aria-label="收起建议" onClick={() => setDismissed(ids => [...ids, notice.id])}><Icon name="close" size={14} /></button>
    </aside>}
    {children}
  </ErrandPlans.Provider>
}
