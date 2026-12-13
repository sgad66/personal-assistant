import { describe, expect, it } from 'vitest'
import { isGoalDue } from '@shared/goals/schedule'
import { GOAL_STEP_LENGTH, GOAL_STEP_LIMIT } from '@shared/goals/plan'
import { goalStepsSchema, goalStepRequestSchema } from '@shared/schemas'
import { normalizeGoal } from '@shared/storage/normalize'

describe('目标步骤校验与恢复', () => {
  const base = { goalId: 'goal_test', title: '完成初稿', progress: 75, nextRunAt: 100 }
  const steps = [{ title: '拟提纲', done: true }, { title: '写作', done: false }, { title: '校对', done: false }]

  it('已确认计划以保存的勾选为准，旧目标保留原进度', () => {
    expect(normalizeGoal({ ...base, steps })).toMatchObject({ steps, progress: 33, status: 'active' })
    expect(normalizeGoal({ ...base, steps: [steps[0]] })).toMatchObject({ progress: 100, status: 'completed' })
    expect(normalizeGoal(base)).toMatchObject({ progress: 75, status: 'active' })
    expect(normalizeGoal(base)?.steps).toBeUndefined()
  })

  it('对话草稿重载后仍待确认，不能被调度', () => {
    const draft = normalizeGoal({ ...base, status: 'draft', steps, planSource: 'fallback' })
    expect(draft).toMatchObject({ status: 'draft', progress: 0, planSource: 'fallback' })
    expect(draft?.steps?.every(step => !step.done)).toBe(true)
    expect(isGoalDue(draft!, 200)).toBe(false)
  })

  it('只接受有限、非空的步骤与明确的勾选状态', () => {
    expect(goalStepsSchema.parse(['  写作 '])).toEqual(['写作'])
    for (const input of [[], [' '], ['a'.repeat(GOAL_STEP_LENGTH + 1)], Array(GOAL_STEP_LIMIT + 1).fill('写作')]) {
      expect(goalStepsSchema.safeParse(input).success).toBe(false)
    }
    const request = { goalId: base.goalId, stepIndex: 0, done: true }
    expect(goalStepRequestSchema.safeParse(request).success).toBe(true)
    for (const stepIndex of [-1, 0.5, GOAL_STEP_LIMIT]) {
      expect(goalStepRequestSchema.safeParse({ ...request, stepIndex }).success).toBe(false)
    }
    expect(goalStepRequestSchema.safeParse({ ...request, done: 'false' }).success).toBe(false)
  })
})
