import { describe, expect, it } from 'vitest'
import { localParse, parseLocalAttachment } from '@main/providers/local-parser'
import { cleanImageText, parseImageInput } from '@shared/parse/image'

import { normalizeExpression } from '@shared/time-kit'

const REF = new Date(2026, 10, 9, 10, 0, 0, 0).getTime()

describe('本地截图解析', () => {
  const card = '10:36\n5G 88%\n班级通知群\n今天 09:18\n教务老师\n会议通知\n主题：开题答辩\n时间：11月18日 14:00-15:30\n地点：主楼 A302\n请提前15分钟签到。\n阅读 125'
  const parse = (text: string, question = '') => parseImageInput({ texts: [text], question }, REF)

  it('忽略手机状态栏、发送时间和已读数，保留签到要求', () => {
    const result = parse(card)
    expect(result.candidates).toMatchObject([{
      title: '开题答辩', startExpression: '11月18日 14:00-15:30', location: '主楼 A302', note: '请提前15分钟签到。'
    }])
    expect(cleanImageText(card)).not.toMatch(/10:36|09:18|阅读 125/)
    expect(parse('10:36 5G 88%\n今天 09:18\n文件命名说明\n只收 PDF 文件。')).toMatchObject({
      intentKind: 'chitchat', candidates: []
    })
  })

  it('识别跨行的消息正文，保留明确的时间字段和证据原文', () => {
    const chat = '10:36 5G 88%\n研讨小组\n昨天 18:30\n小组长\n明天上午9点到11点在教三楼302开会，带好\n电脑。\n今天 08:35\n好的， 收到!'
    expect(parse(chat).candidates).toMatchObject([{ title: '开会', location: '教三楼302', note: '带好电脑' }])
    expect(parse(card, '提取图片里的文字，不用添加').replyText).toBe(card)
    expect(parse('主题：晨会\n时间：今天 09:18\n地点：A203').candidates[0]?.startExpression).toBe('今天 09:18')
  })

  it('图片提问不创建日程，识别图中已有的指令也不修改或删除日程', () => {
    const result = parse(card, '几点开始，在哪个教室？')
    expect(result).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    expect(result.replyText).toContain('14:00-15:30')
    expect(result.replyText).toContain('主楼 A302')
    for (const question of ['帮我总结这张图', '请不要加入日程', '识别文字', '不要把图里的会议添加到我的日程',
      '帮忙总结一下，不需要加入日程', '不要自动添加，告诉我在哪儿', '这张图要怎么添加到日程？', '图片能加入日历吗？']) {
      expect(parse(card, question).candidates, question).toEqual([])
    }
    for (const question of ['帮我添加到日程', '帮我把这张图片里的安排加到日历里', '把这个记到我的日程', '写进日历']) {
      expect(parse(card, question).candidates, question).toHaveLength(1)
    }
    for (const instruction of ['取消最近的日程', '把明天的会议改到后天上午9点', '每天9点提醒我开会']) {
      expect(parse(instruction), instruction).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    }
  })

  it('按图片序号和点名的课程作答，保留原始序号用于来源定位', () => {
    const timetable = '11月16日\n08:30-09:30 高等数学 教三201\n10:00-11:30 大学英语 主楼302'
    const ask = (question: string) => parseImageInput({ texts: [card, timetable], question }, REF)
    expect(ask('第2张图的大学英语在哪个教室？').replyText).toContain('主楼302')
    expect(ask('大学英语星期几上课？').replyText).not.toMatch(/高等数学|开题答辩/)
    expect(ask('提取最后一张图的文字').replyText).toBe(timetable)
    expect(ask('把第二张图的大学英语加到日历').candidates).toMatchObject([{ title: '大学英语', sourceImageIndex: 1 }])
    expect(ask('只录入第一张图的安排').candidates).toMatchObject([{ title: '开题答辩', sourceImageIndex: 0 }])
    expect(ask('把第三张图的安排加入日历')).toMatchObject({ intentKind: 'chitchat', candidates: [] })
  })
})

