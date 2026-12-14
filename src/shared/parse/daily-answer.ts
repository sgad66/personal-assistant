import {
  DAY_MS, MINUTE_MS, formatDateLabel, formatTime, normalizeExpression, parseChineseNumber, parseDurationMs,
  RELATIVE_TIME_PATTERN, resolveCalendarDay, startOfDay
} from '@shared/time-kit'
import { describeDuration, TIME_WORD_PATTERN } from './calendar'

// Values are relative to one base unit per dimension. No live rates or lookup.
const UNITS: ReadonlyArray<Readonly<Record<string, number>>> = [
  { 周: 604800, 天: 86400, 小时: 3600, 分钟: 60, 秒: 1, 秒钟: 1 },
  { 公里: 1000, 千米: 1000, 米: 1, 厘米: 0.01, 毫米: 0.001, 英寸: 0.0254 },
  { 吨: 1e6, 千克: 1000, 公斤: 1000, 斤: 500, 两: 50, 克: 1, 毫克: 0.001 },
  { 升: 1000, 毫升: 1 }
]
const UNIT_NAMES = Object.keys(Object.assign({}, ...UNITS)).join('|')
const COMPOUND_DURATION = /^([一三]刻钟|(?:\d{1,2}|[一二两三四五六七八九十]{1,2})个?(?:半(?:小时|钟头)|(?:小时|钟头)(?:半|(?:\d{1,2}|[一二两三四五六七八九十]{1,2})分钟?)))(?:等于|是|有|合)?(?:多少|几)(小时|分钟|秒钟?)$/
const CONVERSION = new RegExp(
  /^(\d+(?:\.\d+)?|半|[零〇一二两三四五六七八九十百千]+)个?/.source +
  '(' + UNIT_NAMES + ')' + /(?:(?:等于|是|有|合)?(?:多少|几)|换(?:算)?成(?:多少)?)/.source +
  '(' + UNIT_NAMES + ')$'
)

function display(n: number): string {
  return String(Number.isInteger(n) ? n : Number(n.toPrecision(14)))
}

// Keep this wider number vocabulary local to calculations. Calendar parsing
// must still distinguish room numbers, dates and clocks.
function numberOf(raw: string): number | undefined {
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw)
  const small = parseChineseNumber(raw)
  if (small !== undefined) return small
  const match = /^(?:([一二两三四五六七八九])千)?(?:零?([一二两三四五六七八九])百)?(零?[一二两三四五六七八九十]{1,3})?$/.exec(raw)
  if (!match || !(match[1] || match[2])) return
  const rest = match[3] ?? ''
  if (rest && !rest.startsWith('零') && !rest.includes('十')) return
  const tail = rest ? parseChineseNumber(rest.replace(/^零/, '')) : 0
  if (tail === undefined) return
  return (parseChineseNumber(match[1] ?? '') ?? 0) * 1000 + (parseChineseNumber(match[2] ?? '') ?? 0) * 100 + tail
}

function conversion(input: string): string | undefined {
  const compound = COMPOUND_DURATION.exec(input)
  if (compound) {
    const duration = parseDurationMs(compound[1])
    if (duration === undefined) return
    const unit = compound[2]
    return compound[1] + '等于' + display(duration / 1000 / UNITS[0][unit]) + unit + '。'
  }
  const match = CONVERSION.exec(input)
  if (!match) return
  const [, raw, from, to] = match
  const amount = numberOf(raw)
  const units = UNITS.find(group => group[from] && group[to])
  if (!units || amount === undefined) return
  const result = amount * units[from] / units[to]
  if (Math.max(amount, result) > Number.MAX_SAFE_INTEGER) return '数值过大，无法可靠换算。'
  return raw + from + '等于' + display(result) + to + '。'
}

function shopping(input: string): string | undefined {
  const discount = /^(\d{1,9}(?:\.\d{1,2})?)(?:元|块钱?)?打(\d{1,2}(?:\.\d)?|[一二三四五六七八九]{2})折(?:后)?(?:是|等于)?(?:多少钱?|几元)?$/.exec(input)
  if (discount) {
    const digits = discount[2].replace(/[一二三四五六七八九]/g, ch => String(parseChineseNumber(ch)))
    const percent = Number(digits) * (/^\d{2}$/.test(digits) && digits !== '10' ? 1 : 10)
    const cents = Math.round(Number(discount[1]) * 100)
    if (percent > 0 && percent <= 100) return '折后价为' + display(Math.round(cents * percent / 100) / 100) + '元。'
  }
  const bill = input.replace(/[，,](?=每人|一个人)/, '')
    .replace(/^(\d{1,5}个?人)(?:平均分|平分)(\d{1,9}(?:\.\d{1,2})?(?:元|块钱?))/, '$2平分给$1')
    .replace(/^(\d{1,9}(?:\.\d{1,2})?(?:元|块钱?))(\d{1,5}个?人)(?:平均分|平分)/, '$1平分给$2')
  const share = /^(\d{1,9}(?:\.\d{1,2})?)(?:元|块钱?)(?:平均分给|平分给|分给)(\d{1,5})个?人(?:每人|一个人)?(?:是|分得|分)?多少钱?$/.exec(bill)
  if (share && Number(share[2]) > 0) {
    const cents = Math.round(Number(share[1]) * 100)
    const count = Number(share[2])
    return '每人' + (cents % count ? '约' : '') + display(Math.round(cents / count) / 100) + '元。'
  }
  return undefined
}

