import { describe, expect, it } from 'vitest'
import { localParse } from '@shared/parse/local-parser'
import type { ConversationContext } from '@shared/parse/types'
import { normalizeExpression, normalizeTimeText, resolveRelativeOffsetMs } from '@shared/time-kit'
import { classify, normalizeConcierge } from '@main/concierge/inbox'

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime()
const now = at(14, 10)
const context: ConversationContext = {
  recent: [], memories: [], goals: [{ title: '跑步', progress: 35, nextStep: '周三跑三公里' }],
  schedule: [
    { title: '午餐', startAt: at(14, 12), endAt: at(14, 13) },
    { title: '高等数学', startAt: at(15, 8), endAt: at(15, 10), location: '教三201' },
    { title: '产品评审会', startAt: at(15, 15), endAt: at(15, 16), location: '主楼302' },
    { title: '组会', startAt: at(18, 20), endAt: at(18, 21), location: '教四301' },
    { title: '英语考试', startAt: at(19, 7), endAt: at(19, 10) }
  ]
}
const parse = (text: string) => localParse(text, now, context)
const cancelled = '会议通知\n主题：培训\n时间：明天10点\n状态：已取消'
const receipt = '支付时间: 2026-12-15 14:30\n实付金额: 30.00元'
const weather = '天气预报\n明天 8:00 小雨\n明天 14:00 多云'

describe('日常问法及容易误写的消息', () => {
  it.each([
    '明天哪里可以吃饭', '明天早上几点起床比较好', '明天十点的课停上',
    '明天上午九点我能去办事吗', '上周五十点见过朋友了', '今天8点已经吃过饭了',
    '今天9点吃了早餐', '明早8点不用送孩子了', '明天上午不需要来公司了',
    '明天下午3点会议推迟了，具体时间另行通知', '明天上午十点的会时间待定',
    '我的快递什么时候到', '查一下今天的新闻', '明天晴转多云',
    '我应该几点出门', '我该怎么安排明天上午', '下周要去哪儿玩', '明早九点可以去哪',
    '明天早上还有多久下雨', '明天上午的电影票多少钱', '今天下午是不是要带伞',
    '明天上午九点和下午两点哪个更合适', '今天早上十点这场会是做什么的',
    '明天早上7点不跑步了', '不用提醒我明早7点跑步了', cancelled, receipt, weather
  ])('只读 %s', text => {
    expect(parse(text)).toMatchObject({ intentKind: 'chitchat', candidates: [] })
  })

  it.each([cancelled, receipt, weather])('转发进收集箱也不产生有效时段 %s', body => {
    const { item } = classify({ source: '通知', body, sender: '', group: false }, normalizeConcierge(), now)
    expect(item.kind).toBe('参考资料')
    expect(item.startAt).toBeUndefined()
    expect(item.deadline).toBeUndefined()
  })

  it.each([
    ['明天有几节课', /1\s*节课.*高等数学/s],
    ['明天有几场会议', /1\s*场会议.*产品评审/s],
    ['明天有考试吗', /没有.*考试/],
    ['本周有什么任务', /午餐.*高等数学.*组会.*英语考试/s],
    ['明天还有多少事情', /2\s*项/],
    ['明天一共几件事', /2\s*项/],
    ['下次组会在哪', /组会.*教四301/],
    ['我下次什么时候上课', /高等数学.*08:00/],
    ['明天机器学习几点开始', /没有找到.*机器学习/],
    ['下周三有什么课', /没有.*课/],
    ['最近三天有什么安排', /午餐.*产品评审会/s],
    ['明天有没有空闲时间', /10:00.*15:00/],
    ['明天什么时候可以安排一小时跑步', /10:00.*15:00/],
    ['我有哪些目标', /跑步.*35%.*周三跑三公里/s],
    ['我的目标进度怎么样', /跑步.*35%/],
    ['你能帮我做什么', /日程.*空档/],
    ['谢谢', /客气/],
    ['今天有什么新闻', /联网/]
  ] as const)('日历与助手 %s', (text, answer) => {
    const result = parse(text)
    expect(result.intentKind).toBe('chitchat')
    expect(result.replyText).toMatch(answer)
  })

  it('时段、课程和名称的筛选不返回无关事项', () => {
    expect(parse('最近三天有什么安排').replyText).not.toMatch(/组会|考试/)
    expect(parse('本周有几节课').replyText).not.toMatch(/组会|考试/)
    expect(parse('明天机器学习几点开始').replyText).not.toMatch(/高等数学|产品评审/)
    expect(parse('这周五晚上有什么安排').replyText).not.toMatch(/午餐|考试/)
    expect(parse('明天8点到9点有空吗').replyText).toMatch(/高等数学/)
    expect(parse('明天10点到11点有空吗').replyText).toMatch(/没有找到冲突/)
  })

  it.each([
    ['现在是什么时间', /10:00/],
    ['今天是几月几日星期几', /12月14日.*周一/],
    ['明天是什么日子', /12月15日.*周二/],
    ['本月还有多少天', /17\s*天/],
    ['今年还有几天', /17\s*天/],
    ['下个月一号星期几', /1月1日.*周五/],
    ['20分钟后是什么时间', /10:20/],
    ['9点半到11点差多少分钟', /90分钟/],
    ['三百加二十等于多少', /320/],
    ['一百块钱打八折多少钱', /80元/],
    ['120打八五折是多少', /102/],
    ['100元平均分给4个人每人多少钱', /25元/],
    ['一斤等于多少两', /10两/],
    ['两斤等于多少克', /1000克/],
    ['10公里换算成米', /10000米/],
    ['200的百分之十五是多少', /30/],
    ['0.1+0.2', /0\.3。/],
    ['1234567890123+1', /1234567890124/],
    ['2/0', /不能为零/],
    ['1.2.3+4', /算式无效/]
  ] as const)('日期和计算 %s', (text, answer) => {
    const result = parse(text)
    expect(result.intentKind).toBe('chitchat')
    expect(result.replyText).toMatch(answer)
  })

  it('不能完整解析或超出精度的算式不会产生不可靠结果', () => {
    for (const text of ['2+3元', '1/0', '9007199254740991+2', '20千克是多少公里', '(1+2', '1 + eval(3)', '123'.repeat(70) + '+1']) {
      expect(parse(text).replyText).not.toMatch(/结果是|等于\d/)
    }
  })

  it('口述的连续两件事有独立时刻，跨夜时间段仍是一件事', () => {
    const items = parse('明天上午8点吃早餐晚上七点跑步').candidates
    expect(items).toMatchObject([{ title: '吃早餐' }, { title: '跑步' }])
    expect(items.map(c => normalizeExpression(c.startExpression!, now).startAt)).toEqual([at(15, 8), at(15, 19)])
    expect(parse('今晚十一点到凌晨一点看书').candidates).toHaveLength(1)
    expect(parse('下午三点开始晚上七点结束开会').candidates).toHaveLength(1)
  })

  it('教室和楼名不被拆成时刻或标题', () => {
    const room = parse('明天早上9点301教室上课').candidates[0]
    expect(room).toMatchObject({ title: '上课', location: '301教室' })
    expect(normalizeExpression(room.startExpression!, now).startAt).toBe(at(15, 9))
    expect(parse('明天早上九点在三号楼开会').candidates).toMatchObject([{ title: '开会', location: '三号楼' }])
    expect(normalizeTimeText('一日游、一日三餐、五号楼、二号线、每日任务')).toBe('一日游、一日三餐、五号楼、二号线、每日任务')
    expect(parse('周三提醒我参加一日游').candidates[0].title).toBe('参加一日游')
  })

  it('明确提醒与事项正文中的否定、疑问、已完成等分开', () => {
    expect(parse('明早八点提醒我看看今天会不会下雨')).toMatchObject({ intentKind: 'schedule' })
    expect(parse('明天上午十点开会，不用带电脑')).toMatchObject({ intentKind: 'schedule' })
    expect(parse('明天十点交已完成的报告')).toMatchObject({ intentKind: 'schedule' })
    expect(parse('明天上午10点，帮我取消这次会议').intentKind).toBe('cancel')
    expect(resolveRelativeOffsetMs('1.5分钟后提醒我出门')).toBe(90_000)
  })
})

