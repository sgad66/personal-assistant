import React, { useEffect, useRef, useState } from 'react'
import type { WeekView } from '@shared/domain/types'
import { FOCUS_MAX_MINUTES, FOCUS_TASK_LIMIT, focusProgress, focusTimeLeft, ongoingFocusItems, type FocusStart, type FocusTimer, type FocusTimerAction } from '@shared/focus-timer'
import { formatDateLabel, formatTime, getWeekStart, MINUTE_MS, startOfDay } from '@shared/time-kit'
import Icon, { type IconName } from '../components/Icon'
import FocusScenes, { loadSceneSettings } from '../focus/FocusScenes'
import { FocusDigits, FocusIcon } from '../focus/FocusDial'
import { catalog, matchScene } from '../focus/scenes'
import { usePreferencesStore } from '../stores/preferences-store'
import { useShieldStore } from '../stores/shield-store'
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
  return (
    <section className="focus-timer-card" aria-label="专注计时">
      <div className="focus-timer-title" title={timer.task}><span>{timer.task}</span></div>
      <FocusDigits style={style} value={remaining} compact={compact} progress={progress} />
      {!compact && <progress className={style === 'nebula' ? 'sr-only' : 'focus-progress'}
        value={progress} max={1} aria-label="专注进度" />}
      <p className="focus-timer-status" role="status">
        {complete ? (compact ? '计时结束' : '辛苦了，休息一下吧') : paused ? '已暂停' : '专注中'}
      </p>
      <div className="focus-timer-controls">
        <button className="focus-button" type="button" aria-label="记下进度" title="记下进度" onClick={onRecord}>
          <FocusIcon style={style} name="pencil" size={16} />{!compact && '记进度'}
        </button>
        {!complete && (
          <button className="focus-button focus-toggle" type="button" aria-label={toggleLabel} title={toggleLabel}
            onClick={() => onAction(paused ? 'resume' : 'pause')}>
            <FocusIcon style={style} name={paused ? 'play' : 'pause'} size={compact ? 16 : 26} />
          </button>
        )}
        {compact && <button className="focus-button" type="button" aria-label="恢复专注界面" title="恢复专注界面"
          onClick={() => onAction('restore')}>
          <FocusIcon style={style} name="focus" size={16} />
        </button>}
        <button className="focus-button" type="button" aria-label="结束专注" title="结束专注" onClick={onEnd}>
          <FocusIcon style={style} name="close" size={16} />{!compact && '结束'}
        </button>
      </div>
    </section>
  )
}

