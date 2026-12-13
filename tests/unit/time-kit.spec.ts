import { describe, expect, it } from 'vitest'
import {
  addDays,
  formatTime,
  getWeekDays,
  getWeekStart,
  normalizeExpression,
  overlapsWith,
  spansMultipleDays,
  startOfDay,
  touchesOnly
} from '@shared/time-kit'

function at(year: number, month: number, day: number, hour: number, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

describe('TimeKit 自然周', () => {
  it('任意日期返回周一 00:00', () => {
    expect(getWeekStart(at(2026, 11, 9, 13, 30))).toBe(at(2026, 11, 9, 0, 0))
    expect(getWeekStart(at(2026, 11, 15, 23, 59))).toBe(at(2026, 11, 9, 0, 0))
    expect(getWeekStart(at(2026, 11, 9, 0, 0))).toBe(at(2026, 11, 9, 0, 0))
  })

  it('跨月跨年仍以周一为首日', () => {
    const weekStart = getWeekStart(at(2027, 1, 1, 9, 0))
    expect(new Date(weekStart).getDay()).toBe(1)
    expect(getWeekStart(at(2026, 12, 31, 9, 0))).toBe(weekStart)
  })

  it('getWeekDays 恒为 7 项且连续', () => {
    const days = getWeekDays(at(2026, 11, 12, 10, 0))
    expect(days).toHaveLength(7)
    expect(days[0]).toBe(at(2026, 11, 9, 0, 0))
    expect(days[6]).toBe(at(2026, 11, 15, 0, 0))
    expect(addDays(days[0] as number, 1)).toBe(days[1])
  })
})

describe('TimeKit 相对时间归一化', () => {
  it('T1 周四 20:00 说“明天下午三点开会”得到周五 15:00-16:00', () => {
    const reference = at(2026, 11, 5, 20, 0)
    const result = normalizeExpression('明天下午三点开会', reference)
    expect(result.startAt).toBe(at(2026, 11, 6, 15, 0))
    expect(result.endAt).toBe(at(2026, 11, 6, 16, 0))
    expect(result.explicitEnd).toBe(false)
  })

  it('T2 “下周三上午碰一下方案”得到下一自然周周三 09:00', () => {
    const reference = at(2026, 11, 9, 10, 0)
    const result = normalizeExpression('下周三上午碰一下方案', reference)
    expect(result.startAt).toBe(at(2026, 11, 18, 9, 0))
    expect(result.endAt).toBe(at(2026, 11, 18, 10, 0))
  })

  it('上午默认 09:00，下午默认 15:00', () => {
    expect(normalizeExpression('明天上午讨论', at(2026, 11, 9, 10, 0)).startAt).toBe(
      at(2026, 11, 10, 9, 0)
    )
    expect(normalizeExpression('明天下午讨论', at(2026, 11, 9, 10, 0)).startAt).toBe(
      at(2026, 11, 10, 15, 0)
    )
  })

  it('未指明日期且时刻已过时顺延次日', () => {
    const reference = at(2026, 11, 9, 20, 0)
    const result = normalizeExpression('下午三点开会', reference)
    expect(result.startAt).toBe(at(2026, 11, 10, 15, 0))
  })

  it('未指明时长默认 1 小时', () => {
    const reference = at(2026, 11, 9, 10, 0)
    const result = normalizeExpression('明天上午9点晨会', reference)
    expect(result.startAt).toBe(at(2026, 11, 10, 9, 0))
    expect((result.endAt ?? 0) - (result.startAt ?? 0)).toBe(60 * 60 * 1000)
  })

  it('仅给出日期与时段时使用默认时刻', () => {
    const result = normalizeExpression('下周一上午', at(2026, 11, 9, 10, 0))
    expect(result.startAt).toBe(at(2026, 11, 16, 9, 0))
  })

  it('未给出时刻时 timeFound 为 false', () => {
    const result = normalizeExpression('下周一有个会', at(2026, 11, 9, 10, 0))
    expect(result.dateFound).toBe(true)
    expect(result.timeFound).toBe(false)
  })

  it('秒与毫秒被截断到分钟', () => {
    const reference = at(2026, 11, 9, 10, 0) + 45_000
    const result = normalizeExpression('明天上午9点', reference)
    expect((result.startAt ?? 0) % 60_000).toBe(0)
    expect(formatTime(result.startAt ?? 0)).toBe('09:00')
  })
})

describe('TimeKit 区间判定', () => {
  it('T7 首尾相接不算冲突', () => {
    const a = { startAt: at(2026, 11, 9, 15, 0), endAt: at(2026, 11, 9, 16, 0) }
    const b = { startAt: at(2026, 11, 9, 16, 0), endAt: at(2026, 11, 9, 17, 0) }
    expect(overlapsWith(a, b)).toBe(false)
    expect(touchesOnly(a, b)).toBe(true)
  })

  it('重叠区间判定为冲突', () => {
    const a = { startAt: at(2026, 11, 9, 15, 0), endAt: at(2026, 11, 9, 16, 0) }
    const b = { startAt: at(2026, 11, 9, 15, 30), endAt: at(2026, 11, 9, 16, 30) }
    expect(overlapsWith(a, b)).toBe(true)
  })

  it('T5 显式结束早于开始不静默修正', () => {
    const result = normalizeExpression('明天 15:00 到 14:00 开会', at(2026, 11, 9, 10, 0))
    expect(result.explicitEnd).toBe(true)
    expect(result.startAt).toBe(at(2026, 11, 10, 15, 0))
    expect(result.endAt).toBe(at(2026, 11, 10, 14, 0))
    expect((result.endAt ?? 0) <= (result.startAt ?? 0)).toBe(true)
  })

  it('T17 跨天区间正确换算到次日', () => {
    const result = normalizeExpression('周五 22:00 至周六 02:00 机房值班', at(2026, 11, 9, 10, 0))
    expect(result.startAt).toBe(at(2026, 11, 13, 22, 0))
    expect(result.endAt).toBe(at(2026, 11, 14, 2, 0))
    expect(spansMultipleDays({ startAt: result.startAt ?? 0, endAt: result.endAt ?? 0 })).toBe(true)
  })

  it('跨天判定与同日判定', () => {
    expect(
      spansMultipleDays({ startAt: at(2026, 11, 13, 22, 0), endAt: at(2026, 11, 14, 2, 0) })
    ).toBe(true)
    expect(
      spansMultipleDays({ startAt: at(2026, 11, 13, 22, 0), endAt: at(2026, 11, 13, 23, 0) })
    ).toBe(false)
  })

  it('startOfDay 归零本地时刻', () => {
    expect(startOfDay(at(2026, 11, 9, 18, 40))).toBe(at(2026, 11, 9, 0, 0))
  })

  it('支持小数点分隔时刻（如 下午4.35上课）且不误滚到次日 15:00', () => {
    const ref = at(2026, 12, 9, 16, 33)
    const result = normalizeExpression('下午4.35上课', ref)
    expect(result.timeFound).toBe(true)
    expect(result.startAt).toBe(at(2026, 12, 9, 16, 35))
    expect(result.endAt).toBe(at(2026, 12, 9, 17, 35))

    const range = normalizeExpression('下午4.35-5.20上课', ref)
    expect(range.startAt).toBe(at(2026, 12, 9, 16, 35))
    expect(range.endAt).toBe(at(2026, 12, 9, 17, 20))
    expect(range.explicitEnd).toBe(true)

    const evening = normalizeExpression('晚上8.15-9.30复盘', ref)
    expect(evening.startAt).toBe(at(2026, 12, 9, 20, 15))
    expect(evening.endAt).toBe(at(2026, 12, 9, 21, 30))

    const dotDate = normalizeExpression('2026.12.10上午9.05体检', ref)
    expect(dotDate.startAt).toBe(at(2026, 12, 10, 9, 5))

    const durOnly = normalizeExpression('明天下午开会1.5小时', ref)
    expect(durOnly.startAt).toBe(at(2026, 12, 10, 15, 0))
    expect(durOnly.endAt).toBe(at(2026, 12, 10, 16, 30))
  })

  it('将截止类日期表达（X月Y日前 / Y号之前）在截止日前一天 09:00 安排提醒', () => {
    const ref = at(2026, 12, 9, 21, 47)

    const survey = normalizeExpression('12月18日前完成问卷填写', ref)
    expect(survey.timeFound).toBe(true)
    expect(survey.startAt).toBe(at(2026, 12, 17, 9, 0))
    expect(survey.endAt).toBe(at(2026, 12, 17, 10, 0))

    const bareDay = normalizeExpression('18号之前填问卷', ref)
    expect(bareDay.timeFound).toBe(true)
    expect(bareDay.startAt).toBe(at(2026, 12, 17, 9, 0))

    // 当截止日前一天 09:00 已过，顺延到截止日当天 09:00
    const tomorrow = normalizeExpression('12月10日前交作业', ref)
    expect(tomorrow.timeFound).toBe(true)
    expect(tomorrow.startAt).toBe(at(2026, 12, 10, 9, 0))
  })
})
describe('本地时间表达回归', () => {
  const ref = new Date(2026, 11, 11, 10).getTime()
  it.each([
    ['明天９：３０－１１：００', 9, 30, 11, 0],
    ['2026 年 12 月 12 日下午 2-4 点', 14, 0, 16, 0],
    ['明天 3:30 PM 到 5:00 PM', 15, 30, 17, 0],
    ['明天 12:05 am', 0, 5, 1, 5],
    ['明天 12:30 PM', 12, 30, 13, 30],
    ['明天早八去上课', 8, 0, 9, 0],
    ['明天9-11点上课', 9, 0, 11, 0],
    ['明天晚7点到9点', 19, 0, 21, 0],
    ['明天上午三点到五点', 3, 0, 5, 0],
    ['明天下午三点零五开会，持续一小时半', 15, 5, 16, 35],
    ['明天上午9点开会，提前10分钟提醒我', 9, 0, 10, 0],
    ['明天上午9点开会，提前半小时签到，持续45分钟', 9, 0, 9, 45]
  ] as const)('解析 %s', (text, sh, sm, eh, em) => {
    const value = normalizeExpression(text, ref)
    expect(value.startAt).toBe(at(2026, 12, 12, sh, sm))
    expect(value.endAt).toBe(at(2026, 12, 12, eh, em))
  })

  it('非法日期和时间不进位，也不套用上午或下午的默认时刻', () => {
    for (const input of ['2027年2月29日上午九点', '2026-02-30 10:30', '4月31日前交稿', '明天25:10',
      '2-30 9:00', '2.30 上午9点', '2027年2月28日23:00到2027年2月29日01:00',
      '明天下午3点65分开会', '明天上午25:70开会', '明天上午9:00-11:75', '明天24:15', '明天26点']) {
      expect(normalizeExpression(input, ref).startAt, input).toBeUndefined()
    }
    expect(normalizeExpression('2028年2月29日9:00', ref).startAt).toBe(at(2028, 2, 29, 9))
  })

  it('先确定无年份日期所属的年份，再验证闰日，避免移到三月', () => {
    for (const text of ['2月29日', '2.29', '2/29', '2-29']) {
      expect(normalizeExpression(text + ' 09:00', at(2027, 12, 1, 10)).startAt, text).toBe(at(2028, 2, 29, 9))
    }
  })

  it('星期和紧随的钟点分开解析', () => {
    const monday = at(2026, 11, 9, 10)
    expect(normalizeExpression('周五16点开会', monday).startAt).toBe(at(2026, 11, 13, 16))
    expect(normalizeExpression('星期二十点上课', monday).startAt).toBe(at(2026, 11, 10, 10))
    expect(normalizeExpression('下周三九点至十一点值班', monday)).toMatchObject({
      startAt: at(2026, 11, 18, 9), endAt: at(2026, 11, 18, 11)
    })
  })

  it('夜间至凌晨跨日，普通逆序不擅自跨日', () => {
    expect(normalizeExpression('明晚11点至凌晨1点', ref).endAt).toBe(at(2026, 12, 13, 1))
    expect(normalizeExpression('明天15:00-14:00', ref).endAt).toBe(at(2026, 12, 12, 14))
  })

  it('相对时间不当成活动时长，方向和动作中的“前”不表示截止', () => {
    for (const text of ['1小时30分钟后开会', '一个半小时后开会', '一小时半后开会']) {
      expect(normalizeExpression(text, ref), text).toMatchObject({
        startAt: at(2026, 12, 11, 11, 30), durationFound: false, endAt: at(2026, 12, 11, 12, 30)
      })
    }
    expect(normalizeExpression('1小时30分钟后开会，持续45分钟', ref).endAt).toBe(at(2026, 12, 11, 12, 15))
    for (const text of ['明天前往图书馆', '周五前往实验楼', '明天9点讨论之前的方案', '明天9点提前交卷']) {
      expect(normalizeExpression(text, ref).isDeadline, text).toBeFalsy()
    }
  })

  it('识别今明早晚、午夜和 24:00', () => {
    const cases: [string, number, number, number][] = [
      ['今晚8点开会', 11, 20, 0], ['明晚7点半和朋友吃饭', 12, 19, 30],
      ['明早5点赶飞机', 12, 5, 0], ['今早5点赶飞机', 11, 5, 0],
      ['明天凌晨12点发布版本', 12, 0, 0], ['明天晚上12点截止提交', 12, 23, 59],
      ['12月18日24:00前提交报告', 18, 23, 59], ['两天后下午3点面试', 13, 15, 0],
      ['15号下午3点开会', 15, 15, 0], ['12.15 下午2点开会', 15, 14, 0]
    ]
    for (const [input, day, hour, minute] of cases) {
      expect(normalizeExpression(input, ref).startAt, input).toBe(new Date(2026, 11, day, hour, minute).getTime())
    }
    expect(normalizeExpression('下个月5号上午10点答辩', ref).startAt).toBe(new Date(2027, 0, 5, 10).getTime())
    for (const input of ['三天后交报告', '20号交作业', '明天买12.50元的咖啡']) {
      expect(normalizeExpression(input, ref)).toMatchObject({ dateFound: true, timeFound: false })
    }
  })

  it('只使用连接两个时刻的“到”，忽略金额和版本', () => {
    const range = normalizeExpression('明天到公司开会，下午3点到5点', ref)
    expect(range.startAt).toBe(new Date(2026, 11, 12, 15).getTime())
    expect(range.endAt).toBe(new Date(2026, 11, 12, 17).getTime())
    expect(normalizeExpression('明天下午3点讨论2.10版本发布', ref).explicitEnd).toBe(false)
    expect(normalizeExpression('明天买 ￥12.50 咖啡', ref).timeFound).toBe(false)
  })
})
