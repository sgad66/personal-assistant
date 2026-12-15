import { LIMITS } from '@shared/schemas'
import { clockMatches, extractEndFragment, normalizeExpression } from '@shared/time-kit'
import type { ParsedCandidate } from './types'

const CANCELLED = /(?:已(?:经)?取消|活动取消|会议取消|取消通知|暂停举办|延期举行|时间待定|另行通知|无需到场|不用到场|状态\s*[:：]\s*取消|(?:组会|例会|课|讲座|考试)取消了)/

// An undated cancellation can refer to the whole notice. A cancelled
// timetable row with its own clock must not hide the other, independent rows.
export function scheduleNoticeText(body: string): string {
  const lines = body.split('\n').map(line => line.trim())
  if (CANCELLED.test(body)) {
    if (lines.some(line => CANCELLED.test(line) && !clockMatches(line).length)) return ''
    if (!lines.some(line => !CANCELLED.test(line) && clockMatches(line).length)) return ''
  }
  return lines.filter(line =>
    !CANCELLED.test(line) &&
    !/^(?:天气预报|逐小时预报|最高气温|最低气温|空气质量)/.test(line) &&
    !/^(?:今[天晚]|明[天晚]|后天)?\s*(?:[0-2]?\d:\d{2}|\d{1,2}[点时])\s*(?:晴|阴|多云|雾|霾|[小中大暴阵雷]*[雨雪])(?:转|到|[，,。 \d℃°-]|$)/.test(line) &&
    !/^(?:订单|支付|交易|付款|下单|收款|创建|退款|发布|发表|发送|接收|打印|更新|保存|拍摄|修改|生成)(?:日期|时间|于)\s*[:：\d]/.test(line) &&
    !(/^(?:完成|到账)时间\s*[:：]/.test(line) && /订单|支付|下单|交易|实付/.test(body)) &&
    !/^(?:取件码|取货码|取餐码|验证码|订单号|流水号|交易单号)\s*[:：]?\s*[\dA-Za-z -]+$/.test(line)
  ).join('\n').trim()
}

const FIELDS = {
  title: '主题|标题|名称|活动|会议|课程|日程|事项|讲座题目|报告题目|项目|科室|航班号|航班|车次',
  date: '日期',
  start: '时间|开始时间|起止时间|上课时间|起飞时间|发车时间|开车时间',
  end: '结束时间|下课时间|到达时间|抵达时间|落地时间',
  deadline: '截止时间|截止日期|截至时间|提交截止|截止|ddl|deadline',
  location: '地点|地址|教室|会议室|场地|位置|出发站|始发站|出发机场',
  note: '备注|说明|要求|注意事项|会议号|密码|链接|主讲人|联系人'
}
type Field = keyof typeof FIELDS
type Card = Partial<Record<Exclude<Field, 'note'>, string>> & { details: string[] }

const keys = new Map<string, Field>()
for (const key of Object.keys(FIELDS) as Field[]) {
  for (const label of FIELDS[key].split('|')) keys.set(label, key)
}
const label = '(?:会议|活动|讲座|考试|课程|培训|答辩|报告|预约|面试|上课|提交|出发|乘车|就诊)?(' + [...keys.keys()].join('|') + ')'
const fieldPattern = new RegExp('^' + label + '(?:\\s*[:：]\\s*|\\s+)(.+)$', 'i')
const nextField = new RegExp('[，,；;\\s]+(?=' + label + '\\s*[:：])', 'gi')
const isolatedLabel = new RegExp('^' + label + '\\s*[:：]$', 'i')

/**
 * Treat a labelled notice as a record. Dates, start/end clocks and the room
 * often occupy separate rows. A repeated field starts a new record, even
 * when two records have the same time or the same title.
 */
export function parseNotificationCards(lines: readonly string[], referenceTime: number): ParsedCandidate[] | undefined {
  const rows = lines.flatMap(line => line.replace(nextField, '\n').split('\n'))
  if (rows.length < 2) return undefined
  const cards: Card[] = []
  let card: Card = { details: [] }
  for (let i = 0; i < rows.length; i++) {
    let row = rows[i].trim()
    if (isolatedLabel.test(row) && rows[i + 1] && !fieldPattern.test(rows[i + 1])) row += rows[++i]
    const match = fieldPattern.exec(row)
    const key = match && keys.get(match[1].toLowerCase())
    if (!match || !key || key === 'note') {
      // An unlabelled timetable belongs to the line parser instead.
      if (!key && clockMatches(row).length) return undefined
      if (row) card.details.push(row)
      continue
    }
    if (card[key]) {
      if (!card.start && !card.deadline) return undefined
      cards.push(card)
      card = { details: [] }
    }
    const value = match[2].trim()
    card[key] = /^(?:航班号?|车次)$/.test(match[1]) ? match[1].replace(/号$/, '') + ' ' + value : value
  }
  cards.push(card)
  const candidates: ParsedCandidate[] = []
  for (const item of cards) {
    const { title, location, date, start, end, deadline, details } = item
    if ((!date && !start && !deadline) || (!title && !location && !details.length)) return undefined
    if (deadline && (start || end)) return undefined
    const parts = [date, start ?? deadline].filter(Boolean)
    let expression = parts.join(' ')
    if (end && !extractEndFragment(expression)) expression += ' 到 ' + end
    if (deadline) expression = '截止 ' + expression
    const time = normalizeExpression(expression, referenceTime)
    if (!time.dateFound && !time.timeFound) return undefined
    const heading = title ?? details.find(line => !/[:：]/.test(line))
    const note = details.filter(line => line !== heading).join('\n').slice(0, LIMITS.noteChars)
    candidates.push({
      title: (heading || '日程安排').slice(0, LIMITS.titleChars),
      startExpression: expression,
      sourceText: expression,
      ...(time.explicitEnd ? { endExpression: extractEndFragment(expression) } : {}),
      ...(location ? { location: location.slice(0, LIMITS.locationChars) } : {}),
      ...(note ? { note } : {})
    })
  }
  return candidates
}
