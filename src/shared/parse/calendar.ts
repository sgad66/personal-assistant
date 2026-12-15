import type { ConversationContext } from './types'
import {
  addDays, clockMatches, DOT_DATE_PATTERN, formatDateLabel, formatScheduleTime, formatTime, MINUTE_MS,
  normalizeExpression, parseChineseNumber, parseDurationMs, RELATIVE_TIME_PATTERN, resolveCalendarDay,
  SHORT_NUMERIC_DATE, startOfDay, startOfWeek
} from '@shared/time-kit'

export const TIME_WORD_PATTERN = new RegExp('(?:' + [
  /今天|今日|今晚|今早|明天|明日|明早|明晚|大后天|后天|昨天|昨日|次日|第二天|本?月底/,
  /(?:本|[这上下]个?)?(?:周|星期|礼拜)[一二三四五六日天]/,
  /\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|下(?:个)?月\s*\d{1,2}[日号]|\d{1,2}月\d{1,2}[日号]?/,
  /(?<!\d)\d{1,2}[日号](?![\d楼线座桌位窗口病房])|(?:\d{1,4}|[一二两三四五六七八九十]{1,3})\s*天后/,
  SHORT_NUMERIC_DATE
].map(pattern => pattern.source).join('|') + ')')

export const REMINDER_ACTION = /提醒我\s*(?=查看|查一下|看看|核对|确认|问问|询问)/
const NEXT = /(?:下一(?:个|件|项|场|节)|接下来(?:的)?)(?:日程|安排|事(?:项)?|会议?|课|活动|提醒)|下节课|下一?次/
const FREE_SLOTS = /(?:几点|什么时候|哪些时间段?|哪些时段|什么时间段?|何时|哪段时间)(?:还)?(?:有空|空闲|有时间|没事|可以安排|能安排)|(?:有哪些|有什么|有没有|查找|看看|找一个|找一下).{0,8}(?:空档|空闲时[间段])/
const AVAILABILITY = /(?:有(?:空|时间)(?:去[^？?。，,]{1,16})?吗|有没有空|有(?:空|事|安排|时间)没(?:有)?[？?。！!]*$|空闲吗|有冲突吗|有没有冲突|会冲突吗|忙不忙|忙吗)/
const REMAINING = /(?:还有|现在有)(?:什么|啥)要做|还要做(?:什么|啥)/
const CLASS_QUERY = /有课(?:吗|没)|(?:几点|什么时候|何时)有课|有(?:什么|哪些|没有|啥)课|[上下]课|课表|课程|下一?节课|几节课|多少节课/
const MEETING_QUERY = /有会议?(?:吗|没)|(?:几点|什么时候|何时)有会|有(?:什么|哪些|没有|啥)会|开会|会议|下一场会|几场会/
const LIST = /(?:有(?:什么|哪些|没有|啥)|都有啥|啥|是否有|多少|几[节场项件个]).{0,5}(?:安排|日程|课|事|会议?|计划|活动|待办|任务|行程|要交|截止|到期|考试|面试|答辩)|有(?:安排|日程|课|事|会议?|计划|活动|行程|考试|面试|答辩)吗|^(?:(?:请|麻烦|帮我|给我|我想|能否|可以)\s*)*(?:查看|查询|查一下|看看|列出).{0,12}(?:日程|安排|待办|任务|行程|课表)/
const EVENT_DETAIL = /(?:几点|什么时候|何时)(?:钟)?(?:开始|结束|上课|下课|开会|截止|有课|有会)|(?:会议?|课|考试|面试|答辩|讲座|安排|日程).{0,8}(?:在哪|哪间教室|几点|什么时候|何时|还有多久)/
const WEEK = /(?:上|下|本|这)(?:个)?(?:周|星期|礼拜)(?:末)?|周末/
const PERIOD = /凌晨|上午|早上|中午|下午|晚上|[今明][早晚]/
const DAYS = /(?:接下来|最近|未来|往后)(\d{1,2}|[一二两三四五六七八九十]{1,3})天/

