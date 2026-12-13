import type {
  ConversationContext,
  ParseRequest,
  ParseResult,
  ParsedCandidate,
  ParsedGoal
} from './types'
import { LIMITS } from '@shared/schemas'
import {
  addDays,
  CLOCK_SOURCE,
  DOT_DATE_PATTERN,
  clockMatches,
  clockRange,
  extractEndFragment,
  formatDateLabel,
  formatTime,
  normalizeExpression,
  parseChineseNumber,
  startOfDay,
  startOfWeek
} from '@shared/time-kit'

const TIME_WORD_PATTERN =
  /(今天|今日|今晚|今早|明天|明日|明早|明晚|后天|大后天|昨天|昨日|次日|第二天|本?月底|(?:本|这|这个)(?:周|星期|礼拜)[一二三四五六日天]|下(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|(?:周|星期|礼拜)[一二三四五六日天]|\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|下(?:个)?月\s*\d{1,2}[日号]|\d{1,2}月\d{1,2}[日号]?|(?<!\d)\d{1,2}[日号](?![\d楼线座桌位窗口病房])|(?:\d{1,4}|[一二两三四五六七八九十]{1,3})\s*天后|(?<!\d)\d{1,2}\/\d{1,2}(?!\d)|(?<![\d:.：])\d{1,2}-\d{1,2}(?![\d:.：]))/

const RELATIVE_TIME_PATTERN =
  /(?:(?:\d+|[一二两三四五六七八九十]{1,2})\s*(?:个)?(?:小时|钟头)\s*(?:\d+|[一二两三四五六七八九十]{1,2})\s*分钟?后|(?:\d+|[一二两三四五六七八九十]{1,2})\s*个?半\s*(?:小时|钟头)后|(?:\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:小时|钟头|分钟)后|过\s*(?:\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:小时|钟头|分钟))/

const DURATION_PATTERN =
  /(?:(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,2})\s*(?:个)?\s*半?\s*(?:小时|钟头)|(\d+|[一二两三四五六七八九十]{1,3})\s*分钟|(\d+|[一二两三四五六七八九十]{1,2})\s*节(?:大|小)?课?|一刻钟|三刻钟)/

const GREETING_PATTERN = /^(你好|您好|hi|hello|哈喽|嗨|在吗|谢谢|多谢|早上好|下午好|晚上好)[！!。.~～\s]*$/i
const CANCEL_PATTERN = /^(?:(?:请|麻烦|帮我|把|将)\s*)*(?:取消|删掉|删除)(?=.{0,50}(?:日程|会|安排|预约|那条|最近|事项|提醒)|\s*$)|^(?:不用了|不去了)[。！!]?$|^(?:明天|今天|后天|最近|刚才|那条).{0,24}(?:会议|日程|安排|预约)(?:取消|删掉|删除)(?:了|吧)?[。！!]?$/
const MODIFY_PATTERN = /^(?:(?:请|麻烦|帮我|把|将)\s*)*(?:改到|改成|改一下|换个时间|换到|(?:修改|调整|推迟|提前)(?=.{0,40}(?:日程|会|安排|预约|那条|最近|事项|提醒|到|至)))|^(?:把|将|刚才|那条|最近).{0,35}(?:改到|改成|推迟到|提前到|换到)/
const GOAL_FREQUENCY_PATTERN = /每天|每日|每周|每个工作日|工作日|每隔/
const EXPLICIT_GOAL_PATTERN = /^(?:(?:请|帮我|麻烦)\s*)*(?:(?:拆解|分解|新建|创建|设定)(?:一下|一个)?(?:我的|这个)?目标|我的目标是|目标(?=[:：]))\s*[:：]?\s*(.+)$/
const CONTINUING_GOAL_PATTERN = /^(?:(?:请|帮我|长期|持续|定期)\s*)+(?:跟踪|跟进|盯着|盯一下|监督)|^(?:跟踪|跟进|盯着|盯一下|监督).*(?:进度|进展|目标|坚持)/
const GOAL_INTERVAL_PATTERN = /每隔\s*([\d一二两三四五六七八九十]+)\s*(小时|钟头|分钟)/
const GOAL_WEEKDAY_PATTERN = /每?(?:周|星期|礼拜)([一二三四五六日天])/

