import { describe, expect, it } from 'vitest'
import {
  buildEndTimeQuestion,
  detectEndTimeNeed,
  hasExplicitEndClue,
  resolveEndTimeReply
} from '@shared/conversation/end-time'
import { judgeNextStep } from '@shared/conversation/rules'
import { formatTime, normalizeExpression, parseDurationMs } from '@shared/time-kit'

function ts(y: number, m: number, d: number, hh: number, mm = 0): number {
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime()
}

describe('detectEndTimeNeed', () => {
  it('识别需要询问下课时间的课程/自习类活动', () => {
    for (const sample of ['上课', '下午4.35上课', '高数课', '明天上英语课', '晚自习', '选修课', '周五练车', '周末辅导班']) {
      const need = detectEndTimeNeed(sample, sample)
      expect(need.needed, sample).toBe(true)
      expect(need.endLabel, sample).toBe('下课时间')
      expect(need.category, sample).toBe('class')
    }
  })

  it('识别需要询问下班时间的值班/兼职/实习类活动', () => {
    for (const sample of ['值班', '明天上午9点上班', '周六兼职', '暑假实习']) {
      const need = detectEndTimeNeed(sample, sample)
      expect(need.needed, sample).toBe(true)
      expect(need.endLabel, sample).toBe('下班时间')
    }
  })

  it('识别需要询问结束时间的考试/面试/讲座/健身/看电影/实验等活动', () => {
    for (const sample of ['期末考试', '技术面试', '毕业答辩', '学术讲座', '健身', '看电影', '做实验', '排练', '朋友聚餐']) {
      const need = detectEndTimeNeed(sample, sample)
      expect(need.needed, sample).toBe(true)
      expect(need.endLabel, sample).toBe('结束时间')
    }
  })

  it('不误触发单点提醒、购票交作业和常规会议', () => {
    for (const sample of ['买电影票', '抢演唱会票', '交实验报告', '查考试成绩', '买牛奶', '取快递', '开会', '晨会', '项目周会']) {
      expect(detectEndTimeNeed(sample, sample).needed, sample).toBe(false)
    }
  })
})

describe('parseDurationMs 与句尾结束时刻解析', () => {
  it('支持中文时长、复合时长与课时表达', () => {
    expect(parseDurationMs('45分钟')).toBe(45 * 60_000)
    expect(parseDurationMs('四十五分钟')).toBe(45 * 60_000)
    expect(parseDurationMs('两节课')).toBe(90 * 60_000)
    expect(parseDurationMs('1节课')).toBe(45 * 60_000)
    expect(parseDurationMs('一个半小时')).toBe(90 * 60_000)
    expect(parseDurationMs('1小时20分')).toBe(80 * 60_000)
    expect(parseDurationMs('两小时')).toBe(120 * 60_000)
  })

  it('支持逗号分隔的结束时刻表达（如 下午4.35上课，5.20下课）', () => {
    const ref = ts(2026, 12, 10, 10, 0)
    const cls = normalizeExpression('下午4.35上课，5.20下课', ref)
    expect(cls.explicitEnd).toBe(true)
    expect(formatTime(cls.startAt!)).toBe('16:35')
    expect(formatTime(cls.endAt!)).toBe('17:20')

    const work = normalizeExpression('明天上午9点上班，下午6点下班', ref)
    expect(work.explicitEnd).toBe(true)
    expect(formatTime(work.startAt!)).toBe('09:00')
    expect(formatTime(work.endAt!)).toBe('18:00')
  })

  it('区分原文是否真的包含结束时间或时长线索', () => {
    expect(hasExplicitEndClue('下午4.35上课')).toBe(false)
    expect(hasExplicitEndClue('明天下午2点考试')).toBe(false)
    expect(hasExplicitEndClue('下午4.35-5.20上课')).toBe(true)
    expect(hasExplicitEndClue('下午4.35上课45分钟')).toBe(true)
    expect(hasExplicitEndClue('明天上午8点上两节课')).toBe(true)
    expect(hasExplicitEndClue('下午4.35上课，5.20下课')).toBe(true)
  })
})

