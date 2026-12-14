import { describe, expect, it } from 'vitest'
import { localParse } from '@shared/parse/local-parser'
import { normalizeExpression } from '@shared/time-kit'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const now = at(14, 10)
const parse = (text: string) => localParse(text, now, {
  recent: [], goals: [], memories: [],
  schedule: [
    { title: '晨跑', startAt: at(14, 8), endAt: at(14, 9) },
    { title: '取件', startAt: at(14, 11), endAt: at(14, 12) },
    { title: '高等数学', startAt: at(15, 8), endAt: at(15, 10), location: '教三201' },
    { title: '产品评审会', startAt: at(15, 15), endAt: at(15, 16) }
  ]
})

describe('日常口语的时段、问法和边界', () => {
  it.each([
    ['明天几点有课', /高等数学.*08:00/, /产品评审会/],
    ['明天什么时候有课呀', /教三201/, /产品评审会/],
    ['请问明天几点有会议', /产品评审会.*15:00/, /高等数学/],
    ['我明天上午有课没', /高等数学/, /产品评审会/],
    ['上午还有什么要做的', /取件/, /晨跑/],
    ['现在有什么要做的', /取件/, /晨跑/],
    ['今天还要做什么', /取件/, /晨跑/],
    ['我明天下午有时间去理发吗', /产品评审会.*16:00/s, /高等数学/],
    ['我明天早上有空去跑步吗', /高等数学.*10:00/s, /产品评审会/]
  ] as const)('有时间和类别限制的查询 %s', (text, include, exclude) => {
    const answer = parse(text)
    expect(answer).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    expect(answer.replyText).toMatch(include)
    expect(answer.replyText).not.toMatch(exclude)
  })

  it.each([
    '明天八点的火车还没订', '明早9点的预约尚未确认', '我不打算明天早上8点去图书馆了',
    '我不想明早7点去跑步', '明天没事了', '今天没什么事', '今天天气不错，适合去公园',
    '明天下午要是有时间就去运动', '假如明天晚上七点下雨就不去了', '明天要不要带伞',
    '明天8点可以做些什么', '明天中午吃点什么好', '明天上午十点适合见客户吗',
    '我明天下午三点半的例会还未确定', '我明天不用早起了'
  ])('陈述和假设不发起任何操作 %s', text => {
    const answer = parse(text)
    expect(answer).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    expect(answer.goals).toBeUndefined()
  })

  it.each([
    ['现在几点啦', /10:00/],
    ['明天需要带伞吗', /联网/],
    ['一个半小时是多少分钟', /90分钟/],
    ['1小时20分钟等于多少秒', /4800秒/],
    ['两小时半有几分钟', /150分钟/],
    ['一刻钟是多少分钟', /15分钟/],
    ['100块钱3个人平分每人多少', /约33\.33元/],
    ['三个人平分90元，每人多少钱', /30元/],
    ['帮我设个十分钟的计时器', /专注.*倒计时/],
    ['明天给我定一个早上8点的闹钟', /闹钟.*日程/],
    ['明天早上八点准时提醒我起床', /提前.*分钟/]
  ] as const)('口语问答 %s', (text, answer) => {
    const result = parse(text)
    expect(result).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    expect(result.replyText).toMatch(answer)
  })

  it.each([
    ['下周一早上七点半叫我起床', '起床', at(21, 7, 30)],
    ['十分钟后叫我去取外卖', '去取外卖', at(14, 10, 10)],
    ['麻烦你十五分钟后提醒我休息一下', '休息一下', at(14, 10, 15)],
    ['明天八点提醒我确认还没订的车票', '确认还没订的车票', at(15, 8)],
    ['明天下午三点以前交作业', '交作业', at(15, 15)],
    ['明天上午十点之前上传照片', '上传照片', at(15, 10)],
    ['明天上午九点前往展馆', '前往展馆', at(15, 9)]
  ] as const)('明确的事项 %s', (text, title, startAt) => {
    const result = parse(text)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates).toMatchObject([{ title }])
    const time = normalizeExpression(result.candidates[0].startExpression!, now)
    expect(time.startAt).toBe(startAt)
    expect(Boolean(time.isDeadline)).toBe(/[之以]前/.test(text))
  })

  it('开会携带物品保留在备注，时间与标题互不干扰', () => {
    expect(parse('明天下午三点开会，记得带上笔记本').candidates).toMatchObject([
      { title: '开会', note: expect.stringContaining('笔记本') }
    ])
  })

  it.each(['每周一到周五', '每星期一至星期五', '每周一到五', '每个工作日', '每周工作日', '每周一到周五，'])('周一到周五 %s', days => {
    expect(parse(days + '早上八点提醒我打卡').goals).toMatchObject([
      { title: '打卡', cadence: 'weekdays', hour: 8, minute: 0 }
    ])
  })

  it.each([
    ['每隔一小时二十分钟', 80], ['每隔1小时15分', 75], ['每隔一刻钟', 15], ['每隔两个小时', 120]
  ] as const)('用完整时长计算周期 %s', (frequency, minutes) => {
    expect(parse(frequency + '提醒我站起来').goals).toMatchObject([
      { title: '站起来', cadence: 'interval', intervalMinutes: minutes }
    ])
  })

  it('带伞的陈述与查天气分开，提醒正文保留动作', () => {
    expect(parse('明天要带伞').replyText).not.toContain('联网')
    expect(parse('明早八点提醒我带伞').candidates).toMatchObject([{ title: '带伞' }])
  })

  it.each([
    '每周六到周日早上9点跑步', '每周二至周四晚上七点跑步', '每周末早上七点去游泳',
    '每星期三和星期五晚上八点提醒我读书', '每隔两天提醒我浇花', '每周晚上8点提醒我整理笔记',
    '每隔半小时从早上九点到下午五点提醒我喝水', '每周一或周三晚上七点健身',
    '周一到周五早上八点提醒我打卡', '每周一到周五和周六早上八点提醒我打卡'
  ])('不能表示的周期先澄清 %s', text => {
    const answer = parse(text)
    expect(answer).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    expect(answer.goals).toBeUndefined()
    expect(answer.replyText).toMatch(/分开|指定|间隔|星期几/)
  })
})
