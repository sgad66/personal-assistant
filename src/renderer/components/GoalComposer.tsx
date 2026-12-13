import React, { useEffect, useRef, useState } from 'react'
import type { GoalCadence } from '@shared/domain/types'
import type { GoalCreateInput, GoalPlan, GoalView } from '@shared/ipc-contracts'
import { GOAL_STEP_LENGTH, GOAL_STEP_LIMIT } from '@shared/goals/plan'
import { DAY_MS, formatLocalDate, formatTime } from '@shared/time-kit'
import Icon from './Icon'

const WEEKDAYS = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 0, label: '周日' }
] as const

const CADENCES: readonly { value: GoalCadence; label: string; hint: string }[] = [
  { value: 'daily', label: '每天', hint: '每天固定时间回来看一次' },
  { value: 'weekdays', label: '工作日', hint: '周一到周五，跳过周末' },
  { value: 'weekly', label: '每周', hint: '每周固定一天检查' },
  { value: 'interval', label: '间隔', hint: '每隔一段时间检查一次' },
  { value: 'once', label: '一次', hint: '只在指定时间跟进一次' }
]

interface GoalComposerProps {
  readonly example?: GoalCreateInput
  readonly draft?: GoalView
  readonly onCreate: (input: GoalCreateInput) => Promise<boolean>
  readonly onCancel: () => void
}