const CAPABILITY_QUERY_PATTERN =
  /(?:你能(?:干|做)(?:什么|啥)|你会(?:干|做)?(?:什么|啥)|你可以(?:干|做|帮我做)(?:什么|啥)|有什么功能|怎么用|你是谁|介绍一下(?:你自己)?|功能介绍)/
const CURRENT_TIME_QUERY_PATTERN =
  /(?:今天|现在)(?:是)?(?:几号|几月几号|星期几|周几|礼拜几|几点(?:了)?)/
const SCHEDULE_QUERY_PATTERN =
  /(?:(今天|今日|明天|明日|后天|本周|这周|下周).{0,6}(?:有什么|有哪些|有没有|啥).{0,4}(?:安排|日程|课|事|会议|计划)|(?:查看|查一下|看看|列出)(?:我|我的)?(?:今天|今日|明天|明日|后天|本周|这周|下周)?(?:的)?(?:日程|安排|待办))/
const QUESTION_LIKE_PATTERN =
  /(?:[?？]\s*$|^(?:请问|怎么|为什么|为啥|如何|什么|哪[里儿个]|谁|多少|几|能否|可否|可以吗|行吗|好吗|对吗|是不是|有没有))/

const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6
}

const CAPABILITY_REPLY =
  '我可以帮你记录和查询日程（文字、语音、图片截图都可以）、检测时间冲突并提前提醒，还能持续跟进每日目标或打卡习惯。直接说“明天下午三点开会”就行！'

function localGoal(text: string, referenceTime: number): ParseResult | undefined {
  const explicitTitle = /[？?]$|^我的目标是什么/.test(text) ? undefined : EXPLICIT_GOAL_PATTERN.exec(text)?.[1]?.trim()
  if (!explicitTitle && !GOAL_FREQUENCY_PATTERN.test(text) && !CONTINUING_GOAL_PATTERN.test(text)) return undefined

  const intervalMatch = GOAL_INTERVAL_PATTERN.exec(text)
  const weekdayMatch = GOAL_WEEKDAY_PATTERN.exec(text)
  const timeExpression = extractTimeExpression(text)
  const normalized = timeExpression
    ? normalizeExpression(timeExpression, referenceTime)
    : normalizeExpression(text, referenceTime)
  const startAt = normalized.startAt
  const hour = startAt !== undefined ? new Date(startAt).getHours() : 9
  const minute = startAt !== undefined ? new Date(startAt).getMinutes() : 0

  let cadence: ParsedGoal['cadence'] = 'daily'
  let intervalMinutes: number | undefined
  let weekday: number | undefined
  if (intervalMatch) {
    cadence = 'interval'
    const amount = parseChineseNumber(intervalMatch[1] ?? '') ?? 1
    intervalMinutes = Math.min(1440, Math.max(15, amount * (intervalMatch[2] === '分钟' ? 1 : 60)))
  } else if (weekdayMatch) {
    cadence = 'weekly'
    weekday = WEEKDAY_INDEX[weekdayMatch[1] ?? ''] ?? 1
  } else if (/每个工作日|工作日/.test(text)) {
    cadence = 'weekdays'
  }

  const title = explicitTitle ? explicitTitle.slice(0, 50) : extractGoalTitle(text)
  const goal: ParsedGoal = {
    title,
    instruction: text.slice(0, 300),
    cadence,
    ...(cadence === 'interval' ? {} : { hour, minute }),
    ...(weekday !== undefined ? { weekday } : {}),
    ...(intervalMinutes !== undefined ? { intervalMinutes } : {})
  }
  return {
    intentKind: 'goal',
    candidates: [],
    goals: [goal],
    replyText: `请在目标页确认「${title}」的步骤，确认后我会按计划跟进。`,
    confidence: 0.85
  }
}

