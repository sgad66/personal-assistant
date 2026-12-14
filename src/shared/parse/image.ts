import { formatScheduleTime, normalizeExpression, normalizeTimeText, parseChineseNumber } from '@shared/time-kit'
import { stripFileList } from '@shared/monitor/file-list'
import { scheduleNoticeText } from './notification'
import { declinesScheduleChange, localParse, requestsSourceSchedule, stripSchedulePhrases } from './local-parser'
import type { ParsedCandidate, ParseRequest, ParseResult } from './types'

export const DEFAULT_IMAGE_PROMPT = '请识别这张图片并总结内容，或提取其中的日程安排与待办。'
const STATUS = /^(?:(?:[0-2]?\d[:：]\d{2})\s*)?(?:(?:[345]G|LTE|Wi-?Fi|HD|中国移动|中国联通|中国电信)\s*)*(?:\d{1,3}\s*[%％]|[345]G|LTE|Wi-?Fi)$/i
const STAMP = /^(?:今天|昨天|前天|星期[一二三四五六日天]|周[一二三四五六日天])?\s*(?:上午|下午|晚上)?\s*[0-2]?\d[:：]\d{2}$/
const CHAT_UI = /^(?:阅读\s*\d+|已读|未读|撤回了一条消息|(?:好的[，,]?\s*)?收到[！!。]?|发送|返回|.{0,18}(?:通知群|讨论群|聊天记录|群聊))$/
const HEADER = /^(?:(?:会议|活动|课程|学术活动|考试|讲座|班级|培训|答辩|教务)?通知|教学日程|课程安排|课程表|课表)$/
const COPY_TEXT = /(?:提取|识别|抄下|抄录|复制|读出|转成|转为|显示|列出).{0,10}(?:文字|原文|文本)|转文字|OCR/i

export function asksAboutAppearance(question: string): boolean {
  return /(?:图(?:片)?里有什么|画面|照片里|长什么样|什么东西|识别物体|看图|图表|折线|饼图|柱状|趋势|颜色|色块|图标|图案|形状|左[上下边侧]|右[上下边侧]|布局|几个人|有几[只个张辆])/i.test(question)
}

/** Interpret a copy only. Evidence and "提取文字" keep the unmodified OCR result. */
export function cleanImageText(text: string): string {
  const lines = normalizeTimeText(text)
    .replace(/(\d{4}[-/.]\d{1,2}[-/.]\d{2})(?=\d{2}[:：]\d{2})/g, '$1 ')
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const chat = lines.some(line => STATUS.test(line) || CHAT_UI.test(line) || /(?:通知群|聊天记录|群聊)$/.test(line))
  const clean: string[] = []
  for (const [index, line] of lines.entries()) {
    if (STATUS.test(line) || CHAT_UI.test(line)) continue
    if (STAMP.test(line) && (chat || (index === 0 && lines.slice(1).some(s => /\d[:：]\d{2}/.test(s))))) continue
    const last = clean.at(-1)
    if (last && /(?:带好|带上|携带|请于|[，、])$/.test(last) && !/[:：]/.test(line)) {
      clean[clean.length - 1] += line
    } else clean.push(line)
  }
  const titleIndex = clean.findIndex(line => /^(?:会议|活动|讲座|课程)?(?:主题|标题|事项|名称)[:：]/.test(line))
  if (titleIndex > 0 && !clean.slice(0, titleIndex).some(line => /[:：]|\d[点时]/.test(line))) {
    clean.splice(0, titleIndex)
  } else if (chat) {
    const firstTimed = clean.findIndex(line => /[:：]\d{2}|[点时](?:半|整|到|在)|(?:今天|明天|后天|周[一二三四五六日天])/.test(line))
    if (firstTimed > 0 && !clean.slice(0, firstTimed).some(line => /[:：]|通知|日期|[月日号]/.test(line))) {
      clean.splice(0, firstTimed)
    }
  }
  if (clean.length > 1 && HEADER.test(clean[0])) clean.shift()
  return clean.join('\n')
}

export function imageScheduleText(text: string): string {
  return scheduleNoticeText(stripFileList(cleanImageText(text)))
}

function reply(replyText: string, confidence = 1): ParseResult {
  return { intentKind: 'chitchat', candidates: [], replyText, confidence }
}

function describe(candidate: ParsedCandidate, referenceTime: number) {
  const time = normalizeExpression(candidate.sourceText ?? candidate.startExpression ?? '', referenceTime)
  const when = time.startAt !== undefined
    ? formatScheduleTime({ ...time, isDeadlineOnly: time.isDeadline })
    : candidate.startExpression
  return [candidate.title, when, candidate.location, candidate.note].filter(Boolean).join(' · ')
}

type ImageInput = NonNullable<ParseRequest['imageInput']>

/** Keep the original attachment index when only a subset of screenshots is requested. */
export function selectImageSources({ texts, question }: ImageInput) {
  const selected = new Set<number>()
  for (const match of question.matchAll(/第\s*([一二三四五六七八九十\d]+)\s*张|图\s*([一二三四五六七八九十\d]+)(?![点时])/g)) {
    const index = (parseChineseNumber(match[1] ?? match[2]) ?? 0) - 1
    if (index < 0 || index >= texts.length) return []
    selected.add(index)
  }
  if (/最后一张/.test(question)) selected.add(texts.length - 1)
  return texts.map((text, sourceImageIndex) => ({ text, sourceImageIndex }))
    .filter(item => !selected.size || selected.has(item.sourceImageIndex))
}

