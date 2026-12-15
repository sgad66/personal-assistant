import type { ConversationMessage, Goal, GoalCheckpoint } from '@shared/domain/types'
import type {
  ConversationMessageDto,
  GoalChangeNotice,
  GoalChangeReason,
  GoalCreateInput,
  GoalPlan,
  GoalPlanInput,
  GoalRunResult,
  GoalStatusRequest,
  GoalStepRequest,
  GoalView
} from '@shared/ipc-contracts'
import { messageKeyOf } from '@shared/error-catalog'
import { goalStepProgress } from '@shared/goals/plan'
import { errorText } from '@shared/message-catalog'
import { fail, ok, type Result } from '@shared/result'
import { goalStepsSchema } from '@shared/schemas'
import { MINUTE_MS } from '@shared/time-kit'
import {
  clampProgress,
  computeGoalNextRun,
  goalNextRunLabel,
  initialGoalNextRun,
  normalizeGoalDraft,
  type GoalDraft
} from '@shared/goals/schedule'
import type { ConversationRepository } from '../storage/conversation-repository'
import type { DataStore } from '../storage/data-store'
import type { GoalRepository } from '../storage/goal-repository'
import type { Logger } from '../observability/logger'
import type { GoalRunner } from './goal-runner'

const CHECKPOINT_KEEP = 20
const ONCE_RETRY_DELAY_MS = 15 * MINUTE_MS

export interface GoalServiceDeps {
  readonly store: DataStore
  readonly goals: GoalRepository
  readonly runner: GoalRunner
  readonly conversation: ConversationRepository
  readonly logger: Logger
  readonly clock: () => number
  readonly onChanged?: (notice: GoalChangeNotice) => void
}

export interface GoalFromAiOutcome {
  readonly view?: GoalView
  readonly created: boolean
}

export class GoalService {
  private readonly inFlight = new Map<string, { invalidated: boolean }>()

  constructor(private readonly deps: GoalServiceDeps) {}

  list(): GoalView[] {
    const result = this.deps.goals.list()
    if (!result.ok) return []
    return result.data.map((goal) => this.viewOf(goal))
  }

  isRunning(goalId: string): boolean {
    return this.inFlight.has(goalId)
  }

  find(goalId: string): Goal | undefined {
    return this.deps.goals.find(goalId)
  }

  dueGoals(now: number): Goal[] {
    const result = this.deps.goals.findDue(now)
    return result.ok ? result.data : []
  }

  plan(input: GoalPlanInput): Promise<GoalPlan> {
    return this.deps.runner.plan(input)
  }

  create(input: GoalCreateInput, mobile?: { goalId: string; progress: number; status: 'active' | 'paused' | 'completed' }): Result<GoalView> {
    if (mobile && (input.steps || input.draftId || this.find(mobile.goalId))) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }
    const now = this.deps.clock()
    const draft = normalizeGoalDraft(input, now)
    if (input.steps === undefined && input.draftId === undefined) {
      return this.insertGoal(draft, now, { createdBy: 'user', status: mobile?.status ?? 'active' }, mobile)
    }

    const parsed = goalStepsSchema.safeParse(input.steps)
    if (!parsed.success) return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    if (draft.cadence === 'once' && input.onceAt !== undefined && input.onceAt <= now) {
      return fail('E_TIME_IN_PAST', messageKeyOf('E_TIME_IN_PAST'))
    }
    const steps = parsed.data.map((title) => ({ title, done: false }))
    const nextStep = steps[0]?.title
    if (input.draftId === undefined) {
      return this.insertGoal(draft, now, { createdBy: 'user', status: 'active', steps, nextStep })
    }

