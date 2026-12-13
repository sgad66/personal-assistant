import React, { useEffect, useMemo, useState } from 'react'
import type { GoalCreateInput, GoalView } from '@shared/ipc-contracts'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import {
  goalCadenceLabel,
  goalNextRunLabel,
  goalProgressTone,
  goalStatusLabel
} from '@shared/goals/schedule'
import { useNavigationStore } from '../stores/navigation-store'
import { useGoalStore } from '../stores/goal-store'
import Icon from '../components/Icon'
import { GoalComposer } from '../components/GoalComposer'

export default function GoalsPage(): React.ReactElement {
  const goals = useGoalStore((state) => state.goals)
  const loading = useGoalStore((state) => state.loading)
  const error = useGoalStore((state) => state.error)
  const running = useGoalStore((state) => state.running)
  const init = useGoalStore((state) => state.init)
  const refresh = useGoalStore((state) => state.refresh)
  const create = useGoalStore((state) => state.create)
  const setStep = useGoalStore((state) => state.setStep)
  const setStatus = useGoalStore((state) => state.setStatus)
  const remove = useGoalStore((state) => state.remove)
  const runGoal = useGoalStore((state) => state.run)
  const clearError = useGoalStore((state) => state.clearError)
  const navigate = useNavigationStore((state) => state.navigate)

  const [now, setNow] = useState(() => Date.now())
  const [composer, setComposer] = useState<{ example?: GoalCreateInput; draft?: GoalView }>()
  const [expanded, setExpanded] = useState<string | undefined>(undefined)
  const [confirmDelete, setConfirmDelete] = useState<string | undefined>(undefined)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  useEffect(() => {
    if (!confirmDelete) return undefined
    const timer = window.setTimeout(() => setConfirmDelete(undefined), 3_500)
    return () => window.clearTimeout(timer)
  }, [confirmDelete])

  const stats = useMemo(() => {
    const active = goals.filter((goal) => goal.status === 'active')
    const completed = goals.filter((goal) => goal.status === 'completed')
    const next = active.slice().sort((a, b) => a.nextRunAt - b.nextRunAt)[0]
    return { active: active.length, completed: completed.length, next }
  }, [goals])

  const handleRun = async (goal: GoalView): Promise<void> => {
    await runGoal(goal.goalId)
  }

  const handleDelete = async (goal: GoalView): Promise<void> => {
    if (confirmDelete !== goal.goalId) {
      setConfirmDelete(goal.goalId)
      return
    }
    setConfirmDelete(undefined)
    await remove(goal.goalId)
  }

  return (
    <main className="page goals-page">
      <header className="page-top">
        <div className="page-top-copy">
          <h1>目标</h1>
          <p>AI 拆解目标，确认后按时跟进。每完成一步，勾选更新进度。</p>
        </div>
        <div className="page-top-actions">
          <button type="button" className="btn btn-quiet" onClick={() => navigate('agent')}>
            <Icon name="bubble" size={17} />
            去对话
          </button>
          <button
            type="button"
            className={composer ? 'btn btn-ghost' : 'btn btn-primary'}
            aria-expanded={Boolean(composer)}
            onClick={() => setComposer(composer ? undefined : {})}
          >
            <Icon name={composer ? 'close' : 'plus'} size={17} />
            {composer ? '关闭编辑' : '新建目标'}
          </button>
        </div>
      </header>

      <div className="goals-scroll">
        {goals.some(goal => goal.status !== 'draft') && !composer && (
          <section className="goals-summary" aria-label="目标概览">
            <div className="goals-summary-item">
              <p>跟进中</p>
              <strong>{stats.active}</strong>
            </div>
            <div className="goals-summary-item">
              <p>已完成</p>
              <strong>{stats.completed}</strong>
            </div>
            <div className="goals-summary-item is-wide">
              <p>下次跟进</p>
              <strong className="goals-summary-next">
                {stats.next ? `${goalNextRunLabel(stats.next.nextRunAt, now)} · ${stats.next.title}` : '暂无计划'}
              </strong>
            </div>
          </section>
        )}

        {error && (
          <div className="banner banner-danger" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={clearError}>
              关闭
            </button>
          </div>
        )}

        {composer && (
          <GoalComposer
            key={composer.draft?.goalId ?? 'new'}
            {...composer}
            onCreate={async (input) => {
              const ok = await create(input)
              if (ok) setComposer(undefined)
              return ok
            }}
            onCancel={() => setComposer(undefined)}
          />
        )}

        {goals.length === 0 && !loading && !composer && (
          <EmptyGoals onExample={(example) => setComposer({ example })} />
        )}
        {goals.length > 0 && !composer && (
          <section className="goal-list" aria-label="目标列表">
            {goals.map((goal) => {
              const isRunning = running[goal.goalId] === true || goal.running
              const tone = goalProgressTone(goal.status, goal.progress)
              const expandedHere = expanded === goal.goalId
              const draft = goal.status === 'draft'
              const expired = goal.cadence === 'once' && (goal.onceAt ?? 0) <= now
              const completed = goal.steps?.filter(step => step.done).length
              const next = goal.steps?.findIndex(step => !step.done)
              return (
                <article key={goal.goalId} className={`goal-card tone-${tone}`}>
                  <header className="goal-card-head">
                    <div className="goal-title-row">
                      <span className={`goal-status tone-${tone}`}>
                        <span aria-hidden="true" />
                        {goalStatusLabel(goal.status)}
                      </span>
                      <h2>{goal.title}</h2>
                    </div>
                    <span className="goal-cadence">{goalCadenceLabel(goal)}</span>
                  </header>

                  {goal.instruction !== goal.title && <p className="goal-instruction">{goal.instruction}</p>}

                  {draft ? (
                    <p className="goal-next-step">已拆解为 {goal.steps?.length ?? 0} 步。确认计划后，助理才会开始跟进。</p>
                  ) : (
                    <div className="goal-progress-row">
                      {goal.steps && <span className="goal-count">已完成 {completed} / {goal.steps.length} 步</span>}
                      <div className="goal-progress" role="progressbar" aria-label={`${goal.title}进度`}
                        aria-valuenow={goal.progress} aria-valuemin={0} aria-valuemax={100}>
                        <span style={{ width: `${goal.progress}%` }} />
                      </div>
                      <strong>{goal.progress}%</strong>
                    </div>
                  )}

                  {!draft && goal.steps && (
                    <ul className="goal-checklist">
                      {goal.steps.map((step, stepIndex) => (
                        <li key={stepIndex} className={step.done ? 'is-done' : ''}>
                          <label>
                            <input type="checkbox" checked={step.done}
                              onChange={event => void setStep({ goalId: goal.goalId, stepIndex, done: event.target.checked })} />
                            <span>{step.title}</span>
                            {next === stepIndex && <small>下一步</small>}
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="goal-meta">
                    {goal.status === 'active' && (
                      <span>下次跟进 {goalNextRunLabel(goal.nextRunAt, now)}</span>
                    )}
                    {goal.runCount > 0 && <span>已跟进 {goal.runCount} 次</span>}
                    {goal.lastRunAt !== undefined && (
                      <span>
                        上次 {formatDateLabel(goal.lastRunAt)} {formatTime(goal.lastRunAt)}
                      </span>
                    )}
                    {goal.status === 'paused' && expired && goal.steps && <span>跟进时间已过，仍可勾选步骤。</span>}
                    {goal.createdBy === 'ai' && <span className="goal-origin">来自对话</span>}
                  </div>

                  {goal.nextStep && goal.nextStep !== goal.steps?.[next ?? -1]?.title && (
                    <p className="goal-next-step">{goal.steps ? '助理建议' : '下一步'}：{goal.nextStep}</p>
                  )}

                  <div className="goal-actions">
                    {draft && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setComposer({ draft: goal })}>
                        <Icon name="pencil" size={14} />
                        编辑并确认
                      </button>
                    )}
                    {goal.status === 'active' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isRunning}
                        onClick={() => void handleRun(goal)}
                      >
                        <Icon name="play" size={13} />
                        {isRunning ? '跟进中…' : '立即跟进'}
                      </button>
                    )}
                    {goal.status === 'active' && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => void setStatus(goal.goalId, 'pause')}
                      >
                        <Icon name="pause" size={13} />
                        暂停
                      </button>
                    )}
                    {goal.status === 'paused' && !expired && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => void setStatus(goal.goalId, 'resume')}
                      >
                        <Icon name="play" size={13} />
                        继续
                      </button>
                    )}
                    {!draft && !goal.steps && goal.status !== 'completed' && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => void setStatus(goal.goalId, 'complete')}
                      >
                        <Icon name="check" size={13} />
                        标记完成
                      </button>
                    )}
                    {goal.checkpoints.length > 0 && (
                      <button
                        type="button"
                        className={`btn btn-quiet btn-sm ${expandedHere ? 'is-open' : ''}`}
                        onClick={() => setExpanded(expandedHere ? undefined : goal.goalId)}
                      >
                        <Icon name="note" size={13} />
                        {expandedHere ? '收起记录' : `查看记录 ${goal.checkpoints.length}`}
                      </button>
                    )}
                    <button
                      type="button"
                      className={confirmDelete === goal.goalId ? 'btn btn-danger btn-sm' : 'btn btn-quiet btn-sm is-danger-text'}
                      onClick={() => void handleDelete(goal)}
                    >
                      <Icon name="trash" size={13} />
                      {confirmDelete === goal.goalId ? '确认删除' : '删除'}
                    </button>
                  </div>

                  {expandedHere && (
                    <ul className="goal-history">
                      {goal.checkpoints
                        .slice()
                        .reverse()
                        .map((checkpoint, index) => (
                          <li key={`${checkpoint.at}-${index}`} className={checkpoint.status === 'failed' ? 'is-failed' : ''}>
                            <div className="goal-history-head">
                              <span>
                                {formatDateLabel(checkpoint.at)} {formatTime(checkpoint.at)}
                              </span>
                              <strong>{checkpoint.progress}%</strong>
                            </div>
                            <p>{checkpoint.summary}</p>
                            {checkpoint.nextStep && <em>下一步：{checkpoint.nextStep}</em>}
                          </li>
                        ))}
                    </ul>
                  )}
                </article>
              )
            })}
          </section>
        )}
      </div>
    </main>
  )
}

