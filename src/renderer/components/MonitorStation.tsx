import React, { useEffect, useRef, useState } from 'react'
import type { CampusNoticeState, MonitorStationSource } from '@shared/ipc-contracts'
import Icon from './Icon'
import './monitor-station.css'

type Result = Awaited<ReturnType<Window['pa']['monitorStation']['check']>>
type StationView =
  | { readonly status: 'checking' }
  | { readonly status: 'unavailable'; readonly message: string }
  | (Extract<Result, { status: 'ok' }> & { readonly message: string })

const SOURCES = [
  { id: 'wechat', name: '北京邮电大学公众号', action: '监控公众号' },
  { id: 'github', name: 'GitHub 仓库 · main', action: '监控仓库' }
] as const

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

const CAMPUS_STATUS = {
  login: '首次使用或登录过期时，请登录北邮门户。',
  checking: '正在检查校内通知…',
  unavailable: '暂时无法读取通知列表，请检查校园网或稍后重试。'
} as const

function recordCheck(source: MonitorStationSource, result: Extract<Result, { status: 'ok' }>): string {
  const key = 'pa-monitor-station-' + source
  try {
    const raw = localStorage.getItem(key)
    const previous = raw ? JSON.parse(raw) as { id: string; publishedAt: number } : undefined
    if (source === 'wechat' && previous && result.publishedAt < previous.publishedAt) {
      return '本次只查到较早的文章，无法确认是否更新。'
    }
    localStorage.setItem(key, JSON.stringify({ id: result.id, publishedAt: result.publishedAt }))
    if (!previous) return '首次检查，已记录本次结果。'
    if (source === 'github') return previous.id === result.id ? '自上次检查以来没有新提交。' : '发现新提交。'
    return previous.id === result.id
      ? '本次搜索未发现新推文。'
      : '发现上次未查到的推文。'
  } catch {
    return '本次结果已查到，对比记录暂不可用。'
  }
}

export default function MonitorStation({ buttonClass }: { readonly buttonClass: string }): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const [checks, setChecks] = useState<Partial<Record<MonitorStationSource, StationView>>>({})
  const [campus, setCampus] = useState<CampusNoticeState>({ status: 'login' })
  const [campusError, setCampusError] = useState('')
  const latestCampusNotice = campus.latest

  useEffect(() => {
    const station = window.pa.monitorStation
    const unsubscribe = station.onCampusChanged((state) => {
      setCampus(state)
      setCampusError('')
    })
    void station.campusState().then(setCampus).catch(() => setCampusError('无法读取校内通知状态。'))
    return unsubscribe
  }, [])

  async function campusAction(action: () => Promise<void>): Promise<void> {
    setCampusError('')
    try {
      await action()
    } catch {
      setCampusError('无法打开北邮门户，请检查校园网连接后重试。')
    }
  }

  async function check(source: MonitorStationSource): Promise<void> {
    setChecks((value) => ({ ...value, [source]: { status: 'checking' } }))
    try {
      const result = await window.pa.monitorStation.check(source)
      const view = result.status === 'ok' ? { ...result, message: recordCheck(source, result) } : result
      setChecks((value) => ({ ...value, [source]: view }))
    } catch {
      setChecks((value) => ({ ...value, [source]: { status: 'unavailable', message: '检查失败，请稍后重试。' } }))
    }
  }

  return (
    <>
      <button type="button" className={buttonClass} title="监控站" aria-label="监控站" aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        <Icon name="target" size={16} />
      </button>
      <dialog ref={dialog} className="monitor-station" aria-label="监控站">
        <div className="monitor-station-header">
          <h2>监控站</h2>
          <button type="button" className="btn btn-quiet btn-sm" aria-label="关闭监控站"
            onClick={() => dialog.current?.close()}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <section className="monitor-station-source">
          <div className="monitor-station-header">
            <h3>北邮校内通知</h3>
            <button type="button" className="btn btn-primary btn-sm" disabled={campus.status === 'checking'}
              onClick={() => void campusAction(campus.status === 'login'
                ? window.pa.monitorStation.loginCampus
                : window.pa.monitorStation.checkCampus)}>
              {campus.status === 'login' ? '登录北邮门户' : '检查通知'}
            </button>
          </div>
          <div role="status" className="monitor-station-status">
            {campusError && <p>{campusError}</p>}
            <p>{campus.status === 'ready' ? (campus.newCount ? '发现 ' + campus.newCount + ' 条新通知。' : '已同步，暂无新通知。') : CAMPUS_STATUS[campus.status]}</p>
            {latestCampusNotice && (
              <>
                <button type="button" className="monitor-station-link"
                  onClick={() => void campusAction(() => window.pa.monitorStation.openCampus(latestCampusNotice.url))}>
                  {latestCampusNotice.title}
                </button>
                <p>{latestCampusNotice.date}</p>
              </>
            )}
            {campus.status !== 'checking' && campus.status !== 'login' && <button type="button" className="monitor-station-link"
              onClick={() => void campusAction(window.pa.monitorStation.loginCampus)}>
              打开校内通知列表
            </button>}
            <p>应用运行时每 15 分钟检查一次。</p>
          </div>
        </section>
        {SOURCES.map(({ id, name, action }) => {
          const result = checks[id]
          return (
            <section key={id} className="monitor-station-source">
              <div className="monitor-station-header">
                <h3>{name}</h3>
                <button type="button" className="btn btn-primary btn-sm" disabled={result?.status === 'checking'}
                  onClick={() => void check(id)}>
                  {result?.status === 'checking' ? '检查中…' : action}
                </button>
              </div>
              <div role="status" className="monitor-station-status">
                {result?.status === 'checking' && <p>正在检查更新…</p>}
                {result && result.status !== 'checking' && <p>{result.message}</p>}
                {result?.status === 'ok' && (
                  <>
                    <p className="monitor-station-latest">{id === 'github' ? '最新提交' : '公开搜索中最新的可核实推文'}</p>
                    <button type="button" className="monitor-station-link"
                      onClick={() => void window.pa.desktop.openExternal(result.url)}>
                      {result.title}
                    </button>
                    <p>{dateFormat.format(result.publishedAt)}{id === 'github' && <> · <code>{result.id.slice(0, 7)}</code></>}</p>
                  </>
                )}
              </div>
            </section>
          )
        })}
      </dialog>
    </>
  )
}
