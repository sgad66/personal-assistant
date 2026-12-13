import { expect, it, vi } from 'vitest'
import type { AppContext } from '@main/app-context'
import { generateDailyReview } from '@main/services/daily-review'
import { dailyReviewRequestSchema, type DailyReviewRequest } from '@shared/daily-review'
import { ok, type Result } from '@shared/result'
import { failFromCategory } from '@main/providers/error-mapping'
import { at, createHarness } from '../helpers/harness'

const sunday = at(2026, 12, 13, 17)
const request: DailyReviewRequest = {
  date: '2026-12-13',
  note: '整理了当天的笔记',
  previousNotes: [
    { date: '2026-12-07', text: '周一完成了小组作业' },
    { date: '2026-12-06', text: '上周的手记' }
  ],
  assignments: [
    { title: '英语作业', dueAt: at(2026, 12, 21, 10), done: true, completedAt: at(2026, 12, 12, 10) }
  ],
  thoughts: [{ text: '调整复习计划', updatedAt: at(2026, 12, 11, 18) }]
}

function setup() {
  const harness = createHarness(sunday)
  const generateReview = vi.fn<(system: string, input: string) => Promise<Result<string>>>()
    .mockResolvedValue(ok('当天回顾\n整周复盘'))
  const access = { ...harness.access, text: { ...harness.access.text, provider: { generateReview } } }
  const ctx = { clock: harness.now, store: harness.store, aiRegistry: { current: () => access } } as unknown as AppContext
  for (const [title, startAt] of [
    ['上周活动', at(2026, 12, 6, 15)],
    ['周一开会', at(2026, 12, 7, 15)],
    ['周日活动', at(2026, 12, 13, 15)],
    ['周三答辩', at(2026, 12, 16, 15)],
    ['提醒范围之外', at(2026, 12, 17, 15)]
  ] as const) {
    expect(harness.schedule.createEvent({ title, startAt, sourceModality: 'text' }, { allowPast: true }).ok).toBe(true)
  }
  return { ctx, generateReview }
}

it('distinguishes malformed reviews from service failures', async () => {
  const { ctx, generateReview } = setup()
  generateReview.mockResolvedValueOnce(failFromCategory('unparsable'))
    .mockResolvedValueOnce(failFromCategory('serviceError'))
  await expect(generateDailyReview(ctx, request)).rejects.toThrow('复盘内容不完整或格式异常')
  await expect(generateDailyReview(ctx, request)).rejects.toThrow('复盘服务暂时不可用')
})

it('includes Monday through Sunday and the following three days when generating a Sunday page', async () => {
  const { ctx, generateReview } = setup()
  await expect(generateDailyReview(ctx, request)).resolves.toBe('当天回顾\n整周复盘')
  const [prompt, data] = generateReview.mock.calls[0]!
  expect(prompt).toContain('每段一到两句')
  expect(prompt).toContain('标题：正文')
  expect(prompt).toContain('整周复盘：')
  const input = JSON.parse(data)
  expect(input.复盘星期).toBe('周日')
  expect(input.周回顾日期范围).toBe('2026-12-07 至 2026-12-13')
  expect(input.复盘日期范围内的日程).toHaveLength(7)
  expect(input.复盘日期范围内的日程[0].日程[0].事项).toBe('周一开会')
  expect(input.复盘日期范围内的日程[0].日程[0]).not.toHaveProperty('状态')
  expect(input.复盘日期范围内的日程[6].日程[0].事项).toBe('周日活动')
  expect(input.接下来三天的安排[2].日程[0].事项).toBe('周三答辩')
  expect(input.待办及其当前状态[0]).toMatchObject({ 事项: '英语作业', 完成时间: '2026-12-12 10:00' })
  expect(input.本周其他手记).toEqual([{ 日期: '2026-12-07', 内容: '周一完成了小组作业' }])
  expect(input.当天手记).toBe(request.note)
})

it('uses the selected day for an ordinary page and rejects invalid or future pages', async () => {
  const { ctx, generateReview } = setup()
  expect(dailyReviewRequestSchema.safeParse({ ...request, date: '2026-11-31' }).success).toBe(false)
  await expect(generateDailyReview(ctx, { ...request, date: '2026-12-14' })).rejects.toThrow('请选择今天或过去')
  expect(generateReview).not.toHaveBeenCalled()
  await generateDailyReview(ctx, { ...request, date: '2026-12-12' })
  const [prompt, data] = generateReview.mock.calls[0]!
  expect(prompt).not.toContain('整周复盘')
  const input = JSON.parse(data)
  expect(input.复盘星期).toBe('周六')
  expect(input.周回顾日期范围).toBeUndefined()
  expect(input.复盘日期范围内的日程).toEqual([{ 日期: '2026-12-12', 日程: [] }])
  expect(input.本周其他手记).toEqual([])
})