describe('中文数字、语音省略和周期提醒', () => {
  it.each([
    ['九十分钟是几小时', /1\.5小时/],
    ['十五公里等于多少米', /15000米/],
    ['三两等于多少克', /150克/],
    ['二百五十克有多少斤', /0\.5斤/],
    ['19.9元打75折多少钱', /14\.93元/],
    ['明天下午三点半还有多少分钟', /1770分钟/],
    ['明天下午三点会不会下雨', /联网/],
    ['明天的课程有哪些', /高等数学/],
    ['今天的日程', /午餐/],
    ['明天的安排是啥', /产品评审会/],
    ['我的下一个会议', /产品评审会/],
    ['上周五有哪些安排', /没有日程/],
    ['这周末上午有空吗', /英语考试/],
    ['明天早上九点有个会，不需要你提醒', /未写入/],
    ['别帮我加明天上午9点的会议', /未写入/],
    ['明天上午九点上课 请假了', /没有更改/],
    ['我今天很不开心', /发生了什么/],
    ['每周二和周四晚上七点跑步', /分开/],
    ['每天9点到下午五点每小时提醒一次喝水', /指定时段/],
    ['每隔五分钟提醒我喝水', /15/]
  ] as const)('不产生写入 %s', (text, reply) => {
    const result = parse(text)
    expect(result).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    expect(result.replyText).toMatch(reply)
    expect(result.goals).toBeUndefined()
  })

  it('每隔半小时、每小时和每周保留准确频率与标题', () => {
    expect(parse('每隔半小时提醒我喝水').goals).toMatchObject([{ title: '喝水', cadence: 'interval', intervalMinutes: 30 }])
    expect(parse('每小时提醒我休息').goals).toMatchObject([{ title: '休息', cadence: 'interval', intervalMinutes: 60 }])
    expect(parse('每周三晚上七点提醒我跑步').goals).toMatchObject([{ title: '跑步', cadence: 'weekly', weekday: 3, hour: 19 }])
  })

  it('语音无逗号仍保留第二个日期，礼貌用语不混入标题', () => {
    const items = parse('周四10点开会后天下午3点交作业').candidates
    expect(items).toMatchObject([{ title: '开会' }, { title: '交作业' }])
    expect(items.map(c => normalizeExpression(c.startExpression!, now).startAt)).toEqual([at(17, 10), at(16, 15)])
    expect(parse('请提醒我明天下午两点到三点开会，谢谢').candidates).toMatchObject([{ title: '开会' }])
    expect(parse('我想在明天上午十点去医院复查').candidates).toMatchObject([{ title: '复查', location: '医院' }])
    expect(parse('明天八点一刻钟提醒我出门').candidates).toMatchObject([{ title: '出门' }])
  })
})
