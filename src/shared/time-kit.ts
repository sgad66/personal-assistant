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

const DEADLINE_CUE_RE =
  /(?:之前|前完成|前提交|前填写|前交|前报名|前打卡|前确认|前回复|截止|截稿|截至|ddl|deadline)/i
const DATE_BEFORE_RE =
  /(?:\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{1,2}\s*[日号]|(?:本|这|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|明天|明日|后天|大后天)\s*前/

export function isDeadlineExpression(text: string): boolean {
  return DEADLINE_CUE_RE.test(text) || DATE_BEFORE_RE.test(text)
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
    const d = new Date(ref.getFullYear(), Number(monthDay[1]) - 1, Number(monthDay[2]))
    d.setHours(0, 0, 0, 0)
    if (d.getTime() < todayStart) {
      d.setFullYear(d.getFullYear() + 1)
    }
    return { dayStart: d.getTime(), found: true }
  }

  const bareDay =
    /(?<!\d)(\d{1,2})\s*[日号](?=\s*(?:之前|前|截止|截稿|截至|上午|早上|早晨|中午|下午|傍晚|晚上|夜里|晚间|\d{1,2}\s*[:：.．。点时]))/.exec(
      text
    )
  if (bareDay) {
    const day = Number(bareDay[1])
    if (day >= 1 && day <= 31) {
      let d = new Date(ref.getFullYear(), ref.getMonth(), day, 0, 0, 0, 0)
      if (d.getTime() < todayStart) {
        d = new Date(ref.getFullYear(), ref.getMonth() + 1, day, 0, 0, 0, 0)
      }
      return { dayStart: d.getTime(), found: true }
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

  const slashDate = /(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/.exec(text)
  if (slashDate) {
    const m = Number(slashDate[1])
    const day = Number(slashDate[2])
    if (m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      const d = new Date(ref.getFullYear(), m - 1, day, 0, 0, 0, 0)
      if (d.getTime() < todayStart) d.setFullYear(d.getFullYear() + 1)
      return { dayStart: d.getTime(), found: true }
    }
  }

  const dashDate = /(?<![\d:.：])(\d{1,2})-(\d{1,2})(?![\d:.：])/.exec(text)
  if (dashDate) {
    const m = Number(dashDate[1])
    const day = Number(dashDate[2])
    if (m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      const d = new Date(ref.getFullYear(), m - 1, day, 0, 0, 0, 0)
      if (d.getTime() < todayStart) d.setFullYear(d.getFullYear() + 1)
      return { dayStart: d.getTime(), found: true }
    }
  }

  const nextWeek = /下(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/.exec(text)
  if (nextWeek) {
    const target = WEEKDAY_MAP[nextWeek[1]]
    if (target !== undefined) {
      return { dayStart: addDays(startOfWeek(referenceTime), 7 + target), found: true }
    }
  }

  const thisWeek = /(?:本|这|这个)(?:周|星期|礼拜)([一二三四五六日天])/.exec(text)
  if (thisWeek) {
    const target = WEEKDAY_MAP[thisWeek[1]]
    if (target !== undefined) {
      return { dayStart: addDays(startOfWeek(referenceTime), target), found: true }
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

function applyPeriod(hour: number, period?: string): number {
  if (period === undefined) return hour
  if (period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里' || period === '晚间') {
    return hour < 12 ? hour + 12 : hour
  }
  if (period === '中午') return hour < 12 ? hour + 12 : hour
  return hour
}

function maskNonClockDots(text: string): string {
  return text
    .replace(/\d{4}\.\d{1,2}\.\d{1,2}/g, (m) => ' '.repeat(m.length))
    .replace(/\d+(?:\.\d+)?\s*(?:个)?\s*(?:小时|钟头)/g, (m) => ' '.repeat(m.length))
}

function resolveTimeHint(text: string): TimeHint {
  const period = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/.exec(text)?.[1]

  const colon = /(?<!\d)(\d{1,2})\s*[:：]\s*([0-5]\d)(?!\d)/.exec(text)
  if (colon) {
    const rawHour = Number(colon[1])
    const rawMinute = Number(colon[2])
    if (rawHour >= 0 && rawHour <= 23 && rawMinute >= 0 && rawMinute <= 59) {
      const hour = applyPeriod(rawHour, period)
      return { hour, minute: rawMinute, found: true, explicit: true }
    }
  }

  const maskedForDots = maskNonClockDots(text)
  const dotClock = /(?<![\d.])(\d{1,2})\s*[.．。]\s*([0-5]\d)(?![\d.]|\s*(?:个)?(?:小时|钟头|分钟|年|月|日|号))/.exec(
    maskedForDots
  )
  if (dotClock) {
    const rawHour = Number(dotClock[1])
    const rawMinute = Number(dotClock[2])
    if (rawHour >= 0 && rawHour <= 23 && rawMinute >= 0 && rawMinute <= 59) {
      let hour = applyPeriod(rawHour, period)
      if (period === undefined && rawHour >= 1 && rawHour <= 6) hour = rawHour + 12
      return { hour, minute: rawMinute, found: true, explicit: true }
    }
  }

  const cnTime =
    /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)?\s*([零一二两三四五六七八九十\d]{1,3})\s*[点時时]\s*(?:(半)|(一刻)|(三刻)|(整)|零?([零一二两三四五六七八九十\d]{1,2})\s*分?)?/.exec(
      text
    )
  if (cnTime) {
    const period = cnTime[1]
    const rawHour = parseChineseNumber(cnTime[2])
    if (rawHour !== undefined) {
      const half = cnTime[3] !== undefined
      const quarter = cnTime[4] !== undefined
      const threeQuarter = cnTime[5] !== undefined
      const exact = cnTime[6] !== undefined
      const rawMinute = half
        ? 30
        : quarter
          ? 15
          : threeQuarter
            ? 45
            : exact
              ? 0
              : parseChineseNumber(cnTime[7] ?? '0')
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

  const halfAfterHour = /(\d+|[一二两三四五六七八九十]{1,2})\s*(?:个)?\s*半\s*(?:小时|钟头)/.exec(text)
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

  const minuteMatch = /(\d+|[一二两三四五六七八九十]{1,3})\s*分钟/.exec(text)
  if (minuteMatch) {
    const minutes = parseChineseNumber(minuteMatch[1])
    if (minutes !== undefined && minutes > 0) {
      return minutes * MINUTE_MS
    }
  }

  if (/三刻钟/.test(text)) return 45 * MINUTE_MS
  if (/一刻钟/.test(text)) return 15 * MINUTE_MS

  return undefined
}

function resolveDurationMs(text: string): number | undefined {
  return parseDurationMs(text)
}

function resolveExplicitEndTime(text: string): { hour: number; minute: number } | undefined {
  const period = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/.exec(text)?.[1]
  const range =
    /(?<!\d)(\d{1,2})\s*[:：.．。]\s*([0-5]\d)\s*(?:到|至|-|~|—)\s*(\d{1,2})\s*[:：.．。]\s*([0-5]\d)(?!\d)/.exec(
      maskNonClockDots(text)
    )
  if (range) {
    const rawEnd = Number(range[3])
    const rawMin = Number(range[4])
    if (rawEnd >= 0 && rawEnd <= 23 && rawMin >= 0 && rawMin <= 59) {
      let hour = applyPeriod(rawEnd, period)
      if (period === undefined && Number(range[1]) >= 12 && rawEnd < 12) hour = rawEnd + 12
      return { hour, minute: rawMin }
    }
  }

  const cnRange =
    /([零一二两三四五六七八九十\d]{1,3})\s*[点時时]\s*(?:半|([零一二两三四五六七八九十\d]{1,2})\s*分?)?\s*(?:到|至|-|~|—)\s*([零一二两三四五六七八九十\d]{1,3})\s*[点時时]\s*(?:半|([零一二两三四五六七八九十\d]{1,2})\s*分?)?/.exec(
      text
    )
  if (cnRange) {
    const period = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/.exec(text)?.[1]
    const rawEnd = parseChineseNumber(cnRange[3])
    if (rawEnd !== undefined) {
      const isHalf = /[点時时]\s*半/.test(text.slice(text.indexOf(cnRange[3])))
      const rawMinute = parseChineseNumber(cnRange[4] ?? '0') ?? 0
      let hour = applyPeriod(rawEnd, period)
      if (period === undefined && rawEnd >= 1 && rawEnd <= 6) hour = rawEnd + 12
      return { hour, minute: isHalf ? 30 : rawMinute }
    }
  }

  return undefined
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
  const hint = resolveDateHint(text, referenceTime)
  if (!hint.found) return undefined
  const startAt = resolveDeadlineDayStart(hint.dayStart, referenceTime, preferDayBefore || isDeadlineExpression(text))
  return {
    startAt,
    endAt: truncateToMinute(startAt + DEFAULT_DURATION_MS)
  }
}

export function resolveDeadlineAt(text: string, referenceTime: number): number | undefined {
  const startFragment = extractStartFragment(text)
  const dateHint = resolveDateHint(startFragment, referenceTime)
  const timeHint = resolveTimeHint(startFragment)
  if (timeHint.found) {
    if (dateHint.found) {
      const d = new Date(dateHint.dayStart)
      d.setHours(timeHint.hour, timeHint.minute, 0, 0)
      return truncateToMinute(d.getTime())
    }
    let at = combineTodayWithTime(referenceTime, timeHint.hour, timeHint.minute)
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

export function resolveRelativeOffsetMs(text: string): number | undefined {
  const afterCompound =
    /(\d+|[一二两三四五六七八九十]{1,2})\s*(?:个)?(?:小时|钟头)\s*(\d+|[一二两三四五六七八九十]{1,2})\s*分钟?后/.exec(
      text
    )
  if (afterCompound) {
    const hours = parseChineseNumber(afterCompound[1] ?? '')
    const mins = parseChineseNumber(afterCompound[2] ?? '')
    if (hours !== undefined && mins !== undefined) {
      return hours * HOUR_MS + mins * MINUTE_MS
    }
  }

  const afterHalfHour = /(\d+|[一二两三四五六七八九十]{1,2})\s*个?半\s*(?:小时|钟头)后/.exec(text)
  if (afterHalfHour) {
    const hours = parseChineseNumber(afterHalfHour[1] ?? '')
    if (hours !== undefined) return Math.round((hours + 0.5) * HOUR_MS)
  }

  const afterPattern =
    /(?:(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(小时|钟头|分钟)后|过\s*(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(小时|钟头|分钟))/.exec(
      text
    )
  if (afterPattern) {
    const rawNum = afterPattern[1] ?? afterPattern[3] ?? ''
    const unit = afterPattern[2] ?? afterPattern[4] ?? ''
    const amount = rawNum === '半' ? 0.5 : /^\d+(?:\.\d+)?$/.test(rawNum) ? Number(rawNum) : parseChineseNumber(rawNum)
    if (amount !== undefined && amount > 0) {
      return Math.round(amount * (unit === '分钟' ? MINUTE_MS : HOUR_MS))
    }
  }
  return undefined
}

export function normalizeExpression(text: string, referenceTime: number): ParsedTimeExpression {
  const relativeOffset = resolveRelativeOffsetMs(text)
  if (relativeOffset !== undefined) {
    const startAt = truncateToMinute(referenceTime + relativeOffset)
    const duration = resolveDurationMs(
      text.replace(
        /(?:(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:小时|钟头|分钟)后|过\s*(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:小时|钟头|分钟))/g,
        ' '
      )
    )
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
  const endTimeHint = endFragment ? resolveTimeHint(endFragment) : undefined
  let explicitEndHint = endTimeHint?.found
    ? { hour: endTimeHint.hour, minute: endTimeHint.minute }
    : resolveExplicitEndTime(text)
  if (explicitEndHint && endFragment && !/(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/.test(endFragment)) {
    const startPeriod = /(下午|傍晚|晚上|夜里|晚间)/.exec(startFragment)?.[1]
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
    const baseDay = endHasExplicitDate ? endDateHint.dayStart : startOfDay(startAt)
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
  /[，,、;；\s]+((?:(?:次日|第二天|明天|明日|后天)\s*)?(?:(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)\s*)?(?:\d{1,2}\s*[:：.．。]\s*[0-5]\d|[零一二两三四五六七八九十\d]{1,3}\s*[点時时]\s*(?:半|一刻|三刻|[零一二两三四五六七八九十\d]{1,2}\s*分?)?)\s*(?:下课|结束|下班|散场|放学|完毕))/

function findTrailingEndMarker(text: string): { index: number; fragment: string } | undefined {
  const match = TRAILING_END_CLOCK_RE.exec(text)
  if (!match || match.index <= 0) return undefined
  const before = text.slice(0, match.index)
  if (!resolveTimeHint(before).found) return undefined
  return { index: match.index, fragment: match[1].trim() }
}

function extractEndFragment(text: string): string | undefined {
  const match = /(?:到|至|~|—)|(?<=[:：.．。][0-5]\d)\s*-|(?<=[点时半分])\s*-/.exec(text)
  if (match) {
    const start = match.index + match[0].length
    const fragment = text.slice(start).trim()
    return fragment.length > 0 ? fragment : undefined
  }
  return findTrailingEndMarker(text)?.fragment
}

function extractStartFragment(text: string): string {
  const range = /(?:到|至|~|—)/.exec(text)
  if (range && range.index > 0) return text.slice(0, range.index).trim()

  const dash = /(\d{1,2})\s*[:：.．。]\s*([0-5]\d)\s*-\s*(\d{1,2})/.exec(text)
  if (dash && dash.index >= 0) {
    const dashIndex = dash[0].indexOf('-')
    if (dashIndex > 0) return text.slice(0, dash.index + dashIndex).trim()
  }

  const trailingEnd = findTrailingEndMarker(text)
  if (trailingEnd) return text.slice(0, trailingEnd.index).trim()

  return text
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