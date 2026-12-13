import React, { useEffect, useRef, useState } from 'react'
import type { WeekView } from '@shared/domain/types'
import { FOCUS_MAX_MINUTES, FOCUS_TASK_LIMIT, focusProgress, focusTimeLeft, ongoingFocusItems, type FocusStart, type FocusTimer, type FocusTimerAction } from '@shared/focus-timer'
import { formatDateLabel, formatTime, getWeekStart, MINUTE_MS, startOfDay } from '@shared/time-kit'
import Icon from '../components/Icon'
import FocusScenes, { loadSceneSettings } from '../focus/FocusScenes'
import { FocusDigits, FocusIcon } from '../focus/FocusDial'
import { catalog, matchScene } from '../focus/scenes'
import { usePreferencesStore } from '../stores/preferences-store'
import { readAssignments } from '../components/home/AssignmentTodos'
import { estimate, readProgress, resumeRequest, type Progress } from '../focus-progress'
import FocusReview from './FocusReview'

function focusError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : fallback
}

function useFocusTimer() {
  const [timer, setTimer] = useState<FocusTimer | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = (): void => setNow(Date.now())
    const interval = window.setInterval(tick, timer?.phase === 'running' ? 250 : 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [timer?.phase])

  useEffect(() => {
    let current = true
    let hasUpdate = false
    const apply = (value: FocusTimer | null): void => {
      // A pre-start clock tick can round the first displayed second up to 25:01.
      setNow(Date.now())
      setTimer(value)
    }
    const unsubscribe = window.pa.focus.onChanged((value) => {
      hasUpdate = true
      apply(value)
    })
    void window.pa.focus.read().then((value) => {
      if (current && !hasUpdate) apply(value)
    }).catch((reason) => {
      if (current && !hasUpdate) setError(focusError(reason, '读取专注计时失败。'))
    })
    return () => {
      current = false
      unsubscribe()
    }
  }, [])
  return { timer, now, error, setError }
}

function TimerDisplay({ timer, now, compact, onAction, onEnd, onRecord }: {
  readonly onRecord: () => void
  readonly timer: FocusTimer
  readonly now: number
  readonly compact?: boolean
  readonly onAction: (action: FocusTimerAction) => void
  readonly onEnd: () => void
}): React.ReactElement {
  const remaining = focusTimeLeft(timer, now)
  const style = usePreferencesStore(state => state.uiStyle)
  const progress = focusProgress(timer, now)
  const paused = timer.phase === 'paused'
  const complete = timer.phase === 'complete'
  const toggleLabel = paused ? '继续计时' : '暂停计时'
  const windowLabel = compact ? '恢复专注界面' : '切换到置顶浮窗'
  return (
    <section className="focus-timer-card" aria-label="专注计时">
      <div className="focus-timer-title" title={timer.task}><span>{timer.task}</span></div>
      <FocusDigits style={style} value={remaining} compact={compact} progress={progress} />
      {!compact && <progress className="focus-progress" value={progress} max={1} aria-label="专注进度" />}
      <p className="focus-timer-status" role="status">
        {complete ? (compact ? '计时结束' : '辛苦了，休息一下吧') : paused ? '已暂停' : '专注中'}
      </p>
      <div className="focus-timer-controls">
        <button className="focus-button" type="button" aria-label="记下进度" title="记下进度" onClick={onRecord}>{compact ? <Icon name="pencil" size={16} /> : '记下进度'}</button>
        {!complete && (
          <button className="focus-button" type="button" aria-label={toggleLabel} title={toggleLabel}
            onClick={() => onAction(paused ? 'resume' : 'pause')}>
            <FocusIcon style={style} name={paused ? 'play' : 'pause'} size={16} />{compact ? undefined : toggleLabel}
          </button>
        )}
        <button className="focus-button" type="button" aria-label={windowLabel} title={windowLabel}
          onClick={() => onAction(compact ? 'restore' : 'float')}>
          <FocusIcon style={style} name={compact ? 'focus' : 'panel'} size={16} />{compact ? undefined : '置顶浮窗'}
        </button>
        <button className="focus-button" type="button" aria-label="结束专注" title="结束专注" onClick={onEnd}>
          <FocusIcon style={style} name="close" size={16} />{compact ? undefined : '结束专注'}
        </button>
      </div>
    </section>
  )
}

