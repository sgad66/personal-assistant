import type { Goal } from '@shared/domain/types'
import type { GoalPlan, GoalPlanInput } from '@shared/ipc-contracts'
import { goalStepsSchema } from '@shared/schemas'
import { fail, ok, type Result } from '@shared/result'
import type { Logger } from '../observability/logger'
import type { ResolvedAccess } from '../ai/provider-resolver'
import type { GoalCheckResult, ITextUnderstandingProvider } from '../providers/types'

export interface GoalRunnerDeps {
  readonly getAccess: () => ResolvedAccess
  readonly logger: Logger
  readonly clock: () => number
  readonly timeZone: string
}

export interface GoalCheckOutcome extends GoalCheckResult {
  readonly source: 'ai' | 'local'
}

export class GoalRunner {
  constructor(private readonly deps: GoalRunnerDeps) {}

  async plan({ title, instruction }: GoalPlanInput): Promise<GoalPlan> {
    let source: GoalPlan['source'] = 'fallback'
    try {
      const { text } = this.deps.getAccess()
      if (text.kind === 'ready') {
        const provider = text.provider as ITextUnderstandingProvider
        const result = await provider.planGoal?.({ title, instruction })
        if (result?.ok) return { source: 'ai', steps: result.data.steps }
        if (text.actualPresetId === 'local' && (!result || result.error.code === 'E_AI_PROVIDER_NOT_CONFIGURED')) source = 'local'
      }
    } catch {
      this.deps.logger.failure('goal.failed', 'E_AI_UNAVAILABLE', 0, 'serviceError', { channel: 'text' })
    }
    return { source, steps: localSteps(title, instruction) }
  }

  async check(goal: Goal, now: number): Promise<Result<GoalCheckOutcome>> {
    const access = this.deps.getAccess()
    const channel = access.text
    if (channel.kind !== 'ready' || (channel.actualPresetId === 'local' && !goal.steps?.length)) {
      return ok({ ...localCheck(goal), source: 'local' })
    }
    const provider = channel.provider as ITextUnderstandingProvider
    if (!provider.checkGoal) {
      return ok({ ...localCheck(goal), source: 'local' })
    }

    const started = this.deps.clock()
    const result = await provider.checkGoal({
      goal: {
        title: goal.title,
        instruction: goal.instruction,
        cadence: goal.cadence,
        progress: goal.progress,
        ...(goal.steps?.length ? { steps: goal.steps } : {}),
        ...(goal.progressNote ? { progressNote: goal.progressNote } : {}),
        ...(goal.nextStep ? { nextStep: goal.nextStep } : {}),
        checkpoints: goal.checkpoints.map((item) => ({
          at: item.at,
          progress: item.progress,
          status: item.status,
          summary: item.summary
        }))
      },
      referenceTime: now,
      timeZone: this.deps.timeZone
    })
    const elapsed = Math.max(0, this.deps.clock() - started)
    if (!result.ok) {
      if (channel.actualPresetId === 'local') return ok({ ...localCheck(goal), source: 'local' })
      this.deps.logger.failure('goal.failed', result.error.code, elapsed, result.error.failureCategory, {
        channel: 'text',
        resolution: 'failed'
      })
      return fail(result.error.code, result.error.messageKey, result.error.retryable)
    }
    this.deps.logger.success('goal.checked', elapsed, { channel: 'text', resolution: 'success' })
    const nextStep = result.data.nextStep?.trim() || goal.steps?.find(step => !step.done)?.title
    return ok({
      summary: result.data.summary.trim().slice(0, 600),
      progress: goal.steps?.length ? goal.progress : Math.min(100, Math.max(goal.progress - 10, result.data.progress)),
      ...(nextStep ? { nextStep: nextStep.slice(0, 200) } : {}),
      source: 'ai'
    })
  }
}

function localSteps(title: string, instruction: string): string[] {
  const items = instruction
    .split(/[；;\n]+/)
    .map(line => line.replace(/^\s*(?:[-•]|\d+[、.．)])\s*/, '').trim())
    .filter(Boolean)
  const supplied = goalStepsSchema.safeParse([...new Set(items)])
  if (supplied.success && supplied.data.length > 1) return supplied.data

  if (/论文|文章|报告|初稿|写作/.test(title)) {
    return ['整理参考资料，列出核心观点', '按章节写出提纲和要点', '对照提纲写完各节初稿', '通读全文，补齐遗漏并核对引用']
  }
  if (/回顾|复盘/.test(title)) {
    return ['列出已完成的事项和成果', '记下没做完的事及原因', '选定下一件最重要的事，写下第一步']
  }
  if (/读完|读书|阅读/.test(title)) {
    return ['按章节或页码划分阅读范围', '读完前半部分并记下要点', '读完剩余内容', '用自己的话总结主要收获']
  }
  if (/学习|学会|备考|复习/.test(title)) {
    return [`列出「${title}」需要掌握的知识点`, '对照清单逐项学习并整理笔记', '独立完成一次练习，标记薄弱环节', '复习薄弱环节，再做一次自测']
  }
  return [`写下「${title}」的完成标准`, '准备所需材料，完成第一项实际工作', '完成剩余工作，记录结果', '逐项核对完成标准并补齐遗漏']
}

function localCheck(goal: Goal): GoalCheckResult {
  if (goal.steps?.length) {
    const done = goal.steps.filter(step => step.done).length
    const nextStep = goal.steps.find(step => !step.done)?.title
    return {
      summary: nextStep
        ? `已完成 ${done}/${goal.steps.length} 步。「${nextStep}」进展如何？做完后请在目标页勾选这一步。`
        : '所有步骤均已勾选。',
      progress: goal.progress,
      ...(nextStep ? { nextStep } : {})
    }
  }
  const progressNote = goal.progressNote ? `上次记录：${goal.progressNote}` : '还没有记录进展。'
  return {
    summary: [
      `按计划来跟进「${goal.title}」，目前记录进度 ${goal.progress}%。`,
      progressNote,
      goal.nextStep ? `上次建议的下一步：${goal.nextStep}` : '',
      '有新的推进就在对话里告诉我，我会把这次检查记下来。'
    ]
      .filter((line) => line.length > 0)
      .join(' ')
      .slice(0, 600),
    progress: goal.progress,
    ...(goal.nextStep ? { nextStep: goal.nextStep } : {})
  }
}