export function GoalComposer({ example, draft, onCreate, onCancel }: GoalComposerProps): React.ReactElement {
  const initial = draft ?? example
  const [title, setTitle] = useState(initial?.title ?? '')
  const [instruction, setInstruction] = useState(initial?.instruction ?? '')
  const [cadence, setCadence] = useState<GoalCadence>(initial?.cadence ?? 'daily')
  const [clock, setClock] = useState(() =>
    [initial?.hour ?? 9, initial?.minute ?? 0].map(value => String(value).padStart(2, '0')).join(':')
  )
  const [weekday, setWeekday] = useState(initial?.weekday ?? 1)
  const [intervalValue, setIntervalValue] = useState(String(initial?.intervalMinutes ?? 60))
  const [intervalUnit, setIntervalUnit] = useState<'分钟' | '小时'>('分钟')
  const [onceDate, setOnceDate] = useState(() => formatLocalDate(initial?.onceAt ?? Date.now() + DAY_MS))
  const [onceClock, setOnceClock] = useState(() => initial?.onceAt ? formatTime(initial.onceAt) : '09:00')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const [plan, setPlan] = useState<GoalPlan | undefined>(() => draft?.steps?.length
    ? { source: draft.planSource ?? 'local', steps: draft.steps.map(step => step.title) }
    : undefined)
  const [reviewing, setReviewing] = useState(Boolean(plan))
  const form = useRef<HTMLFormElement>(null)
  const trimmedTitle = title.trim()
  const details = { title: trimmedTitle, instruction: instruction.trim() || trimmedTitle }

  useEffect(() => {
    form.current?.scrollIntoView?.({ block: 'nearest' })
  }, [reviewing])

  const generate = async (): Promise<void> => {
    if (!trimmedTitle || submitting) return
    setSubmitting(true)
    setFormError(undefined)
    try {
      const result = await window.pa.goal.plan(details)
      setPlan(result)
      setReviewing(true)
    } catch {
      setFormError('暂时无法拆解目标，请稍后重试。')
    } finally {
      setSubmitting(false)
    }
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!reviewing || !plan) return generate()
    if (submitting) return
    const steps = plan.steps.map(step => step.trim())
    if (steps.some(step => !step)) {
      setFormError('请补全空白步骤，或将它删除。')
      return
    }
    const onceAt = clockOfDate(onceDate, onceClock)
    if (cadence === 'once' && (!Number.isFinite(onceAt) || onceAt <= Date.now())) {
      setFormError('请选择一个未来的跟进时间。')
      return
    }
    const [hour, minute] = parseClock(cadence === 'once' ? onceClock : clock)
    const input: GoalCreateInput = {
      ...details,
      steps,
      ...(draft ? { draftId: draft.goalId } : {}),
      cadence,
      ...(cadence === 'interval'
        ? {
            intervalMinutes: Math.min(
              1440,
              Math.max(15, Math.round((Number(intervalValue) || 60) * (intervalUnit === '小时' ? 60 : 1)))
            )
          }
        : { hour, minute }),
      ...(cadence === 'weekly' ? { weekday } : {}),
      ...(cadence === 'once' ? { onceAt } : {})
    }
    setSubmitting(true)
    setFormError(undefined)
    const ok = await onCreate(input)
    setSubmitting(false)
    if (!ok) setFormError('没有保存成功，请再试一次。')
  }

  if (!reviewing || !plan) return (
    <form ref={form} className="goal-composer" onSubmit={(event) => void submit(event)}>
      <header className="goal-composer-head">
        <div>
          <h2>你想完成什么？</h2>
          <p>先拆成可执行的步骤，确认计划后再开始跟进。</p>
        </div>
        <button type="button" className="icon-button" aria-label="关闭新建目标" onClick={onCancel}>
          <Icon name="close" size={16} />
        </button>
      </header>

      <label className="goal-field">
        <span>目标名称</span>
        <input
          value={title}
          disabled={submitting}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={50}
          placeholder="例如，两周内写完论文初稿"
          autoFocus
        />
      </label>

      <label className="goal-field">
        <span>补充要求（选填）</span>
        <textarea
          value={instruction}
          disabled={submitting}
          onChange={(event) => setInstruction(event.target.value)}
          maxLength={300}
          rows={3}
          placeholder="可以写下目前进展、可用时间，或希望助理重点跟进的部分。"
        />
      </label>

      {formError && <p className="goal-form-error" role="alert">{formError}</p>}
      <div className="goal-composer-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>取消</button>
        {plan && (
          <button type="button" className="btn btn-quiet" disabled={!trimmedTitle || submitting}
            onClick={() => {
              setFormError(undefined)
              setReviewing(true)
            }}>
            保留原步骤
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={submitting || !trimmedTitle}>
          <Icon name={plan ? 'refresh' : 'target'} size={16} />
          {submitting ? '正在拆解…' : plan ? '重新拆解' : 'AI 拆解目标'}
        </button>
      </div>
    </form>
  )

  return (
    <form ref={form} className="goal-composer" onSubmit={(event) => void submit(event)}>
      <header className="goal-composer-head">
        <div>
          <h2>{trimmedTitle}</h2>
          {details.instruction !== trimmedTitle && <p>{details.instruction}</p>}
        </div>
        <button type="button" className="btn btn-quiet btn-sm" disabled={submitting}
          onClick={() => {
            setFormError(undefined)
            setReviewing(false)
          }}>
          <Icon name="pencil" size={14} />修改目标
        </button>
      </header>

      <StepEditor plan={plan} onChange={setPlan} disabled={submitting} />

      <fieldset className="goal-field goal-cadence-field">
        <legend>跟进节奏</legend>
        <div className="goal-cadence-options">
          {CADENCES.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`goal-cadence-option ${cadence === option.value ? 'is-active' : ''}`}
              aria-pressed={cadence === option.value}
              title={option.hint}
              onClick={() => setCadence(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="goal-cadence-hint">
          {CADENCES.find((option) => option.value === cadence)?.hint}
        </p>
      </fieldset>

      <div className="goal-time-row">
        {cadence !== 'interval' && cadence !== 'once' && (
          <label className="goal-field goal-field-inline">
            <span>时间</span>
            <input type="time" required value={clock} onChange={(event) => setClock(event.target.value)} />
          </label>
        )}
        {cadence === 'weekly' && (
          <label className="goal-field goal-field-inline">
            <span>星期</span>
            <select value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>
              {WEEKDAYS.map((day) => (
                <option key={day.value} value={day.value}>
                  {day.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {cadence === 'interval' && (
          <>
            <label className="goal-field goal-field-inline">
              <span>每隔</span>
              <input
                type="number"
                required
                min={intervalUnit === '小时' ? 1 : 15}
                max={intervalUnit === '小时' ? 24 : 1440}
                value={intervalValue}
                onChange={(event) => setIntervalValue(event.target.value)}
              />
            </label>
            <label className="goal-field goal-field-inline">
              <span>单位</span>
              <select
                value={intervalUnit}
                onChange={(event) => setIntervalUnit(event.target.value as '分钟' | '小时')}
              >
                <option value="分钟">分钟</option>
                <option value="小时">小时</option>
              </select>
            </label>
          </>
        )}
        {cadence === 'once' && (
          <>
            <label className="goal-field goal-field-inline">
              <span>日期</span>
              <input
                type="date"
                required
                value={onceDate}
                onChange={(event) => setOnceDate(event.target.value)}
              />
            </label>
            <label className="goal-field goal-field-inline">
              <span>时间</span>
              <input
                type="time"
                required
                value={onceClock}
                onChange={(event) => setOnceClock(event.target.value)}
              />
            </label>
          </>
        )}
      </div>

      {formError && <p className="goal-form-error" role="alert">{formError}</p>}

      <div className="goal-composer-actions">
        <button type="button" className="btn btn-quiet" disabled={submitting} onClick={onCancel}>
          {draft ? '取消修改' : '取消'}
        </button>
        <button type="submit" className="btn btn-primary" disabled={submitting || title.trim().length === 0}>
          {submitting ? '正在保存…' : '确认并开始跟进'}
        </button>
      </div>
    </form>
  )
}

interface StepEditorProps {
  readonly plan: GoalPlan
  readonly onChange: (plan: GoalPlan) => void
  readonly disabled: boolean
}

function StepEditor({ plan, onChange, disabled }: StepEditorProps): React.ReactElement {
  const { steps, source } = plan
  const replace = (i: number, ...values: string[]): void => {
    const next = [...steps]
    next.splice(i, 1, ...values)
    onChange({ source, steps: next })
  }
  const move = (i: number, offset: number): void => {
    const next = [...steps]
    next.splice(i, 1)
    next.splice(i + offset, 0, steps[i])
    onChange({ source, steps: next })
  }
  return (
    <fieldset className="goal-editor" disabled={disabled}>
      <legend>确认步骤</legend>
      <p role="status">
        {source === 'ai' ? 'AI 已拆解目标。' : source === 'local'
          ? '未启用文字模型，已使用本地模板。' : 'AI 暂时无法拆解，已使用本地模板。'}
        可以修改内容、增删步骤或调整顺序。
      </p>
      <ol>
        {steps.map((step, index) => (
          <li key={index}>
            <span aria-hidden="true">{index + 1}</span>
            <div className="goal-field">
              <textarea
                aria-label={`步骤 ${index + 1}`}
                rows={1}
                maxLength={GOAL_STEP_LENGTH}
                placeholder="写下完成这一步要做的事"
                value={step}
                onChange={(event) => replace(index, event.target.value)}
                autoFocus={step === '' && index === steps.length - 1}
              />
            </div>
            <button type="button" className="icon-button" disabled={index === 0}
              aria-label={`上移步骤 ${index + 1}`} title="上移" onClick={() => move(index, -1)}>
              <Icon name="arrowUp" size={15} />
            </button>
            <button type="button" className="icon-button" disabled={index === steps.length - 1}
              aria-label={`下移步骤 ${index + 1}`} title="下移" onClick={() => move(index, 1)}>
              <Icon name="arrowDown" size={15} />
            </button>
            <button type="button" className="icon-button" disabled={steps.length === 1}
              aria-label={`删除步骤 ${index + 1}`} title="删除" onClick={() => replace(index)}>
              <Icon name="trash" size={15} />
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-quiet btn-sm" disabled={steps.length >= GOAL_STEP_LIMIT}
        onClick={() => onChange({ source, steps: [...steps, ''] })}>
        <Icon name="plus" size={15} />添加步骤
      </button>
      <span className="goal-editor-count">{steps.length} / {GOAL_STEP_LIMIT}</span>
    </fieldset>
  )
}

function parseClock(value: string): [number, number] {
  const [hour, minute] = value.split(':').map((part) => Number.parseInt(part, 10))
  return [Number.isFinite(hour) ? Math.min(23, Math.max(0, hour)) : 9, Number.isFinite(minute) ? Math.min(59, Math.max(0, minute)) : 0]
}

function clockOfDate(date: string, time: string): number {
  return new Date(`${date}T${time}:00`).getTime()
}