// This small grammar accepts numbers, parentheses and four operators only.
// Keep a bounded input, require a complete parse and reject non-finite results.
function arithmetic(input: string): string | undefined {
  const expr = input.replace(/(?:等于|是|=)?(?:多少|几)?[=]?$/, '')
    .replace(/[（]/g, '(').replace(/[）]/g, ')')
    .replace(/加上?|＋/g, '+').replace(/减去?|−/g, '-')
    .replace(/乘以?|×/g, '*').replace(/除以|÷/g, '/')
    .replace(/百分之(\d+(?:\.\d+)?)/g, '$1%')
    .replace(/的(?=\d+(?:\.\d+)?%$)/, '*')
  if (!/^[\d()+*/.%-]+$/.test(expr) || !/[+*/-]/.test(expr) || /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(expr)) return
  let i = 0
  let overflow = false
  function checked(n: number) {
    if (Number.isFinite(n) && Math.abs(n) > Number.MAX_SAFE_INTEGER) overflow = true
    return n
  }
  function factor(): number {
    const negative = expr[i] === '-'
    if (negative) i++
    let n: number
    if (expr[i] === '(') {
      i++
      n = sum()
      if (expr[i++] !== ')') return NaN
    } else {
      const value = /^\d+(?:\.\d+)?/.exec(expr.slice(i))?.[0]
      if (!value) return NaN
      i += value.length
      n = checked(Number(value))
    }
    if (expr[i] === '%') {
      i++
      n /= 100
    }
    return negative ? -n : n
  }
  function product(): number {
    let n = factor()
    while (expr[i] === '*' || expr[i] === '/') {
      const op = expr[i++]
      const right = factor()
      n = checked(op === '*' ? n * right : n / right)
    }
    return n
  }
  function sum(): number {
    let n = product()
    while (expr[i] === '+' || expr[i] === '-') n = checked(n + (expr[i++] === '+' ? 1 : -1) * product())
    return n
  }
  const result = sum()
  if (i !== expr.length || !Number.isFinite(result)) return '算式无效，请检查括号、运算符和除数（不能为零）。'
  if (overflow) return '数值超出本地计算的可靠精度，请减小数值。'
  return '结果是 ' + display(result) + '。'
}

function dateAnswer(text: string, now: number): string | undefined {
  const date = /^(.*?)(?:是)?(?:几月几[日号](?:星期几|周几)?|几号|星期几|周几|礼拜几|什么日子|哪一天|什么日期)$/.exec(text)
  if (date && TIME_WORD_PATTERN.exec(date[1])?.[0] === date[1]) {
    const day = resolveCalendarDay(date[1], now)
    return day === undefined ? '请核对日期。' : date[1] + '是' + formatDateLabel(day) + '。'
  }
  const remaining = /^(本月|这个月|今年|本年)(?:还剩|还有|剩下)(?:多少|几)天$/.exec(text)
  if (remaining) {
    const current = new Date(now)
    const month = remaining[1].endsWith('月') ? current.getMonth() : 11
    const lastDay = new Date(current.getFullYear(), month + 1, 0).getTime()
    return '不含今天，' + remaining[1] + '还有' + Math.round((lastDay - startOfDay(now)) / DAY_MS) + '天。'
  }
  const countdown = /^(?:距离?|离|到)?(.+?)(?:还|相差|差)?有?(?:多少|几)天$/.exec(text)
  if (countdown) {
    const name = countdown[1]
    const target = name === '元旦' ? '1月1日' : name
    if (TIME_WORD_PATTERN.exec(target)?.[0] === target) {
      const day = resolveCalendarDay(target, now)
      if (day === undefined) return '请核对日期。'
      const days = Math.round((day - startOfDay(now)) / DAY_MS)
      return name + (days < 0 ? '已经过去' + -days + '天。' : days ? '还有' + days + '天。' : '就是今天。')
    }
  }
  if (/(?:几点钟?|什么时间)$/.test(text) && RELATIVE_TIME_PATTERN.test(text)) {
    const { startAt } = normalizeExpression(text, now)
    if (startAt !== undefined) return formatDateLabel(startAt) + ' ' + formatTime(startAt) + '。'
  }
  if (/(?:多久|多长时间|多少分钟|几个小时)$/.test(text)) {
    const time = normalizeExpression(text, now)
    if (time.startAt === undefined) return
    if (time.explicitEnd && time.endAt !== undefined) {
      if (time.endAt < time.startAt) return '请确认结束时间，跨天可以写“次日”。'
      if (text.endsWith('多少分钟')) return '相隔' + (time.endAt - time.startAt) / MINUTE_MS + '分钟。'
      return '相隔' + describeDuration(time.endAt - time.startAt) + '。'
    }
    if (/^(?:距离?|离|到)|还有/.test(text)) {
      const delta = time.startAt - now
      const value = text.endsWith('多少分钟') ? Math.ceil(Math.abs(delta) / MINUTE_MS) + '分钟' : describeDuration(delta)
      return (delta >= 0 ? '还有' : '已过去') + value + '。'
    }
  }
  return undefined
}

export function dailyAnswer(query: string, now: number): string | undefined {
  if (query.length > 160 || /[\r\n]|提醒|日程|安排|帮我记|订阅|提交|打卡/.test(query)) return
  const text = query.trim().replace(/[?？。！!]+$/, '').replace(/^(?:请问|请|帮我|算一下|算算|计算一下|计算|告诉我)+/, '').replace(/\s+/g, '')
  const date = dateAnswer(text, now)
  if (date) return date
  const converted = conversion(text)
  if (converted) return converted
  const numeric = text.replace(/[零〇一二两三四五六七八九十百千]+/g, value => String(numberOf(value) ?? value))
  return shopping(numeric) ?? arithmetic(numeric)
}
