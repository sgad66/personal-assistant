import type {
  ConversationContext,
  ParseRequest,
  ParseResult,
  ParsedCandidate,
  ParsedGoal
} from './types'
import { LIMITS } from '@shared/schemas'
import { parseNotificationCards, scheduleNoticeText } from './notification'
import { dailyAnswer } from './daily-answer'
import { isLocalCalendarQuestion, localCalendarReply, REMINDER_ACTION, TIME_WORD_PATTERN } from './calendar'
import {
  CLOCK_SOURCE,
  DOT_DATE_PATTERN,
  MINUTE_MS,
  OFFSET_DURATION_SOURCE,
  RELATIVE_TIME_PATTERN,
  REMINDER_LEAD_MS,
  clockMatches,
  clockRange,
  extractEndFragment,
  formatDateLabel,
  formatScheduleTime,
  formatTime,
  hasInvalidTime,
  normalizeExpression,
  normalizeTimeText,
  parseDurationMs
} from '@shared/time-kit'

export { isLocalCalendarQuestion } from './calendar'

const DURATION_PATTERN =
  /(?:(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,2})\s*(?:个)?\s*半?\s*(?:小时|钟头)|(\d+|[一二两三四五六七八九十]{1,3})\s*分钟|(\d+|[一二两三四五六七八九十]{1,2})\s*节(?:大|小)?课?|一刻钟|三刻钟)/

const GREETING_PATTERN = /^(你好|您好|hi|hello|哈喽|嗨|在吗|谢谢|多谢|早上好|下午好|晚上好)[！!。.~～\s]*$/i
const CANCEL_PATTERN = /^(?:(?:请|麻烦|帮我|把|将)\s*)*(?:取消|删掉|删除)(?=.{0,50}(?:日程|会|安排|预约|那条|最近|事项|提醒)|\s*$)|^(?:不用了|不去了)[。！!]?$|^(?:明天|今天|后天|最近|刚才|那条).{0,24}(?:会议|日程|安排|预约)(?:取消|删掉|删除)(?:了|吧)?[。！!]?$/
const MODIFY_PATTERN = /^(?:(?:请|麻烦|帮我|把|将)\s*)*(?:改到|改成|改一下|换个时间|换到|(?:修改|调整|推迟|提前)(?=.{0,40}(?:日程|会|安排|预约|那条|最近|事项|提醒|到|至)))|^(?:把|将|刚才|那条|最近).{0,35}(?:改到|改成|推迟到|提前到|换到)/
const GOAL_FREQUENCY_PATTERN = /每天|每日|每个?(?:周|星期|礼拜)|工作日|每隔|每小时/
const EXPLICIT_GOAL_PATTERN = /^(?:(?:请|帮我|麻烦)\s*)*(?:(?:拆解|分解|新建|创建|设定)(?:一下|一个)?(?:我的|这个)?目标|我的目标是|目标(?=[:：]))\s*[:：]?\s*(.+)$/
const CONTINUING_GOAL_PATTERN = /^(?:(?:请|帮我|长期|持续|定期)\s*)+(?:跟踪|跟进|盯着|盯一下|监督)|^(?:跟踪|跟进|盯着|盯一下|监督).*(?:进度|进展|目标|坚持)/
const GOAL_INTERVAL_PATTERN = new RegExp('每隔\\s*' + OFFSET_DURATION_SOURCE + '|每小时')
const GOAL_WEEKDAY_PATTERN = /每?(?:周|星期|礼拜)([一二三四五六日天])/
const WORKWEEK = /每个?(?:周|星期|礼拜)一\s*(?:到|至|[-~～—])\s*(?:周|星期|礼拜)?五(?![点时])/
const MORE_DAYS = /^\s*(?:和|或|以及|[、,，])\s*(?:每个?)?(?:周|星期|礼拜)?[一二三四五六日天](?![点时])/
const WEEKLY = /每个?(?:周|星期|礼拜)/
const MULTIPLE_WEEKDAYS = /(?:周|星期|礼拜)[一二三四五六日天]\s*(?:到|至|和|或|以及|[-~～—、,，])\s*(?:每个?)?(?:周|星期|礼拜)?[一二三四五六日天](?![点时])/

const CAPABILITY_QUERY_PATTERN =
  /(?:你(?:能|会|可以)(?:帮我)?(?:干|做)?(?:什么|啥)|有什么功能|怎么用|你是谁|介绍一下(?:你自己)?|功能介绍)/
const CURRENT_TIME_QUERY_PATTERN =
  /(?:今天|现在|当前)(?:是)?(?:几号|几月几[号日](?:星期几|周几)?|星期几|周几|礼拜几|几点(?:了)?|什么时间|什么日期)[呀啊呢吗啦?？。！!\s]*$/
const DECLINED_EVENT = /(?:已(?:经)?|临时|确定)(?:取消|结束|开完|完成|办完|提交|过期)|(?:会议?|例会|课|预约|活动|考试|面试|答辩|讲座|比赛)(?:取消了|不开了|不用去了|停了)|(?:不用|不必|不想|无需|不再|不需要|不去|不打算)(?:再)?(?:去|上|开|参加|出席|到场|跑步|加班|见面)|不(?:去|开会|上班|上课|加班|参加|出席)|没有(?:任何)?(?:日程|安排|计划)/

