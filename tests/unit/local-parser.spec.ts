import { describe, expect, it } from 'vitest'
import { localParse } from '@main/providers/local-parser'

const REF = new Date(2026, 10, 9, 10, 0, 0, 0).getTime()

describe('本地规则解析器', () => {
  it('提取标题与时间表达', () => {
    const result = localParse('明天下午三点开项目周会', REF)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]?.title).toContain('开项目周会')
    expect(result.candidates[0]?.startExpression).toContain('下午三点')
    expect(result.confidence).toBeGreaterThan(0.6)
  })

  it('缺少时间时置信度下降且不给出开始时间', () => {
    const result = localParse('帮我记一下要买牛奶', REF)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates[0]?.startExpression).toBeUndefined()
    expect(result.confidence).toBeLessThan(0.6)
    expect(result.replyText).toContain('什么时间')
  })

  it('闲聊识别为 chitchat 且无候选', () => {
    const result = localParse('你好', REF)
    expect(result.intentKind).toBe('chitchat')
    expect(result.candidates).toHaveLength(0)
  })

  it('取消意图识别', () => {
    const result = localParse('取消明天的会议', REF)
    expect(result.intentKind).toBe('cancel')
  })

  it('修改意图保留时间表达', () => {
    const result = localParse('改到下午四点', REF)
    expect(result.intentKind).toBe('modify')
    expect(result.candidates[0]?.startExpression).toBeDefined()
  })

  it('多行输入产生多个候选', () => {
    const result = localParse('周一上午十点 项目评审\n周二下午两点 客户拜访', REF)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates.length).toBeGreaterThanOrEqual(2)
  })

  it('支持小数点时刻格式如 下午4.35上课', () => {
    const ref = new Date(2026, 11, 9, 16, 33, 0, 0).getTime()
    const result = localParse('下午4.35上课', ref)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]?.title).toBe('上课')
    expect(result.candidates[0]?.startExpression).toBe('下午4.35')
    expect(result.candidates[0]?.note).toBeUndefined()
  })

  it('单行显式详情或链接自动拆入 note，保持标题简洁', () => {
    const result = localParse('明天下午三点开项目评审，详情：讨论Q3路线图，https://meet.example.com/abc', REF)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]?.title).toContain('项目评审')
    expect(result.candidates[0]?.note).toContain('讨论Q3路线图')
    expect(result.candidates[0]?.note).toContain('https://meet.example.com/abc')
  })

  it('多行含单时间行与细则说明时合并为日程 + 完整多行 note', () => {
    const result = localParse(
      '周五下午两点 产品技术评审\n1. 确认发布窗口\n2. 对齐接口字段\n链接：https://doc.example.com/spec',
      REF
    )
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]?.title).toContain('产品技术评审')
    expect(result.candidates[0]?.note).toContain('1. 确认发布窗口')
    expect(result.candidates[0]?.note).toContain('2. 对齐接口字段')
    expect(result.candidates[0]?.note).toContain('https://doc.example.com/spec')
  })
})