import { describe, expect, it } from 'vitest'
import { localRules } from '@main/ai/local-understanding'
import type { ConversationContext } from '@shared/parse/types'
import { formatLocalDate, formatTime, normalizeExpression } from '@shared/time-kit'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const stamp = (value?: number) => value === undefined ? '' : formatLocalDate(value) + ' ' + formatTime(value)
const referenceTime = at(14, 10)
const context: ConversationContext = {
  recent: [], goals: [], memories: [],
  schedule: [
    { title: '早会', startAt: at(14, 8), endAt: at(14, 9) },
    { title: '午餐', startAt: at(14, 12), endAt: at(14, 13) },
    { title: '高等数学', startAt: at(15, 8), endAt: at(15, 10), location: '教三201' },
    { title: '产品评审会', startAt: at(15, 15), endAt: at(15, 16), location: '主楼302' },
    { title: '交论文', startAt: at(15, 11), endAt: at(15, 12), isDeadlineOnly: true, deadlineAt: at(15, 19) },
    { title: '爬山', startAt: at(19, 9), endAt: at(19, 13) }
  ]
}
function parse(description: string) {
  return localRules({ description, referenceTime, timeZone: 'Asia/Shanghai', conversationContext: context })
}

describe('日常离线文字', () => {
  it.each([
    ['明天上午九点半去图书馆还书', '还书', '2026-12-15 09:30'],
    ['明早七点一刻提醒我起床', '起床', '2026-12-15 07:15'],
    ['今天晚上七点取快递', '取快递', '2026-12-14 19:00'],
    ['两天后下午三点半开会', '开会', '2026-12-16 15:30'],
    ['下周一上午十点开会', '开会', '2026-12-21 10:00'],
    ['十二月二十号上午九点去图书馆还书', '还书', '2026-12-20 09:00'],
    ['下个月五号下午两点面试', '面试', '2027-01-05 14:00'],
    ['二〇二七年一月三日九点出发', '出发', '2027-01-03 09:00'],
    ['12月31号晚上八点聚餐', '聚餐', '2026-12-31 20:00'],
    ['后天下午三点钟在会议室开会', '开会', '2026-12-16 15:00'],
    ['明天上午九点零五分出门', '出门', '2026-12-15 09:05'],
    ['过十五分钟提醒我给妈妈打电话', '给妈妈打电话', '2026-12-14 10:15'],
    ['一个半小时后去跑步', '去跑步', '2026-12-14 11:30'],
    ['再过半个小时提醒我关火', '关火', '2026-12-14 10:30'],
    ['半小时以后提醒我喝水', '喝水', '2026-12-14 10:30'],
    ['一刻钟后提醒我休息', '休息', '2026-12-14 10:15'],
    ['过一个半小时提醒我出门', '出门', '2026-12-14 11:30'],
    ['1小时20分钟之后提醒我取衣服', '取衣服', '2026-12-14 11:20'],
    ['明天下午两点半开会，持续一个半小时', '开会', '2026-12-15 14:30'],
    ['明天 3:20 PM 在主楼201开会', '开会', '2026-12-15 15:20'],
    ['明天中午十二点半吃饭', '吃饭', '2026-12-15 12:30'],
    ['明晚八点提醒我查看后天的日程', '查看后天的日程', '2026-12-15 20:00'],
    ['周五下午5点前提交报告', '提交报告', '2026-12-18 17:00'],
    ['明天晚上八点记得给家里打电话', '给家里打电话', '2026-12-15 20:00']
  ])('录入 %s', (text, title, start) => {
    const result = parse(text)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates).toHaveLength(1)
    const item = result.candidates[0]
    expect(item.title).toBe(title)
    const time = normalizeExpression(item.startExpression ?? '', referenceTime)
    expect(stamp(time.startAt)).toBe(start)
    if (text.includes('前提交')) expect(time.isDeadline).toBe(true)
  })

  it('只说周末时核对日期，不猜周六或周日', () => {
    expect(parse('周末上午十点半去游泳')).toMatchObject({
      intentKind: 'chitchat', candidates: [], replyText: expect.stringMatching(/周六.*周日/)
    })
  })

  it.each([
    ['明天有什么安排？', /高等数学.*产品评审会.*交论文/s],
    ['明天上午有什么课', /高等数学.*教三201/],
    ['明天有会吗', /产品评审会/],
    ['明天下午有空吗', /产品评审会/],
    ['我明天几点有空', /10:00.*15:00/],
    ['明天下午哪些时间有空？', /12:00.*15:00.*16:00.*18:00/s],
    ['明天15:30到16:30有没有冲突', /产品评审会/],
    ['明天晚上七点有时间吗', /没有找到冲突/],
    ['我下一场日程是什么', /午餐/],
    ['下一件事还有多久？', /午餐.*2小时/s],
    ['今天还有什么安排', /午餐/],
    ['周末有什么安排？', /爬山/],
    ['这个星期六有安排吗', /爬山/],
    ['明天的产品评审会在哪里开', /主楼302/],
    ['明天高等数学几点开始？', /08:00/],
    ['明天有什么要交的？', /交论文.*19:00/],
    ['明天几点上课', /08:00/],
    ['下周有哪些安排', /没有日程/],
    ['后天星期几', /周三/],
    ['今天几号', /12月14日/],
    ['现在几点了？', /10:00/],
    ['明天几月几号？', /12月15日/],
    ['下周五是几号', /12月25日/],
    ['2027年1月1日是星期几？', /周五/],
    ['距离元旦还有多少天', /18\s*天/],
    ['离12月31日还有几天', /17\s*天/],
    ['3天后是几号', /12月17日/],
    ['半小时后是几点', /10:30/],
    ['从9点半到11点一共多久', /1小时30分钟|90分钟/],
    ['距离今天下午三点半还有多久', /5小时30分钟/],
    ['帮我算一下 23+19×2', /61/],
    ['(12+8)÷4 等于多少？', /5/],
    ['二十五加上三十六是多少？', /61/],
    ['200的15%是多少', /30/],
    ['1.5小时等于多少分钟', /90\s*分钟/],
    ['90分钟是几小时', /1.5\s*小时|1小时30分钟/],
    ['2.5公里是多少米？', /2500\s*米/],
    ['三斤是多少克', /1500\s*克/],
    ['你能做什么', /日程/],
    ['明天北京天气怎么样', /联网/],
    ['今天会下雨吗？', /联网/]
  ] as const)('只读问答 %s', (text, answer) => {
    const result = parse(text)
    expect(result.intentKind).toBe('chitchat')
    expect(result.candidates).toEqual([])
    expect(result.replyText).toMatch(answer)
  })

  it.each([
    '明天下午三点不用开会了', '原定明早九点的例会已取消', '今天晚上七点不去跑步了',
    '不要每天提醒我喝水', '明天下午不开会', '我今天没有安排', '明天不用去公司了',
    '今天有点累', '今天天气真好', '我明天不想上班', '明天要不要去看电影',
    '我想知道明天三点是否有会', '如果明天三点开会怎么办', '今天上午九点的会已经开完了',
    '昨天十点去图书馆还了书', '每周跑步几次比较好？', '一天有多少小时？',
    '明天的会议能改到下午四点吗', '怎么取消明天的提醒', '我今天花了35.80元',
    '当前版本 2.10.0 发布说明', '明天八点开会，先不记录'
  ])('不把陈述或询问当成操作 %s', text => {
    expect(parse(text)).toMatchObject({ intentKind: 'chitchat', candidates: [] })
  })
})