export function isLocalCalendarQuestion(text: string): boolean {
  if (/提醒我|帮我记|添加日程|写入日历/.test(text)) return false
  if (REMAINING.test(text) || /有(?:课|会议?)没(?:有)?[？?。！!]*$/.test(text)) return true
  const shortQuery = text.replace(TIME_WORD_PATTERN, '').replace(WEEK, '').replace(PERIOD, '').replace(DAYS, '')
  if (/^(?:我|我的)?的?(?:下(?:一[场个项件节]|次))?(?:日程|行程|课表|课程|安排|会议|任务|待办)(?:有哪些|有什么|是什么|是啥|呢)?[？?。！!\s]*$/.test(shortQuery)) return true
  return FREE_SLOTS.test(text) || AVAILABILITY.test(text) || EVENT_DETAIL.test(text) ||
    (NEXT.test(text) && /几点|何时|什么|多久|哪[个里]|在哪|还有|是啥|查看|看看|[?？]/.test(text)) ||
    (LIST.test(text) && (TIME_WORD_PATTERN.test(text) || WEEK.test(text) || DAYS.test(text) ||
      PERIOD.test(text) || /日程|行程|安排|待办|课表|星期/.test(text)))
}

type Entry = ConversationContext['schedule'][number]
const when = (item: Entry) => item.isDeadlineOnly ? item.deadlineAt ?? item.endAt : item.startAt

export function describeDuration(ms: number): string {
  const total = Math.ceil(Math.abs(ms) / MINUTE_MS)
  const hours = Math.floor(total / 60)
  return (hours ? hours + '小时' : '') + (total % 60 || !hours ? (total % 60) + '分钟' : '')
}

function describe(item: Entry): string {
  return item.title + '（' + formatScheduleTime(item) + (item.location ? ' · ' + item.location : '') + '）'
}

// Sweep overlapping events once. A deadline is a point, not a busy interval.
function freeSlots(events: Entry[], from: number, to: number, now: number, minimum: number): string[] {
  let cursor = Math.max(from, Math.ceil(now / MINUTE_MS) * MINUTE_MS)
  const slots: string[] = []
  const append = (end: number) => {
    if (end - cursor >= minimum) {
      slots.push(formatTime(cursor) + '–' + (end === addDays(startOfDay(cursor), 1) ? '24:00' : formatTime(end)))
    }
  }
  for (const event of events) {
    if (event.endAt <= cursor) continue
    if (event.startAt >= to) break
    append(event.startAt)
    cursor = Math.max(cursor, event.endAt)
  }
  append(to)
  return slots
}

function byTopic(query: string, entries: Entry[]) {
  const named = entries.filter(item => item.title.length >= 2 && query.includes(item.title))
  if (named.length) return { entries: named }
  if (/要交|截止|到期/.test(query)) return { entries: entries.filter(item => item.isDeadlineOnly), topic: '截止事项' }
  // A title before "几点开始" or "在哪" is a constraint. Do not answer
  // a missed lookup with an unrelated event in the same time window.
  const name = query.split(/几点|什么时候|何时|在哪|还有多久/)[0]
    .replace(TIME_WORD_PATTERN, '').replace(PERIOD, '').replace(WEEK, '').replace(NEXT, '')
    .replace(/^(?:请问|请|我想知道|我的|我|那个|的|\s)+/, '').replace(/的$/, '').trim()
  if (EVENT_DETAIL.test(query) && /^[\u4e00-\u9fffA-Za-z]{2,30}$/.test(name) &&
      !/^(?:会议|日程|安排|活动|课程|上课|下课|开会|下次|考试|答辩|面试)$/.test(name)) {
    return { entries: entries.filter(item => item.title.includes(name)), name }
  }
  const topic = /考试|面试|答辩/.exec(query)?.[0]
  if (topic) return { entries: entries.filter(item => item.title.includes(topic)), topic }
  if (MEETING_QUERY.test(query)) {
    return { entries: entries.filter(item => /会|评审|讨论/.test(item.title)), topic: '会议' }
  }
  if (CLASS_QUERY.test(query)) {
    return { entries: entries.filter(item => !/考试|面试|答辩|组会|会议|评审/.test(item.title) &&
      (/课|数学|物理|化学|语文|英语|高数|线代|实验|体育/.test(item.title) ||
       /教室|教[一二三四五六七八九十\d]/.test(item.location ?? ''))), topic: '课' }
  }
  return { entries }
}