    const existing = this.deps.goals.find(input.draftId)
    if (existing?.status !== 'draft') return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    return this.updateGoal(existing.goalId, {
      ...draft,
      onceAt: draft.onceAt,
      status: 'active',
      steps,
      nextStep,
      nextRunAt: initialGoalNextRun(draft, now),
      updatedAt: now
    })
  }

  async createFromAi(draft: GoalDraft, now: number): Promise<GoalFromAiOutcome> {
    const existing = this.deps.goals.findDuplicate(draft.title)
    if (existing) return { view: this.viewOf(existing), created: false }

    const plan = await this.plan({ title: draft.title, instruction: draft.instruction })
    // 生成期间另一次对话可能已经保存了同名草稿。
    const concurrent = this.deps.goals.findDuplicate(draft.title)
    if (concurrent) return { view: this.viewOf(concurrent), created: false }
    const created = this.insertGoal(draft, now, {
      createdBy: 'ai',
      status: 'draft',
      steps: plan.steps.map((title) => ({ title, done: false })),
      planSource: plan.source
    })
    return created.ok ? { view: created.data, created: true } : { created: false }
  }

  setStep({ goalId, stepIndex, done }: GoalStepRequest): Result<GoalView> {
    const goal = this.deps.goals.find(goalId)
    if (!goal?.steps || goal.status === 'draft' || !Number.isInteger(stepIndex) || !goal.steps[stepIndex]) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }
    const step = goal.steps[stepIndex]
    if (step.done === done) return ok(this.viewOf(goal))

    const now = this.deps.clock()
    const steps = goal.steps.map((item, index) => index === stepIndex ? { ...item, done } : item)
    const progress = goalStepProgress(steps)
    const nextStep = steps.find((item) => !item.done)?.title
    const checkpoint: GoalCheckpoint = {
      at: now,
      progress,
      status: 'success',
      summary: `${done ? '完成' : '撤销完成'}「${step.title}」`,
      ...(nextStep ? { nextStep } : {})
    }
    let status = goal.status
    let nextRunAt = goal.nextRunAt
    if (!nextStep) {
      status = 'completed'
    } else if (status === 'completed') {
      const next = computeGoalNextRun(goal, now)
      status = next === undefined ? 'paused' : 'active'
      nextRunAt = next ?? goal.nextRunAt
    }
    return this.updateGoal(goalId, {
      steps,
      progress,
      status,
      nextStep,
      nextRunAt,
      progressNote: checkpoint.summary,
      updatedAt: now,
      checkpoints: [...goal.checkpoints, checkpoint].slice(-CHECKPOINT_KEEP)
    })
  }

  setStatus(request: GoalStatusRequest): Result<GoalView> {
    const goal = this.deps.goals.find(request.goalId)
    if (!goal || goal.status === 'draft' || goal.status === 'completed') {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }
    const now = this.deps.clock()

    if (request.action === 'pause') {
      return this.updateGoal(goal.goalId, { status: 'paused', updatedAt: now })
    }

    if (request.action === 'resume') {
      const nextRunAt = computeGoalNextRun(goal, now)
      if (nextRunAt === undefined) {
        return fail('E_TIME_IN_PAST', messageKeyOf('E_TIME_IN_PAST'))
      }
      return this.updateGoal(goal.goalId, {
        status: 'active',
        nextRunAt,
        updatedAt: now
      })
    }

    if (goal.steps) return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    const checkpoint: GoalCheckpoint = {
      at: now,
      progress: 100,
      status: 'success',
      summary: '你手动标记了这个目标已完成。'
    }
    return this.updateGoal(goal.goalId, {
      status: 'completed',
      progress: 100,
      progressNote: checkpoint.summary,
      updatedAt: now,
      checkpoints: [...goal.checkpoints, checkpoint].slice(-CHECKPOINT_KEEP)
    })
  }

  remove(goalId: string): Result<{ goalId: string }> {
    const goal = this.deps.goals.find(goalId)
    if (!goal) return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    const removed = this.deps.goals.remove(goalId)
    if (!removed.ok || !removed.data) return fail('E_STORE_WRITE_FAIL', messageKeyOf('E_STORE_WRITE_FAIL'))
    this.deps.onChanged?.({ revision: this.deps.store.revision, reason: 'updated' })
    return ok({ goalId })
  }

  async run(goalId: string): Promise<Result<GoalRunResult>> {
    if (this.inFlight.has(goalId)) {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }
    const goal = this.deps.goals.find(goalId)
    if (goal?.status !== 'active') {
      return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
    }

    const startedAt = this.deps.clock()
    const run = { invalidated: false }
    this.inFlight.set(goalId, run)
    this.deps.onChanged?.({
      revision: this.deps.store.revision,
      reason: 'updated',
      goal: this.viewOf(goal)
    })

    let finalGoal: Goal | undefined
    let message: ConversationMessageDto | undefined
    try {
      const checked = await this.deps.runner
        .check(goal, startedAt)
        .catch(() => fail('E_AI_UNAVAILABLE', messageKeyOf('E_AI_UNAVAILABLE')))
      const finishedAt = this.deps.clock()
      const success = checked.ok
      const summary = success ? checked.data.summary : errorText(checked.error.code)
      const nextStep = success ? checked.data.nextStep : undefined
      const updated = this.deps.store.write((draft) => {
        const current = draft.goals.find((item) => item.goalId === goalId)
        if (!current || run.invalidated || current.status !== goal.status) return { current, applied: false }
        const progress = current.steps
          ? goalStepProgress(current.steps)
          : success ? clampProgress(checked.data.progress) : current.progress
        const checkpoint: GoalCheckpoint = {
          at: finishedAt,
          progress,
          status: success ? 'success' : 'failed',
          summary: summary.slice(0, 600),
          ...(nextStep ? { nextStep } : {})
        }
        current.progress = progress
        current.progressNote = summary.slice(0, 300)
        if (nextStep) current.nextStep = nextStep
        current.lastRunAt = finishedAt
        current.lastSummary = checkpoint.summary
        current.runCount += 1
        current.updatedAt = finishedAt
        current.checkpoints = [...current.checkpoints, checkpoint].slice(-CHECKPOINT_KEEP)
        if (success && current.cadence === 'once') {
          // 一次回访结束后仍可勾选步骤，不再安排下一次回访。
          current.status = current.steps ? 'paused' : 'completed'
        } else if (success && !current.steps && progress >= 100) {
          current.status = 'completed'
        } else {
          current.nextRunAt = computeGoalNextRun(current, finishedAt)
            ?? (current.cadence === 'once' ? finishedAt + ONCE_RETRY_DELAY_MS : current.nextRunAt)
        }
        return { current, applied: true }
      })
      if (!updated.ok) return updated
      finalGoal = updated.data.current
      if (!finalGoal || !updated.data.applied) return fail('E_VALIDATION_FAILED', messageKeyOf('E_VALIDATION_FAILED'))
      const body = buildRunMessage(finalGoal, summary, success, finishedAt)
      message = this.appendAssistantMessage(finalGoal.goalId, body, finishedAt)
      return ok({
        goal: { ...this.viewOf(finalGoal), running: false },
        status: success ? 'success' : 'failed',
        source: success ? checked.data.source : 'failed',
        summary: body
      })
    } finally {
      this.inFlight.delete(goalId)
      if (finalGoal) {
        const view = this.viewOf(finalGoal)
        this.deps.onChanged?.({
          revision: this.deps.store.revision,
          reason: 'run',
          goal: view,
          ...(message ? { message } : {})
        })
      }
    }
  }

  private updateGoal(goalId: string, patch: Partial<Goal>): Result<GoalView> {
    const updated = this.deps.goals.update(goalId, patch)
    if (!updated.ok || !updated.data) return fail('E_STORE_WRITE_FAIL', messageKeyOf('E_STORE_WRITE_FAIL'))
    return ok(this.emit('updated', updated.data))
  }

  private insertGoal(
    draft: GoalDraft,
    now: number,
    details: Pick<Goal, 'createdBy' | 'status' | 'steps' | 'planSource' | 'nextStep'>,
    mobile?: Pick<Goal, 'goalId' | 'progress'>
  ): Result<GoalView> {
    const goal: Goal = {
      goalId: mobile?.goalId ?? `goal_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      ...draft,
      ...details,
      progress: details.status === 'completed' ? 100 : clampProgress(mobile?.progress),
      createdAt: now,
      updatedAt: now,
      nextRunAt: details.status === 'draft' ? 0 : initialGoalNextRun(draft, now),
      runCount: 0,
      checkpoints: []
    }
    const inserted = this.deps.goals.insert(goal)
    if (!inserted.ok) return inserted
    this.deps.logger.log({ eventType: 'goal.created', resultStatus: 'success', durationMs: 0 })
    return ok(this.emit('created', inserted.data))
  }

  private appendAssistantMessage(
    goalId: string,
    content: string,
    now: number
  ): ConversationMessageDto | undefined {
    const message: ConversationMessage = {
      messageId: `msg_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      role: 'assistant',
      content: content.slice(0, 1000),
      modality: 'text',
      createdAt: now,
      status: 'parsed',
      relatedGoalId: goalId
    }
    const appended = this.deps.conversation.appendMessage(message)
    return appended.ok ? toDto(appended.data) : undefined
  }

  private emit(reason: GoalChangeReason, goal: Goal, message?: ConversationMessageDto): GoalView {
    const run = this.inFlight.get(goal.goalId)
    if (reason === 'updated' && run) run.invalidated = true
    const view = this.viewOf(goal)
    this.deps.onChanged?.({
      revision: this.deps.store.revision,
      reason,
      goal: view,
      ...(message ? { message } : {})
    })
    return view
  }

  private viewOf(goal: Goal): GoalView {
    return {
      goalId: goal.goalId,
      title: goal.title,
      instruction: goal.instruction,
      cadence: goal.cadence,
      hour: goal.hour,
      minute: goal.minute,
      weekday: goal.weekday,
      intervalMinutes: goal.intervalMinutes,
      ...(goal.onceAt !== undefined ? { onceAt: goal.onceAt } : {}),
      ...(goal.steps ? { steps: goal.steps.map((step) => ({ ...step })) } : {}),
      ...(goal.planSource ? { planSource: goal.planSource } : {}),
      progress: goal.progress,
      ...(goal.progressNote ? { progressNote: goal.progressNote } : {}),
      status: goal.status,
      createdBy: goal.createdBy,
      createdAt: goal.createdAt,
      updatedAt: goal.updatedAt,
      nextRunAt: goal.nextRunAt,
      ...(goal.lastRunAt !== undefined ? { lastRunAt: goal.lastRunAt } : {}),
      ...(goal.lastSummary ? { lastSummary: goal.lastSummary } : {}),
      ...(goal.nextStep ? { nextStep: goal.nextStep } : {}),
      runCount: goal.runCount,
      running: this.inFlight.has(goal.goalId),
      checkpoints: goal.checkpoints.map((item) => ({
        at: item.at,
        progress: item.progress,
        status: item.status,
        summary: item.summary,
        ...(item.nextStep ? { nextStep: item.nextStep } : {})
      }))
    }
  }
}

