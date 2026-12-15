import { expect, it } from 'vitest'
import { parseImageInput } from '@shared/parse/image'
import { normalizeExpression } from '@shared/time-kit'

const now = new Date(2026, 11, 14, 10).getTime()
const parse = (text: string, question = '') => parseImageInput({ texts: [text], question }, now)
const files = '名称 修改日期 类型\n课程表.pdf 2026/12/16 10:00 PDF 文档\n实验报告.docx 2026/12/17 09:00Word文档'

it.each([
  files, '支付成功\n支付时间：2026-12-1514:30\n实付金额：35.80元',
  '通知\n原定明天下午三点的例会已取消\n请大家不用到场',
  '会议通知\n主题：项目组会\n时间：明天10:00\n状态：已取消',
  '下单时间：2026-12-17 16:00\n订单号：123456\n交易已完成',
  '发布于 2026-12-15 14:30\n阅读 128\n培训资料下载',
  '9:41 5G 89%\n项目讨论群\n今天 10:30\n好的，收到！',
  '温馨提示\n取件码：8-1234\n取货地点：南门驿站'
])('排除非日程时戳、取消通知和取件码，仍可提取原文 %s', text => {
  expect(parse(text)).toMatchObject({ intentKind: 'chitchat', candidates: [] })
  expect(parse(text, '提取图片文字').replyText).toBe(text)
})

it('保留文件列表旁的真正通知、合并数字日期后的时刻', () => {
  const result = parse(files + '\n会议主题：期末答辩\n时间：2026-12-1714:30-16:00\n地点：教三302')
  expect(result.candidates).toMatchObject([{ title: '期末答辩', location: '教三302' }])
  expect(normalizeExpression(result.candidates[0].startExpression!, now)).toMatchObject({
    startAt: new Date(2026, 11, 17, 14, 30).getTime(), endAt: new Date(2026, 11, 17, 16).getTime()
  })
})

it('只返回所问图片和字段，表格课程与教室粘在一起也能拆分', () => {
  const texts = ['取件码：1-4321\n明天18:00前领取', '取件码：3-1234\n明天19:00前领取']
  expect(parseImageInput({ texts, question: '图2取件码是多少？' }, now).replyText).toBe('取件码：3-1234')
  const timetable = '明天\n09:00-10:00早会主楼201\n19:00-20:30晚自习教三302'
  expect(parse(timetable).candidates).toMatchObject([
    { title: '早会', location: '主楼201' }, { title: '晚自习', location: '教三302' }
  ])
  const summary = parse(timetable, '总结今天收到的课表')
  expect(summary.candidates).toHaveLength(0)
  expect(summary.replyText).toMatch(/早会.*09:00.*晚自习.*教三302/s)
  expect(parse(timetable, '请说说图里教室的颜色')).toMatchObject({
    candidates: [], replyText: expect.stringContaining('无法可靠判断')
  })
})

it('指定的课没有匹配上时不改为添加全部', () => {
  const timetable = '明天\n09:00-10:00高等数学 主楼201\n19:00-20:30大学英语 教三302'
  expect(parse(timetable, '只把大学物理加入日历').candidates).toHaveLength(0)
  expect(parse(timetable, '只添加英语课').candidates).toMatchObject([{ title: '大学英语' }])
  expect(parse(timetable, '将全部课程加入日历').candidates).toHaveLength(2)
  expect(parse(timetable, '把第2条加入日程').candidates).toMatchObject([{ title: '大学英语' }])
  expect(parse(timetable, '只录入第三项').candidates).toHaveLength(0)
  expect(parse(timetable, '只把数学课加到日程').candidates).toMatchObject([{ title: '高等数学' }])
})

it('出行与预约保留编号、地点和提示，不将提前到达当成持续时间', () => {
  const train = parse('购票成功\n车次：G123\n乘车日期：12月18日\n发车时间：08:05\n到达时间：10:15\n出发站：北京南站\n请提前20分钟进站')
  expect(train.candidates).toMatchObject([{
    title: '车次 G123', location: '北京南站', note: expect.stringContaining('提前20分钟')
  }])
  expect(normalizeExpression(train.candidates[0].startExpression!, now)).toMatchObject({
    startAt: new Date(2026, 11, 18, 8, 5).getTime(), endAt: new Date(2026, 11, 18, 10, 15).getTime()
  })
  const booking = parse('预约成功\n预约项目：体检\n预约时间：12月21日 08:30\n地点：门诊楼二层\n带上身份证')
  expect(booking.candidates).toMatchObject([{ title: '体检', location: '门诊楼二层', note: expect.stringContaining('身份证') }])
})

it('天气预报中的时间只供查看，保留明确的带伞提醒', () => {
  const weather = '天气预报\n明天08:00小雨\n明天14:00 多云\n最高气温6℃'
  expect(parse(weather)).toMatchObject({ candidates: [], replyText: expect.stringContaining('小雨') })
  expect(parse(weather + '\n明天早上7点提醒我带伞').candidates).toMatchObject([{ title: '带伞' }])
})

it('取消一行与整份通知失效的范围不同', () => {
  const notice = '明天\n08:00-09:00 早会 主楼201\n09:30-11:00 英语课已取消\n14:00-16:00 自习 教三302'
  expect(parse(notice).candidates).toMatchObject([{ title: '早会' }, { title: '自习' }])
  expect(parse(notice + '\n状态：已取消').candidates).toHaveLength(0)
  expect(parse(notice, '识别图中文字').replyText).toBe(notice)
})
