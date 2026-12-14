import { useEffect, useMemo, useState } from 'react'
import { z } from 'zod'
import { getWeekStart, addWeeks, formatTime, formatDateShort, MINUTE_MS, truncateToMinute } from '@shared/time-kit'
import { inferPlace, isFlexible, planTrip, type AgendaItem, type Errand, type Route } from '@shared/context/travel'
import { readAssignments } from '../components/home/AssignmentTodos'
import { useScheduleStore } from '../stores/schedule-store'
import { useNebulaStore } from '../nebula/nebula-store'

const key = 'pa-routes-v1'
const routeSchema = z.object({
  origin: z.string().min(1).max(100), destination: z.string().min(1).max(100),
  minutes: z.number().int().min(1).max(240), source: z.enum(['amap', 'manual']),
  stops: z.array(z.object({
    name: z.string().min(1).max(100), meters: z.number().int().min(0), position: z.number().min(0).max(1)
  })).max(8)
})

export function readRoutes(): Route[] {
  try {
    return routeSchema.array().max(30).parse(JSON.parse(localStorage.getItem(key) ?? '[]'))
  } catch {
    return []
  }
}

export function replaceRoute(destination: string, route?: Route) {
  const rest = readRoutes().filter(r => r.destination !== destination)
  const next = route ? [routeSchema.parse(route), ...rest] : rest
  if (next.length > 30) throw new Error('最多保存 30 条常用路线，请先移除一条。')
  localStorage.setItem(key, JSON.stringify(next))
  window.dispatchEvent(new Event('pa:routes'))
  return next
}

export function readableError(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') : '操作未完成，请重试。'
}

export function dateTime(ts: number) {
  return formatDateShort(ts) + ' ' + formatTime(ts)
}

export function useAgenda(enabled = true) {
  const revision = useScheduleStore(s => s.revision)
  const [now, setNow] = useState(Date.now)
  const [agenda, setAgenda] = useState<AgendaItem[]>([])
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const weekStart = getWeekStart(now)
  useEffect(() => {
    if (!enabled) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [enabled])
  useEffect(() => {
    if (!enabled || !window.pa?.schedule?.week) return
    let current = true
    void Promise.all([weekStart, addWeeks(weekStart, 1)].map(start => window.pa.schedule.week({ weekStart: start })))
      .then(weeks => {
        if (!current) return
        const items = weeks.flatMap(w => w.days.flatMap(d => d.items))
        setAgenda([...new Map(items.map(e => [e.eventId, e])).values()].sort((a,b) => a.startAt - b.startAt || a.eventId.localeCompare(b.eventId)))
        setLoaded(true)
        setError('')
      }).catch(() => {
        if (current) {
          setAgenda([])
          setError('日程读取失败，请重新打开此窗口。')
        }
      })
    return () => { current = false }
  }, [enabled, weekStart, revision])
  return { now, agenda, loaded, error }
}

export function useErrands() {
  const [tasks, setTasks] = useState(readAssignments)
  const asteroids = useNebulaStore(s => s.asteroids)
  useEffect(() => {
    const refresh = () => setTasks(readAssignments())
    window.addEventListener('pa:assignments', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener('pa:assignments', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  return useMemo<Errand[]>(() => [...tasks.map(t => t.location ? t : { ...t, location: inferPlace(t.title) }), ...asteroids.filter(a => !a.sample && a.doneAt === undefined)
    .map(a => ({ id: 'nebula-' + a.id, title: a.title, location: inferPlace(a.title), done: false, due: '',
      minutes: Math.min(a.estimatedMinutes ?? 5, 120) })).filter(a => a.location)], [asteroids, tasks])
}

export function destinations(agenda: AgendaItem[], now: number) {
  return agenda.filter(e => !isFlexible(e) && !e.isDeadlineOnly && !e.tripFor && e.location?.trim() && e.startAt > now)
}

export function nextTrip(agenda: AgendaItem[], now: number, tasks: Errand[], routes: Route[]) {
  for (const anchor of destinations(agenda, now)) {
    const route = routes.find(r => r.destination === anchor.location)
    if (!route) continue
    const plan = planTrip(anchor, agenda, tasks, route, now)
    if (plan.visits.length) return { anchor, plan }
  }
  return undefined
}

export function sampleDay(now: number) {
  const start = truncateToMinute(now) + 50 * MINUTE_MS
  const agenda: AgendaItem[] = [
    { eventId: 'class', title: '算法课', location: '教三楼', startAt: start, endAt: start + 45 * MINUTE_MS },
    { eventId: 'review', title: '整理课堂笔记', startAt: start + 50 * MINUTE_MS, endAt: start + 80 * MINUTE_MS, mobility: 'flexible' },
    { eventId: 'read', title: '图书馆自习', startAt: start + 80 * MINUTE_MS, endAt: start + 120 * MINUTE_MS, mobility: 'low' }
  ]
  const tasks: Errand[] = [
    { id: 'parcel', title: '取 2 个快递', location: '南门驿站', minutes: 4, due: '', done: false },
    { id: 'copy', title: '打印实验报告', location: '打印店', minutes: 3, due: '', done: false }
  ]
  const route: Route = { origin: '宿舍', destination: '教三楼', source: 'manual', minutes: 12,
    stops: [{ name: '南门驿站', meters: 60, position: 0.3 }, { name: '打印店', meters: 0, position: 0.7 }] }
  return { agenda, tasks, route }
}
