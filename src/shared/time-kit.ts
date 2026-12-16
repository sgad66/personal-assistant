// 时间与自然周工具（纯函数，可单测）
// 约定：所有入参/出参为 epoch 毫秒，按设备本地时区解释

export const MINUTE_MS = 60_000
export const HOUR_MS = 3_600_000
export const DAY_MS = 86_400_000
export const REMINDER_LEAD_MS = 10 * MINUTE_MS
export const DEFAULT_DURATION_MS = HOUR_MS

export interface TimeInterval {
  startAt: number
  endAt: number
}

function toDate(ts: number): Date {
  return new Date(ts)
}

export function startOfDay(ts: number): number {
  const d = toDate(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function startOfWeek(ts: number): number {
  const d = toDate(startOfDay(ts))
  const day = d.getDay() // 0 周日
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function getWeekStart(ts: number): number {
  return startOfWeek(ts)
}

export function addDays(ts: number, days: number): number {
  const d = toDate(ts)
  d.setDate(d.getDate() + days)
  return d.getTime()
}

export function addWeeks(ts: number, weeks: number): number {
  return addDays(ts, weeks * 7)
}

export function getWeekDays(weekStart: number): number[] {
  const base = startOfWeek(weekStart)
  return Array.from({ length: 7 }, (_unused, index) => addDays(base, index))
}

export function weekEndExclusive(weekStart: number): number {
  return addDays(startOfWeek(weekStart), 7)
}

export function isToday(ts: number, now = Date.now()): boolean {
  return startOfDay(ts) === startOfDay(now)
}

export function isSameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b)
}

export function truncateToMinute(ts: number): number {
  return Math.floor(ts / MINUTE_MS) * MINUTE_MS
}

export function formatTime(ts: number): string {
  const d = toDate(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function formatRange(startAt: number, endAt?: number): string {
  if (endAt === undefined) return formatTime(startAt)
  return `${formatTime(startAt)}-${formatTime(endAt)}`
}

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function formatDateLabel(ts: number): string {
  const d = toDate(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAY_CN[d.getDay()]}`
}

/** 对话中的截止点与占位时段含义不同。跨天时同时展示两端的日期。 */
export function formatScheduleTime(item: {
  readonly startAt?: number
  readonly endAt?: number
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
}): string {
  const { startAt, endAt, isDeadlineOnly, deadlineAt } = item
  if (isDeadlineOnly) {
    const at = deadlineAt ?? endAt ?? startAt
    return at === undefined ? '截止时间待定' : `截止 ${formatDateLabel(at)} ${formatTime(at)}`
  }
  if (startAt === undefined) return '时间待定'
  if (endAt === undefined || isSameDay(startAt, endAt)) {
    return `${formatDateLabel(startAt)} ${formatRange(startAt, endAt)}`
  }
  return `${formatDateLabel(startAt)} ${formatTime(startAt)} 至 ${formatDateLabel(endAt)} ${formatTime(endAt)}`
}

export function formatDateShort(ts: number): string {
  const d = toDate(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export function formatLocalDate(ts: number): string {
  const d = toDate(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function ratioOfDay(ts: number): number {
  const dayStart = startOfDay(ts)
  return (ts - dayStart) / DAY_MS
}

export function overlapsWith(a: TimeInterval, b: TimeInterval): boolean {
  return a.startAt < b.endAt && b.startAt < a.endAt
}

export function touchesOnly(a: TimeInterval, b: TimeInterval): boolean {
  return a.endAt === b.startAt || b.endAt === a.startAt
}

export function spansMultipleDays(interval: TimeInterval): boolean {
  return startOfDay(interval.startAt) !== startOfDay(interval.endAt)
}

export function isExpired(startAt: number, now = Date.now()): boolean {
  return startAt <= now
}

export interface ParsedTimeExpression {
  readonly dateFound: boolean
  readonly timeFound: boolean
  readonly durationFound: boolean
  readonly startAt?: number
  readonly endAt?: number
  readonly explicitEnd: boolean
  readonly isDeadline?: boolean
  readonly deadlineAt?: number
}

const CN_DIGITS: Readonly<Record<string, number>> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9
}

export function parseChineseNumber(raw: string): number | undefined {
  const text = raw.trim()
  if (text.length === 0) return undefined
  if (/^\d+$/.test(text)) return Number(text)
  if (/^[零〇][一二三四五六七八九]$/.test(text)) return CN_DIGITS[text[1]]
  if (text === '十') return 10
  if (text === '半') return 0.5
  const tenIndex = text.indexOf('十')
  if (tenIndex >= 0) {
    const prefix = text.slice(0, tenIndex)
    const suffix = text.slice(tenIndex + 1)
    const tens = prefix.length === 0 ? 1 : CN_DIGITS[prefix]
    const ones = suffix.length === 0 ? 0 : CN_DIGITS[suffix]
    if (tens === undefined || ones === undefined) return undefined
    return tens * 10 + ones
  }
  const single = CN_DIGITS[text]
  return single
}

const WEEKDAY_MAP: Readonly<Record<string, number>> = {
  一: 0,
  二: 1,
  三: 2,
  四: 3,
  五: 4,
  六: 5,
  日: 6,
  天: 6
}

interface DateHint {
  dayStart: number
  found: boolean
}

// Match spoken dates only in calendar positions. In particular 周三、教三 and
// 一号楼 are not date numbers. Keep the original OCR/transcript for evidence.
function normalizeSpokenDates(text: string): string {
  return text
    .replace(/[零〇一二三四五六七八九]{4}(?=年)/g, year => [...year].map(d => CN_DIGITS[d]).join(''))
    .replace(/(?<![周拜期第])([一二两三四五六七八九十]{1,3})(?=月[零〇一二两三四五六七八九十\d])/g,
      value => String(parseChineseNumber(value) ?? value))
    .replace(/(?<![周拜期第])([零〇一二两三四五六七八九十]{1,3})(?=[号日](?![楼线座桌位窗口病房程常游]|三餐|之计|用品|活动))/g,
      value => String(parseChineseNumber(value) ?? value))
}

/** Normalize only time-related typography. Leave labels, links and note text intact. */
export function normalizeTimeText(text: string): string {
  return normalizeSpokenDates(text)
    .replace(/[０-９－／．]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/(?<=[零一二两三四五六七八九十\d])点钟/g, '点')
    .replace(/(?<=[点时])[13](?=刻)|(?<!\d)[13](?=刻钟)/g, value => value === '1' ? '一' : '三')
    .replace(/(?<=[点时][一三]刻)钟/g, '')
    .replace(/(\d)[ \t　]*(年|月)[ \t　]*(?=\d)/g, '$1$2')
    .replace(/(\d)[ \t　]+([日号])/g, '$1$2')
    .replace(/(?<!\d)(1[0-2]|0?[1-9])(?:[:：]([0-5]\d))?[ \t]*([ap])\.?m\.?(?![a-z])/gi,
      (_, h: string, m: string | undefined, part: string) =>
        String(Number(h) % 12 + (part.toLowerCase() === 'p' ? 12 : 0)) + ':' + (m ?? '00'))
    .replace(/(?<![今明])[早晚](?=[ \t]*(?:[\d一二两三四五六七八九十]{1,3}[点时]|[0-2]?\d[:：]))/g, part => part + '上')
    .replace(/(?<![今明])早八(?![点时\d])/g, '早上八点')
    .replace(/(?<![\d/.:：-])(?<![周拜期])([一二两三四五六七八九十\d]{1,2})\s*([-~～—–至到])\s*(?=[一二两三四五六七八九十\d]{1,2}\s*[点时])/g, '$1点$2')
}

export const SHORT_NUMERIC_DATE = /(?<![\da-zA-Z./-])(?<!\d[:：])(\d{1,2})[/-](\d{1,2})(?![\d.:：/-]|[点时页面室元米]|分钟|小时|号楼)/

// Choose the year before building the Date. February 29 would otherwise roll to March 1.
function monthDayDate(month: number, day: number, referenceTime: number, year?: number): Date {
  const ref = new Date(referenceTime)
  const past = month - 1 < ref.getMonth() || (month - 1 === ref.getMonth() && day < ref.getDate())
  return new Date(year ?? ref.getFullYear() + Number(past), month - 1, day)
}

export function invalidCalendarDate(text: string, referenceTime: number): string | undefined {
  const bare = /(?<![\d月])(?:(下(?:个)?月)\s*)?(\d{1,2})[日号](?![\d楼线座桌位窗口病房])/.exec(text)
  if (bare) {
    const day = Number(bare[2])
    const ref = new Date(referenceTime)
    if (day < 1 || day > 31 || (bare[1] && day > new Date(ref.getFullYear(), ref.getMonth() + 2, 0).getDate())) return bare[0]
  }
  for (const date of text.matchAll(/(?<!\d)(?:(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})|(\d{1,2})月(\d{1,2}))(?!\d)[日号]?/g)) {
    const month = Number(date[2] ?? date[4])
    const day = Number(date[3] ?? date[5])
    const target = monthDayDate(month, day, referenceTime, date[1] ? Number(date[1]) : undefined)
    if (target.getMonth() !== month - 1 || target.getDate() !== day) return date[0]
  }
  for (const pattern of [SHORT_NUMERIC_DATE, DOT_DATE_PATTERN]) {
    const date = pattern.exec(text)
    if (!date) continue
    const month = Number(date[1])
    const day = Number(date[2])
    const target = monthDayDate(month, day, referenceTime)
    if (target.getMonth() !== month - 1 || target.getDate() !== day) return date[0]
  }
  return undefined
}

/** Date#setHours and new Date(y,m,d) otherwise silently carry invalid values forward. */
export function hasInvalidTime(text: string, referenceTime: number): boolean {
  if (invalidCalendarDate(text, referenceTime)) return true
  for (const match of text.matchAll(/(?<!\d)(\d{1,2})\s*[:：]\s*(\d{2})(?!\d)/g)) {
    if (Number(match[1]) > 24 || Number(match[2]) > 59 || (Number(match[1]) === 24 && Number(match[2]) !== 0)) return true
  }
  for (const match of text.matchAll(new RegExp(CN_CLOCK.source, 'g'))) {
    const hour = parseChineseNumber(match[2])
    const minute = clockMinutes(match[3])
    if (hour !== undefined && (hour > 24 || (hour === 24 && (minute ?? 0) > 0))) return true
    if (minute !== undefined && minute > 59) return true
  }
  return false
}

const DEADLINE_CUE_RE =
  /(?:之前(?!的)|(?<!提)前(?:完成|提交|填写|交|报名|打卡|确认|回复)|截止|截稿|截至|(?<![a-z])ddl(?![a-z])|deadline)/i
const DATE_BEFORE_RE =
  /(?:\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{1,2}\s*[日号]|(?:本|这|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|明天|明日|后天|大后天)\s*以?前(?!往|进|台|后|面|线|景|端|的)/

export function isDeadlineExpression(text: string): boolean {
  return DEADLINE_CUE_RE.test(text) || DATE_BEFORE_RE.test(text) ||
    /(?:[:：][0-5]\d|[点时](?:半|一刻|三刻)?|分)\s*以?前(?!往|进|台|后|面|线|景|端|的)/.test(text)
}

/** The calendar date itself, without scheduling a reminder or advancing past hours. */
export function resolveCalendarDay(text: string, referenceTime: number): number | undefined {
  const normalized = normalizeTimeText(text)
  if (hasInvalidTime(normalized, referenceTime)) return undefined
  const hint = resolveDateHint(normalized, referenceTime)
  return hint.found ? hint.dayStart : undefined
}

function resolveDateHint(text: string, referenceTime: number): DateHint {
  const ref = toDate(referenceTime)
  const todayStart = startOfDay(referenceTime)

  const absolute = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?/.exec(text)
  if (absolute) {
    const d = new Date(Number(absolute[1]), Number(absolute[2]) - 1, Number(absolute[3]))
    d.setHours(0, 0, 0, 0)
    return { dayStart: d.getTime(), found: true }
  }

  const monthDay = /(\d{1,2})月(\d{1,2})[日号]?/.exec(text)
  if (monthDay) {
    const d = monthDayDate(Number(monthDay[1]), Number(monthDay[2]), referenceTime)
    return { dayStart: d.getTime(), found: true }
  }

  const relativeDays = /(?<![\d一二两三四五六七八九十])(\d{1,4}|[一二两三四五六七八九十]{1,3})\s*天后/.exec(text)
  const days = relativeDays ? parseChineseNumber(relativeDays[1]) : undefined
  if (days !== undefined) return { dayStart: addDays(todayStart, days), found: true }

  const dotted = DOT_DATE_PATTERN.exec(text)
  if (dotted) {
    const date = monthDayDate(Number(dotted[1]), Number(dotted[2]), referenceTime)
    return { dayStart: date.getTime(), found: true }
  }

  const bareDay = /(?<!\d)(下(?:个)?月\s*)?(\d{1,2})\s*[日号](?![\d楼线座桌位窗口病房])/.exec(text)
  if (bareDay) {
    const day = Number(bareDay[2])
    if (day >= 1 && day <= 31) {
      const startMonth = ref.getMonth() + (bareDay[1] ? 1 : 0)
      for (let month = startMonth; month <= startMonth + (bareDay[1] ? 0 : 2); month++) {
        const date = new Date(ref.getFullYear(), month, day)
        if (date.getMonth() === month % 12 && date.getTime() >= todayStart) {
          return { dayStart: date.getTime(), found: true }
        }
      }
    }
  }

  if (/大后天/.test(text)) return { dayStart: addDays(todayStart, 3), found: true }
  if (/后天/.test(text)) return { dayStart: addDays(todayStart, 2), found: true }
  if (/明天|明日|明早|明晚/.test(text)) return { dayStart: addDays(todayStart, 1), found: true }
  if (/今天|今日|今晚|今早/.test(text)) return { dayStart: todayStart, found: true }
  if (/昨天|昨日/.test(text)) return { dayStart: addDays(todayStart, -1), found: true }
  if (/本?月底/.test(text)) {
    const endOfMonth = new Date(ref.getFullYear(), ref.getMonth() + 1, 0, 0, 0, 0, 0)
    return { dayStart: endOfMonth.getTime(), found: true }
  }

  const numeric = SHORT_NUMERIC_DATE.exec(text)
  if (numeric) {
    const date = monthDayDate(Number(numeric[1]), Number(numeric[2]), referenceTime)
    return { dayStart: date.getTime(), found: true }
  }

  const week = /(上|下|本|这)个?(?:周|星期|礼拜)([一二三四五六日天])/.exec(text)
  if (week) {
    const target = WEEKDAY_MAP[week[2]]
    if (target !== undefined) {
      const offset = week[1] === '上' ? -7 : week[1] === '下' ? 7 : 0
      return { dayStart: addDays(startOfWeek(referenceTime), offset + target), found: true }
    }
  }

  const bareWeek = /(?:周|星期|礼拜)([一二三四五六日天])/.exec(text)
  if (bareWeek) {
    const target = WEEKDAY_MAP[bareWeek[1]]
    if (target !== undefined) {
      let candidate = addDays(startOfWeek(referenceTime), target)
      if (candidate < todayStart) candidate = addDays(candidate, 7)
      return { dayStart: candidate, found: true }
    }
  }

  return { dayStart: todayStart, found: false }
}

interface TimeHint {
  hour: number
  minute: number
  found: boolean
  explicit: boolean
}

const PERIOD_DEFAULTS: Readonly<Record<string, number>> = {
  凌晨: 6,
  早上: 9,
  早晨: 9,
  上午: 9,
  中午: 12,
  下午: 15,
  傍晚: 18,
  晚上: 20,
  夜里: 21,
  晚间: 20
}

const PERIOD_SOURCE = '凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间|今早|明早|今晚|明晚'
const PERIOD_PATTERN = new RegExp(PERIOD_SOURCE)
const DOT_NUMBER_SOURCE = String.raw`(?<![\d.¥￥$vV])\d{1,2}\s*[.．。]\s*[0-5]\d(?![\d.]|\s*(?:个)?(?:小时|钟头|分钟|年|月|日|号|元|块|版本?|kg|斤|米|km|[%％]))`
const DOT_CLOCK_PATTERN = new RegExp(DOT_NUMBER_SOURCE, 'i')
export const DOT_DATE_PATTERN = /(?<![\d.¥￥$vV])(?<![上下中]午\s*)(?<![早晚]上\s*)(?<![今明][早晚]\s*)(?<!凌晨\s*)(1[0-2]|0?[1-9])[.．](3[01]|[12]\d|0?[1-9])(?!\d)(?=\s*(?:前(?:提交|完成|交)|截止|截至)|\s+(?:(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)\s*)?(?:\d{1,2}[:：]|[一二两三四五六七八九十\d]{1,3}[点时時]))/i
const CN_HOUR = String.raw`(?<![周拜期])[零一二两三四五六七八九十\d]{1,3}`
const CN_MINUTE = String.raw`半|一刻|三刻|整|[零一二两三四五六七八九十\d]{1,3}(?![零一二两三四五六七八九十\d]|\s*(?:分钟|小时|钟头|元|块|起|共|楼|层|号|人|个|场|对一|定|教室|会议室|室|房))\s*分?`
const CN_SEPARATOR = String.raw`\s*(?:点|時|时(?!间|钟))\s*`
const CN_CLOCK_SOURCE = CN_HOUR + CN_SEPARATOR + '(?:' + CN_MINUTE + ')?'
const CN_CLOCK = new RegExp('(?:(' + PERIOD_SOURCE + ')\\s*)?(' + CN_HOUR + ')' + CN_SEPARATOR + '(' + CN_MINUTE + ')?')
const MINUTE_ALIASES: Readonly<Record<string, number>> = { 半: 30, 一刻: 15, 三刻: 45, 整: 0 }
function clockMinutes(raw = '0'): number | undefined {
  const minutes = raw.replace(/分$/, '').trim()
  return MINUTE_ALIASES[minutes] ?? parseChineseNumber(minutes)
}
export const CLOCK_SOURCE = String.raw`(?:(?:${PERIOD_SOURCE})\s*)?(?:(?<!\d)(?:[01]?\d|2[0-3])\s*[:：]\s*[0-5]\d(?!\d)|24\s*[:：]\s*00(?!\d)|${DOT_NUMBER_SOURCE}|${CN_CLOCK_SOURCE})`
const RANGE_END_DATE = String.raw`(?:次日|第二天|明天|明日|后天|今天|今日|(?:本|这|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|\d{1,2}月\d{1,2}[日号]?|\d{1,2}[日号])`
const RANGE_DATE_PATTERN = new RegExp(RANGE_END_DATE)
const CLOCK_RANGE_PATTERN = new RegExp(String.raw`(${CLOCK_SOURCE})\s*(到|至|~|～|—|–|-)\s*((?:${RANGE_END_DATE}\s*)?${CLOCK_SOURCE})`, 'i')

export function clockRange(text: string): { start: string; end: string; index: number; endIndex: number } | undefined {
  const masked = maskNonClockDots(text)
  const match = CLOCK_RANGE_PATTERN.exec(masked)
  if (!match) return undefined
  return {
    start: text.slice(match.index, match.index + match[1].length).trim(),
    end: text.slice(match.index + match[0].length - match[3].length, match.index + match[0].length).trim(),
    index: match.index,
    endIndex: match.index + match[0].length
  }
}

export function clockMatches(text: string) {
  return Array.from(maskNonClockDots(text).matchAll(new RegExp(CLOCK_SOURCE, 'gi')))
}

function normalizedPeriod(text: string): string | undefined {
  const period = PERIOD_PATTERN.exec(text)?.[0]
  if (period === '今早' || period === '明早') return '早上'
  if (period === '今晚' || period === '明晚') return '晚上'
  return period
}

function applyPeriod(hour: number, period?: string): number {
  if (period === undefined) return hour
  if (hour === 12 && period === '凌晨') return 0
  if (hour === 12 && /^(晚上|夜里|晚间)$/.test(period)) return 24
  if (period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里' || period === '晚间') {
    return hour < 12 ? hour + 12 : hour
  }
  if (period === '中午') return hour < 12 ? hour + 12 : hour
  return hour
}

function maskNonClockDots(text: string): string {
  return text
    .replace(new RegExp(DOT_DATE_PATTERN.source, 'gi'), m => ' '.repeat(m.length))
    .replace(/(?:[¥￥$]|[vV](?=\d))\s*\d+(?:[.．]\d+)+|\d+(?:[.．]\d+)+(?:\s*(?:元|块|版本?|kg|斤|公里|千米|米|km|[%％]))/gi, m => ' '.repeat(m.length))
    .replace(/\d{4}\.\d{1,2}\.\d{1,2}/g, (m) => ' '.repeat(m.length))
    .replace(/\d+(?:\.\d+)?\s*(?:个)?\s*(?:小时|钟头)/g, (m) => ' '.repeat(m.length))
}

function resolveTimeHint(text: string): TimeHint {
  const period = normalizedPeriod(text)

  const colon = /(?<!\d)(\d{1,2})\s*[:：]\s*([0-5]\d)(?!\d)/.exec(text)
  if (colon) {
    const rawHour = Number(colon[1])
    const rawMinute = Number(colon[2])
    if (rawHour >= 0 && (rawHour <= 23 || (rawHour === 24 && rawMinute === 0)) && rawMinute >= 0 && rawMinute <= 59) {
      const hour = applyPeriod(rawHour, period)
      return { hour, minute: rawMinute, found: true, explicit: true }
    }
  }

  const maskedForDots = maskNonClockDots(text)
  const dotClock = DOT_CLOCK_PATTERN.exec(maskedForDots)
  if (dotClock) {
    const [rawHour, rawMinute] = dotClock[0].split(/[.．。]/).map(Number)
    if (rawHour >= 0 && rawHour <= 23 && rawMinute >= 0 && rawMinute <= 59) {
      let hour = applyPeriod(rawHour, period)
      if (period === undefined && rawHour >= 1 && rawHour <= 6) hour = rawHour + 12
      return { hour, minute: rawMinute, found: true, explicit: true }
    }
  }

  const cnTime = CN_CLOCK.exec(text)
  if (cnTime) {
    const period = normalizedPeriod(cnTime[1] ?? '') ?? normalizedPeriod(text.slice(0, cnTime.index))
    const rawHour = parseChineseNumber(cnTime[2])
    if (rawHour !== undefined && rawHour <= 24) {
      const rawMinute = clockMinutes(cnTime[3])
      let hour = applyPeriod(rawHour, period)
      if (period === undefined && rawHour >= 1 && rawHour <= 6) hour = rawHour + 12
      return {
        hour,
        minute: rawMinute ?? 0,
        found: true,
        explicit: true
      }
    }
  }

  const periodOnly = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间|明早|明晚|今早|今晚)/.exec(text)
  if (periodOnly) {
    const key = periodOnly[1] === '明早' || periodOnly[1] === '今早'
      ? '早上'
      : periodOnly[1] === '明晚' || periodOnly[1] === '今晚'
        ? '晚上'
        : periodOnly[1]
    const hour = PERIOD_DEFAULTS[key]
    if (hour !== undefined) {
      return { hour, minute: 0, found: true, explicit: true }
    }
  }

  return { hour: 0, minute: 0, found: false, explicit: false }
}

export function parseDurationMs(text: string): number | undefined {
  // Lead time describes the reminder or arrival, never the length of the event.
  text = text.replace(/提前\s*(?:\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*个?半?\s*(?:小时|钟头|分钟)(?:\s*\d+\s*分(?:钟)?)?/g, ' ')
  const compound =
    /(\d+|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:小时|钟头)\s*(\d+|[一二两三四五六七八九十]{1,3})\s*分(?:钟)?/.exec(
      text
    )
  if (compound) {
    const hours = parseChineseNumber(compound[1])
    const minutes = parseChineseNumber(compound[2])
    if (hours !== undefined && minutes !== undefined && (hours > 0 || minutes > 0)) {
      return hours * HOUR_MS + minutes * MINUTE_MS
    }
  }

  const halfAfterHour = /(\d+|[一二两三四五六七八九十]{1,2})\s*个?\s*(?:半\s*(?:小时|钟头)|(?:小时|钟头)半)/.exec(text)
  if (halfAfterHour) {
    const hours = parseChineseNumber(halfAfterHour[1])
    if (hours !== undefined && hours > 0) {
      return Math.round((hours + 0.5) * HOUR_MS)
    }
  }

  const hourMatch = /(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,2})\s*(?:个)?\s*(?:小时|钟头)/.exec(text)
  if (hourMatch) {
    if (hourMatch[1] === '半') return 30 * MINUTE_MS
    const numeric = /^\d+(?:\.\d+)?$/.test(hourMatch[1]) ? Number(hourMatch[1]) : parseChineseNumber(hourMatch[1])
    if (numeric !== undefined && numeric > 0) {
      return Math.round(numeric * HOUR_MS)
    }
  }

  const periodClass = /(\d+|[一二两三四五六七八九十]{1,2})\s*节(?:大|小)?课?/.exec(text)
  if (periodClass && !/第\s*(?:\d+|[一二两三四五六七八九十]{1,2})\s*节/.test(text.slice(Math.max(0, periodClass.index - 2), periodClass.index + periodClass[0].length))) {
    const count = parseChineseNumber(periodClass[1])
    if (count !== undefined && count > 0 && count <= 8) {
      return count * 45 * MINUTE_MS
    }
  }

  const minuteMatch = /(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*分钟/.exec(text)
  if (minuteMatch) {
    const minutes = minuteMatch[1].includes('.') ? Number(minuteMatch[1]) : parseChineseNumber(minuteMatch[1])
    if (minutes !== undefined && minutes > 0) {
      return Math.round(minutes * MINUTE_MS)
    }
  }

  if (/三刻钟/.test(text)) return 45 * MINUTE_MS
  if (/一刻钟/.test(text)) return 15 * MINUTE_MS

  return undefined
}

function resolveDurationMs(text: string): number | undefined {
  return parseDurationMs(text)
}

export function resolveDeadlineDayStart(
  dayStart: number,
  referenceTime: number,
  scheduleDayBefore: boolean
): number {
  const dayBeforeAt9 = new Date(addDays(dayStart, -1))
  dayBeforeAt9.setHours(9, 0, 0, 0)
  if (scheduleDayBefore && dayBeforeAt9.getTime() > referenceTime) {
    return truncateToMinute(dayBeforeAt9.getTime())
  }
  const dayAt9 = new Date(dayStart)
  dayAt9.setHours(9, 0, 0, 0)
  if (dayAt9.getTime() > referenceTime) {
    return truncateToMinute(dayAt9.getTime())
  }
  const dayAt18 = new Date(dayStart)
  dayAt18.setHours(18, 0, 0, 0)
  if (dayAt18.getTime() > referenceTime) {
    return truncateToMinute(dayAt18.getTime())
  }
  return truncateToMinute(referenceTime + 30 * MINUTE_MS)
}

export function resolveDateOnlyFallback(
  text: string,
  referenceTime: number,
  preferDayBefore = false
): { readonly startAt: number; readonly endAt: number } | undefined {
  text = normalizeTimeText(text)
  if (hasInvalidTime(text, referenceTime)) return undefined
  const hint = resolveDateHint(text, referenceTime)
  if (!hint.found) return undefined
  const startAt = resolveDeadlineDayStart(hint.dayStart, referenceTime, preferDayBefore || isDeadlineExpression(text))
  return {
    startAt,
    endAt: truncateToMinute(startAt + DEFAULT_DURATION_MS)
  }
}

export function resolveDeadlineAt(text: string, referenceTime: number): number | undefined {
  text = normalizeTimeText(text)
  if (hasInvalidTime(text, referenceTime)) return undefined
  const startFragment = extractStartFragment(text)
  const dateHint = resolveDateHint(startFragment, referenceTime)
  const timeHint = resolveTimeHint(startFragment)
  if (timeHint.found) {
    const hour = timeHint.hour === 24 ? 23 : timeHint.hour
    const minute = timeHint.hour === 24 ? 59 : timeHint.minute
    if (dateHint.found) {
      const d = new Date(dateHint.dayStart)
      d.setHours(hour, minute, 0, 0)
      return truncateToMinute(d.getTime())
    }
    let at = combineTodayWithTime(referenceTime, hour, minute)
    if (at < truncateToMinute(referenceTime)) {
      at = addDays(at, 1)
    }
    return truncateToMinute(at)
  }
  if (dateHint.found) {
    const d = new Date(dateHint.dayStart)
    d.setHours(23, 59, 0, 0)
    return truncateToMinute(d.getTime())
  }
  return undefined
}

// Use the same duration parser for “过一个半小时” and “一个半小时之后”.
// Match the entire offset so it is not reused as the length of the event.
const OFFSET_AMOUNT = '(?:\\d{1,6}(?:\\.\\d{1,4})?|[一二两三四五六七八九十]{1,3})'
export const OFFSET_DURATION_SOURCE = '(?:' + OFFSET_AMOUNT + '\\s*个?\\s*(?:小时|钟头)\\s*' + OFFSET_AMOUNT + '\\s*分钟?|' +
  OFFSET_AMOUNT + '\\s*个?\\s*(?:半\\s*(?:小时|钟头)|(?:小时|钟头)半)|' +
  '(?:' + OFFSET_AMOUNT + '|半)\\s*个?\\s*(?:小时|钟头|分钟)|[一三]刻钟)'
export const RELATIVE_TIME_PATTERN = new RegExp(
  '(?:(?<![超经通])(?:再)?过\\s*' + OFFSET_DURATION_SOURCE + '(?:\\s*[之以]?后)?|' + OFFSET_DURATION_SOURCE + '\\s*[之以]?后)'
)

export function resolveRelativeOffsetMs(text: string): number | undefined {
  const matched = RELATIVE_TIME_PATTERN.exec(text)
  if (!matched) return undefined
  const offset = parseDurationMs(matched[0])
  return offset !== undefined && Number.isSafeInteger(offset) ? offset : undefined
}

export function normalizeExpression(text: string, referenceTime: number): ParsedTimeExpression {
  text = normalizeTimeText(text)
  if (hasInvalidTime(text, referenceTime)) {
    return { dateFound: false, timeFound: false, explicitEnd: false, durationFound: false }
  }
  const relativeOffset = resolveRelativeOffsetMs(text)
  if (relativeOffset !== undefined) {
    const startAt = truncateToMinute(referenceTime + relativeOffset)
    const duration = resolveDurationMs(text.replace(RELATIVE_TIME_PATTERN, ' '))
    const endAt = truncateToMinute(startAt + (duration ?? DEFAULT_DURATION_MS))
    return {
      dateFound: true,
      timeFound: true,
      durationFound: duration !== undefined,
      startAt,
      endAt,
      explicitEnd: false
    }
  }

  const startFragment = extractStartFragment(text)
  const dateHint = resolveDateHint(startFragment, referenceTime)
  const timeHint = resolveTimeHint(startFragment)
  const duration = resolveDurationMs(text)
  const deadlineFlag = isDeadlineExpression(text)

  if (!timeHint.found) {
    if (dateHint.found && deadlineFlag) {
      const startAt = resolveDeadlineDayStart(dateHint.dayStart, referenceTime, true)
      const endAt = truncateToMinute(startAt + (duration ?? DEFAULT_DURATION_MS))
      const deadlineAt = resolveDeadlineAt(text, referenceTime)
      return {
        dateFound: true,
        timeFound: true,
        durationFound: duration !== undefined,
        startAt,
        endAt,
        explicitEnd: false,
        isDeadline: true,
        ...(deadlineAt !== undefined ? { deadlineAt } : {})
      }
    }
    return {
      dateFound: dateHint.found,
      timeFound: false,
      durationFound: duration !== undefined,
      explicitEnd: false
    }
  }

  const startDate = new Date(dateHint.dayStart)
  startDate.setHours(timeHint.hour, timeHint.minute, 0, 0)
  let startAt = truncateToMinute(
    dateHint.found ? startDate.getTime() : combineTodayWithTime(referenceTime, timeHint.hour, timeHint.minute)
  )

  if (!dateHint.found) {
    const reference = truncateToMinute(referenceTime)
    if (startAt < reference) {
      startAt = truncateToMinute(addDays(startAt, 1))
    }
  }

  const endFragment = extractEndFragment(text)
  const startPeriod = normalizedPeriod(startFragment)
  const morningRange = startPeriod && /^(上午|早上|早晨|凌晨)$/.test(startPeriod) &&
    endFragment && !normalizedPeriod(endFragment) && !RANGE_DATE_PATTERN.test(endFragment)
  const endTimeHint = endFragment ? resolveTimeHint(morningRange ? startPeriod + endFragment : endFragment) : undefined
  let explicitEndHint = endTimeHint?.found
    ? { hour: endTimeHint.hour, minute: endTimeHint.minute }
    : undefined
  if (explicitEndHint && endFragment && !normalizedPeriod(endFragment)) {
    if (startPeriod && explicitEndHint.hour < 12) {
      const shifted = applyPeriod(explicitEndHint.hour, startPeriod)
      if (shifted > timeHint.hour || (shifted === timeHint.hour && explicitEndHint.minute > timeHint.minute)) {
        explicitEndHint = { hour: shifted, minute: explicitEndHint.minute }
      }
    }
  }
  if (explicitEndHint) {
    const bareWeekdayEnd = endFragment !== undefined && hasBareWeekday(endFragment)
    const endDateHint = endFragment
      ? resolveDateHint(endFragment, bareWeekdayEnd ? startAt : referenceTime)
      : { dayStart: 0, found: false }
    const endHasExplicitDate =
      endFragment !== undefined &&
      endDateHint.found &&
      /(明天|明日|后天|大后天|今天|今日|昨天|周|星期|礼拜|月|日|号|\d{4}[-/])/.test(endFragment)
    const afterMidnight = timeHint.hour >= 18 && /凌晨/.test(endFragment ?? '') && explicitEndHint.hour < 12
    const baseDay = endHasExplicitDate ? endDateHint.dayStart :
      afterMidnight || /次日|第二天/.test(endFragment ?? '') ? addDays(startOfDay(startAt), 1) : startOfDay(startAt)
    const endDate = new Date(baseDay)
    endDate.setHours(explicitEndHint.hour, explicitEndHint.minute, 0, 0)
    const endAt = truncateToMinute(endDate.getTime())
    return {
      dateFound: dateHint.found,
      timeFound: true,
      durationFound: duration !== undefined,
      startAt,
      endAt,
      explicitEnd: true
    }
  }

  if (deadlineFlag && timeHint.hour === 24) startAt -= MINUTE_MS
  const endAt = startAt + (duration ?? DEFAULT_DURATION_MS)
  return {
    dateFound: dateHint.found,
    timeFound: true,
    durationFound: duration !== undefined,
    startAt,
    endAt: truncateToMinute(endAt),
    explicitEnd: false,
    ...(deadlineFlag ? { isDeadline: true, deadlineAt: startAt } : {})
  }
}

const TRAILING_END_CLOCK_RE =
  /[，,、;；\s]+(?:到|至)?\s*((?:(?:次日|第二天|明天|明日|后天)\s*)?(?:(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)\s*)?(?:\d{1,2}\s*[:：.．。]\s*[0-5]\d|[零一二两三四五六七八九十\d]{1,3}\s*[点時时]\s*(?:半|一刻|三刻|[零一二两三四五六七八九十\d]{1,2}\s*分?)?)\s*(?:下课|结束|下班|散场|放学|完毕))/

function findTrailingEndMarker(text: string): { index: number; fragment: string } | undefined {
  const match = TRAILING_END_CLOCK_RE.exec(text)
  if (!match || match.index <= 0) return undefined
  const before = text.slice(0, match.index)
  if (!resolveTimeHint(before).found) return undefined
  return { index: match.index, fragment: match[1].trim() }
}

export function extractEndFragment(text: string): string | undefined {
  return clockRange(text)?.end ?? findTrailingEndMarker(text)?.fragment
}

function extractStartFragment(text: string): string {
  const range = clockRange(text)
  if (range) return text.slice(0, range.index) + range.start
  const trailingEnd = findTrailingEndMarker(text)
  return trailingEnd ? text.slice(0, trailingEnd.index).trim() : text
}

function hasBareWeekday(text: string): boolean {
  if (/(?:本|这|下|上)(?:个)?(?:周|星期|礼拜)/.test(text)) return false
  return /(?:周|星期|礼拜)[一二三四五六日天]/.test(text)
}

function combineTodayWithTime(referenceTime: number, hour: number, minute: number): number {
  const d = new Date(startOfDay(referenceTime))
  d.setHours(hour, minute, 0, 0)
  return d.getTime()
}

export function describeRemaining(startAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((startAt - now) / MINUTE_MS))
}
