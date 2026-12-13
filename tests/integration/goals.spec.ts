import { describe, expect, it } from 'vitest'
import { fail, ok, type Result } from '@shared/result'
import type {
  GoalCheckRequest,
  GoalCheckResult,
  ParseRequest,
  ParseResult
} from '@main/providers/types'
import type { ResolvedAccess } from '@main/ai/provider-resolver'
import { GoalScheduler } from '@main/goal/goal-scheduler'
import { silentLogger } from '@main/observability/logger'
import { localParse } from '@main/providers/local-parser'
import { DataStore } from '@main/storage/data-store'
import { at, createHarness } from '../helpers/harness'

function goalAccess(
  checkGoal: (request: GoalCheckRequest) => Promise<Result<GoalCheckResult>>
): ResolvedAccess {
  return {
    revision: 1,
    status: 'custom',
    text: {
      kind: 'ready',
      presetId: 'custom',
      actualPresetId: 'deepseek',
      presetName: 'DeepSeek',
      endpoint: 'https://example.invalid',
      model: 'deepseek-chat',
      provider: {
        parse: async (request: ParseRequest): Promise<Result<ParseResult>> =>
          ok(localParse(request.description, request.referenceTime)),
        checkGoal
      }
    },
    vision: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' },
    asr: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' }
  }
}

function localAccess(): ResolvedAccess {
  return {
    revision: 1,
    status: 'local',
    text: {
      kind: 'ready',
      presetId: 'custom',
      actualPresetId: 'local',
      presetName: '本地解析',
      endpoint: 'local',
      model: 'local',
      provider: {
        parse: async (request: ParseRequest): Promise<Result<ParseResult>> =>
          ok(localParse(request.description, request.referenceTime))
      }
    },
    vision: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' },
    asr: { kind: 'not_configured', code: 'E_AI_PROVIDER_NOT_CONFIGURED' }
  }
}

