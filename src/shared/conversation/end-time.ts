import {
  DEFAULT_DURATION_MS,
  addDays,
  formatDateLabel,
  formatTime,
  normalizeExpression,
  parseChineseNumber,
  parseDurationMs,
  startOfDay,
  truncateToMinute
} from '@shared/time-kit'

export type SessionCategory = 'class' | 'shift' | 'exam' | 'session'

export interface EndTimeRequirement {
  readonly needed: boolean
  readonly endLabel: string
  readonly category?: SessionCategory
}

const POINT_ACTION_GUARD_RE =
  /(?:买|抢|退|取|换)[^，。！？\s]{0,6}票|(?:交|提交|打印|下载|整理|复习|预习|准备|写|做)[^，。！？\s]{0,8}(?:报告|作业|材料|表格?|课件|课本|PPT|论文)|查[^，。！？\s]{0,4}成绩|领[^，。！？\s]{0,4}(?:准考证|证书|证|书|表)|(?:网上|线上)?报名|缴费|问卷|评价|评教|填写|调查|测评|截止|截稿|ddl|deadline|前完成|前提交|前填写/i

const CLASS_SESSION_RE =
  /(?:上课|听课|讲课|授课|补课|补习|网课|早课|晚课|早八|大课|小课|专业课|选修课|必修课|实验课|公开课|实践课|体育课|数学课|英语课|高数课|线代课|概率课|物理课|化学课|政治课|思政课|马原课|毛概课|音乐课|美术课|编程课|钢琴课|舞蹈课|书法课|瑜伽课|私教课|驾校|练车|课程|自习|晚自习|辅导班?|家教|答疑|上机|微积分|线性代数|数据结构|操作系统|计算机网络)/i

const ATTEND_CLASS_RE = /(?:^|[\s，。、,.;；0-9点分去])上[\u4e00-\u9fa5A-Za-z0-9]{1,8}课/

const SHIFT_SESSION_RE =
  /(?:上班|值班|排班|兼职|实习|打工|加班|坐班|站岗|志愿服务|做志愿者|义工)/

const EXAM_SESSION_RE =
  /(?:考试|期中|期末|测验|小测|笔试|机试|口试|答辩|面试|复试|初试|体检|复查|理疗|看牙)/

const ACTIVITY_SESSION_RE =
  /(?:讲座|培训|宣讲|研讨会|学术报告|报告会|分享会|沙龙|工作坊|workshop|班会|组会|家长会|排练|彩排|演出|表演|音乐会|演唱会|话剧|看电影|电影|观影|比赛|竞赛|球赛|打球|打篮球|踢球|打羽毛球|羽毛球|乒乓球|网球|健身|锻炼|撸铁|瑜伽|普拉提|游泳|跑步|夜跑|晨跑|做实验|实验|聚餐|聚会|团建|联谊|桌游|剧本杀|密室|看展|逛展|义诊|直播|录课|录音|拍摄)/i

export function detectEndTimeNeed(title: string, originalText = ''): EndTimeRequirement {
  const combined = `${title} ${originalText}`.trim()
  if (combined.length === 0) return { needed: false, endLabel: '' }
  if (POINT_ACTION_GUARD_RE.test(combined)) return { needed: false, endLabel: '' }

  if (CLASS_SESSION_RE.test(combined) || ATTEND_CLASS_RE.test(combined)) {
    return { needed: true, endLabel: '下课时间', category: 'class' }
  }
  if (SHIFT_SESSION_RE.test(combined)) {
    return { needed: true, endLabel: '下班时间', category: 'shift' }
  }
  if (EXAM_SESSION_RE.test(combined)) {
    return { needed: true, endLabel: '结束时间', category: 'exam' }
  }
  if (ACTIVITY_SESSION_RE.test(combined)) {
    return { needed: true, endLabel: '结束时间', category: 'session' }
  }
  return { needed: false, endLabel: '' }
}

export function hasExplicitEndClue(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length === 0) return false
  if (parseDurationMs(trimmed) !== undefined) return true
  if (normalizeExpression(trimmed, Date.now()).explicitEnd) return true
  if (/(?:下课|结束|下班|散场|放学|完毕|截止)/.test(trimmed) && /(?:[:：.．。][0-5]\d|[点時时])/.test(trimmed)) {
    return true
  }
  if (
    /(?:到|至|~|—|-)\s*(?:次日|第二天|明天|明日|后天)?\s*(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)?\s*(?:\d{1,2}\s*[:：.．。]\s*[0-5]\d|[零一二两三四五六七八九十\d]{1,3}\s*[点時时])/.test(
      trimmed
    )
  ) {
    return true
  }
  return false
}