// Keep extra tasks out of the central timer. Native dialogs handle focus and Escape.
function FocusList({ label, title, icon, children }: {
  label: string
  title: string
  icon: IconName
  children: (close: () => void) => React.ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => { if (dialog.current?.open) dialog.current.close() }
  return <>
    <button type="button" className="focus-button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <Icon name={icon} size={16} />{label}
    </button>
    <dialog className="focus-end focus-list" ref={dialog} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="focus-button" onClick={close} aria-label="关闭"><Icon name="close" /></button>
      </header>
      <ul>{children(close)}</ul>
    </dialog>
  </>
}

const presets = [15, 25, 45]

export default function FocusPage({ onExit }: { readonly onExit: () => void }): React.ReactElement {
  const style = usePreferencesStore(state => state.uiStyle)
  const { timer, now, error, setError } = useFocusTimer()
  const shield = useShieldStore(s => s.view)
  const shieldBusy = useShieldStore(s => s.busy)
  const shieldOn = !!shield?.enabled && !shield.pausedUntil
  const currentWeek = getWeekStart(now)
  const [week, setWeek] = useState<WeekView>()
  const [scheduleError, setScheduleError] = useState('')
  const [task, setTask] = useState('')
  const [step, setStep] = useState<string>()
  const taskField = useRef<HTMLInputElement>(null)
  const [assignmentId, setAssignmentId] = useState('')
  const [assignments] = useState(() => readAssignments().filter(item => !item.done))
  const [history] = useState(readProgress)
  const [saved, setSaved] = useState<Progress>()
  const [review, setReview] = useState(false)
  const previous = history.find(row => row.id === timer?.session?.id)
  const current = saved ?? previous
  const progressStep = current?.step === timer?.task ? undefined : current?.step
  const suggestion = timer ? undefined : estimate(history, step?.trim() || task.trim())
  const [minutes, setMinutes] = useState('25')
  const [custom, setCustom] = useState(false)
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
  const unfinished = history.filter(row => !row.actual)
  const duration = Number(minutes)
  const validDuration = Number.isInteger(duration) && duration >= 1 && duration <= FOCUS_MAX_MINUTES

  function chooseMinutes(value: number) {
    setMinutes(String(value))
    setCustom(!presets.includes(value))
  }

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
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || (event.target as Element).closest('dialog') || confirm.current?.open) return
      event.preventDefault()
      if (timer) end()
      else onExit()
    }}>
      <header className="focus-top">
        <h1 className="sr-only">专注模式</h1>
        {timer ? (
          <button type="button" className="focus-button" onClick={() => void action('float')} aria-label="切换到置顶浮窗">
            <FocusIcon style={style} name="panel" size={17} />置顶浮窗
          </button>
        ) : (
          <button type="button" className="focus-button" onClick={onExit}>
            <FocusIcon style={style} name="chevronLeft" size={18} />返回
          </button>
        )}
        <div className="focus-current-clock">
          {shield && <button type="button" role="switch" className="focus-button focus-shield"
            aria-label="专注护盾" aria-checked={shieldOn} disabled={shieldBusy}
            title={shield.pausedUntil ? '恢复专注护盾' : shieldOn ? '关闭专注护盾' : '开启专注护盾'}
            onClick={async () => {
              const ok = await useShieldStore.getState().act(shield.pausedUntil ? { kind: 'resume' } : { kind: 'enabled', value: !shieldOn })
              setError(ok ? '' : useShieldStore.getState().error ?? '护盾操作失败，请重试。')
            }}>
            <Icon name="shield" size={17} />
            {shield.pausedUntil ? '恢复护盾' : shieldOn ? '护盾已开' : '专注护盾'}
          </button>}
          <span>{formatDateLabel(now)}</span>
          <time dateTime={formatTime(now)}>{formatTime(now)}</time>
        </div>
      </header>
      {timer ? (
        <div className="focus-session-top">
          <TimerDisplay timer={timer} now={now} onAction={(value) => void action(value)} onEnd={end} onRecord={end} />
          {current && (progressStep || current.note || current.resource || current.next) && <section className="focus-schedule">
            {progressStep && <h2 title={progressStep}>{progressStep}</h2>}
            {current.note && <p>{current.note}</p>}
            {current.resource && <p>资料 · {current.resource}</p>}
            {current.next && <p>下一步 · {current.next}</p>}
          </section>}
        </div>
      ) : (
        <div className="focus-setup">
          <form className="focus-custom" onSubmit={(event) => {
            event.preventDefault()
            if (validDuration && task.trim()) void start({ task: task.trim(), minutes: duration,
              ...(step?.trim() && { step: step.trim() }), ...(assignmentId && { assignmentId }) })
          }}>
            <FocusDigits style={style} value={preview} />
            <div className="focus-durations" role="group" aria-label="专注时长">
              {presets.map(value => (
                <button key={value} type="button" aria-pressed={!custom && value === duration}
                  onClick={() => chooseMinutes(value)}>{value} 分钟</button>
              ))}
              {custom ? (
                <div className="focus-minutes">
                  <input autoFocus type="number" min={1} max={FOCUS_MAX_MINUTES} step={1} required aria-label="时长（分钟）"
                    aria-invalid={!validDuration} aria-describedby={validDuration ? undefined : 'focus-duration-error'}
                    value={minutes} onFocus={event => event.currentTarget.select()} onChange={event => setMinutes(event.target.value)} />
                  分钟
                  <div className="focus-steppers">
                    {[1, -1].map(delta => (
                      <button type="button" key={delta} aria-label={delta > 0 ? '增加一分钟' : '减少一分钟'}
                        disabled={validDuration && duration === (delta > 0 ? FOCUS_MAX_MINUTES : 1)}
                        onClick={() => setMinutes(String(Math.max(1, Math.min(FOCUS_MAX_MINUTES, Math.trunc(duration) + delta))))}>
                        <Icon name="chevronRight" size={15} />
                      </button>
                    ))}
                  </div>
                </div>
              ) : <button type="button" onClick={() => setCustom(true)}>自定义</button>}
            </div>
            {!validDuration && (
              <p id="focus-duration-error" className="focus-timer-error" role="status">
                请输入 1 至 {FOCUS_MAX_MINUTES} 之间的整数分钟
              </p>
            )}
            <div className="focus-fields">
              <div className="focus-task">
                <FocusIcon style={style} name={assignmentId ? 'checkCircle' : 'pencil'} size={17} />
                <input ref={taskField} aria-label="专注事项" autoFocus autoComplete="off" maxLength={FOCUS_TASK_LIMIT}
                  required placeholder="这次想专注做什么？" value={task} onChange={event => {
                    setAssignmentId('')
                    setTask(event.target.value)
                  }} />
                {step === undefined && <button type="button" className="focus-button" aria-label="添加步骤"
                  onClick={() => setStep('')}><Icon name="plus" size={14} />步骤</button>}
              </div>
              {step !== undefined && <div className="focus-task focus-step">
                <span>步骤</span>
                <input autoFocus aria-label="估时步骤" placeholder="例如，整理结果" list="focus-steps" maxLength={FOCUS_TASK_LIMIT}
                  value={step} onChange={event => setStep(event.target.value)} />
                <datalist id="focus-steps">{[...new Set(['调试', '整理结果', '写报告', ...history.map(row => row.step)])]
                  .map(value => <option key={value} value={value} />)}</datalist>
                <button type="button" className="focus-button" aria-label="移除步骤" onClick={() => {
                  setStep(undefined)
                  taskField.current?.focus()
                }}><Icon name="close" size={16} /></button>
              </div>}
            </div>
            {suggestion && <div className="focus-estimate">
              <details>
                <summary>建议 {suggestion.minutes} 分钟</summary>
                <p>最近 {suggestion.samples.length} 次完成用时的中位数。预计 → 实际（分钟）</p>
                <p>{suggestion.samples.map(row => row.planned + ' → ' + row.actual).join('、')}</p>
              </details>
              <button type="button" className="focus-button" onClick={() => chooseMinutes(suggestion.minutes)}>采用建议</button>
            </div>}
            <button className="focus-button focus-primary" disabled={starting || !task.trim() || !validDuration} type="submit">
              <FocusIcon style={style} name="play" size={19} />开始专注
            </button>
          </form>
          <div className="focus-options">
            {assignments.length > 0 && <FocusList label={assignmentId ? '已关联待办' : '选待办'} title="关联待办" icon="checkCircle">
              {close => assignments.map(item => {
                const linked = item.id === assignmentId
                return <li key={item.id}>
                  <button className="focus-pick" type="button" aria-pressed={linked} onClick={() => {
                    setAssignmentId(linked ? '' : item.id)
                    if (!linked) setTask(item.title)
                    close()
                    taskField.current?.focus()
                  }}>
                    {item.title}{linked ? <span>取消关联</span> : <Icon name="chevronRight" size={16} />}
                  </button>
                </li>
              })}
            </FocusList>}
            {unfinished.length > 0 && <FocusList label="继续上次" title="继续上次任务" icon="history">
              {close => unfinished.map(row => <li key={row.id}>
                <div><strong>{row.task}{row.task !== row.step && ' · ' + row.step}</strong>
                  <span>{row.note}</span><span>{row.resource}</span>
                  <span>{row.next && '下一步 · ' + row.next}</span>
                  <span>{row.remainingMs ? '剩余 ' + Math.ceil(row.remainingMs / MINUTE_MS) : '新一轮 ' + row.planned} 分钟</span>
                </div>
                <button className="focus-button" disabled={starting} onClick={() => {
                  close()
                  void start(resumeRequest(row))
                }}>继续</button>
              </li>)}
            </FocusList>}
            {ongoing.length > 0 && <FocusList label="当前日程" title="正在进行的日程" icon="calendar">
              {close => ongoing.map(item => <li key={item.eventId}>
                <div>
                  <strong>{item.title}</strong>
                  <span>{formatTime(item.endAt)} 结束 · 剩余约 {Math.ceil((item.endAt - now) / MINUTE_MS)} 分钟</span>
                </div>
                <button type="button" className="focus-button" disabled={starting}
                  aria-label={'按日程开始：' + item.title} onClick={() => {
                    close()
                    void start({ eventId: item.eventId })
                  }}>按日程开始</button>
              </li>)}
            </FocusList>}
            {scheduleError && <p role="status" className="focus-schedule-error">{scheduleError}</p>}
          </div>
        </div>
      )}
      {error && <p className="focus-timer-error" role="alert">{error}</p>}
      <FocusScenes task={task} timer={timer} now={now} />
      {timer && (
        <dialog ref={confirm} className="focus-end" aria-labelledby="focus-end-title" onCancel={() => setReview(false)}>
          <h2 id="focus-end-title">{timer.session ? '进度复盘' : '结束本次专注？'}</h2>
          {timer.session && <p className="focus-review-task" title={timer.task}>{timer.task}</p>}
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