function extractGoalTitle(text: string): string {
  const cleaned = stripSchedulePhrases(text)
    .replace(/每天|每日|每个工作日|工作日|每周[一二三四五六日天]?/g, ' ')
    .replace(/每隔\s*[\d一二两三四五六七八九十]+\s*(?:小时|钟头|分钟)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(?<=[\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '')
    .trim()
  return (cleaned.length > 0 ? cleaned : text.trim()).slice(0, 50)
}

const ACTION_PATTERN =
  /(开|去|参加|见|到|做|交|送|吃|看|买|写|准备|安排|提醒|复习|考试|面试|会议|周会|评审|拜访|预约|打卡|练|跑步|健身|上课|上班|开会|有个会|碰|聊|讨论|沟通|汇报|对接|填写|完成|提交|问卷|评教|报名|缴费|截止)/

const MEMORY_STATEMENT_PATTERN =
  /(请记住|帮我记住|记住|我(?:更|最)?(?:喜欢|偏好|习惯|讨厌|不喜欢)|我住在|我的生日|我是.{0,10}(?:工程师|设计师|老师|学生|医生|产品经理|程序员))/

function isMemoryStatement(text: string): boolean {
  return MEMORY_STATEMENT_PATTERN.test(text) && clockMatches(text).length === 0 && !RELATIVE_TIME_PATTERN.test(text)
}

function isSmallTalk(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < 2 || trimmed.includes('\n')) return false
  if (clockMatches(trimmed).length > 0 || RELATIVE_TIME_PATTERN.test(trimmed)) return false
  if (TIME_WORD_PATTERN.test(trimmed) || /(?<!\d)\d{1,2}\s*[日号]\s*(?:之前|前|截止|截至)/.test(trimmed)) return false
  if (QUESTION_LIKE_PATTERN.test(trimmed)) return true
  if (ACTION_PATTERN.test(trimmed)) return false
  return true
}

function isQuestionClause(clause: string): boolean {
  const trimmed = clause.trim()
  if (!trimmed) return false
  if (CAPABILITY_QUERY_PATTERN.test(trimmed) || CURRENT_TIME_QUERY_PATTERN.test(trimmed) || SCHEDULE_QUERY_PATTERN.test(trimmed)) {
    return true
  }
  if (/[?？]$/.test(trimmed) && !/(?:提醒我|帮我.{0,8}(?:安排|记录|添加|预约)|(?:创建|添加|写入)日程)/.test(trimmed)) return true
  const hasTime = Boolean(extractTimeExpression(trimmed))
  if (hasTime) return false
  if (/[?？]\s*$/.test(trimmed)) return true
  return QUESTION_LIKE_PATTERN.test(trimmed)
}

function formatLocalScheduleReply(query: string, referenceTime: number, context?: ConversationContext): string {
  const schedule = context?.schedule ?? []
  const todayStart = startOfDay(referenceTime)
  let rangeStart = todayStart
  let rangeEnd = addDays(todayStart, 1)
  let label = '今天'

  if (/明天|明日/.test(query)) {
    rangeStart = addDays(todayStart, 1)
    rangeEnd = addDays(todayStart, 2)
    label = '明天'
  } else if (/后天/.test(query)) {
    rangeStart = addDays(todayStart, 2)
    rangeEnd = addDays(todayStart, 3)
    label = '后天'
  } else if (/下周/.test(query)) {
    rangeStart = addDays(startOfWeek(referenceTime), 7)
    rangeEnd = addDays(rangeStart, 7)
    label = '下周'
  } else if (/本周|这周/.test(query)) {
    rangeStart = startOfWeek(referenceTime)
    rangeEnd = addDays(rangeStart, 7)
    label = '本周'
  }

  const matched = schedule
    .filter((item) => item.startAt >= rangeStart && item.startAt < rangeEnd)
    .sort((a, b) => a.startAt - b.startAt)

  if (matched.length === 0) {
    return `${label}暂时还没有安排日程，告诉我时间与事情我就可以帮你记下。`
  }
  const lines = matched.slice(0, 8).map(
    (item, idx) =>
      `${idx + 1}. ${item.title}（${formatDateLabel(item.startAt)} ${formatTime(item.startAt)}-${formatTime(item.endAt)}${
        item.location ? ` · ${item.location}` : ''
      }）`
  )
  return `${label}共有 ${matched.length} 项安排：\n${lines.join('\n')}`
}

function answerNonScheduleClause(
  clause: string,
  referenceTime: number,
  context?: ConversationContext
): string | undefined {
  if (CAPABILITY_QUERY_PATTERN.test(clause)) return CAPABILITY_REPLY
  if (CURRENT_TIME_QUERY_PATTERN.test(clause)) {
    return `现在是 ${formatDateLabel(referenceTime)} ${formatTime(referenceTime)}。`
  }
  if (SCHEDULE_QUERY_PATTERN.test(clause)) {
    return formatLocalScheduleReply(clause, referenceTime, context)
  }
  if (GREETING_PATTERN.test(clause)) {
    return '你好！我在呢。'
  }
  return undefined
}

function stripClockRange(text: string): string {
  const range = clockRange(text)
  return range ? text.slice(0, range.index) + ' ' + text.slice(range.endIndex) : text
}

export function stripSchedulePhrases(input: string): string {
  let text = input
  text = text.replace(/帮我|帮忙|请|麻烦/g, ' ')
  text = text.replace(/记一下|记录一下|记个|安排一下|安排|提醒我|提醒|添加|新增|设置/g, ' ')
  text = text.replace(/^(?:我)?(?:要|想|需要)/, ' ')
  text = text.replace(/有个|有一场|有一项|一场|一项/g, ' ')
  text = text.replace(/(?:记得|别忘了|别忘|不要忘|顺便)/g, ' ')
  text = text.replace(new RegExp(RELATIVE_TIME_PATTERN.source, 'g'), ' ')
  text = stripClockRange(text)
  text = text.replace(new RegExp(DOT_DATE_PATTERN.source, 'gi'), ' ')
  for (const match of clockMatches(text).reverse()) {
    const index = match.index ?? 0
    text = text.slice(0, index) + ' ' + text.slice(index + match[0].length)
  }
  text = text.replace(new RegExp(TIME_WORD_PATTERN.source, 'g'), ' ')
  text = text.replace(/(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)(?=\s|$)/g, ' ')
  text = text.replace(new RegExp(DURATION_PATTERN.source, 'g'), ' ')
  text = text.replace(/(?<![A-Za-z0-9])(?:到|至|~|—|-)(?![A-Za-z0-9])/g, ' ')
  text = text.replace(/大概|大约|左右|前后/g, ' ')
  text = text.replace(/[，,。；;！!？?]/g, ' ')
  text = text.replace(/\s+/g, ' ').trim()
  return text
}

function extractTitle(text: string, description: string): string {
  const withoutLocation = stripLocationPhrases(stripClockRange(text))
  const stripped = stripSchedulePhrases(withoutLocation)
  const fallbackStripped = stripSchedulePhrases(text)
  const summary =
    stripped.length > 0
      ? stripped
      : fallbackStripped.length > 0
        ? fallbackStripped
        : description.replace(/\s+/g, ' ').trim().slice(0, 20)
  return summary.slice(0, 50)
}

const LOCATION_PATTERNS: readonly RegExp[] = [
  /(?:地点|地址|教室|位置)\s*[:：]?\s*([^\s，,。；;！!？?]{2,24})/,
  /(?:在|去|到)\s*([A-Za-z]?\d{2,4}[室房号]?|(?:教[一二三四五六七八九十\d]+|[A-Za-z]{1,3}楼?)[\s-]?\d{2,4}[室房]?)/,
  /(?:在|去|到)\s*([\u4e00-\u9fa5A-Za-z0-9]{1,15}(?:会议室|办公室|大厅|中心|医院|学校|公司|餐厅|咖啡厅|教室|报告厅|礼堂|图书馆|体育馆|实验室|食堂))/,
  /(腾讯会议(?:\s*\d{6,12})?|飞书会议|钉钉会议|Zoom|Teams)/i
]

function extractLocation(text: string): string | undefined {
  const withoutRange = stripClockRange(text)
  for (const pattern of LOCATION_PATTERNS) {
    const match = pattern.exec(withoutRange)
    const found = match?.[1]?.trim()
    if (found && found.length >= 2) return found
  }
  return undefined
}

function stripLocationPhrases(text: string): string {
  let out = text
  for (const pattern of LOCATION_PATTERNS) {
    out = out.replace(pattern, ' ')
  }
  return out.replace(/\s+/g, ' ').trim()
}

function extractTimeExpression(text: string): string | undefined {
  const relMatch = RELATIVE_TIME_PATTERN.exec(text)
  if (relMatch) {
    return relMatch[0].trim()
  }
  const dateMatch = TIME_WORD_PATTERN.exec(text) ?? DOT_DATE_PATTERN.exec(text)
  const firstClock = clockMatches(text)[0]
  if (!firstClock) {
    if (!dateMatch) return undefined
    const after = text.slice(dateMatch.index + dateMatch[0].length)
    const suffix = /^\s*(?:之前|前|截止|截至|凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/.exec(after)?.[0]
    return dateMatch[0] + (suffix ?? '')
  }
  const index = firstClock.index ?? 0
  const start = Math.min(dateMatch?.index ?? index, index)
  const range = clockRange(text)
  let end = range?.index === index ? range.endIndex : index + firstClock[0].length
  const suffix = /^\s*(?:之前|前(?=提交|完成|交|确认|回复|截止|$)|截止|截至)/.exec(text.slice(end))?.[0]
  if (suffix) end += suffix.length
  return text.slice(start, end).trim()
}

function splitIntoClauses(text: string): string[] {
  const placeholders: string[] = []
  const masked = text
    .replace(/https?:\/\/\S+/gi, (m) => {
      const idx = placeholders.length
      placeholders.push(m)
      return `\u0000P${idx}\u0000`
    })
    .replace(/\d+(?:\.\d+)+/g, (m) => {
      const idx = placeholders.length
      placeholders.push(m)
      return `\u0000P${idx}\u0000`
    })
    .replace(/(?:^|\n)\s*\d+[.．、]\s+/g, (m) => {
      const idx = placeholders.length
      placeholders.push(m)
      return `\u0000P${idx}\u0000`
    })

  const rawParts = masked
    .split(/(?:[\r\n]+|(?<=[？?])\s*|[！!。；;]+|[，,、]\s*(?:然后|另外|还有|顺便)\s*|\s+(?:然后|另外|还有|顺便)\s*)/)
    .map((part) =>
      part.replace(/\u0000P(\d+)\u0000/g, (_all, i) => placeholders[Number(i)] ?? '').trim()
    )
    .filter((part) => part.length > 0)

  return rawParts.flatMap(part => {
    const clauses = part.split(/[，,、]/)
    const combined: string[] = []
    for (const clause of clauses) {
      const previous = combined.at(-1)
      const startsWithTime = new RegExp('^(?:' + TIME_WORD_PATTERN.source + '\\s*)?(?:' + CLOCK_SOURCE + ')', 'i').test(clause.trim())
      if (previous && !(startsWithTime && clockMatches(previous).length > 0 &&
        !/(?:下课|结束|下班|散场|放学|完毕)\s*$/.test(clause))) {
        combined[combined.length - 1] += '，' + clause
      } else combined.push(clause)
    }
    let date: string | undefined
    return combined.map(clause => {
      const ownDate = (TIME_WORD_PATTERN.exec(clause) ?? DOT_DATE_PATTERN.exec(clause))?.[0]
      const inherited = !ownDate && date && clockMatches(clause).length && !isQuestionClause(clause)
      date = ownDate ?? date
      return inherited ? date + ' ' + clause : clause
    })
  }).reduce<string[]>((clauses, clause, index, all) => {
    const previous = all[index - 1]
    const date = previous && (TIME_WORD_PATTERN.exec(previous) ?? DOT_DATE_PATTERN.exec(previous))?.[0]
    const joinsPrevious = date && !/[\n\r]/.test(text) && !isQuestionClause(previous) &&
      !TIME_WORD_PATTERN.test(clause) && !DOT_DATE_PATTERN.test(clause) && clockMatches(clause).length && !isQuestionClause(clause)
    clauses.push(joinsPrevious ? date + ' ' + clause : clause)
    return clauses
  }, [])
}

function parseStructuredNotificationCard(lines: readonly string[], referenceTime: number): ParsedCandidate | undefined {
  let title: string | undefined
  let timeExpr: string | undefined
  let location: string | undefined
  const noteParts: string[] = []
  let matchedFields = 0

  for (const rawLine of lines) {
    const line = rawLine.trim()
    const kv = /^([^\s:：]{1,10})\s*[:：]\s*(.+)$/.exec(line)
    if (!kv) {
      if (line.length > 0) noteParts.push(line)
      continue
    }
    const key = kv[1]!.trim()
    const val = kv[2]!.trim()
    if (!val) continue

    if (/^(?:主题|标题|名称|活动|会议|课程|日程|事项)$/.test(key)) {
      if (title) return undefined
      title = val.slice(0, 50)
      matchedFields += 1
    } else if (/^(?:时间|日期|开始时间|起止时间|截止时间|ddl)$/i.test(key)) {
      if (timeExpr) return undefined
      timeExpr = val
      matchedFields += 1
    } else if (/^(?:地点|地址|教室|会议室|场地|位置)$/.test(key)) {
      location = val.slice(0, 100)
      matchedFields += 1
    } else {
      noteParts.push(`${key}：${val}`)
    }
  }

  if (matchedFields < 2 || !timeExpr) return undefined
  const extractedTime = extractTimeExpression(timeExpr) ?? timeExpr
  const normalized = normalizeExpression(extractedTime, referenceTime)
  const note = noteParts.join('\n').slice(0, LIMITS.noteChars)
  return {
    title: (title || noteParts[0] || '日程安排').slice(0, 50),
    startExpression: extractedTime,
    ...(location ? { location } : {}),
    ...(note.length > 0 ? { note } : {}),
    ...(normalized.explicitEnd ? { endExpression: extractEndFragment(timeExpr) } : {})
  }
}

export function parseLocalAttachment(request: ParseRequest): ParseResult {
  const question = request.attachment?.question?.trim() ?? ''
  const lines = request.description.split(/\r?\n/).map(line => line.trim()).filter(line =>
    line.length > 0 && !/^(?:BEGIN|END|VERSION|PRODID|UID|DTSTAMP|DTSTART|DTEND|RRULE|SUMMARY|DESCRIPTION|LOCATION)[;:]/i.test(line)
  )
  const askingToSchedule = /加入|添加|导入|记入|记录|创建|帮我安排|安排到/.test(question)
  if (lines.some(line => extractTimeExpression(line)) && (!question || askingToSchedule)) {
    const parsed = localParse(lines.join('\n'), request.referenceTime, request.conversationContext)
    if (parsed.intentKind === 'schedule' && parsed.candidates.some(candidate => candidate.startExpression)) return parsed
  }
  const excerpt = request.description.slice(0, 800)
  const text = question
    ? '本地模式已提取附件文字。需要解读或回答问题时，可使用本地 AI 或云端 AI 模式。'
    : '已提取附件文字：'
  return { intentKind: 'chitchat', candidates: [], replyText: text + '\n' + excerpt, confidence: 1 }
}

const EXPLICIT_DETAIL_PATTERN =
  /(?:[，,;；\s]+)?(?:备注|详情|详细内容|内容|要求|议题|议程|链接|会议号|密码|注意|注意事项|记得带|需要准备|步骤)\s*[:：]\s*(.+)$/
const URL_PATTERN = /https?:\/\/\S+/i

function extractInlineDetail(line: string): { readonly cleanLine: string; readonly note?: string } {
  const detailMatch = EXPLICIT_DETAIL_PATTERN.exec(line)
  if (detailMatch?.[1]) {
    const detailText = detailMatch[1].trim()
    const cleanLine = line.slice(0, detailMatch.index).trim()
    if (detailText.length > 0 && cleanLine.length > 0) {
      return { cleanLine, note: detailText.slice(0, LIMITS.noteChars) }
    }
  }
  const urlMatch = URL_PATTERN.exec(line)
  if (urlMatch?.[0]) {
    const url = urlMatch[0].trim()
    const withoutUrl = line.replace(url, ' ').replace(/\s+/g, ' ').trim()
    if (withoutUrl.length >= 2) {
      return { cleanLine: withoutUrl, note: url.slice(0, LIMITS.noteChars) }
    }
  }
  return { cleanLine: line }
}

function buildScheduleCandidate(line: string, referenceTime: number, extraNote?: string): ParsedCandidate {
  const inline = extractInlineDetail(line)
  const working = inline.cleanLine
  const timeExpr = extractTimeExpression(working) ?? extractTimeExpression(line)
  const normalized = normalizeExpression(line, referenceTime)
  const contextLines = extraNote?.split('\n') ?? []
  const location = extractLocation(working) ?? extractLocation(line) ?? contextLines.map(extractLocation).find(Boolean)
  const contextTitle = contextLines.find(value => /^(?:主题|标题)[:：]/.test(value))?.replace(/^[^：:]+[：:]\s*/, '')
  const contextHeading = contextLines.find(value => value.length <= 35 && !/[:：]|^\d[.、]|https?/i.test(value))
  const timeOnly = !stripSchedulePhrases(working.replace(/^(?:时间|日期)[:：]\s*/, ''))
  const title = contextTitle ?? (timeOnly ? contextHeading : undefined) ?? extractTitle(working, line)
  const startExpression = timeExpr
  const combinedNote = [inline.note, extraNote]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join('\n')
    .slice(0, LIMITS.noteChars)
  return {
    title,
    ...(startExpression ? { startExpression } : {}),
    ...(location ? { location } : {}),
    ...(combinedNote.length > 0 ? { note: combinedNote } : {}),
    ...(normalized.explicitEnd ? { endExpression: extractEndFragment(working) } : {}),
    sourceText: line
  }
}

export function localParse(
  description: string,
  referenceTime: number,
  conversationContext?: ConversationContext
): ParseResult {
  const text = description.trim()
  if (text.length === 0) {
    return { intentKind: 'unknown', candidates: [], replyText: '想安排点什么？', confidence: 0.2 }
  }

  if (GREETING_PATTERN.test(text)) {
    return {
      intentKind: 'chitchat',
      candidates: [],
      replyText: '你好，我是你的日程助手。告诉我时间与事情，例如“明天下午三点开项目周会”，我会帮你安排。',
      confidence: 0.95
    }
  }

  const hasSingleClause = splitIntoClauses(text).length <= 1
  if (hasSingleClause && /天气(?:预报)?(?:怎么样|如何|吗|呢)?[？?。！!]*$/.test(text) &&
      !/(?:提醒|安排|记录|开会|上课|每天|每周|待办|日程)/.test(text)) {
    return { intentKind: 'chitchat', candidates: [], replyText: '查询天气预报需要联网，请开启联网检索后再试。', confidence: 0.9 }
  }
  if (hasSingleClause) {
    const directAnswer = answerNonScheduleClause(text, referenceTime, conversationContext)
    if (directAnswer) {
      return {
        intentKind: 'chitchat',
        candidates: [],
        replyText: directAnswer,
        confidence: 0.92
      }
    }
  }

  if (CANCEL_PATTERN.test(text)) {
    return {
      intentKind: 'cancel',
      candidates: [],
      replyText: '好的，我帮你处理取消。',
      confidence: 0.8
    }
  }

  if (MODIFY_PATTERN.test(text)) {
    const startExpression = extractTimeExpression(text)
    return {
      intentKind: 'modify',
      candidates: [{ ...(startExpression ? { startExpression } : {}) }],
      replyText: '好的，我来调整最近一条安排。',
      confidence: 0.8
    }
  }

  const goal = localGoal(text, referenceTime)
  if (goal) return goal

  if (isMemoryStatement(text)) {
    return {
      intentKind: 'chitchat',
      candidates: [],
      replyText: '我记下了，以后会按这个偏好来考虑。',
      confidence: 0.72
    }
  }

  if ((hasSingleClause && isQuestionClause(text)) || isSmallTalk(text)) {
    if (/(?:教程|教学)[？?。！!]*$/.test(text)) {
      return {
        intentKind: 'chitchat',
        candidates: [],
        replyText: `当前使用本地规则解析。要查看「${text}」的具体步骤，可以发送“联网搜索 ${text}”。`,
        confidence: 0.55
      }
    }
    return {
      intentKind: 'chitchat',
      candidates: [],
      replyText: '嗯，我在。想聊聊今天，还是安排一件具体的事？',
      confidence: 0.55
    }
  }

  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  const cardCandidate = lines.length >= 2 ? parseStructuredNotificationCard(lines, referenceTime) : undefined
  if (cardCandidate) {
    const normalized = cardCandidate.startExpression
      ? normalizeExpression(cardCandidate.startExpression, referenceTime)
      : undefined
    const replyText =
      normalized?.startAt !== undefined && normalized.endAt !== undefined
        ? `我理解的是：${cardCandidate.title ?? '这件事'}，${formatDateLabel(normalized.startAt)} ${formatTime(
            normalized.startAt
          )}-${formatTime(normalized.endAt)}`
        : '我理解到了你的安排。'
    return {
      intentKind: 'schedule',
      candidates: [cardCandidate],
      replyText,
      confidence: normalized?.startAt !== undefined ? 0.92 : 0.7
    }
  }

  const clauses = splitIntoClauses(text)
  const companionAnswers: string[] = []
  const scheduleClauses: string[] = []
  const detailClauses: string[] = []

  for (const clause of clauses) {
    const answered = answerNonScheduleClause(clause, referenceTime, conversationContext)
    if (answered) {
      companionAnswers.push(answered)
      continue
    }
    if (isQuestionClause(clause)) {
      continue
    }
    if (extractTimeExpression(clause) !== undefined) {
      scheduleClauses.push(clause)
    } else {
      detailClauses.push(clause)
    }
  }

  if (scheduleClauses.length === 0 && companionAnswers.length > 0) {
    return {
      intentKind: 'chitchat',
      candidates: [],
      replyText: companionAnswers.join('\n'),
      confidence: 0.9
    }
  }

  if (scheduleClauses.length === 0 && detailClauses.length === 0) {
    return {
      intentKind: 'chitchat',
      candidates: [],
      replyText: '嗯，我在。可以直接告诉我你要安排的时间与事项，例如“明天下午三点开项目周会”。',
      confidence: 0.65
    }
  }

  const timedLines = lines.filter((line) => extractTimeExpression(line) !== undefined)
  let candidates: ParsedCandidate[]
  if (lines.length > 1 && timedLines.length === 1 && companionAnswers.length === 0) {
    const leadLine = timedLines[0]!
    const detailLines = lines.filter((line) => line !== leadLine && !isQuestionClause(line)).join('\n')
    candidates = [buildScheduleCandidate(leadLine, referenceTime, detailLines)]
  } else if (scheduleClauses.length === 1 && detailClauses.length > 0 && lines.length > 1) {
    candidates = [buildScheduleCandidate(scheduleClauses[0]!, referenceTime, detailClauses.join('\n'))]
  } else if (scheduleClauses.length > 0) {
    const attachedDetails = new Map<string, string>()
    if (lines.length > 1 && timedLines.length === scheduleClauses.length) {
      for (const line of timedLines) {
        const index = lines.indexOf(line)
        const semanticFields = /^(?:主题|标题|地点|地址|教室|备注|说明)\s*[:：]/
        const previous = lines[index - 1]
        const following: string[] = []
        for (let next = index + 1; next < lines.length && semanticFields.test(lines[next]); next++) {
          if (/^(?:主题|标题)\s*[:：]/.test(lines[next])) break
          following.push(lines[next])
        }
        const heading = previous && !extractTimeExpression(previous) &&
          (/^(?:主题|标题)\s*[:：]/.test(previous) || !semanticFields.test(previous))
        if (heading || following.length) attachedDetails.set(line, [...(heading ? [previous] : []), ...following].join('\n'))
      }
    }
    candidates = scheduleClauses.map(clause => buildScheduleCandidate(clause, referenceTime, attachedDetails.get(clause)))
  } else {
    const candidateLines = lines.length > 1 ? lines.filter((line) => !isQuestionClause(line)) : [detailClauses.join(' ')]
    candidates = (candidateLines.length > 0 ? candidateLines : [text]).map((line) =>
      buildScheduleCandidate(line, referenceTime)
    )
  }

  const firstTimed = candidates.find((item) => item.startExpression !== undefined) ?? candidates[0]
  const timeFound = firstTimed?.startExpression !== undefined
  const titleFound = (firstTimed?.title ?? '').length > 0
  const confidence = timeFound ? (titleFound ? 0.9 : 0.6) : 0.45

  let replyText = '我理解到了你的安排。'
  if (!timeFound) {
    replyText = '这件事安排在什么时间？顺便告诉我大概多长时间。'
  } else if (firstTimed?.startExpression) {
    const normalized = normalizeExpression(firstTimed.sourceText ?? firstTimed.startExpression, referenceTime)
    if (normalized.startAt !== undefined && normalized.endAt !== undefined) {
      replyText = `我理解的是：${firstTimed.title ?? '这件事'}，${formatDateLabel(normalized.startAt)} ${formatTime(
        normalized.startAt
      )}-${formatTime(normalized.endAt)}`
    }
  }

  const companionReply = companionAnswers.length > 0 ? companionAnswers.join('\n') : undefined
  if (companionReply) {
    replyText = `${companionReply}\n\n${replyText}`
  }

  return {
    intentKind: 'schedule',
    candidates,
    replyText,
    ...(companionReply ? { companionReply } : {}),
    confidence
  }
}