export function buildEndTimeQuestion(title: string, startAt: number, endLabel: string): string {
  const examples =
    endLabel === '下课时间'
      ? '“5点20”、“45分钟”、“两节课”或“默认1小时”'
      : '“18:00”、“1小时”、“2小时”或“默认1小时”'
  return `已记下开始时间：${formatDateLabel(startAt)} ${formatTime(startAt)}「${title}」。请问${endLabel}是几点？（也可以直接回复时长，如${examples}）`
}

export type EndTimeReplyResolution =
  | { readonly kind: 'cancel' }
  | { readonly kind: 'resolved'; readonly endAt: number; readonly usedDefault?: boolean }
  | { readonly kind: 'before_start'; readonly endAt: number }
  | { readonly kind: 'unmatched' }

const CANCEL_REPLY_RE = /^(?:取消|算了|不用了|放弃|不安排了|不记了|不要了|先不安排)[。！!~～]*$/
const DEFAULT_REPLY_RE =
  /(?:^|[\s，,])(?:默认|随便|不知道|不确定|暂定|先按默认|按默认|待定|都可以|无所谓|先这样|就默认)(?:[\s，,。！!~～]|$)/

const FULL_RANGE_RE =
  /(?:\d{1,2}\s*[:：.．。]\s*[0-5]\d|[零一二两三四五六七八九十\d]{1,3}\s*[点時时][^到至~—-]{0,4})\s*(?:到|至|~|—|-)\s*(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)?\s*(?:\d{1,2}\s*[:：.．。]\s*[0-5]\d|[零一二两三四五六七八九十\d]{1,3}\s*[点時时])/

function maskNonClockDots(text: string): string {
  return text
    .replace(/\d{4}\.\d{1,2}\.\d{1,2}/g, (m) => ' '.repeat(m.length))
    .replace(/\d+(?:\.\d+)?\s*(?:个)?\s*(?:小时|钟头)/g, (m) => ' '.repeat(m.length))
}

interface ExtractedClock {
  readonly rawHour: number
  readonly minute: number
  readonly period?: string
}

function extractClock(text: string): ExtractedClock | undefined {
  const period = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/.exec(text)?.[1]

  const colon = /(?<!\d)(\d{1,2})\s*[:：]\s*([0-5]\d)(?!\d)/.exec(text)
  if (colon) {
    const rawHour = Number(colon[1])
    const minute = Number(colon[2])
    if (rawHour >= 0 && rawHour <= 23 && minute >= 0 && minute <= 59) {
      return { rawHour, minute, period }
    }
  }

  const masked = maskNonClockDots(text)
  const dot = /(?<![\d.])(\d{1,2})\s*[.．。]\s*([0-5]\d)(?![\d.]|\s*(?:个)?(?:小时|钟头|分钟|年|月|日|号))/.exec(masked)
  if (dot) {
    const rawHour = Number(dot[1])
    const minute = Number(dot[2])
    if (rawHour >= 0 && rawHour <= 23 && minute >= 0 && minute <= 59) {
      return { rawHour, minute, period }
    }
  }

  const cn =
    /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)?\s*([零一二两三四五六七八九十\d]{1,3})\s*[点時时]\s*(?:(半)|(一刻)|(三刻)|([零一二两三四五六七八九十\d]{1,2})\s*分?)?/.exec(
      text
    )
  if (cn) {
    const rawHour = parseChineseNumber(cn[2])
    if (rawHour !== undefined && rawHour >= 0 && rawHour <= 23) {
      let minute = 0
      if (cn[3] !== undefined) minute = 30
      else if (cn[4] !== undefined) minute = 15
      else if (cn[5] !== undefined) minute = 45
      else if (cn[6] !== undefined) {
        const parsedMin = parseChineseNumber(cn[6])
        if (parsedMin === undefined || parsedMin < 0 || parsedMin > 59) return undefined
        minute = parsedMin
      }
      return { rawHour, minute, period: cn[1] ?? period }
    }
  }

  return undefined
}

function combineDayTime(dayStart: number, hour: number, minute: number): number {
  const date = new Date(dayStart)
  date.setHours(hour, minute, 0, 0)
  return truncateToMinute(date.getTime())
}