export function localCalendarReply(query: string, now: number, context?: ConversationContext): string | undefined {
  if (!isLocalCalendarQuestion(query)) return undefined
  const slots = FREE_SLOTS.test(query)
  const availability = slots || AVAILABILITY.test(query)
  const date = (TIME_WORD_PATTERN.exec(query) ?? DOT_DATE_PATTERN.exec(query))?.[0]
  const week = date ? undefined : query.match(WEEK)?.[0]
  const span = !date && !week ? DAYS.exec(query) : undefined
  const days = span && parseChineseNumber(span[1])
  if (span && (!days || days > 31)) return '请指定 1 至 31 天的查询范围。'
  const period = query.match(PERIOD)?.[0]
  const day = date ? resolveCalendarDay(date, now) : startOfDay(now)
  if (day === undefined) return '没有识别到有效日期，请核对要查询的日期。'
  const weekend = week && week.endsWith('末')
  const next = !slots && NEXT.test(query)
  const weekShift = week?.startsWith('下') ? 7 : week?.startsWith('上') ? -7 : 0
  let from = week ? addDays(startOfWeek(now), weekShift + (weekend ? 5 : 0)) : day
  const count = weekend ? 2 : week ? 7 : days ?? 1
  let to = next && !date && !week && !days && !period ? Infinity : addDays(from, count)
  let label = week || date || span?.[0] || '今天'
  const timed = clockMatches(query).length || RELATIVE_TIME_PATTERN.test(query)
  const rightNow = availability && !slots && !date && !week && !days && !period && !timed
  if (rightNow && !/现在|此刻|当前/.test(query)) return '请告诉我想查询的具体时间段。'
  if (timed && (week || span)) return '请再指定一天，例如“周三下午三点有空吗”。'
  let windows: { start: number; end: number }[] = []
  if (rightNow) {
    from = now
    to = now + 1
    label = '现在'
  } else if (timed) {
    const time = normalizeExpression(query, now)
    if (time.startAt === undefined || time.endAt === undefined) return '请核对要查询的时间段。'
    if (time.endAt <= time.startAt) return '结束时间需晚于开始时间，请核对要查询的时间段。'
    from = time.startAt
    to = time.endAt
    label = formatScheduleTime(time)
  } else if (period || (slots && count > 1)) {
    const [begin, end] = period === '凌晨' ? [0, 6] : period === '中午' ? [11, 14] :
      period === '下午' ? [12, 18] : !period ? [0, 24] : /晚/.test(period) ? [18, 24] : [6, 12]
    windows = Array.from({ length: count }, (_, i) => {
      const base = addDays(from, i)
      return { start: new Date(base).setHours(begin), end: new Date(base).setHours(end) }
    })
    if (period && !label.includes(period)) label += period
  }
  if (!windows.length) windows = [{ start: from, end: to }]

  const remaining = days || REMAINING.test(query) || /还有|剩下/.test(query)
  const matched = (context?.schedule ?? []).filter(item => {
    if (next && when(item) < now) return false
    if (remaining && (item.isDeadlineOnly ? when(item) < now : item.endAt <= now)) return false
    if (item.isDeadlineOnly && availability) return false
    return windows.some(({ start, end }) => item.isDeadlineOnly
      ? when(item) >= start && when(item) < end
      : item.startAt < end && item.endAt > start)
  }).sort((a, b) => when(a) - when(b))

  if (slots) {
    const minimum = parseDurationMs(query) ?? MINUTE_MS
    const lines = windows.flatMap(({ start, end }) => {
      const available = freeSlots(matched, start, end, now, minimum)
      const prefix = windows.length > 1 ? formatDateLabel(start) + ' ' : ''
      return available.length ? [prefix + available.join('、')] : []
    })
    return label + (lines.length ? '按已有日程，可用时段为 ' + lines.join('\n') + '。' : '没有找到符合条件的空档。')
  }
  const { entries, topic, name } = availability ? { entries: matched } : byTopic(query, matched)
  if (name && !entries.length) return '没有找到与「' + name + '」匹配的日程。'
  if (next) {
    const first = entries[0]
    return first ? '下一项是' + describe(first) + '，还有' + describeDuration(when(first) - now) + '。' : '没有找到接下来的安排。'
  }
  if (!entries.length) return label + (availability ? '，当前日程中没有找到冲突。' : '暂时没有' + (topic ?? '日程') + '。')
  const lines = entries.slice(0, 8).map((item, i) => (i + 1) + '. ' + describe(item))
  const limit = entries.length > lines.length ? '，先列出前 8 项' : ''
  if (availability) {
    const gaps = !timed && !rightNow && windows.length === 1
      ? freeSlots(entries, windows[0].start, windows[0].end, now, MINUTE_MS) : []
    const extra = gaps.length ? '\n剩余空档为 ' + gaps.join('、') + '。' : ''
    return label + '已有 ' + entries.length + ' 项安排' + limit + '。\n' + lines.join('\n') + extra
  }
  const unit = topic === '课' ? '节课' : topic === '会议' ? '场会议' : '项安排'
  return label + '共有 ' + entries.length + ' ' + unit + limit + '：\n' + lines.join('\n')
}