const RECORD_ACTION = /添加|新增|新建|创建|加[入进到]|写[入进到]|记[入进到录]|导入|录入/
const DECLINED_CHANGE = new RegExp(
  /(?:不要|不用|不必|无需|不需要|不想|请勿|禁止|(?<![特分识区])别(?!忘)|不)\s*/.source +
  /(?:(?:再|你|自动|帮我|给我|直接|主动|每天|每周|每日|每个工作日)\s*)*(?:(?:把|将)[^，,。；;！!？?\n]{0,40}?)?/.source +
  '(?:' + RECORD_ACTION.source + /|[加记](?=一下|日程|提醒|日历|今天|明天|后天|下周|[，,。]|$)|提醒|安排|保存|更改|修改|改期|取消|删除/.source + ')'
)

export function declinesScheduleChange(text: string): boolean {
  return DECLINED_CHANGE.test(text)
}

/** A bare upload may suggest appointments. A question or a refusal keeps it read-only. */
export function requestsSourceSchedule(question: string): boolean {
  if (!question) return true
  if (declinesScheduleChange(question) || /怎么|怎样|如何|为什么|是否|能否|能不能|吗[？?。]?$/.test(question)) return false
  return RECORD_ACTION.test(question) || /帮我安排|安排[到进]|提醒我|帮我记|提取.{0,4}(?:日程|行程|安排|待办)/.test(question)
}

function isEventStatement(text: string): boolean {
  if (/提醒我|提醒自己|帮我记|记得|别忘|(?<!不)打算|计划在/.test(text)) return false
  if (/(?:不打算|不想|没打算)(?:在)?(?:今天|明[天早晚]|后天|下周|周[一二三四五六日天])|(?:还没|还未|尚未|并未)(?:有)?(?:预?订|预约|确认|买票|确定)|没(?:有)?(?:什么|啥)?事[了啦。！!]*$/.test(text)) return true
  if (/(?:要是|假如|如果).{0,24}(?:就|再|的话)|天气(?:不错|挺好|很好|真好)/.test(text)) return true
  const past = /(?:昨天|昨日|前天|上(?:个)?(?:周|星期|礼拜)).{0,24}了|(?:已经|刚刚|刚才).{1,12}(?:过|完|好|了)(?!成的|的)|(?:吃|喝|见|买|花|付|收到|交|看|跑|去|到达|出发)了[^\n，,。]{0,16}[。！!]?$/
  const declined = /(?:不用|不需要|不必|无需|不再|不想|不打算|不)(?:送|接|跑|去|来|到|买|吃|见|做|交|加班|打卡|早起).{0,12}了[。！!]?$|(?:课|会议?|活动)(?:停上|停开|延期了|推迟了)|请假了$/
  return DECLINED_EVENT.test(text.replace(/已(?:经)?完成的/g, '')) || past.test(text) || declined.test(text) ||
    /(?:已经付)\s*\d|天气(?:真|很|太|不)?[好差冷热]|(?:今天|明天|后天)(?:晴|阴|多云|小雨|大雨)(?:转|到|$)|(?:今天|今日|现在)(?:有点|好|很|太|真)[忙累困烦饿]/.test(text)
}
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
  '我能记录日程、查询空档、跟进目标，也能算日期、做四则运算和常用单位换算。试试“明天下午几点有空”或“45分钟后提醒我休息”。本机装好识别组件后，还能读截图文字和转写录音。'