export function resolveEndTimeReply(replyText: string, startAt: number): EndTimeReplyResolution {
  const text = replyText.trim()
  if (text.length === 0) return { kind: 'unmatched' }

  if (CANCEL_REPLY_RE.test(text)) {
    return { kind: 'cancel' }
  }

  // If user is replacing the entire range or explicitly rescheduling start time, let normal parsing handle it.
  if (FULL_RANGE_RE.test(text)) {
    return { kind: 'unmatched' }
  }
  if (/(?:开始|改到|改成|换到|换成)/.test(text) && !/(?:下课|结束|下班|散场|放学)/.test(text)) {
    return { kind: 'unmatched' }
  }

  const clock = extractClock(text)
  const durationMs = parseDurationMs(text)

  // Prefer explicit clock if present; otherwise duration; otherwise default keywords.
  if (clock) {
    // Reject replies that look like an unrelated brand-new schedule (e.g. "明天下午3点开会").
    const stripped = text
      .replace(/(?:次日|第二天|明天|明日|后天|今天|今日|今晚|今早)/g, '')
      .replace(/(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|晚间)/g, '')
      .replace(/(?:\d{1,2}\s*[:：.．。]\s*[0-5]\d|[零一二两三四五六七八九十\d]{1,3}\s*[点時时]\s*(?:半|一刻|三刻|[零一二两三四五六七八九十\d]{1,2}\s*分?)?)/g, '')
      .replace(/(?:帮我|设为|设成|定为|写成|改到|改成|大概|大约|差不多|应该|预计|可能|左右|前后|到|至|在|是|吧|啊|呀|哦|呢|哈|好|好的|可以|行|嗯|的|了|下课|结束|下班|散场|放学|完|完毕|才|再|就|，|,|。|！|!|~|～|\s)/g, '')
    if (stripped.length >= 2) {
      return { kind: 'unmatched' }
    }

    const startDay = startOfDay(startAt)
    let baseDay = startDay
    let explicitNextDay = false

    const md = /(\d{1,2})月(\d{1,2})[日号]?/.exec(text)
    if (md) {
      const startDate = new Date(startAt)
      const target = new Date(startDate.getFullYear(), Number(md[1]) - 1, Number(md[2]))
      target.setHours(0, 0, 0, 0)
      if (target.getTime() < startDay) target.setFullYear(target.getFullYear() + 1)
      baseDay = target.getTime()
      explicitNextDay = baseDay > startDay
    } else if (/后天/.test(text)) {
      baseDay = addDays(startDay, 2)
      explicitNextDay = true
    } else if (/(?:次日|第二天|明天|明日)/.test(text)) {
      baseDay = addDays(startDay, 1)
      explicitNextDay = true
    }

    let hour = clock.rawHour
    if (
      clock.period === '下午' ||
      clock.period === '傍晚' ||
      clock.period === '晚上' ||
      clock.period === '夜里' ||
      clock.period === '晚间' ||
      clock.period === '中午'
    ) {
      if (hour < 12) hour += 12
    } else if (clock.period === '凌晨' || clock.period === '早上' || clock.period === '早晨' || clock.period === '上午') {
      if (hour === 12) hour = 0
    }

    let endAt = combineDayTime(baseDay, hour, clock.minute)
    const startHour = new Date(startAt).getHours()
    const isMorningPeriod =
      clock.period === '凌晨' || clock.period === '早上' || clock.period === '早晨' || clock.period === '上午'

    if (endAt <= startAt && !explicitNextDay) {
      if (!isMorningPeriod && hour >= 1 && hour <= 11) {
        const pmEndAt = combineDayTime(baseDay, hour + 12, clock.minute)
        if (pmEndAt > startAt) {
          endAt = pmEndAt
        }
      } else if (clock.period === '凌晨' || (clock.period === undefined && hour >= 0 && hour <= 5 && startHour >= 18)) {
        endAt = combineDayTime(addDays(baseDay, 1), hour, clock.minute)
      }
    }

    if (endAt <= startAt) {
      return { kind: 'before_start', endAt }
    }
    return { kind: 'resolved', endAt }
  }

  if (durationMs !== undefined && durationMs > 0) {
    const stripped = text
      .replace(/(\d+|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:小时|钟头)\s*(\d+|[一二两三四五六七八九十]{1,3})\s*分(?:钟)?/g, '')
      .replace(/(\d+|[一二两三四五六七八九十]{1,2})\s*(?:个)?\s*半\s*(?:小时|钟头)/g, '')
      .replace(/(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]{1,2})\s*(?:个)?\s*(?:小时|钟头)/g, '')
      .replace(/(\d+|[一二两三四五六七八九十]{1,2})\s*节(?:大|小)?课?/g, '')
      .replace(/(\d+|[一二两三四五六七八九十]{1,3})\s*分钟/g, '')
      .replace(/(?:三刻钟|一刻钟)/g, '')
      .replace(/(?:默认|先按|按|大概|大约|差不多|应该|预计|可能|持续|一共|总共|共|上|考|值|做|左右|前后|吧|啊|呀|哦|呢|哈|好|好的|可以|行|嗯|的|了|就|先|，|,|。|！|!|~|～|\s)/g, '')
    if (stripped.length >= 2) {
      return { kind: 'unmatched' }
    }
    return { kind: 'resolved', endAt: truncateToMinute(startAt + durationMs) }
  }

  if (DEFAULT_REPLY_RE.test(text)) {
    return {
      kind: 'resolved',
      endAt: truncateToMinute(startAt + DEFAULT_DURATION_MS),
      usedDefault: true
    }
  }

  return { kind: 'unmatched' }
}
