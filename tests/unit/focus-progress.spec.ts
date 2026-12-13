// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { checkpoint, estimate, nextAction, readProgress, resumeRequest, saveProgress } from '@renderer/focus-progress'
import { MINUTE_MS } from '@shared/time-kit'

afterEach(() => localStorage.clear())

const session = { id: 'a', step: '写报告', durationMs: 30 * MINUTE_MS, assignmentId: 'lab' }
const task = '实验一'

it('resumes at the saved millisecond and excludes pauses from accumulated time', () => {
  const remainingMs = 100123
  const note = '第二组数据跑完了，第三组参数还没核对。'
  const row = checkpoint({ session, task, durationMs: session.durationMs, phase: 'paused', remainingMs })
  saveProgress({ ...row, note, next: nextAction(note), resource: '指导书第 4 页' })
  const [saved] = readProgress()
  expect(saved.next).toBe('核对第三组参数')
  expect(resumeRequest(saved)).toMatchObject({ task, remainingMs, resumeId: 'a', assignmentId: 'lab' })
  const result = checkpoint({ session, durationMs: remainingMs, task, phase: 'complete' }, saved)
  expect(result.spentMs).toBe(session.durationMs)
  expect(result.resource).toBe('指导书第 4 页')
  saveProgress(result)
  expect(readProgress()).toHaveLength(1)
  expect(readProgress()[0].actual).toBeUndefined()
})

it('uses only user-confirmed durations from the same step and accepts corrections', () => {
  const row = checkpoint({ session, task, durationMs: session.durationMs, phase: 'complete' })
  saveProgress(row)
  saveProgress({ ...row, id: 'b', actual: 58 })
  saveProgress({ ...row, id: 'c', step: '调试', actual: 14 })
  expect(estimate(readProgress(), '写报告')).toBeUndefined()
  saveProgress({ ...row, actual: 62 })
  expect(estimate(readProgress(), '写报告')?.minutes).toBe(60)
  saveProgress({ ...row, actual: 42 })
  expect(estimate(readProgress(), '写报告')?.minutes).toBe(50)
})