function buildRunMessage(goal: Goal, summary: string, success: boolean, now: number): string {
  const head = success
    ? `跟进「${goal.title}」：${summary}`
    : `跟进「${goal.title}」这次没有完成：${summary}`
  const tail = goal.status === 'completed'
    ? '已标记完成。'
    : goal.status === 'paused'
      ? '本次跟进已结束，可以继续在目标页勾选步骤。'
      : `下次 ${goalNextRunLabel(goal.nextRunAt, now)}。`
  const suggestion = goal.steps && goal.nextStep && !summary.includes(goal.nextStep)
    ? `\n下一步：${goal.nextStep}`
    : ''
  return `${head}${suggestion}\n进度 ${goal.progress}%，${tail}`.slice(0, 1000)
}

function toDto(message: ConversationMessage): ConversationMessageDto {
  return {
    messageId: message.messageId,
    role: message.role,
    content: message.content,
    modality: message.modality,
    createdAt: message.createdAt,
    status: message.status,
    ...(message.relatedEventId ? { relatedEventId: message.relatedEventId } : {}),
    ...(message.relatedGoalId ? { relatedGoalId: message.relatedGoalId } : {}),
    ...(message.sourceLabel ? { sourceLabel: message.sourceLabel } : {}),
    ...(message.quotes && message.quotes.length > 0 ? { quotes: message.quotes } : {})
  }
}
