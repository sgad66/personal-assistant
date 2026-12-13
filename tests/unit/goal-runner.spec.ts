import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocalTextProvider, type ResolvedAccess } from '@main/ai/provider-resolver'
import type { LocalAiManager } from '@main/ai/local-ai-manager'
import { silentLogger } from '@main/observability/logger'
import { LlmProvider } from '@main/providers/llm-provider'
import { GoalRunner } from '@main/services/goal-runner'
import type { Goal } from '@shared/domain/types'
import { normalizeGoalDraft } from '@shared/goals/schedule'
import { GOAL_STEP_LENGTH } from '@shared/goals/plan'

const now = Date.now()
const input = { title: '写完论文初稿', instruction: '先比较两份实验结果' }
const goal: Goal = {
  ...normalizeGoalDraft(input, now),
  goalId: 'goal_test', status: 'active', createdBy: 'user', createdAt: now, updatedAt: now, nextRunAt: now,
  progress: 50, runCount: 0, checkpoints: [],
  steps: [{ title: '整理实验结果', done: true }, { title: '撰写结果对比', done: false }]
}

function runner(provider: LlmProvider | LocalTextProvider): GoalRunner {
  const local = provider instanceof LocalTextProvider
  const access: ResolvedAccess = {
    revision: 1, status: local ? 'local' : 'custom',
    text: {
      kind: 'ready', presetId: 'custom', actualPresetId: local ? 'local' : 'custom',
      endpoint: 'https://example.invalid', model: 'test', provider
    },
    asr: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' },
    vision: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' }
  }
  return new GoalRunner({ getAccess: () => access, logger: silentLogger, clock: () => now, timeZone: 'Asia/Shanghai' })
}

function online(): LlmProvider {
  return new LlmProvider({
    baseUrl: 'https://example.invalid', model: 'test', apiKey: 'test-only', asrModel: '', visionModel: ''
  }, silentLogger)
}

function installed(): LocalTextProvider {
  const manager: Pick<LocalAiManager, 'isReadyFor' | 'withEngine'> = {
    isReadyFor: () => true,
    withEngine: async (_tier, invoke) => invoke(12345)
  }
  return new LocalTextProvider(manager as LocalAiManager)
}

function reply(data: unknown): Response {
  return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
}

afterEach(() => vi.restoreAllMocks())

describe('目标拆解与清单监督', () => {
  it.each([online, installed])('%s 按要求拆解，跟进时只看用户勾选，不接受模型提供的进度', async (provider) => {
    const steps = [' 汇总数据 ', '比较两份结果', '写出初稿']
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply({ steps }))
      .mockResolvedValueOnce(reply({ summary: '对比时遇到困难了吗？', nextStep: '写下最明显的差异', progress: 100 }))
    const service = runner(provider())
    expect(await service.plan(goal)).toEqual({ source: 'ai', steps: steps.map(step => step.trim()) })
    const check = await service.check(goal, now)
    expect(check).toMatchObject({ ok: true, data: { source: 'ai', progress: 50, nextStep: '写下最明显的差异' } })

    const requests = fetch.mock.calls.map(([, init]) => JSON.parse(JSON.parse(String(init?.body)).messages[1].content))
    expect(requests[0]).toEqual(input)
    expect(requests[1]).toMatchObject({ steps: goal.steps, progress: 50 })
  })

  it.each([['空白', ' '], ['重复', '重复'], ['过长', '字'.repeat(GOAL_STEP_LENGTH + 1)]])(
    '模型步骤包含%s时返回本地模板并标明回退',
    async (first, second) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply({ steps: [first, second] }))
      const plan = await runner(online()).plan(input)
      expect(plan.source).toBe('fallback')
      expect(plan.steps.join('')).toContain('提纲')
    }
  )

  it('无本地模型时提取原有步骤并提醒第一个未完成项', async () => {
    const service = runner(new LocalTextProvider())
    const plan = await service.plan({ ...input, instruction: '1. 整理实验结果；2. 撰写结果对比' })
    expect(plan).toEqual({ source: 'local', steps: goal.steps?.map(step => step.title) })
    expect(await service.check(goal, now)).toMatchObject({
      ok: true,
      data: { source: 'local', progress: 50, summary: expect.stringContaining('1/2'), nextStep: '撰写结果对比' }
    })
  })
})