describe('目标跟进服务', () => {
  it('一次性目标检查失败后仍可重试，成功才完成', async () => {
    let attempts = 0
    const harness = createHarness(at(2026, 11, 9, 10), {
      access: goalAccess(async () => ++attempts === 1
        ? fail('E_AI_TIMEOUT', 'error.aiTimeout', true)
        : ok({ summary: '检查已完成', progress: 40 }))
    })
    const created = harness.goals.create({ title: '一次性检查', instruction: '检查进展', cadence: 'once', onceAt: harness.now() + 60_000 })
    if (!created.ok) throw new Error(created.error.code)
    harness.advance(60_000)
    expect(await harness.goals.run(created.data.goalId)).toMatchObject({ ok: true, data: { status: 'failed', goal: { status: 'active' } } })
    expect(harness.goals.find(created.data.goalId)?.nextRunAt).toBeGreaterThan(harness.now())
    expect(await harness.goals.run(created.data.goalId)).toMatchObject({ ok: true, data: { status: 'success', goal: { status: 'completed' } } })
  })

  it.each(['pause', 'complete'] as const)('模型检查期间手动 %s 会保留最新状态和检查点', async (action) => {
    let finish!: (result: Result<GoalCheckResult>) => void
    const response = new Promise<Result<GoalCheckResult>>((resolve) => { finish = resolve })
    const harness = createHarness(at(2026, 11, 9, 10), { access: goalAccess(() => response) })
    const created = harness.goals.create({ title: '检查进度', instruction: '检查进展', cadence: 'daily', hour: 15 })
    if (!created.ok) throw new Error(created.error.code)
    const { goalId } = created.data
    const running = harness.goals.run(goalId)
    expect(harness.goals.setStatus({ goalId, action }).ok).toBe(true)
    const latest = harness.goals.find(goalId)
    finish(ok({ summary: '迟到的检查', progress: 100 }))
    await running
    expect(harness.goals.find(goalId)).toEqual(latest)
    expect(harness.goals.isRunning(goalId)).toBe(false)
  })
  it('创建每日目标并安排当天最近一次跟进', () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const created = harness.goals.create({
      title: '论文初稿',
      instruction: '检查写作进度',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.data.nextRunAt).toBe(at(2026, 11, 9, 21, 0))
    expect(created.data.status).toBe('active')
    expect(created.data.createdBy).toBe('user')
    expect(harness.store.snapshot().goals).toHaveLength(1)
    expect(harness.goalChanges.at(-1)?.reason).toBe('created')
  })

  it('到点执行后写回进度、检查记录与对话消息', async () => {
    const harness = createHarness(at(2026, 11, 9, 20, 55), {
      access: goalAccess(async () =>
        ok({ summary: '今天完成了引言初稿。', progress: 30, nextStep: '明天补实验数据。' })
      )
    })
    const created = harness.goals.create({
      title: '论文',
      instruction: '跟进论文进度',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    harness.setNow(at(2026, 11, 9, 21, 0))
    const run = await harness.goals.run(created.data.goalId)
    expect(run.ok).toBe(true)
    if (!run.ok) return
    expect(run.data.status).toBe('success')
    expect(run.data.source).toBe('ai')

    const goal = harness.store.snapshot().goals[0]
    expect(goal?.progress).toBe(30)
    expect(goal?.progressNote).toBe('今天完成了引言初稿。')
    expect(goal?.nextStep).toBe('明天补实验数据。')
    expect(goal?.runCount).toBe(1)
    expect(goal?.checkpoints).toHaveLength(1)
    expect(goal?.nextRunAt).toBe(at(2026, 11, 10, 21, 0))

    const messages = harness.store.snapshot().messages
    const assistant = messages[messages.length - 1]
    expect(assistant?.role).toBe('assistant')
    expect(assistant?.relatedGoalId).toBe(created.data.goalId)
    expect(assistant?.content).toContain('今天完成了引言初稿。')
    expect(harness.goalChanges.some((notice) => notice.reason === 'run' && notice.message)).toBe(true)
  })

  it('本地模式仍会按时回访，但不虚构进度', async () => {
    const harness = createHarness(at(2026, 11, 9, 20, 55), { access: localAccess() })
    const created = harness.goals.create({
      title: '每日回顾',
      instruction: '回顾今天完成的事',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    harness.setNow(at(2026, 11, 9, 21, 0))
    const run = await harness.goals.run(created.data.goalId)
    expect(run.ok).toBe(true)
    if (!run.ok) return
    expect(run.data.source).toBe('local')
    const goal = harness.store.snapshot().goals[0]
    expect(goal?.progress).toBe(0)
    expect(goal?.checkpoints[0]?.status).toBe('success')
    expect(goal?.checkpoints[0]?.summary).toContain('按计划来跟进')
  })

  it('跟踪失败时保留原进度并继续排下一次', async () => {
    const harness = createHarness(at(2026, 11, 9, 20, 55), {
      access: goalAccess(async () => fail('E_AI_TIMEOUT', 'error.aiTimeout', true))
    })
    const created = harness.goals.create({
      title: '项目推进',
      instruction: '检查项目风险',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    harness.setNow(at(2026, 11, 9, 21, 0))
    const run = await harness.goals.run(created.data.goalId)
    expect(run.ok).toBe(true)
    if (!run.ok) return
    expect(run.data.status).toBe('failed')
    expect(run.data.source).toBe('failed')
    const goal = harness.store.snapshot().goals[0]
    expect(goal?.progress).toBe(0)
    expect(goal?.status).toBe('active')
    expect(goal?.checkpoints[0]?.status).toBe('failed')
    expect(goal?.nextRunAt).toBe(at(2026, 11, 10, 21, 0))
  })

  it('暂停后不出现在到期列表，恢复时重算下一次', () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const created = harness.goals.create({
      title: '每周复盘',
      instruction: '复盘本周进展',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    const paused = harness.goals.setStatus({ goalId: created.data.goalId, action: 'pause' })
    expect(paused.ok).toBe(true)
    harness.setNow(at(2026, 11, 10, 22, 0))
    expect(harness.goals.dueGoals(harness.now())).toHaveLength(0)

    const resumed = harness.goals.setStatus({ goalId: created.data.goalId, action: 'resume' })
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) return
    expect(resumed.data.status).toBe('active')
    expect(resumed.data.nextRunAt).toBe(at(2026, 11, 11, 21, 0))
  })

  it('标记完成后进度归满并从到期列表移除', () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const created = harness.goals.create({
      title: '读完一本书',
      instruction: '记录阅读进度',
      cadence: 'daily',
      hour: 21,
      minute: 0
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const completed = harness.goals.setStatus({ goalId: created.data.goalId, action: 'complete' })
    expect(completed.ok).toBe(true)
    if (!completed.ok) return
    expect(completed.data.status).toBe('completed')
    expect(completed.data.progress).toBe(100)
    expect(completed.data.checkpoints.at(-1)?.summary).toContain('手动标记')
    harness.setNow(at(2026, 11, 9, 21, 0))
    expect(harness.goals.dueGoals(harness.now())).toHaveLength(0)
  })

  it('一次性目标执行后自动完成', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0), {
      access: goalAccess(async () => ok({ summary: '已检查交付情况。', progress: 60 }))
    })
    const onceAt = at(2026, 11, 9, 15, 0)
    const created = harness.goals.create({
      title: '交付检查',
      instruction: '检查交付物',
      cadence: 'once',
      onceAt
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    harness.setNow(onceAt)
    const run = await harness.goals.run(created.data.goalId)
    expect(run.ok).toBe(true)
    const goal = harness.store.snapshot().goals[0]
    expect(goal?.status).toBe('completed')
    expect(goal?.progress).toBe(60)
  })

  it('对话目标生成待确认草稿，不能通过跟进、改状态或打勾绕过确认', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const first = await harness.submit('每天 21:00 提醒我复盘今天完成的事')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.data.assistantMessage.relatedGoalId).toBeDefined()

    const snapshot = harness.store.snapshot()
    expect(snapshot.goals).toHaveLength(1)
    const goal = snapshot.goals[0]
    expect(goal?.createdBy).toBe('ai')
    expect(goal?.cadence).toBe('daily')
    expect(goal?.hour).toBe(21)
    expect(goal?.minute).toBe(0)
    expect(goal?.title).toContain('复盘')
    expect(first.data.assistantMessage.content).toContain('待确认')
    if (!goal) throw new Error('缺少草稿')
    const { goalId } = goal
    expect(goal.status).toBe('draft')
    expect(goal.steps?.length).toBeGreaterThan(1)
    expect(new DataStore({ initial: snapshot }).snapshot().goals[0]).toEqual(goal)
    expect(harness.goals.dueGoals(at(2026, 11, 9, 22))).toHaveLength(0)
    expect((await harness.goals.run(goalId)).ok).toBe(false)
    expect(harness.goals.setStep({ goalId, stepIndex: 0, done: true }).ok).toBe(false)
    for (const action of ['pause', 'resume', 'complete'] as const) {
      expect(harness.goals.setStatus({ goalId, action }).ok).toBe(false)
    }
    expect(harness.goals.find(goalId)).toEqual(goal)

    const second = await harness.submit('每天 21:00 提醒我复盘今天完成的事')
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(harness.store.snapshot().goals).toHaveLength(1)
    expect(second.data.assistantMessage.content).toContain('等待确认')
  })

  it('普通一次性日程不会被误判为目标', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const result = await harness.submit('明天下午三点开项目周会')
    expect(result.ok).toBe(true)
    expect(harness.store.snapshot().goals).toHaveLength(0)
  })

  it('并发同名草稿去重，按用户确认的步骤和时间原地开始，不能重复确认覆盖进度', async () => {
    const harness = createHarness(at(2026, 11, 9, 10, 0))
    const draft = {
      title: '论文进度',
      instruction: '检查论文写作进度',
      cadence: 'interval' as const,
      intervalMinutes: 120,
      hour: 9,
      minute: 0,
      weekday: 1
    }
    const [first, second] = await Promise.all([
      harness.goals.createFromAi(draft, harness.now()),
      harness.goals.createFromAi(draft, harness.now())
    ])
    expect(first.created).toBe(true)
    expect(first.view?.progress).toBe(0)
    expect(second.created).toBe(false)
    expect(second.view?.goalId).toBe(first.view?.goalId)
    if (!first.view) throw new Error('缺少草稿')
    const goalId = first.view.goalId
    harness.advance(60_000)
    const input = { ...draft, draftId: goalId, intervalMinutes: 30 }
    expect(harness.goals.create(input).ok).toBe(false)
    expect(harness.goals.create({ ...input, steps: ['  '] }).ok).toBe(false)
    const edited = { ...input, steps: [' 整理数据 ', '画图'] }
    expect(harness.goals.create(edited)).toMatchObject({
      ok: true,
      data: {
        goalId, status: 'active', nextRunAt: at(2026, 11, 9, 10, 31),
        steps: [{ title: '整理数据', done: false }, { title: '画图', done: false }]
      }
    })
    harness.goals.setStep({ goalId, stepIndex: 0, done: true })
    expect(harness.goals.create(edited).ok).toBe(false)
    const again = await harness.goals.createFromAi(draft, harness.now())
    expect(again.view?.progress).toBe(50)
    expect(harness.store.snapshot().goals).toHaveLength(1)
  })

  it('预览不保存，勾选按实际数量累计、幂等，全部完成后可撤销并重新安排跟进', async () => {
    const harness = createHarness(at(2026, 11, 9, 10), { access: localAccess() })
    const input = { title: '论文', instruction: '写作', cadence: 'daily' as const, hour: 11 }
    const preview = await harness.goals.plan(input)
    expect(preview.steps.length).toBeGreaterThan(1)
    expect(harness.goals.list()).toHaveLength(0)
    expect(harness.goalChanges).toHaveLength(0)
    const created = harness.goals.create({ ...input, steps: ['提纲', '正文', '校对'] })
    if (!created.ok) throw new Error(created.error.code)
    const { goalId } = created.data
    const mark = (stepIndex: number, done = true) => harness.goals.setStep({ goalId, stepIndex, done })
    expect(mark(3).ok).toBe(false)
    expect(harness.goals.setStatus({ goalId, action: 'complete' }).ok).toBe(false)
    expect(mark(1)).toMatchObject({ data: { progress: 33, nextStep: '提纲' } })
    expect(mark(1)).toMatchObject({ data: { progress: 33, checkpoints: [{ progress: 33 }] } })
    expect(mark(0)).toMatchObject({ data: { progress: 67, nextStep: '校对' } })
    expect(mark(2)).toMatchObject({ data: { progress: 100, status: 'completed' } })
    expect(harness.goals.find(goalId)?.nextStep).toBeUndefined()
    harness.setNow(at(2026, 11, 9, 12))
    expect(harness.goals.dueGoals(harness.now())).toHaveLength(0)
    expect(mark(0, false)).toMatchObject({
      data: { progress: 67, nextStep: '提纲', status: 'active', nextRunAt: at(2026, 11, 10, 11) }
    })
    const reloaded = new DataStore({ initial: harness.store.snapshot() })
    expect(reloaded.snapshot().goals[0]).toEqual(harness.goals.find(goalId))
  })

  it('模型看到确认后的步骤与进度，不能自行把目标标记为完成', async () => {
    let received: GoalCheckRequest | undefined
    const harness = createHarness(at(2026, 11, 9, 10), {
      access: goalAccess(async (request) => {
        received = request
        return ok({ summary: '还需要帮忙吗？', progress: 100, nextStep: '对照提纲写正文' })
      })
    })
    const created = harness.goals.create({
      title: '论文', instruction: '跟进写作', cadence: 'daily', steps: ['列提纲', '写正文']
    })
    if (!created.ok) throw new Error(created.error.code)
    const { goalId } = created.data
    harness.goals.setStep({ goalId, stepIndex: 0, done: true })
    const result = await harness.goals.run(goalId)
    expect(received).toMatchObject({
      goal: { progress: 50, steps: [{ title: '列提纲', done: true }, { title: '写正文', done: false }] }
    })
    expect(result).toMatchObject({
      data: { goal: { status: 'active', progress: 50, runCount: 1, nextStep: '对照提纲写正文' } }
    })
    expect(harness.store.snapshot().messages.at(-1)?.content).toContain('对照提纲写正文')
  })

  it('跟进期间的勾选使旧结果失效，即使目标仍在跟进中', async () => {
    let finish!: (result: Result<GoalCheckResult>) => void
    const response = new Promise<Result<GoalCheckResult>>((resolve) => { finish = resolve })
    const harness = createHarness(at(2026, 11, 9, 10), { access: goalAccess(() => response) })
    const created = harness.goals.create({
      title: '论文', instruction: '跟进写作', cadence: 'daily', steps: ['列提纲', '写正文']
    })
    if (!created.ok) throw new Error(created.error.code)
    const { goalId } = created.data
    const running = harness.goals.run(goalId)
    harness.goals.setStep({ goalId, stepIndex: 0, done: true })
    finish(ok({ summary: '迟到的建议', nextStep: '列提纲', progress: 0 }))
    await running
    expect(harness.goals.find(goalId)).toMatchObject({ progress: 50, nextStep: '写正文', runCount: 0 })
    expect(harness.store.snapshot().messages).toHaveLength(0)
    expect(harness.goalChanges.at(-1)?.goal?.running).toBe(false)
  })

  it('一次性回访不代替完成，回访结束后依然允许勾选和撤销', async () => {
    const harness = createHarness(at(2026, 11, 9, 10), { access: localAccess() })
    const onceAt = at(2026, 11, 9, 11)
    const created = harness.goals.create({
      title: '交付', instruction: '跟进交付', cadence: 'once', onceAt, steps: ['交付文件']
    })
    if (!created.ok) throw new Error(created.error.code)
    const { goalId } = created.data
    harness.setNow(onceAt)
    const result = await harness.goals.run(goalId)
    expect(result).toMatchObject({ data: { goal: { status: 'paused', progress: 0 } } })
    expect(harness.store.snapshot().messages.at(-1)?.content).not.toContain('下次')
    const step = { goalId, stepIndex: 0 }
    expect(harness.goals.setStep({ ...step, done: true })).toMatchObject({ data: { status: 'completed' } })
    expect(harness.goals.setStep({ ...step, done: false })).toMatchObject({ data: { status: 'paused' } })
    expect(harness.goals.dueGoals(onceAt + 60_000)).toHaveLength(0)
  })

  it('目标排队期间完成后又撤销，调度器遵守新的下次跟进时间', async () => {
    const calls: string[] = []
    const harness = createHarness(at(2026, 11, 9, 10), {
      access: goalAccess(async ({ goal }) => {
        calls.push(goal.title)
        return ok({ summary: '检查进度', progress: 0 })
      })
    })
    const create = (title: string) => {
      const result = harness.goals.create({ title, instruction: title, cadence: 'daily', hour: 11, steps: [title] })
      if (!result.ok) throw new Error(result.error.code)
      return result.data.goalId
    }
    create('整理资料')
    const goalId = create('绘制思维导图')
    harness.setNow(at(2026, 11, 9, 11))
    const finished = new Promise<void>((resolve) => {
      const scheduler = new GoalScheduler({
        goals: harness.goals, clock: harness.now, logger: silentLogger, onRun: () => resolve()
      })
      scheduler.pollNow()
    })
    harness.goals.setStep({ goalId, stepIndex: 0, done: true })
    harness.goals.setStep({ goalId, stepIndex: 0, done: false })
    await finished
    expect(calls).toEqual(['整理资料'])
    expect(harness.goals.find(goalId)?.nextRunAt).toBe(at(2026, 11, 10, 11))
  })
})

