import { useState } from 'react'
import { formatTime, HOUR_MS, MINUTE_MS, startOfDay } from '@shared/time-kit'
import { weatherCitySchema } from '@shared/schemas'
import Icon from '../components/Icon'
import { useNavigationStore } from '../stores/navigation-store'
import { useScheduleStore } from '../stores/schedule-store'
import { useShieldStore } from '../stores/shield-store'
import { useWeatherStore } from '../stores/weather-store'
import { dateTime, readableError, useAgenda } from './planner'
import './weather.css'

const answerKey = 'pa-weather-answer-v1'

export function WeatherButton() {
  const { settings, report, error } = useWeatherStore()
  return <button type="button" className="weather-button" aria-haspopup="dialog" aria-label="天气提醒"
    title={error || '查看天气并设置恶劣天气提醒'} onClick={() => useNavigationStore.getState().showPanel('weather')}>
    <Icon name="cloud" size={16} />
    {report ? report.city + ' · ' + report.condition + ' ' + Math.round(report.temperature) + '°' :
      settings?.weatherCity && error ? '天气更新失败' : '天气提醒'}
  </button>
}

function useWeatherImpact() {
  const report = useWeatherStore(s => s.report)
  const { now, agenda, error } = useAgenda(!!report?.severe)
  const events = report?.severe && !error && now - report.at <= 30 * MINUTE_MS
    ? agenda.filter(e => !e.isDeadlineOnly && e.endAt > now && e.startAt < now + 6 * HOUR_MS) : []
  const key = report && JSON.stringify([startOfDay(now), report.city, report.severe, events.map(e => [e.eventId, e.startAt])])
  const [answered, setAnswered] = useState(() => {
    try { return localStorage.getItem(answerKey) } catch { return null }
  })
  function answer() {
    if (!key) return
    setAnswered(key)
    try { localStorage.setItem(answerKey, key) } catch { /* Keep the answer for this session. */ }
  }
  const question = report?.severe && events.length
    ? report.city + '有' + report.severe + '，接下来 6 小时内有日程可能无法完成吗？' : undefined
  return { events, question, answered: answered === key, answer }
}

export function WeatherNotice() {
  const active = useShieldStore(s => s.view?.active)
  const { question, answered, answer } = useWeatherImpact()
  if (active || !question || answered) return null
  return <aside className="weather-notice" aria-label="恶劣天气提醒">
    <p role="status"><Icon name="cloud" size={18} />{question}</p>
    <div>
      <button className="btn btn-primary btn-sm" onClick={() => {
        answer()
        useNavigationStore.getState().showPanel('weather')
      }}>有，查看日程</button>
      <button className="btn btn-quiet btn-sm" onClick={answer}>都能完成</button>
    </div>
  </aside>
}

export function WeatherPanel() {
  const { settings, report, error, busy, configure, refresh } = useWeatherStore()
  const { events, question, answer } = useWeatherImpact()
  const [city, setCity] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState('')
  const value = city ?? settings?.weatherCity ?? ''
  async function save(weatherCity: string) {
    if (!weatherCitySchema.safeParse(weatherCity).success) {
      setIssue('请用中文填写城市或区县名称。')
      return
    }
    setSaving(true)
    setIssue('')
    try {
      const next = await window.pa.web.setSettings({ weatherCity })
      configure(next)
      if (!weatherCity) {
        try { localStorage.removeItem(answerKey) } catch { /* Optional dismissal history. */ }
      }
      setCity(undefined)
    } catch (err) { setIssue(readableError(err)) }
    finally { setSaving(false) }
  }
  return <div className="ctx-stack">
    {report && <section className="ctx-card ctx-plan">
      <div className="ctx-row">
        <h3>{report.city} · {report.condition} {report.temperature}°C</h3>
        <button type="button" className="ctx-link" disabled={busy} onClick={() => void refresh()}>刷新天气</button>
      </div>
      <small>Open-Meteo · {dateTime(report.at)}{report.severe && report.severe !== report.condition && ' · ' + report.severe}</small>
      {question && <>
        <strong>{question}</strong>
        <p>选择受影响的日程，在详情中改期。保存前会保留原计划。</p>
        {events.map(event => <button type="button" className="weather-event" key={event.eventId}
          onClick={() => {
            answer()
            useNavigationStore.getState().showPanel()
            void useScheduleStore.getState().openDetail(event.eventId)
          }}>
          <span>{dateTime(event.startAt)}–{formatTime(event.endAt)}　{event.title}</span>
          <Icon name="chevronRight" size={16} />
        </button>)}
        <button className="ctx-link" onClick={() => { answer(); useNavigationStore.getState().showPanel() }}>都能完成，保持原计划</button>
      </>}
    </section>}
    <form className="ctx-card" onSubmit={event => {
      event.preventDefault()
      if (value.trim() === settings?.weatherCity) void refresh()
      else if (value.trim()) void save(value.trim())
    }}>
      <label>天气城市
        <input required maxLength={24} value={value} placeholder="例如北京、广东省深圳市" disabled={saving}
          onChange={event => { setCity(event.target.value); setIssue('') }} />
      </label>
      <p>开启后每 15 分钟检查一次天气，遇大雨、雷暴、大雪等情况会询问近期安排。只向 Open-Meteo 查询所填城市和对应坐标，日程在本机匹配。</p>
      {settings && !settings.enabled && <p>实时联网搜索已关闭，天气提醒已暂停。</p>}
      {(issue || error) && <p role="alert">{issue || error}</p>}
      {busy && <p role="status">正在获取最新天气…</p>}
      <div className="ctx-actions">
        {settings?.enabled === false
          ? <button type="button" className="btn btn-secondary btn-sm"
            onClick={() => useNavigationStore.getState().openSettings('ai')}>前往 AI 与连接</button>
          : (!report || value.trim() !== settings?.weatherCity) && <button type="submit" className="btn btn-primary btn-sm"
            disabled={!value.trim() || saving || busy}>
            {!settings?.weatherCity ? '开启天气提醒' : value.trim() !== settings.weatherCity ? '更换城市' : '重新查询'}
          </button>}
        {settings?.weatherCity && <button type="button" className="btn btn-quiet btn-sm" disabled={saving}
          onClick={() => void save('')}>关闭提醒并清除城市</button>}
      </div>
    </form>
  </div>
}
