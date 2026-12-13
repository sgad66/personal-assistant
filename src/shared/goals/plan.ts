import type { GoalStep } from '@shared/domain/types'

export const GOAL_STEP_LIMIT = 20
export const GOAL_STEP_LENGTH = 120

export function goalStepProgress(steps: readonly GoalStep[]): number {
  if (!steps.length) return 0
  return Math.round((steps.filter((step) => step.done).length / steps.length) * 100)
}