export default function FocusPage({ onExit }: { readonly onExit: () => void }): React.ReactElement {
  const style = usePreferencesStore(state => state.uiStyle)
  const { timer, now, error, setError } = useFocusTimer()
  const currentWeek = getWeekStart(now)
  const [week, setWeek] = useState<WeekView>()
  const [scheduleError, setScheduleError] = useState('')
  const [task, setTask] = useState('')
  const [step, setStep] = useState('')
  const [assignmentId, setAssignmentId] = useState('')
  const [assignments] = useState(() => readAssignments().filter(item => !item.done))
  const [history] = useState(readProgress)
  const [saved, setSaved] = useState<Progress>()
  const [review, setReview] = useState(false)
  const previous = history.find(row => row.id === timer?.session?.id)
  const current = saved ?? previous
  const suggestion = timer ? undefined : estimate(history, step.trim() || task.trim())
  const [minutes, setMinutes] = useState('25')
  const [starting, setStarting] = useState(false)
  const workspace = useRef<HTMLElement>(null)
  const confirm = useRef<HTMLDialogElement>(null)
  const hasTimer = timer !== null
  const hadTimer = useRef(false)

  useEffect(() => {
    if (timer?.session && timer.reviewRequest) {
      setReview(true)
      if (!confirm.current?.open) confirm.current?.showModal()
    } else if (confirm.current?.open) {
      closeReview()
    }
  }, [timer?.phase, timer?.session?.id, timer?.reviewRequest])

  useEffect(() => {
    if (hasTimer) workspace.current?.focus({ preventScroll: true })
    if (!hasTimer && hadTimer.current) onExit()
    hadTimer.current = hasTimer
  }, [hasTimer, onExit])

  useEffect(() => {
    if (hasTimer) return
    let latest = 0
    const load = (): void => {
      const request = ++latest
      void window.pa.schedule.week({ weekStart: currentWeek }).then((value) => {
        if (request !== latest) return
        setWeek(value)
        setScheduleError('')
      }).catch(() => {
        if (request !== latest) return
        setWeek(undefined)
        setScheduleError('暂时无法读取当前日程。')
      })
    }
    const unsubscribe = window.pa.schedule.onChanged(load)
    load()
    return () => {
      latest += 1
      unsubscribe()
    }
  }, [currentWeek, hasTimer])

  const todayItems = week?.days.find((day) => day.date === startOfDay(now))?.items ?? []
  const ongoing = ongoingFocusItems(todayItems, now)
  const duration = Number(minutes)
  const validDuration = Number.isInteger(duration) && duration >= 1 && duration <= FOCUS_MAX_MINUTES

  const preview = validDuration
    ? focusTimeLeft({ task, phase: 'paused', durationMs: duration * MINUTE_MS, remainingMs: duration * MINUTE_MS }, now).replace(/^00:/, '')
    : '–:––'

  async function start(request: FocusStart): Promise<void> {
    if (starting) return
    setStarting(true)
    setError('')
    try {
      await window.pa.focus.start(request)
    } catch (reason) {
      setError(focusError(reason, '开始专注失败，请重试。'))
    } finally {
      setStarting(false)
    }
  }

  async function action(value: FocusTimerAction): Promise<void> {
    setError('')
    try {
      await window.pa.focus.act(value)
    } catch (reason) {
      setError(focusError(reason, '操作失败，请重试。'))
    }
  }

  function end(): void {
    if (timer?.phase === 'complete' && !timer.session) {
      void action('end')
      return
    }
    if (timer?.session && timer.phase === 'running') {
      void action('record')
      return
    }
    setReview(true)
    confirm.current?.showModal()
  }

  function closeReview() {
    setReview(false)
    confirm.current?.close()
  }

  return (
    <main ref={workspace} tabIndex={-1} className="focus-workspace" data-style={style}
      data-phase={timer?.phase ?? 'preview'} onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || confirm.current?.open) return
      event.preventDefault()
      if (timer) end()
      else onExit()
    }}>
      {timer ? (
        <div className="focus-session-top">
          <div className="focus-current-clock">
            <span>{formatDateLabel(now)}</span>
            <time dateTime={formatTime(now)}>{formatTime(now)}</time>
          </div>
          <TimerDisplay timer={timer} now={now} onAction={(value) => void action(value)} onEnd={end} onRecord={end} />
          {current && <section className="focus-schedule">
            <h2>{current.step}</h2>
            <p>{current.note}</p>
            {current.resource && <p>资料 · {current.resource}</p>}
            {current.next && <p>下一步 · {current.next}</p>}
          </section>}
        </div>
      ) : (
        <>
          <header className="focus-top">
            <h1><FocusIcon style={style} name={style === 'nebula' ? 'orbit' : 'book'} size={25} />专注模式</h1>
            <button type="button" className="focus-button" onClick={onExit}><FocusIcon style={style} name="chevronLeft" size={17} />返回</button>
          </header>
          <div className="focus-setup">
            <form className="focus-custom" onSubmit={(event) => {
              event.preventDefault()
              if (validDuration && task.trim()) void start({ task: task.trim(), minutes: duration,
                ...(step.trim() && { step: step.trim() }), ...(assignmentId && { assignmentId }) })
            }}>
              <FocusDigits style={style} value={preview} />
              <label className="focus-task">
                <FocusIcon style={style} name="pencil" size={18} />
                <span className="sr-only">专注事项</span>
                <input autoFocus autoComplete="off" maxLength={FOCUS_TASK_LIMIT} required
                  placeholder="这段时间想做什么？" value={task} onChange={(event) => {
                    setAssignmentId('')
                    setTask(event.target.value)
                  }} />
              </label>
              {assignments.length > 0 && <select className="focus-button" aria-label="关联待办" value={assignmentId}
                onChange={event => {
                  setAssignmentId(event.target.value)
                  setTask(assignments.find(item => item.id === event.target.value)?.title ?? '')
                }}>
                <option value="">从待办选择任务</option>
                {assignments.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>}
              <label className="focus-task">
                <input aria-label="估时步骤" placeholder="步骤（默认同任务名）" list="focus-steps" maxLength={FOCUS_TASK_LIMIT}
                  value={step} onChange={event => setStep(event.target.value)} />
                <datalist id="focus-steps">{[...new Set(['调试', '整理结果', '写报告', ...history.map(row => row.step)])]
                  .map(value => <option key={value} value={value} />)}</datalist>
              </label>
              {suggestion && <section className="focus-schedule focus-resume">
                <h2>建议预留 {suggestion.minutes} 分钟</h2>
                <p>最近 {suggestion.samples.length} 次确认完成的中位数。预计 → 实际（分钟）</p>
                <p>{suggestion.samples.map(row => row.planned + ' → ' + row.actual).join('、')}</p>
                <button type="button" className="focus-button" onClick={() => setMinutes(String(suggestion.minutes))}>采用建议</button>
              </section>}
              <div className="focus-durations" role="group" aria-label="专注时长">
                {[15, 25, 45].map(value => (
                  <button key={value} type="button" className="focus-button" aria-pressed={value === duration}
                    onClick={() => setMinutes(String(value))}>{value} 分钟</button>
                ))}
                <div className="focus-minutes">
                  <input type="number" min={1} max={FOCUS_MAX_MINUTES} step={1} required aria-label="时长（分钟）"
                    aria-invalid={!validDuration} aria-describedby={validDuration ? undefined : 'focus-duration-error'}
                    value={minutes} onChange={(event) => setMinutes(event.target.value)} />
                  分钟
                  <div className="focus-steppers">
                    {[1, -1].map(step => (
                      <button type="button" key={step} aria-label={step > 0 ? '增加一分钟' : '减少一分钟'}
                        disabled={validDuration && duration === (step > 0 ? FOCUS_MAX_MINUTES : 1)}
                        onClick={() => setMinutes(String(Math.max(1, Math.min(FOCUS_MAX_MINUTES, Math.trunc(duration) + step))))}>
                        <Icon name="chevronRight" size={15} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {!validDuration && (
                <p id="focus-duration-error" className="focus-timer-error" role="status">
                  请输入 1 至 {FOCUS_MAX_MINUTES} 之间的整数分钟
                </p>
              )}
              <button className="focus-button focus-primary" disabled={starting || !task.trim() || !validDuration} type="submit">
                <FocusIcon style={style} name="play" size={17} />开始专注
              </button>
            </form>
            <div className="focus-options">
              {history.some(row => !row.actual) && <section className="focus-schedule focus-resume">
                <h2>继续上次任务</h2>
                <ul>{history.filter(row => !row.actual).map(row => <li key={row.id}>
                  <div><strong>{row.task} · {row.step}</strong>
                    <span>{row.note}</span><span>{row.resource}</span>
                    <span>{row.next && '下一步 · ' + row.next}</span>
                    <span>{row.remainingMs ? '剩余 ' + Math.ceil(row.remainingMs / MINUTE_MS) : '新一轮 ' + row.planned} 分钟</span>
                  </div>
                  <button className="focus-button" disabled={starting} onClick={() => void start(resumeRequest(row))}>继续</button>
                </li>)}</ul>
              </section>}
              {ongoing.length > 0 && (
                <section className="focus-schedule" aria-labelledby="focus-schedule-title">
                  <h2 id="focus-schedule-title">正在进行的日程</h2>
                  <ul>
                    {ongoing.map((item) => (
                      <li key={item.eventId}>
                        <div>
                          <strong>{item.title}</strong>
                          <span>{formatTime(item.endAt)} 结束 · 剩余约 {Math.ceil((item.endAt - now) / MINUTE_MS)} 分钟</span>
                        </div>
                        <button type="button" className="focus-button" disabled={starting}
                          aria-label={'按日程开始：' + item.title} onClick={() => void start({ eventId: item.eventId })}>按日程开始</button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {scheduleError && <p role="status" className="focus-schedule-error">{scheduleError}</p>}
            </div>
          </div>
        </>
      )}
      {error && <p className="focus-timer-error" role="alert">{error}</p>}
      <FocusScenes task={task} timer={timer} now={now} />
      {timer && (
        <dialog ref={confirm} className="focus-end" aria-labelledby="focus-end-title" onCancel={() => setReview(false)}>
          <h2 id="focus-end-title">{timer.session ? timer.task + ' · 进度复盘' : '结束本次专注？'}</h2>
          {timer.session ? review && <FocusReview timer={timer}
            previous={saved ? { ...saved, spentMs: previous?.spentMs ?? 0 } : previous}
            cancel={closeReview} exit={() => void action('end')} onSave={(row, exit) => {
              setSaved(row)
              if (exit) void action('end')
              else closeReview()
            }} /> : <div>
            <button type="button" className="focus-button" onClick={() => confirm.current?.close()}>继续专注</button>
            <button type="button" className="focus-button focus-primary" onClick={() => void action('end')}>结束并退出</button>
          </div>}
        </dialog>
      )}
    </main>
  )
}

export function FloatingFocusTimer(): React.ReactElement {
  const { timer, now, error, setError } = useFocusTimer()
  const style = usePreferencesStore(state => state.uiStyle)
  const [scene] = useState(loadSceneSettings)
  async function action(value: FocusTimerAction): Promise<void> {
    setError('')
    try {
      await window.pa.focus.act(value)
    } catch (reason) {
      setError(focusError(reason, '操作失败，请重试。'))
    }
  }
  return (
    <main className="focus-float">
      {timer && !scene.plain && <img className="focus-float-art" alt="" style={{ opacity: scene.brightness / 100 }}
        src={catalog[style][scene.activeScene ?? matchScene(timer.task)].image} />}
      {timer && <TimerDisplay compact timer={timer} now={now} onAction={(value) => void action(value)}
        onRecord={() => void action('record')} onEnd={() => void action('record')} />}
      {error && <p className="focus-timer-error" role="alert">{error}</p>}
    </main>
  )
}