// An explicit selection is a limit on what may be added. A miss must never
// turn "只添加英语课" into a request for the entire timetable.
function selectItems(items: ParsedCandidate[], question: string, schedule: boolean) {
  if (!question) return items
  if (schedule) {
    const ordinal = /第\s*([一二三四五六七八九十\d]+)\s*(?:条|项|节课)/.exec(question)
    if (ordinal) {
      const index = (parseChineseNumber(ordinal[1]) ?? 0) - 1
      return items.filter((_, i) => i === index)
    }
    const target = /[把将](.+?)(?:添加|加入|加到|录入|导入|写入|记到|记入|安排到)/.exec(question)?.[1]
      ?? /(?:添加|录入|导入|新增|只提取)(.+)/.exec(question)?.[1]
    const name = target?.replace(/\s|[，,。！!「」“”]/g, '')
      .replace(/(?:到|进|入)?(?:我的)?(?:日历|日程表?|行程)(?:里|中)?$/, '')
      .replace(/^(?:(?:第[一二三四五六\d]+|最后一|这)张|这)?(?:图[片一二三四五六\d]?|截图|课表)(?:里|中|上)?的?/, '')
      .replace(/(?:的)?(?:课程|课|日程|安排)$/, '')
    if (name && !/^(?:这个|这些|全部|所有|全部的|所有的|课程表?|会议|通知|活动|事项|行程|内容|一下)$/.test(name)) {
      const direct = items.filter(item => item.title?.includes(name))
      if (direct.length) return direct
      const names = name.split(/以及|和|、/).map(value => value.replace(/课$/, '')).filter(Boolean)
      if (names.some(value => !items.some(item => item.title?.includes(value)))) return []
      return items.filter(item => names.some(value => item.title?.includes(value)))
    }
  }
  const named = items.filter(item => item.title && item.title.length >= 2 && question.includes(item.title))
  return named.length ? named : items
}

export function parseImageInput(input: ImageInput, referenceTime: number): ParseResult {
  const question = input.question.trim()
  const selected = selectImageSources(input)
  if (!selected.length) return reply('这条消息中没有指定的图片，请核对图片序号。')
  if (COPY_TEXT.test(question)) {
    const original = selected.map(item => item.text).join('\n\n').trim()
    return reply(original.length > 2000 ? original.slice(0, 1980) + '\n（仅显示前 1980 字）' : original || '没有识别到清晰的文字。')
  }
  const sources = selected.map(item => ({ ...item, text: cleanImageText(item.text) }))
  const excerpt = sources.map(item => item.text).filter(Boolean).join('\n\n').trim()
  if (asksAboutAppearance(question)) {
    return reply('本次只识别到文字，无法可靠判断画面细节。' + (excerpt ? '\n' + excerpt.slice(0, 1600) : ''))
  }
  const schedule = requestsSourceSchedule(question)
  if (!schedule) {
    const field = /取件码|取货码|取餐码|会议号|实付(?:金额)?|订单号/.exec(question)?.[0]
    if (field) {
      const lines = excerpt.split('\n').filter(line => line.includes(field))
      if (lines.length) return reply(lines.join('\n').slice(0, 1800))
    }
  }
  const items: ParsedCandidate[] = []
  for (const { sourceImageIndex, text: raw } of selected) {
    const text = imageScheduleText(raw)
    if (!text) continue
    const parsed = localParse(text, referenceTime)
    if (parsed.intentKind !== 'schedule') continue
    for (const item of parsed.candidates) {
      if (!item.startExpression || !item.title || !stripSchedulePhrases(item.title)) continue
      if (/^(?:时间|地点|日期|标题|课程|活动|日程安排|班级通知群)$/.test(item.title)) continue
      items.push({ ...item, sourceImageIndex })
    }
  }
  const candidates = selectItems(items, question, schedule)
  if (schedule && items.length && !candidates.length) {
    return reply('没有匹配到指定的事项，未写入日程。识别到的事项有' + items.map(item => '「' + item.title + '」').join('、').slice(0, 500) + '。')
  }
  if (candidates.length && schedule) {
    const complete = candidates.every(item => normalizeExpression(item.startExpression!, referenceTime).startAt !== undefined)
    return {
      intentKind: 'schedule', candidates, confidence: complete ? 0.92 : 0.7,
      replyText: candidates.length === 1 ? describe(candidates[0], referenceTime) : '识别到 ' + candidates.length + ' 项安排。'
    }
  }
  if (candidates.length && /几点|什么时候|哪天|几号|星期几|周几|时间|在哪|哪里|哪儿|地点|教室|要带|带什么|截止|要交什么|总结|概括|有哪些(?:日程|安排)|日程有哪些/.test(question)) {
    return reply(candidates.map(item => describe(item, referenceTime)).join('\n').slice(0, 2000))
  }
  return excerpt
    ? reply('图片中的文字：\n' + excerpt.slice(0, 1800), declinesScheduleChange(question) ? 1 : 0.6)
    : reply('没有识别到清晰的文字。可以试试裁剪到正文区域后重新发送。')
}