describe('resolveEndTimeReply', () => {
  const afternoonStart = ts(2026, 12, 10, 16, 35)
  const morningStart = ts(2026, 12, 10, 8, 0)
  const lateStart = ts(2026, 12, 10, 22, 0)

  it('在下午开始时间后智能解析 12/24 小时制和小数点时刻', () => {
    const r1 = resolveEndTimeReply('5点20', afternoonStart)
    expect(r1.kind).toBe('resolved')
    if (r1.kind === 'resolved') expect(formatTime(r1.endAt)).toBe('17:20')

    const r2 = resolveEndTimeReply('5.20下课', afternoonStart)
    expect(r2.kind).toBe('resolved')
    if (r2.kind === 'resolved') expect(formatTime(r2.endAt)).toBe('17:20')

    const r3 = resolveEndTimeReply('17:30', afternoonStart)
    expect(r3.kind).toBe('resolved')
    if (r3.kind === 'resolved') expect(formatTime(r3.endAt)).toBe('17:30')

    const r4 = resolveEndTimeReply('8点', afternoonStart)
    expect(r4.kind).toBe('resolved')
    if (r4.kind === 'resolved') expect(formatTime(r4.endAt)).toBe('20:00')
  })

  it('在上午和深夜开始时间后正确处理同日与跨日结束时间', () => {
    const r1 = resolveEndTimeReply('9点40', morningStart)
    expect(r1.kind).toBe('resolved')
    if (r1.kind === 'resolved') expect(formatTime(r1.endAt)).toBe('09:40')

    const r2 = resolveEndTimeReply('1点', morningStart)
    expect(r2.kind).toBe('resolved')
    if (r2.kind === 'resolved') expect(formatTime(r2.endAt)).toBe('13:00')

    const r3 = resolveEndTimeReply('凌晨2点', lateStart)
    expect(r3.kind).toBe('resolved')
    if (r3.kind === 'resolved') {
      expect(new Date(r3.endAt).getDate()).toBe(11)
      expect(formatTime(r3.endAt)).toBe('02:00')
    }
  })

  it('解析时长与默认回复', () => {
    const r1 = resolveEndTimeReply('45分钟', afternoonStart)
    expect(r1.kind).toBe('resolved')
    if (r1.kind === 'resolved') expect(formatTime(r1.endAt)).toBe('17:20')

    const r2 = resolveEndTimeReply('两节课', morningStart)
    expect(r2.kind).toBe('resolved')
    if (r2.kind === 'resolved') expect(formatTime(r2.endAt)).toBe('09:30')

    const r3 = resolveEndTimeReply('默认', afternoonStart)
    expect(r3.kind).toBe('resolved')
    if (r3.kind === 'resolved') {
      expect(r3.usedDefault).toBe(true)
      expect(formatTime(r3.endAt)).toBe('17:35')
    }
  })

  it('识别取消、早于开始时间以及切换新话题', () => {
    expect(resolveEndTimeReply('取消', afternoonStart)).toEqual({ kind: 'cancel' })
    expect(resolveEndTimeReply('算了', afternoonStart)).toEqual({ kind: 'cancel' })
    expect(resolveEndTimeReply('15:00', afternoonStart).kind).toBe('before_start')
    expect(resolveEndTimeReply('明天下午3点开会', afternoonStart)).toEqual({ kind: 'unmatched' })
    expect(resolveEndTimeReply('今天天气怎么样', afternoonStart)).toEqual({ kind: 'unmatched' })
    expect(resolveEndTimeReply('改成下午5点开始', afternoonStart)).toEqual({ kind: 'unmatched' })
  })

  it('judgeNextStep 对缺 endAt 的未来日程返回 ask_missing，对过去日程优先返回 ask_past', () => {
    const now = ts(2026, 12, 10, 10, 0)
    expect(
      judgeNextStep({
        missingFields: ['endAt'],
        startAt: ts(2026, 12, 10, 16, 35),
        now,
        conflicts: [],
        confidence: 0.9,
        threshold: 0.6
      })
    ).toBe('ask_missing')

    expect(
      judgeNextStep({
        missingFields: ['endAt'],
        startAt: ts(2026, 12, 10, 9, 0),
        now,
        conflicts: [],
        confidence: 0.9,
        threshold: 0.6
      })
    ).toBe('ask_past')
  })

  it('生成贴合场景的追问文案', () => {
    const q = buildEndTimeQuestion('上课', afternoonStart, '下课时间')
    expect(q).toContain('16:35')
    expect(q).toContain('上课')
    expect(q).toContain('下课时间')
  })
})
