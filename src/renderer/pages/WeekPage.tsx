import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addDays, addWeeks, getWeekStart, startOfDay } from '@shared/time-kit'
import { hasOpenModal } from '../modal'
import { PluginTools } from '../components/PluginTools'
import { dateWithYear, eventWeekStart, initialWeekStartTime, weekRangeLabel } from '../schedule-display'
import { translate } from '@shared/message-catalog'
import { planWeekRequest, weekNavOf } from '@shared/week-nav'
import { useNavigationStore } from '../stores/navigation-store'
import { useScheduleStore } from '../stores/schedule-store'
import { useAgentStore } from '../stores/agent-store'
import { useImportStore } from '../stores/import-store'
import { useImportPicker } from '../import-picker'
import { planImportBatch } from '@shared/import/plan'
import { middleEllipsis } from '@shared/import/text'
import { summarizeWeek } from '../schedule-insights'
import WeekPulse from '../components/WeekPulse'
import WeekOverview from '../components/WeekOverview'
import WeekGrid from '../components/WeekGrid'
import WeekTimeline from '../components/WeekTimeline'
import WeekCreateMenu from '../components/WeekCreateMenu'
import WeekVideoNotice from '../components/WeekVideoNotice'
import CreateEventDrawer from '../components/CreateEventDrawer'
import { WeatherButton } from '../context/Weather'
import Icon from '../components/Icon'

type WeekViewMode = 'timeline' | 'list' | 'overview'

function readStoredView(): WeekViewMode | undefined {
  const stored = localStorage.getItem('pa-week-view')
  if (stored === 'list' || stored === 'timeline' || stored === 'overview') return stored
  return undefined
}