function localGoal(text: string, referenceTime: number): ParseResult | undefined {
  const explicitTitle = /[？?]$|^我的目标是什么/.test(text) ? undefined : EXPLICIT_GOAL_PATTERN.exec(text)?.[1]?.trim()
  if (!WEEKLY.test(text) && MULTIPLE_WEEKDAYS.test(text) && /提醒我|叫我/.test(text)) {
    return readOnlyReply('请明确是每周一到周五，还是只安排这几天。一次性的提醒请分开发送。')
  }
  if (!explicitTitle && !GOAL_FREQUENCY_PATTERN.test(text) && !CONTINUING_GOAL_PATTERN.test(text)) return undefined

  const intervalMatch = GOAL_INTERVAL_PATTERN.exec(text)
  const weekdayMatch = GOAL_WEEKDAY_PATTERN.exec(text)
  const range = WORKWEEK.exec(text)
  const workweek = range || /工作日/.test(text)
  if (range ? MORE_DAYS.test(text.slice(range.index + range[0].length)) : MULTIPLE_WEEKDAYS.test(text)) {
    return readOnlyReply('支持周一到周五或单个星期几。其他组合请把不同日期的提醒分开发送。')
  }
  if (WEEKLY.test(text) && !workweek && !weekdayMatch && !explicitTitle) {
    return readOnlyReply('每周要在哪一天提醒？请指定星期几和时间，周末的两天可分开发送。')
  }
  if (/每隔/.test(text) && !intervalMatch) {
    return readOnlyReply('间隔提醒支持 15 至 1440 分钟的整数，请换一个间隔。')
  }
  if (intervalMatch && (clockRange(text) || workweek || weekdayMatch)) {
    return readOnlyReply('间隔提醒会全天生效。暂时不能只在指定日期或指定时段内重复提醒，未创建目标。')
  }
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
    intervalMinutes = (parseDurationMs(intervalMatch[0] === '每小时' ? '1小时' : intervalMatch[0]) ?? 0) / MINUTE_MS
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 15 || intervalMinutes > 1440) {
      return readOnlyReply('间隔提醒支持 15 至 1440 分钟的整数，请换一个间隔。')
    }
  } else if (workweek) {
    cadence = 'weekdays'
  } else if (weekdayMatch) {
    cadence = 'weekly'
    weekday = WEEKDAY_INDEX[weekdayMatch[1] ?? ''] ?? 1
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
  const subject = text.replace(GOAL_INTERVAL_PATTERN, '').replace(WORKWEEK, '')
    .replace(/每天|每日|每个工作日|工作日|每个?(?:周|星期|礼拜)[一二三四五六日天]?/g, '')
  const cleaned = stripSchedulePhrases(subject)
    .replace(/^一次/, '')
    .replace(/\s+/g, ' ')
    .replace(/(?<=[\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '')
    .trim()
  return (cleaned.length > 0 ? cleaned : text.trim()).slice(0, 50)
}

const ACTION_PATTERN =
  /(开|去|参加|见|到|做|交|送|吃|看|买|写|准备|安排|提醒|记一下|记个|记下来|帮我记|记录|登记|复习|考试|面试|会议|周会|评审|拜访|预约|打卡|练|跑步|健身|上课|上班|开会|有个会|碰|聊|讨论|沟通|汇报|对接|填写|完成|提交|问卷|评教|报名|缴费|截止)/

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
  if (!trimmed || REMINDER_ACTION.test(trimmed)) return false
  if (!/提醒我|帮我记/.test(trimmed) && /(?:吃|喝|做|买|看|穿)(?:点|些|点儿)?什么(?:好|合适|比较好)[啊呢呀。！!]*$/.test(trimmed)) return true
  if (CAPABILITY_QUERY_PATTERN.test(trimmed) || CURRENT_TIME_QUERY_PATTERN.test(trimmed) || isLocalCalendarQuestion(trimmed)) {
    return true
  }
  if (/(?:[?？]|[吗么呢][。！!]?|有没有空|有空没|怎么样|几点开始|什么时候开始|在哪里|在哪儿|要带什么)$/.test(trimmed) &&
      !/(?:提醒我|帮我.{0,8}(?:安排|记录|添加|预约)|(?:创建|添加|写入)日程)/.test(trimmed)) return true
  if (!/提醒我|帮我记/.test(trimmed) &&
      /^(?:怎么|如何|为什么|如果|假如|我想知道|请问)|要不要|会不会|什么时间|带什么|有哪些|有几个|是否|是不是|能不能|该不该|怎么办[。！!]?|几点|什么时候|哪里|在哪|哪儿|去哪|哪个|多少钱|做什么|什么日子|怎么安排|还有多久/u.test(trimmed)) return true
  const hasTime = Boolean(extractTimeExpression(trimmed))
  if (hasTime) return false
  if (/[?？]\s*$/.test(trimmed)) return true
  return QUESTION_LIKE_PATTERN.test(trimmed)
}

function readOnlyReply(replyText: string, confidence = 0.95): ParseResult {
  return { intentKind: 'chitchat', candidates: [], replyText, confidence }
}

function answerNonScheduleClause(
  clause: string,
  referenceTime: number,
  context?: ConversationContext
): string | undefined {
  if (REMINDER_ACTION.test(clause)) return undefined
  if (CAPABILITY_QUERY_PATTERN.test(clause)) return CAPABILITY_REPLY
  if (CURRENT_TIME_QUERY_PATTERN.test(clause)) {
    return `现在是 ${formatDateLabel(referenceTime)} ${formatTime(referenceTime)}。`
  }
  const calendar = localCalendarReply(clause, referenceTime, context)
  if (calendar) return calendar
  if (/^(?:请|帮我|看看|查看|查一下|列出|我|我的)*(?:有哪些目标|有什么目标|目标有哪些|目标进度(?:怎么样|如何|是多少)?|目标完成得怎么样|目标是什么)[？?。！!]*$/.test(clause)) {
    const goals = context?.goals ?? []
    if (!goals.length) return '当前没有可展示的进行中目标。可以说“我的目标是每周读一本书”。'
    return '最近在跟进的目标有\n' + goals.map(item =>
      '「' + item.title + '」进度 ' + item.progress + '%' + (item.nextStep ? '，下一步' + item.nextStep : '')
    ).join('\n')
  }
  const answer = dailyAnswer(clause, referenceTime)
  if (answer) return answer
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
  text = text.replace(/[，,]\s*(?:谢谢|多谢|麻烦了)[！!。]?$/, '')
  text = text.replace(/^(?:请)?(?:各位)?(?:同学们?|老师们?|大家|全体同学|参会人员)(?:务必)?于?/, ' ')
  text = text.replace(/帮我|帮忙|^请(?:你|于|在)?|^麻烦你?/g, ' ')
  text = text.replace(/记一下|记录一下|记个|安排一下|提醒我|叫我(?=起床|去|出门|起来|吃|喝|取|打卡|休息)|添加|新增|设置/g, ' ')
  text = text.replace(/^\s*(?:我)?(?:要|想|需要)(?:在(?=今天|明天|后天|[上下本这]周|上午|下午|晚上))?/, ' ')
  text = text.replace(/有个|有一场|有一项|一场|一项/g, ' ')
  text = text.replace(/(?:记得|(?:别|不要)忘了?|顺便)/g, ' ')
  text = text.replace(new RegExp(RELATIVE_TIME_PATTERN.source, 'g'), ' ')
  text = stripClockRange(text)
  text = text.replace(new RegExp(DOT_DATE_PATTERN.source, 'gi'), ' ')
  for (const match of clockMatches(text).reverse()) {
    const index = match.index ?? 0
    text = text.slice(0, index) + ' ' + text.slice(index + match[0].length)
  }
  text = text.replace(new RegExp(TIME_WORD_PATTERN.source, 'g'), ' ')
  text = text.replace(/(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/g, ' ')
  text = text.replace(/^\s*(?:安排|提醒(?!功能|系统|服务|设置|机制|事项))/, ' ')
  text = text.replace(new RegExp('(?:持续(?:时间)?[:：]?|时长[:：]?|共计|共|长达)?\\s*' + DURATION_PATTERN.source + '半?', 'g'), ' ')
  text = text.replace(/(?:截止时间|截止日期|截至|截止|ddl|deadline)\s*[:：]?/gi, ' ')
  text = text.replace(/(^|\s)[之以]?前(?=\s|$|把|将|完成|提交|填写|交|报名|打卡|确认|回复|缴|发|上传|做完|取件|取货|领取|取快递)/g, ' ')
  text = text.replace(/(?:开始[，,\s]+|[，,]\s*)(?:到|至)?\s*(?:下课|结束|下班|散场|放学|完毕)$/g, ' ')
  text = text.replace(/[（(]\s*[)）]/g, ' ').replace(/^\s*(?:时间|日期|起止时间)\s*[:：]/, ' ')
  text = text.replace(/(^|\s)(?:到|至|~|—|-)(?=\s|$)/g, ' ')
  text = text.replace(/大概|大约|左右|前后/g, ' ')
  text = text.replace(/[，,。；;！!？?]/g, ' ')
  text = text.replace(/\s+/g, ' ').trim().replace(/^(?:于|有个?|一个)?\s*的(?=\S)/, '')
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

const ROOM = /(?:(?:第?[一二三四五六七八九十\d]+)?教学楼|教[一二三四五六七八九十\d]+楼?|[一二三四五六七八九十\d]+号楼|主楼|实验楼|综合楼|图书馆|办公楼|会议室|[A-Za-z]座)\s*[-－]?\s*(?:[A-Za-z]?\d{1,2}-)?[A-Za-z]?[-－]?\d{2,4}(?:会议室|教室|室|房)?/
const LOCATION_PATTERNS: readonly RegExp[] = [
  /(?:地点|地址|教室|位置|场地)\s*[:：]\s*([^，,。；;！!？?\n]{1,100})/,
  new RegExp('(?:在|去|到|@|＠|[（(]|\\s)\\s*(' + ROOM.source + ')'),
  new RegExp('(' + ROOM.source + ')$'),
  /(?:在|去|到|[点时分]|\s)\s*([A-Za-z]?\d{3,4}(?:教室|会议室|室|房))/,
  /(?:在|去|到|@|＠|\s)\s*([一二三四五六七八九十\d]+号楼)/,
  /(?:在|去|到|@|＠|\s)\s*((?:图书馆|教学楼|主楼|体育馆|食堂|实验楼)[一二三四五六七八九十\d]+[层楼])/,
  /(?:在|去|到|@|＠|\s)\s*(\d{1,2}-\d{3,4}[室房]?)(?![\d-])/,
  /(?:[（(]|@|＠|\s)([A-Za-z][-\d]\d{2,4}[室房]?)(?=[）)\s]|$)/,
  /(?:地点|地址|教室|位置)\s*([^\s，,。；;！!？?]{2,24})/,
  /(?:在|去|到)\s*([A-Za-z]?\d{2,4}[室房号]?|(?:教[一二三四五六七八九十\d]+|[A-Za-z]{1,3}楼?)[\s-]?\d{2,4}[室房]?)/,
  /(?:在|去|到|前往)\s*((?:(?![在去到点])[\u4e00-\u9fa5A-Za-z0-9]){0,15}(?:会议室|办公室|大厅|中心|医院|学校|公司|餐厅|咖啡厅|教室|报告厅|礼堂|图书馆|体育馆|实验室|食堂|健身房)(?:[A-Z](?![a-zA-Z]))?)/,
  /(腾讯会议(?:\s*[:：]?\s*\d{3}[- ]?\d{3}[- ]?\d{3,6})?|飞书会议|钉钉会议|Zoom|Teams)/i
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
    out = out.replace(pattern, match => /^[（(点时分]/.test(match) ? match[0] : ' ')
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
    const suffix = /^\s*(?:[之以]前(?!的)|前(?!往|进|台|后|面|线|景|端)|截止|截至|凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/.exec(after)?.[0]
    return dateMatch[0] + (suffix ?? '')
  }
  const index = firstClock.index ?? 0
  const start = Math.min(dateMatch?.index ?? index, index)
  const range = clockRange(text)
  let end = range?.index === index ? range.endIndex : index + firstClock[0].length
  const suffix = /^\s*(?:[之以]前(?!的)|前(?!往|进|台|后|面|线|景|端)|截止|截至)/.exec(text.slice(end))?.[0]
  if (suffix) end += suffix.length
  return text.slice(start, end).trim()
}

const TIME_AT_START = new RegExp('^(?:' + TIME_WORD_PATTERN.source + '\\s*)?(?:' + CLOCK_SOURCE + '|上午|下午|中午|晚上|早上)', 'i')
const DATE_HEADING = new RegExp('^(?:日期\\s*[:：]\\s*)?' + TIME_WORD_PATTERN.source +
  '\\s*(?:[（(]?\\s*(?:周|星期|礼拜)[一二三四五六日天]\\s*[)）]?)?\\s*(?:上午|下午|中午|晚上|早上)?\\s*(?:安排|议程|日程)?[:：]?$')
const TABLE_HEADING = /^(?:日期\s*)?(?:时间|时段|起止时间)\s*(?:课程|事项|活动|内容|安排|议程)(?:名称)?\s*(?:地点|教室|场地|位置)?$/

function applyDateHeadings(lines: string[]): string[] {
  if (lines.length < 2 || !lines.some(line => clockMatches(line).length)) return lines
  let heading = ''
  const result: string[] = []
  for (const line of lines) {
    if (DATE_HEADING.test(line)) {
      heading = TIME_WORD_PATTERN.exec(line)![0] + (line.match(/上午|下午|中午|晚上|早上/)?.[0] ?? '')
      continue
    }
    if (TABLE_HEADING.test(line)) continue
    if (TIME_WORD_PATTERN.test(line) || DOT_DATE_PATTERN.test(line)) heading = ''
    const prefix = /上午|下午|中午|晚上|早上|凌晨|傍晚/.test(line)
      ? heading.replace(/上午|下午|中午|晚上|早上/, '') : heading
    result.push(prefix && clockMatches(line).length ? prefix + ' ' + line : line)
  }
  return result
}

/** A bare first time can share the following activity, or introduce a pair with “分别”. */
function pairActivities(clauses: string[]): string[] {
  if (clauses.length !== 2) return clauses
  const [left, right] = clauses.map(clause => clause.trim())
  if (extractTimeExpression(left) !== left || !clockMatches(left).length) return clauses
  const second = extractTimeExpression(right)
  if (!second || !right.startsWith(second) || isQuestionClause(right)) return clauses
  const activity = right.slice(second.length).trim()
  const pair = /^分别\s*(.+?)\s*(?:和|以及|、|，)\s*(.+)$/.exec(activity)
  if (pair) return [left + ' ' + pair[1], second + ' ' + pair[2]]
  if (activity && !activity.startsWith('分别') && clockRange(left) && clockRange(second)) {
    return [left + ' ' + activity, right]
  }
  return clauses
}

// ASR can omit the comma between activities. Preserve a second date with
// its own clock and avoid splitting ranges or "提醒我查看明天..." subjects.
function splitSpokenActivities(part: string): string {
  const clocks = clockMatches(part)
  if (clocks.length < 2) return part
  const pieces: string[] = []
  let start = 0
  for (let i = 1; i < clocks.length; i++) {
    const previous = clocks[i - 1]
    const current = clocks[i]
    const between = part.slice(previous.index! + previous[0].length, current.index)
    const date = /(?:今天|明天|后天|[本下]?周[一二三四五六日天])$/.exec(between)?.[0] ?? ''
    if (!date && !/^(?:早上|上午|中午|下午|傍晚|晚上|今晚|明晚|明早)/.test(current[0])) continue
    const activity = between.slice(0, between.length - date.length).trim()
    if (!activity || /[，,、]|(?:到|至|提醒我|开始|结束|查看|记得|安排|次日|第二天|[-~～—])$/.test(activity)) continue
    const next = current.index! - date.length
    pieces.push(part.slice(start, next))
    start = next
  }
  return pieces.length ? [...pieces, part.slice(start)].join('，') : part
}

function splitIntoClauses(text: string): string[] {
  const placeholders: string[] = []
  const masked = text.replace(/https?:\/\/[^\s，。；]+/gi, url => {
    placeholders.push(url)
    return '\u0000P' + (placeholders.length - 1) + '\u0000'
  })
  const parts = masked
    .split(/(?:[\r\n]+|(?<=[？?])\s*|[！!。；;]+|[，,、]\s*(?:然后|另外|还有|顺便)\s*|\s+(?:然后|另外|还有|顺便)\s*)/)
    .map(part => part.trim()).filter(Boolean)

  const result: string[] = []
  let date: string | undefined
  for (const part of parts) {
    const clauses: string[] = []
    const joined = part.replace(/(?:和|以及)\s*(?=(?:今|明|后天|下周|上午|下午|晚上|中午|早上|[一二两三四五六七八九十\d]{1,3}[点时:：]))/g, '，')
    const separated = splitSpokenActivities(joined)
    for (const clause of separated.split(/[，,、]/)) {
      const previous = clauses.at(-1)
      if (previous && !(TIME_AT_START.test(clause.trim()) && clockMatches(previous).length &&
        !/(?:下课|结束|下班|散场|放学|完毕)\s*$/.test(clause))) {
        clauses[clauses.length - 1] += '，' + clause
      } else clauses.push(clause)
    }
    for (const clause of pairActivities(clauses)) {
      const ownDate = (TIME_WORD_PATTERN.exec(clause) ?? DOT_DATE_PATTERN.exec(clause))?.[0]
      const question = isQuestionClause(clause)
      const inherit = !ownDate && date && !question && !/[\r\n]/.test(text) && clockMatches(clause).length
      date = question ? undefined : ownDate ?? date
      const restored = clause.replace(/\u0000P(\d+)\u0000/g, (_all, i) => placeholders[Number(i)] ?? '').trim()
      if (restored) result.push(inherit ? date + ' ' + restored : restored)
    }
  }
  return result
}

export function parseLocalAttachment(request: ParseRequest): ParseResult {
  const question = request.attachment?.question?.trim() ?? ''
  const lines = normalizeTimeText(request.description).split(/\r?\n/).map(line => line.trim()).filter(line =>
    line.length > 0 && !/^(?:BEGIN|END|VERSION|PRODID|UID|DTSTAMP|DTSTART|DTEND|RRULE|SUMMARY|DESCRIPTION|LOCATION)[;:]/i.test(line)
  )
  if (requestsSourceSchedule(question) && lines.some(line => extractTimeExpression(line))) {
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
  const meetingId = /[（(]\s*((?:会议号|会议ID|入会号|会议密码)\s*[:：]?\s*[\dA-Za-z][^）)]*)[）)]/i.exec(line)
  if (meetingId) {
    return { cleanLine: line.replace(meetingId[0], '').trim(), note: meetingId[1].trim() }
  }
  const extra = /[，,；;]\s*((?:请|记得|别忘了?)?(?:带上|带好|携带|提前\s*(?:\d+|半|[一二两三四五六七八九十]+)\s*个?半?\s*(?:分钟|小时|钟头)).+?)(?=[，,；;]\s*(?:持续|时长|共计|长达)|$)/.exec(line)
  if (extra && !clockMatches(extra[1]).length) {
    return { cleanLine: line.replace(extra[0], '').trim(), note: extra[1].trim().slice(0, LIMITS.noteChars) }
  }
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
  // In “今天两点提醒我查看明天的日程”, 明天 belongs to the task, not the trigger.
  const [trigger, task] = inline.cleanLine.split(REMINDER_ACTION, 2)
  const subject = task && extractTimeExpression(trigger) ? task.trim() : undefined
  const working = subject ? trigger.trim() : inline.cleanLine
  const invalid = hasInvalidTime(working, referenceTime)
  const timeExpr = invalid ? working : extractTimeExpression(working) ?? extractTimeExpression(line)
  const normalized = normalizeExpression(working, referenceTime)
  const contextLines = extraNote?.split('\n') ?? []
  const location = extractLocation(working) ?? extractLocation(line) ?? contextLines.map(extractLocation).find(Boolean)
  const contextTitle = contextLines.find(value => /^(?:主题|标题)[:：]/.test(value))?.replace(/^[^：:]+[：:]\s*/, '')
  const contextHeading = contextLines.find(value => value && value.length <= 35 && !/[:：]|^\d[.、]|https?/i.test(value))
  const timeOnly = !stripSchedulePhrases(working.replace(/^(?:时间|日期)[:：]\s*/, ''))
  const titleSource = invalid
    ? working.replace(/(?<!\d)\d{1,2}\s*[:：]\s*\d{2}(?!\d)/g, ' ')
    : working
  const title = contextTitle ?? subject ?? (timeOnly ? contextHeading : extractTitle(titleSource, line))
  const startExpression = timeExpr
  const combinedNote = [inline.note, extraNote]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join('\n')
    .slice(0, LIMITS.noteChars)
  return {
    ...(title ? { title } : {}),
    ...(startExpression ? { startExpression } : {}),
    ...(location ? { location } : {}),
    ...(combinedNote.length > 0 ? { note: combinedNote } : {}),
    ...(normalized.explicitEnd ? { endExpression: extractEndFragment(working) } : {}),
    sourceText: working
  }
}

export function localParse(
  description: string,
  referenceTime: number,
  conversationContext?: ConversationContext
): ParseResult {
  const original = normalizeTimeText(description).trim()
  if (!original) {
    return { intentKind: 'unknown', candidates: [], replyText: '想安排点什么？', confidence: 0.2 }
  }
  const text = scheduleNoticeText(original)
  if (!text || (text !== original && !extractTimeExpression(text))) return readOnlyReply('收到，没有更改日程。')

  if (GREETING_PATTERN.test(text)) {
    if (/谢谢|多谢/.test(text)) return readOnlyReply('不客气！')
    return {
      intentKind: 'chitchat',
      candidates: [],
      replyText: '你好，我是你的日程助手。告诉我时间与事情，例如“明天下午三点开项目周会”，我会帮你安排。',
      confidence: 0.95
    }
  }

  if (/^(?:随便)?聊聊(?:天)?[吧吗。？！!]*$/.test(text)) return readOnlyReply('我在。今天有什么事想说说？')
  if (/^(?:我|今天|现在|真的|有点|很|好|太|感觉)*(?:累|难过|不开心|心情不好|烦|紧张|焦虑)(?:了|啊|呀)?[。！!]*$/.test(text)) {
    return readOnlyReply('听起来你今天不太轻松。愿意说说发生了什么吗？也可以问我“今天还有哪些安排”，一起理一理。')
  }

  if (declinesScheduleChange(text)) {
    return { intentKind: 'chitchat', candidates: [], replyText: '好的，未写入日程。', confidence: 1 }
  }
  if (/哪(?:个|段|天|种)(?:时间)?(?:更|比较)?(?:好|合适|方便)/.test(text) && !/提醒我|帮我记/.test(text)) {
    return readOnlyReply('可以分别问我这两个时段有没有冲突，例如“明天上午九点有空吗”。')
  }
  const rawLines = text.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const lines = applyDateHeadings(rawLines)
  const clauses = splitIntoClauses(lines.join('\n'))
  const hasSingleClause = clauses.length <= 1
  if (hasSingleClause && /(?:今天|最新|今日|实时|查询|查一下).{0,12}(?:新闻|路况|股价|汇率|热搜)/.test(text) &&
      !/提醒我|安排|记得|帮我记|每天|每周|阅读|看新闻/.test(text)) {
    return readOnlyReply('获取实时信息需要联网。本地模式可以帮你查日程、算日期或设置提醒。')
  }
  if (hasSingleClause && /(?:天气(?:预报)?(?:怎么样|如何|吗|呢)?|会不会下[雨雪]|(?:会|要)?下[雨雪]吗|气温(?:是)?多少度|要不要带雨?伞|要带雨?伞(?:吗|[？?]))[？?。！!]*$/.test(text) &&
      !/(?:提醒|安排|记录|开会|上课|每天|每周|待办|日程)/.test(text)) {
    return { intentKind: 'chitchat', candidates: [], replyText: '查询天气预报需要联网，请开启联网检索后再试。', confidence: 0.9 }
  }
  if (hasSingleClause) {
    if (/(?:设(?:置)?|定|调|开)(?:一?个)?[^，,。]{0,16}闹钟|(?:准时|到点|到时|按时)(?:叫我|提醒我)/.test(text)) {
      return readOnlyReply('对话中不能设置准点闹钟。普通日程默认提前 ' + REMINDER_LEAD_MS / MINUTE_MS + ' 分钟提醒。需要记录日程时，可以说“明天八点起床”。')
    }
    if (/^(?:请|麻烦你?|帮我|给我|我想)*(?:设(?:置)?|开(?:启)?|启动|定)(?:一?个)?\s*[^，,。]{0,12}(?:计时器|倒计时)[。！!]*$/.test(text)) {
      return readOnlyReply('可以在「专注」页设置时长并开始倒计时。当前对话没有启动计时器。')
    }
    const directAnswer = answerNonScheduleClause(text, referenceTime, conversationContext)
    if (directAnswer) {
      return {
        intentKind: 'chitchat',
        candidates: [],
        replyText: directAnswer,
        confidence: 0.92
      }
    }
    if (isEventStatement(text)) return readOnlyReply('收到，没有更改日程。')
    if (/周末/.test(text) && !/每周末/.test(text) && !TIME_WORD_PATTERN.test(text) &&
        (clockMatches(text).length || /提醒|帮我记|安排/.test(text))) {
      return readOnlyReply('周末是指周六还是周日？请带上具体日期和事项再说一遍。')
    }
  }

  if (hasSingleClause && isQuestionClause(text) && /(?:取消|删除|改到|调整)/.test(text)) {
    return { intentKind: 'chitchat', candidates: [], replyText: '可以查看周日程核对，现有安排没有更改。', confidence: 0.85 }
  }
  if (CANCEL_PATTERN.test(text) || /[，,]\s*(?:请|帮我|麻烦)*(?:取消|删除|删掉).{0,16}(?:会议|日程|提醒|预约|安排)/.test(text) ||
      /^(?:请|帮我|麻烦)*(?:把|将).{0,30}(?:会议|日程|安排|预约|提醒)(?:取消|删除|删掉)[了吧。！!]*$/.test(text)) {
    return {
      intentKind: 'cancel',
      candidates: [],
      replyText: '好的，我帮你处理取消。',
      confidence: 0.8
    }
  }

  const reschedule = /(?:改到|改为|改成|改至|推迟到|推迟至|提前到|调整到|调整为|换到|移到|延期至)\s*(.+)$/.exec(text)
  if (MODIFY_PATTERN.test(text) || (reschedule && extractTimeExpression(reschedule[1]) &&
      /(?:会|课|预约|日程|安排|提醒|面试|答辩|考试|把|将)/.test(text.slice(0, reschedule.index)))) {
    const previousDate = reschedule && TIME_WORD_PATTERN.exec(text.slice(0, reschedule.index))?.[0]
    const target = previousDate && reschedule && !TIME_WORD_PATTERN.test(reschedule[1]) &&
      !DOT_DATE_PATTERN.test(reschedule[1]) && clockMatches(reschedule[1]).length
      ? previousDate + ' ' + reschedule[1] : reschedule?.[1] ?? text
    const startExpression = extractTimeExpression(target)
    return {
      intentKind: 'modify',
      candidates: [{ sourceText: target, ...(startExpression ? { startExpression } : {}) }],
      replyText: '好的，我来调整最近一条安排。',
      confidence: 0.8
    }
  }

  const goal = hasSingleClause && isQuestionClause(text) ? undefined : localGoal(text, referenceTime)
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
      replyText: isQuestionClause(text)
        ? '仅凭本地记录，我还答不了这个问题。可以问我“明天有什么安排”或“下午几点有空”。'
        : '嗯，我在。想聊聊今天，还是安排一件具体的事？',
      confidence: 0.55
    }
  }

  const cards = parseNotificationCards(rawLines, referenceTime)
  if (cards?.length) {
    const first = cards[0]
    const normalized = normalizeExpression(first.startExpression!, referenceTime)
    return {
      intentKind: 'schedule',
      candidates: cards,
      replyText: cards.length > 1 ? `识别到 ${cards.length} 项安排。` :
        `我理解的是：${first.title}，${formatScheduleTime({ ...normalized, isDeadlineOnly: normalized.isDeadline })}`,
      confidence: normalized.startAt !== undefined ? 0.92 : 0.7
    }
  }

  const companionAnswers: string[] = []
  const scheduleClauses: string[] = []
  const detailClauses: string[] = []

  for (const clause of clauses) {
    const answered = answerNonScheduleClause(clause, referenceTime, conversationContext)
    if (answered) {
      companionAnswers.push(answered)
      continue
    }
    if (isQuestionClause(clause) || isEventStatement(clause)) {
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
  if (lines.length > 1 && timedLines.length === 1 && scheduleClauses.length === 1 && companionAnswers.length === 0) {
    const leadLine = timedLines[0]!
    const detailLines = lines.filter((line) => line !== leadLine && !isQuestionClause(line)).join('\n')
    candidates = [buildScheduleCandidate(leadLine, referenceTime, detailLines)]
  } else if (scheduleClauses.length === 1 && detailClauses.length > 0 &&
    (lines.length > 1 || detailClauses.some(line => /^(?:备注|地点|详情|要求|注意|会议号|密码|链接|携带|带上|带好)/.test(line)))) {
    candidates = [buildScheduleCandidate(scheduleClauses[0]!, referenceTime, detailClauses.join('\n'))]
  } else if (scheduleClauses.length > 0) {
    const attachedDetails: string[] = []
    if (lines.length > 1 && timedLines.length === scheduleClauses.length) {
      for (const [index, line] of lines.entries()) {
        if (!extractTimeExpression(line)) continue
        const semanticFields = /^(?:主题|标题|地点|地址|教室|备注|说明)\s*[:：]/
        const previous = lines[index - 1]
        const following: string[] = []
        for (let next = index + 1; next < lines.length && semanticFields.test(lines[next]); next++) {
          if (/^(?:主题|标题)\s*[:：]/.test(lines[next])) break
          following.push(lines[next])
        }
        const heading = previous && !extractTimeExpression(previous) &&
          (/^(?:主题|标题)\s*[:：]/.test(previous) || !semanticFields.test(previous))
        attachedDetails.push([...(heading ? [previous] : []), ...following].join('\n'))
      }
    }
    candidates = scheduleClauses.map((clause, index) => buildScheduleCandidate(clause, referenceTime, attachedDetails[index]))
  } else {
    const candidateLines = lines.length > 1 ? lines.filter((line) => !isQuestionClause(line)) : [detailClauses.join(' ')]
    candidates = (candidateLines.length > 0 ? candidateLines : [text]).map((line) =>
      buildScheduleCandidate(line, referenceTime)
    )
  }

  if (candidates.length > 1 && candidates.some(item => !item.title)) {
    return readOnlyReply('有的时段还没说明事项，请把每段要做的事一起发给我。')
  }
  const firstTimed = candidates.find((item) => item.startExpression !== undefined) ?? candidates[0]
  const timeFound = firstTimed?.startExpression !== undefined && !hasInvalidTime(firstTimed.startExpression, referenceTime)
  const titleFound = (firstTimed?.title ?? '').length > 0
  const confidence = timeFound ? (titleFound ? 0.9 : 0.6) : 0.45

  let replyText = '我理解到了你的安排。'
  if (!timeFound) {
    replyText = '这件事安排在什么时间？顺便告诉我大概多长时间。'
  } else if (firstTimed?.startExpression) {
    const normalized = normalizeExpression(firstTimed.sourceText ?? firstTimed.startExpression, referenceTime)
    if (normalized.startAt !== undefined && normalized.endAt !== undefined) {
      replyText = `我理解的是：${firstTimed.title ?? '这件事'}，${formatScheduleTime({ ...normalized, isDeadlineOnly: normalized.isDeadline })}`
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