function EmptyGoals({
  onExample
}: {
  readonly onExample: (input: GoalCreateInput) => void
}): React.ReactElement {
  return (
    <section className="goals-empty">
      <Icon name="target" size={36} strokeWidth={1.5} />
      <h2>想完成什么？</h2>
      <p>新建一个目标，或从下方示例开始。</p>
      <div className="goals-examples">
        <button
          type="button"
          className="goal-example"
          onClick={() =>
            onExample({
              title: '读完一本书',
              instruction: '每天阅读半小时，读完后写一篇读书笔记。',
              cadence: 'daily',
              hour: 21,
              minute: 0
            })
          }
        >
          <Icon name="book" size={20} />
          <strong>读完一本书</strong>
          <span>每天 21:00 跟进阅读和笔记进度</span>
          <Icon name="plus" size={18} />
        </button>
        <button
          type="button"
          className="goal-example"
          onClick={() =>
            onExample({
              title: '写完论文初稿',
              instruction: '检查论文写作进度，记录已经写完的部分，并给出下一步建议。',
              cadence: 'interval',
              intervalMinutes: 120
            })
          }
        >
          <Icon name="note" size={20} />
          <strong>写完论文初稿</strong>
          <span>每 2 小时检查写作进度，记录已完成的部分</span>
          <Icon name="plus" size={18} />
        </button>
      </div>
    </section>
  )
}