export default function WeekPage(): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const weekTimelineRequest = useNavigationStore((state) => state.weekTimelineRequest)
  const week = useScheduleStore((state) => state.week)
  const weekAnchor = useScheduleStore((state) => state.weekAnchor)
  const requestedWeekStart = useScheduleStore((state) => state.requestedWeekStart)
  const focusTodayToken = useScheduleStore((state) => state.focusTodayToken)
  const loading = useScheduleStore((state) => state.loading)
  const error = useScheduleStore((state) => state.error)
  const load = useScheduleStore((state) => state.load)
  const refresh = useScheduleStore((state) => state.refresh)
  const goToCurrentWeek = useScheduleStore((state) => state.goToCurrentWeek)
  const openDetail = useScheduleStore((state) => state.openDetail)
  const setSeedPrompt = useAgentStore((state) => state.setSeedPrompt)
  const batch = useImportStore((state) => state.batch)
  const enqueue = useImportStore((state) => state.enqueue)
  const startImport = useImportStore((state) => state.start)
  const setHighlight = useImportStore((state) => state.setHighlight)
  const highlightedEventId = useImportStore((state) => state.highlightedEventId)
  const highlightedUntil = useImportStore((state) => state.highlightedUntil)

  const [selectedView, setSelectedView] = useState(readStoredView)
  const view = selectedView ?? (week?.totalCount === 0 ? 'overview' : 'timeline')
  const [nowMinute, setNowMinute] = useState(() => Date.now())
  const [menuOpen, setMenuOpen] = useState(false)
  const [createStart, setCreateStart] = useState<number>()
  const [videoOpen, setVideoOpen] = useState(false)
  const [banner, setBanner] = useState<string | undefined>(undefined)
  const [created, setCreated] = useState<string>()

  const createButtonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const viewWeekStart = week?.weekStart ?? weekAnchor
  const nav = weekNavOf(viewWeekStart, nowMinute)
  const pager = weekNavOf(requestedWeekStart ?? viewWeekStart, nowMinute)
  const summary = useMemo(() => week && summarizeWeek(week.days), [week])

  const changeView = (next: WeekViewMode): void => {
    setSelectedView(next)
    localStorage.setItem('pa-week-view', next)
    setMenuOpen(false)
  }

  useEffect(() => {
    let today = startOfDay(Date.now())
    void load(getWeekStart(today))
    const updateDate = (): void => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (startOfDay(now) !== today) {
        const { weekAnchor, requestedWeekStart } = useScheduleStore.getState()
        const current = (requestedWeekStart ?? weekAnchor) === getWeekStart(today)
        today = startOfDay(now)
        void load(current ? getWeekStart(today) : undefined)
      }
      setNowMinute(now)
    }
    const timer = window.setInterval(updateDate, 60_000)
    document.addEventListener('visibilitychange', updateDate)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', updateDate)
    }
  }, [load])

  useEffect(() => {
    if (weekTimelineRequest) setSelectedView('timeline')
  }, [weekTimelineRequest])

  useEffect(() => {
    // Keep the first open view stable while data changes. Only explicit choices are persisted.
    if (week && !selectedView && !weekTimelineRequest) setSelectedView(view)
  }, [week, selectedView, view, weekTimelineRequest])

  useEffect(() => {
    if (!created) return
    const timer = window.setTimeout(() => setCreated(undefined), 4_500)
    return () => window.clearTimeout(timer)
  }, [created])

  const go = useCallback((delta: -1 | 1): void => {
    setMenuOpen(false)
    setCreated(undefined)
    const { requestedWeekStart, weekAnchor } = useScheduleStore.getState()
    void load(planWeekRequest(requestedWeekStart ?? weekAnchor, { kind: 'step', delta }, Date.now()))
  }, [load])

  const handleBackToThisWeek = useCallback((): void => {
    setMenuOpen(false)
    setCreated(undefined)
    void goToCurrentWeek()
  }, [goToCurrentWeek])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      if (hasOpenModal()) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="menu"]')) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        go(event.key === 'ArrowLeft' ? -1 : 1)
      } else if (event.key.toLowerCase() === 't') {
        event.preventDefault()
        handleBackToThisWeek()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, handleBackToThisWeek])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (createButtonRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    const onBlur = (): void => setMenuOpen(false)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const createOn = (date: number): void => {
    setMenuOpen(false)
    setCreateStart(new Date(date).setHours(9, 0, 0, 0))
  }

  const startPrompt = (text: string): void => {
    setSeedPrompt(text)
    navigate('agent')
  }

  const handlePick = (files: File[]): void => {
    const plan = planImportBatch(files)
    if (plan.batchRejected) {
      setBanner(translate('import.batchTooLarge', { limit: '6 MB' }))
      return
    }
    if (plan.accepted.length === 0) {
      const first = plan.rejected[0]
      if (first) {
        setBanner(
          translate(first.reasonKey, {
            ...(first.ext ? { ext: first.ext } : {}),
            limit: '2 MB'
          })
        )
      }
      return
    }
    enqueue(plan, files)
    startImport()
    setBanner(undefined)
    navigate('agent')
  }

  const picker = useImportPicker({
    onPick: handlePick,
    onPickerFailed: () => setBanner(translate('import.pickerFailed'))
  })

  const onImportFile = (): void => {
    picker.open()
  }

  useEffect(() => {
    if (!highlightedUntil) return
    const remaining = Math.max(0, highlightedUntil - Date.now())
    const timer = window.setTimeout(() => setHighlight('', 0), remaining)
    return () => window.clearTimeout(timer)
  }, [highlightedUntil, setHighlight])

  const title = nav.isCurrentWeek ? translate('week.currentTitle')
    : viewWeekStart === addWeeks(nav.currentWeekStart, 1) ? '下周安排'
      : viewWeekStart === addWeeks(nav.currentWeekStart, -1) ? '上周安排' : '周日程'
  const rangeLabel = week ? weekRangeLabel(viewWeekStart) : translate('week.loading')
  const tomorrow = addDays(nowMinute, 1)
  const suggestionDate = nav.isCurrentWeek && getWeekStart(tomorrow) === viewWeekStart
    ? tomorrow : nav.isCurrentWeek ? nowMinute : viewWeekStart

  return (
    <main
      className="page week-page"
      onDragOver={(event) => {
        event.preventDefault()
      }}
      onDrop={(event) => {
        event.preventDefault()
        setBanner(translate('import.dragHint'))
      }}
    >
      <header className="page-top week-top">
        <div className="page-top-copy">
          <div className="week-title-line"><h1>{title}</h1><WeatherButton /></div>
          <p aria-live="polite" aria-atomic="true">{rangeLabel}</p>
        </div>

        <div className="week-controls">
          <PluginTools type="import"/>
          <PluginTools type="review" weekStart={viewWeekStart}/>
          <button type="button" className="btn btn-secondary btn-sm week-buffer" aria-haspopup="dialog"
            onClick={() => useNavigationStore.getState().showPanel('buffer')}>
            <Icon name="clock" size={16} />节奏缓冲
          </button>
          <div className="view-switch" role="group" aria-label="切换视图">
            <button
              type="button"
              className={view === 'timeline' ? 'is-active' : ''}
              aria-pressed={view === 'timeline'}
              onClick={() => changeView('timeline')}
              title="时间轴视图"
            >
              <Icon name="clock" size={14} />
              时间轴
            </button>
            <button
              type="button"
              className={view === 'list' ? 'is-active' : ''}
              aria-pressed={view === 'list'}
              onClick={() => changeView('list')}
              title="列表视图"
            >
              <Icon name="week" size={14} />
              列表
            </button>
            <button
              type="button"
              className={view === 'overview' ? 'is-active' : ''}
              aria-pressed={view === 'overview'}
              onClick={() => changeView('overview')}
              title="概览视图"
            >
              <Icon name="calendar" size={14} />
              概览
            </button>
          </div>

          <div className="week-pager" role="group" aria-label="切换周">
            <button type="button" className="icon-button" onClick={() => go(-1)} aria-label="上一周" title="上一周（←）">
              <Icon name="chevronLeft" size={18} />
            </button>
            <button
              type="button"
              className={`btn btn-quiet btn-sm week-nav ${pager.isCurrentWeek ? 'is-current' : ''}`}
              aria-disabled={pager.ariaDisabled}
              aria-label={translate(pager.labelKey)}
              title={translate(pager.hintKey)}
              onClick={handleBackToThisWeek}
            >
              {translate(pager.labelKey)}
            </button>
            <button type="button" className="icon-button" onClick={() => go(1)} aria-label="下一周" title="下一周（→）">
              <Icon name="chevronRight" size={18} />
            </button>
          </div>

          <button type="button" className="icon-button" onClick={() => void refresh()} aria-label="刷新" title="刷新日程" disabled={loading}>
            <Icon name="refresh" size={18} />
          </button>

          <div className="week-create-wrap" ref={menuRef}
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false) }}>
            <button
              ref={createButtonRef}
              type="button"
              className="btn btn-primary btn-sm"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls="week-create-menu"
              onClick={() => setMenuOpen((value) => !value)}
            >
              <Icon name="plus" size={16} />
              新建
            </button>

            <WeekCreateMenu
              open={menuOpen}
              returnFocusRef={createButtonRef}
              onManualCreate={() => {
                setMenuOpen(false)
                setCreateStart(initialWeekStartTime(requestedWeekStart ?? viewWeekStart, Date.now()))
              }}
              onImportFile={onImportFile}
              onImportVideo={() => setVideoOpen(true)}
              onClose={() => setMenuOpen(false)}
              fileHintKey="import.menuFileHint"
              videoHintKey="import.menuVideoHint"
            />
          </div>
        </div>
      </header>

      {videoOpen && <WeekVideoNotice onClose={() => setVideoOpen(false)} />}

      {banner && (
        <div className="banner" role="alert">
          <Icon name="alert" size={18} />
          <span>{banner}</span>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setBanner(undefined)}>
            关闭
          </button>
        </div>
      )}

      {error && createStart === undefined && (
        <div className="banner banner-danger" role="alert">
          <Icon name="alert" size={18} />
          <span>{error}</span>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void refresh()}>
            重试
          </button>
        </div>
      )}

      {created && (
        <div className="week-success" role="status">
          <Icon name="check" size={16} />
          <span>{created}</span>
          <button type="button" className="icon-button" aria-label="关闭创建提示" onClick={() => setCreated(undefined)}>
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {week && summary && summary.total > 0 && (
        <WeekPulse days={week.days} summary={summary} isCurrentWeek={nav.isCurrentWeek}
          onCreate={(date) => startPrompt(`在${dateWithYear(date)}安排 `)} />
      )}

      {week && week.totalCount === 0 && (
        <div className="empty-week-banner">
          <span className="empty-week-mark"><Icon name="calendar" size={22} /></span>
          <div>
            <strong>这一周还没有安排</strong>
            <p>选一天添加日程，或用示例开始对话。</p>
          </div>
          <div className="empty-week-actions">
            <button
              type="button"
              className="empty-suggestion"
              onClick={() => startPrompt(`${dateWithYear(suggestionDate)}上午 10:00 开会 1 小时`)}
            >
              安排会议
            </button>
            <button
              type="button"
              className="empty-suggestion"
              onClick={() => startPrompt(`${dateWithYear(suggestionDate)}下午 2:00 专注 2 小时`)}
            >
              专注时间
            </button>
            <button
              type="button"
              className="empty-suggestion"
              onClick={() => startPrompt(`${dateWithYear(nav.isCurrentWeek ? nowMinute : viewWeekStart)}晚上 7:00 运动 1 小时`)}
            >
              安排运动
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => startPrompt(`在${dateWithYear(nav.isCurrentWeek ? nowMinute : viewWeekStart)}安排 `)}>
              问助理
              <Icon name="arrowRight" size={15} />
            </button>
          </div>
        </div>
      )}

      {loading && !week && (
        <div className="week-skeleton" aria-hidden="true">
          {Array.from({ length: 7 }, (_unused, index) => (
            <span key={index} />
          ))}
        </div>
      )}

      {week && view === 'timeline' && (
        <WeekTimeline
          days={week.days}
          empty={week.totalCount === 0}
          onSelect={(eventId) => void openDetail(eventId)}
          onCreate={createOn}
          focusTodaySignal={focusTodayToken}
          highlightEventId={highlightedEventId}
        />
      )}

      {week && view === 'list' && (
        <WeekGrid
          days={week.days}
          onSelect={(eventId) => void openDetail(eventId)}
          onCreate={createOn}
          focusTodaySignal={focusTodayToken}
          highlightEventId={highlightedEventId}
        />
      )}

      {week && view === 'overview' && (
        <WeekOverview
          days={week.days}
          onSelect={(eventId) => void openDetail(eventId)}
          onCreate={createOn}
          highlightEventId={highlightedEventId}
        />
      )}

      {batch?.phase === 'done' && (
        <section className="import-results panel">
          <header className="import-results-head">
            <strong>{translate('import.batchSummary', {
              ok: batch.files.filter((file) => file.phase === 'written').length,
              failed: batch.files.filter((file) => file.phase === 'failed').length
            })}</strong>
          </header>
          <ul>
            {batch.files.map((file, index) => (
              <li key={`${file.fileName}-${index}`} className={file.phase === 'failed' ? 'is-fail' : ''}>
                <span title={file.fileName}>{middleEllipsis(file.fileName, 32)}</span>
                <span>
                  {file.phase === 'written'
                    ? '已写入'
                    : file.phase === 'no_schedule'
                      ? translate('import.noScheduleFound', { name: file.fileName })
                      : file.reasonKey
                        ? translate(file.reasonKey, { name: file.fileName })
                        : translate(`import.failureKind.${file.failureKind ?? 'parse'}`)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {picker.input}

      {createStart !== undefined && (
        <CreateEventDrawer
          startAt={createStart}
          onClose={() => setCreateStart(undefined)}
          onCreated={({ event, conflicts }) => {
            setCreateStart(undefined)
            setBanner(undefined)
            const targetWeek = eventWeekStart(event)
            if (targetWeek !== viewWeekStart) void load(targetWeek)
            setHighlight(event.eventId, Date.now() + 3_000)
            setCreated(`已创建「${event.title}」${conflicts.length ? `，与 ${conflicts.length} 项时间重叠` : ''}`)
          }}
        />
      )}
    </main>
  )
}