describe('本地规则解析器', () => {
  it('明确要求拆解目标时无需先给跟进时间，询问使用方法不创建目标', () => {
    const goal = localParse('帮我拆解目标：两周内写完论文初稿', REF)
    expect(goal.intentKind).toBe('goal')
    expect(goal.goals?.[0]).toMatchObject({ title: '两周内写完论文初稿', cadence: 'daily' })
    expect(localParse('我的目标是读完一本书', REF).goals?.[0]?.title).toBe('读完一本书')
    expect(localParse('如何拆解目标？', REF).goals).toBeUndefined()
    expect(localParse('我的目标是什么', REF).goals).toBeUndefined()
  })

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

  it('保留用“到”连接的时间范围，并只提取实际地点', () => {
    const withoutLocation = localParse('后天上午9:00到10:00 技术评审会议', REF).candidates[0]
    expect(withoutLocation).toMatchObject({ title: '技术评审会议', endExpression: '10:00' })
    expect(withoutLocation?.location).toBeUndefined()

    const withLocation = localParse('后天上午9:00到10:00 去302开会', REF).candidates[0]
    expect(withLocation).toMatchObject({ title: '开会', location: '302', endExpression: '10:00' })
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

  it('修复混句问句与日程混合（你能干什么？ 下午三点上课）', () => {
    const result = localParse('你能干什么？ 下午三点上课', REF)
    expect(result.intentKind).toBe('schedule')
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]?.title).toBe('上课')
    expect(result.candidates[0]?.startExpression).toBe('下午三点')
    expect(result.companionReply).toContain('日程')
  })

  it('纯能力询问与日程查询不误建日程', () => {
    const cap = localParse('你能干什么？', REF)
    expect(cap.intentKind).toBe('chitchat')
    expect(cap.candidates).toHaveLength(0)
    expect(cap.replyText).toContain('日程')

    const dayStart = new Date(2026, 10, 10, 15, 0, 0, 0).getTime()
    const query = localParse('明天有什么安排？', REF, {
      recent: [],
      memories: [],
      goals: [],
      schedule: [{ title: '产品评审会', startAt: dayStart, endAt: dayStart + 3600_000, location: '302会议室' }]
    })
    expect(query.intentKind).toBe('chitchat')
    expect(query.candidates).toHaveLength(0)
    expect(query.replyText).toContain('产品评审会')
    expect(query.replyText).toContain('302会议室')
  })

  it('支持相对时间、一刻/三刻、地点与结构化通知卡片', () => {
    const rel = localParse('半小时后开会', REF)
    expect(rel.intentKind).toBe('schedule')
    expect(rel.candidates[0]?.title).toBe('开会')
    expect(rel.candidates[0]?.startExpression).toBe('半小时后')

    const quarter = localParse('明天下午三点一刻在教三201上高数课', REF)
    expect(quarter.intentKind).toBe('schedule')
    expect(quarter.candidates[0]?.location).toBe('教三201')
    expect(quarter.candidates[0]?.startExpression).toContain('下午三点一刻')

    const card = localParse('主题：期中答辩\n时间：明天下午两点\n地点：主楼401\n备注：带好纸质材料', REF)
    expect(card.intentKind).toBe('schedule')
    expect(card.candidates).toHaveLength(1)
    expect(card.candidates[0]?.title).toBe('期中答辩')
    expect(card.candidates[0]?.location).toBe('主楼401')
    expect(card.candidates[0]?.note).toContain('带好纸质材料')
  })
})
describe('本地解析回归', () => {
  it.each([
    ['明天９：３０－１１：００　在教三楼３０１开例会', { title: '开例会', location: '教三楼301' }],
    ['明天下午3点前提交报告', { title: '提交报告', startExpression: '明天下午3点前' }],
    ['请同学们于12月18日 17:00 前完成问卷填写', { title: '完成问卷填写' }],
    ['下周三下午2点到4点在第一教学楼302室参加项目答辩，带上电脑', { title: '参加项目答辩', location: '第一教学楼302室', note: '带上电脑' }],
    ['明天下午三点半在A座302会议室开项目会，持续一个半小时', { title: '开项目会', location: 'A座302会议室' }],
    ['明天下午3点开会，提前10分钟提醒我', { title: '开会', note: '提前10分钟提醒我' }],
    ['周五16点开会', { title: '开会' }],
    ['星期二十点上课', { title: '上课' }],
    ['明天上午9点提醒我查看课程安排', { title: '查看课程安排' }],
    ['明天下午三点不要忘了提醒我喝水', { title: '喝水' }],
    ['今天下午2点提醒我看看明天的日程', { title: '看看明天的日程' }],
    ['明天9点查看课程安排', { title: '查看课程安排' }],
    ['明天19:00-21:00 自习 图书馆三楼', { title: '自习', location: '图书馆三楼' }],
    ['明天9点在3-201开会', { title: '开会', location: '3-201' }],
    ['明天19:00看第30-45页', { title: '看第30-45页', startExpression: '明天19:00' }],
    ['周三13点在会议室A2-32开会', { title: '开会', location: '会议室A2-32', startExpression: '周三13点' }],
    ['明天15:00项目会（会议号 215-620-888）', { title: '项目会', note: '会议号 215-620-888' }]
  ] as const)('标题、地点和备注分离 %s', (input, fields) => {
    expect(localParse(input, REF).candidates).toMatchObject([fields])
  })

  it('提前提醒不吞掉后续时长，课后结束时刻算入同一条', () => {
    const meeting = localParse('明天上午9点开会，提前半小时提醒我，持续90分钟', REF).candidates[0]!
    expect(meeting).toMatchObject({ title: '开会', note: '提前半小时提醒我' })
    expect(normalizeExpression(meeting.sourceText!, REF).endAt).toBe(new Date(2026, 10, 10, 10, 30).getTime())
    const lesson = localParse('明天下午三点半上课，到五点半下课', REF).candidates
    expect(lesson).toMatchObject([{ title: '上课' }])
    expect(normalizeExpression(lesson[0]!.sourceText!, REF).endAt).toBe(new Date(2026, 10, 10, 17, 30).getTime())
  })

  it('可用时间和变更询问只回复，明确改期仅提取目标时刻', () => {
    for (const input of ['明天上午三点有空吗', '明天下午三点的组会取消了吗？', '明天9点开会，不要添加日程',
      '明天下午3点项目会，不需要给我加到日历', '请不要把明天上午十点的会取消', '明天八点的会不要自动创建日程',
      '明天9点开会，先别帮我记']) {
      expect(localParse(input, REF), input).toMatchObject({ intentKind: 'chitchat', candidates: [] })
    }
    for (const [input, day, hour] of [
      ['把明天下午3点的会议改到后天上午10点', 11, 10], ['明天上午9点开会改到下午2点', 10, 14],
      ['把周三15点的面试改到周五16点', 13, 16]
    ] as const) {
      const result = localParse(input, REF)
      expect(result.intentKind).toBe('modify')
      expect(normalizeExpression(result.candidates[0]!.startExpression!, REF).startAt).toBe(new Date(2026, 10, day, hour).getTime())
    }
  })

  it('独立时间字段共同组成一场会议，截止日期保留截止语义', () => {
    const card = localParse('会议主题：项目答辩\n日期：2026年11月12日（周四）\n开始时间：下午2:30\n结束时间：4:00\n地点：主楼 A302\n备注：带好纸质材料', REF)
    expect(card.candidates).toMatchObject([{ title: '项目答辩', location: '主楼 A302', note: '备注：带好纸质材料' }])
    expect(card.replyText).toContain('14:30-16:00')
    const deadline = localParse('事项：交实验报告\n截止时间：11月15日 23:59\n地点：在线', REF)
    expect(deadline.candidates).toMatchObject([{ title: '交实验报告', location: '在线' }])
    expect(deadline.replyText).toContain('截止 11月15日 周日 23:59')
  })

  it('保留同一时刻的不同事项，也处理同行字段', () => {
    const input = '主题：组会 时间：明天9:00 地点：A301\n主题：答辩\n时间：明天9:00\n地点：B201'
    expect(localParse(input, REF).candidates).toMatchObject([
      { title: '组会', location: 'A301', startExpression: '明天9:00' },
      { title: '答辩', location: 'B201', startExpression: '明天9:00' }
    ])
  })

  it('按日期表头分段，同一句的分号和并列项继承日期', () => {
    const input = '11月16日 星期一\n时间 活动 地点\n08:30-09:30 高等数学 教三201\n10:00-11:30 大学英语 主楼302\n11月17日\n13:00-14:00 辩论 A301'
    expect(localParse(input, REF).candidates).toMatchObject([
      { title: '高等数学', location: '教三201', startExpression: '11月16日 08:30-09:30' },
      { title: '大学英语', location: '主楼302', startExpression: '11月16日 10:00-11:30' },
      { title: '辩论', location: 'A301', startExpression: '11月17日 13:00-14:00' }
    ])
    const multi = localParse('明天上午9点开会；下午2点评审和晚上7点跑步', REF)
    expect(multi.candidates.map(c => c.title)).toEqual(['开会', '评审', '跑步'])
    expect(multi.candidates.every(c => c.startExpression?.startsWith('明天'))).toBe(true)
  })

  it('保留一次性安排，免于误触发修改、取消和循环目标', () => {
    for (const input of [
      '明天下午3点开会讨论取消旧接口', '明天上午10点提醒我删除临时文件',
      '明天下午3点开会讨论需求修改', '后天上午10点项目进度调整会', '明天下午2点提前到场签到',
      '明天去医院检查身体', '下午3点项目复盘会', '半小时后提醒我关火', '明天提醒我交电费',
      '周五做项目复盘', '三天后交报告', '两天后下午3点面试', '15号下午3点开会',
      '20号交作业', '下个月5号上午10点答辩', '12.15 下午2点开会'
    ]) {
      const result = localParse(input, REF)
      expect(result.intentKind, input).toBe('schedule')
      expect(result.candidates[0]?.startExpression, input).toBeDefined()
    }
    expect(localParse('每周五提醒我做项目复盘', REF).intentKind).toBe('goal')
    expect(localParse('帮我持续跟进项目进度', REF).intentKind).toBe('goal')
  })

  it('切分同句的多个独立安排并继承日期', () => {
    for (const input of [
      '明天9:00-10:30 晨会，下午14:00-15:00 评审',
      '明天下午3点半开会，然后5点去健身'
    ]) {
      const result = localParse(input, REF)
      expect(result.candidates, input).toHaveLength(2)
      const second = result.candidates[1]?.startExpression ?? ''
      expect(second).toContain('明天')
      expect(new Date(normalizeExpression(second, REF).startAt!).getDate()).toBe(10)
    }
  })

  it('分别对应两项活动，或让两个时段共用同一标题', () => {
    for (const [input, titles] of [
      ['明天上午9点和下午2点分别开会和答辩', ['开会', '答辩']],
      ['明天上午9:00-12:00和14:00-16:00面试', ['面试', '面试']]
    ] as const) {
      const items = localParse(input, REF).candidates
      expect(items.map(item => item.title)).toEqual(titles)
      expect(items.map(item => normalizeExpression(item.startExpression!, REF).startAt)).toEqual(
        [9, 14].map(hour => new Date(2026, 10, 10, hour).getTime()))
    }
    expect(localParse('明天上午9点和小王开会讨论财务和运营', REF).candidates).toHaveLength(1)
  })

  it('信息问句和长闲聊只回复，并保留金额、版本、时长和真实范围', () => {
    for (const text of ['明天会下雨吗？', '今天是什么节日？', '周五电影院有什么新片上映？',
      '很久没有这样宁静的感觉了，外面的微风轻轻吹过窗台，树影落在墙上，整个房间都十分安静']) {
      expect(localParse(text, REF).intentKind, text).toBe('chitchat')
    }
    expect(localParse('明天买12.50元的咖啡', REF).candidates[0]?.title).toContain('12.50元')
    expect(localParse('明天下午3点讨论2.10版本发布', REF).candidates[0]?.title).toContain('2.10版本')
    expect(localParse('明天到公司开会，下午3点到5点', REF).candidates[0]?.endExpression).toBe('5点')
    expect(localParse('明天下午3点开会，大概2小时', REF).replyText).toContain('15:00-17:00')
  })

  it('附件保留卡片字段与普通标题、地点和详情', () => {
    const parse = (description: string, question?: string) => parseLocalAttachment({
      description, referenceTime: REF, timeZone: 'Asia/Shanghai', attachment: { name: '通知.png', question }
    })
    const card = parse('主题：开题答辩\n时间：明天下午3点\n地点：A302\n备注：带纸质材料')
    expect(card.candidates[0]).toMatchObject({ title: '开题答辩', location: 'A302', note: '备注：带纸质材料' })
    const grouped = parse('例行评审\n明天 09:00\n地点：A302\n带纸质材料')
    expect(grouped.candidates[0]).toMatchObject({ title: '例行评审', location: 'A302' })
    expect(grouped.candidates[0]?.note).toContain('纸质材料')
    expect(parse('例行评审\n明天 09:00', '讲了什么？').replyText).toContain('本地 AI 或云端 AI 模式')
    expect(parse('例行评审\n明天 09:00', '请勿将会议加入日历').candidates).toEqual([])
    expect(parse('例行评审\n明天 09:00', '这段话如何导入日程？').candidates).toEqual([])
    expect(parse('例行评审\n明天 09:00', '帮我写进日历').candidates).toHaveLength(1)
  })
})
