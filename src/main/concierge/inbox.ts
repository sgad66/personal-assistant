import { z } from 'zod'
import {
  HOUR_MS,
  formatDateLabel,
  formatTime,
  isDeadlineExpression,
  normalizeExpression,
  resolveDeadlineAt
} from '@shared/time-kit'
import { localParse } from '@shared/parse/local-parser'
import { scheduleNoticeText } from '@shared/parse/notification'
import type { PendingIntent } from '@shared/domain/types'
import { taskTopic } from '@shared/task-merge'

const itemSchema = z.object({
  id: z.number(),
  kind: z.enum(['日程', '待办', '等待回复', '参考资料']),
  source: z.string(),
  sender: z.string(),
  body: z.string(),
  title: z.string(),
  at: z.number(),
  reply: z.boolean(),
  buffered: z.boolean(),
  done: z.boolean().default(false),
  completedAt: z.number().optional(),
  cancelled: z.boolean().optional(),
  startAt: z.number().optional(),
  endAt: z.number().optional(),
  deadline: z.number().optional(),
  location: z.string().optional(),
  sourceMediaId: z.string().optional(),
  evidence: z.object({
    label: z.string(), excerpt: z.string(), highlight: z.string().optional(), messageId: z.string().optional(),
    region: z.object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() }).optional()
  }).optional(),
  followAt: z.number().optional(),
  checkAt: z.number().optional(),
  eventId: z.string().optional(),
  receiptId: z.string().optional()
})
export type InboxItem = z.infer<typeof itemSchema>
export const stateSchema = z.object({
  enabled: z.boolean().default(false),
  vip: z.array(z.string()).default(['导师', '直属上级', '核心队友']),
  keywords: z.array(z.string()).default(['DDL', '提交', '开会', '通知', '修改', '紧急']),
  aliases: z.array(z.string()).default(['我', '用户']),
  skipFocus: z.array(z.string()).default([]),
  pausedUntil: z.number().default(0),
  manualFocusUntil: z.number().default(0),
  nextId: z.number().default(1),
  items: z.array(itemSchema).default([]),
  sent: z.record(z.number()).default({}),
  completedEvents: z.array(z.string()).default([]),
  eventFeedback: z.record(z.object({
    completedAt: z.number().optional(),
    progress: z.enum(['partial', 'unfinished']).optional(),
    note: z.string()
  })).default({}),
  review: z.array(z.string()).default([]),
  currentTask: z.string().optional()
})
export type ConciergeState = z.infer<typeof stateSchema>

export function markEventDone(state: ConciergeState, id: string, now: number): void {
  if (state.completedEvents.includes(id)) return
  state.completedEvents.push(id)
  state.eventFeedback[id] = { note: state.eventFeedback[id]?.note ?? '', completedAt: now }
}

export function normalizeConcierge(raw?: unknown): ConciergeState {
  const parsed = stateSchema.safeParse(raw)
  return parsed.success ? parsed.data : stateSchema.parse({})
}

export interface Incoming {
  source: string
  sender: string
  body: string
  group: boolean
  imageCandidate?: PendingIntent
  sourceMediaId?: string
}

// Multiple numbered agenda items in a single notice retain their shared sender.
export function expandAgenda(message: Incoming): Incoming[] {
  if (!/邮件|通知|截图文字/.test(message.source)) return [message]
  const list = message.body.split(/(?:^|\n)\s*\d{1,2}[、)）.．]\s*/u)
  if (list.length < 3) return [message]
  const header = list.shift()?.trim()
  return list
    .filter((line) => line.trim())
    .map((line) => ({
      ...message, imageCandidate: undefined,
      body: line.trim() + (header ? '\n' + header : '')
    }))
}

const platform =
  /^(?:【|\[)?(微信|QQ|钉钉|飞书|邮件|电子邮件|群聊(?:记录)?|通知|截图文字|灵感|随手记|手记|收集箱|待办|参考资料)(?:消息|记录)?(?:】|\]|[：:]\s*|\s+|$)/i
const senderLine = /^(?:来自\s*)?([^：:\n]{1,24})[：:]\s*([\s\S]+)$/
function hasSender(line: string): boolean {
  const masked = line.replace(/\d{1,2}\s*[:：]\s*[0-5]\d(?=\D|$)/g, '00h00')
  const name = senderLine.exec(masked)?.[1].trim()
  return !!name && !field.test(name)
}

const field =
  /^(?:(?:会议|课程|提交|活动|开始|结束|截止)?(?:地点|时间|日期|名称|主题)|任务|标题|事项|截止|备注|要求|内容|正文|发件人|收件人|会议号|https?)$/i
const action =
  /请.{0,10}(?:提交|填写|回复|确认|准备|带|修改)|提交|待办|完成|填写|修改|报名|整理|记得|携带|带上|需要准备/
const meeting = /会议|开会|参会|周会|评审|上课|面试|出发|航班|列车|预约|讲座|讨论会/
const greeting =
  /^(?:[哈呵嘿嗯👍😂🤣]+|早(?:上好)?|晚安|收到(?:了)?|好的?|谢谢|多谢|表情|赞|ok|hi|hello)[~～！!。.\s]*$/iu

// Parse sender boundaries before routing. A VIP mentioned in the body is not the sender.
export function incomingText(input: string, vip: string[]): Incoming[] | undefined {
  const text = input
    .trim()
    .replace(/^(微信|QQ|钉钉|飞书)(群聊(?:记录)?)[：:\s]/i, '群聊：')
    .replace(/^(微信|QQ|钉钉|飞书|邮件)[（(]([^（）()\n]{1,40})[）)][:：]\s*/i, '$1 $2：')
  const head = platform.exec(text)
  let source = head?.[1] === '手记' ? '随手记' : head?.[1] ?? ''
  let payload = head ? text.slice(head[0].length).trim() : text
  if (!head) {
    if (/^(?:发件人|From)\s*[:：]/i.test(text)) source = '邮件'
    else if (
      /^(?:各位同学|各位同事|会议通知|群公告|各位老师|各位家长)[，,：:\s]/.test(text) ||
      (/^(?:(?:会议|课程|活动)?(?:主题|名称)|标题|事项|任务)[：:]/.test(text) &&
        /(?:\n|[，,])(?:开始时间|时间|日期|地点|截止(?:时间|日期)?)[：:]/.test(text)) ||
      (text.length >= 70 && /请(?:各位|大家|同学们|参会人员)|特此通知/.test(text))
    )
      source = '通知'
    else if (/^(?:有个|一个)?(?:想法|灵感)[：:，,]/.test(text)) source = '灵感'
    else if (/^(?:群聊|聊天)记录[：:]/.test(text)) source = '群聊'
    else if (vip.includes(senderLine.exec(text)?.[1]?.trim() ?? '')) source = '消息'
    else if (
      text.split(/\r?\n/).filter(hasSender).length >= 2
    )
      source = '群聊'
    else return undefined
  }
  payload = payload.replace(/^[：:]\s*/, '')
  if (!payload) return undefined
  if (source === '截图文字' || source === '收集箱') {
    const forwarded = platform.test(payload) || /^(?:发件人|From)[:：]/i.test(payload)
    if (forwarded) return incomingText(payload, vip)
  }
  if (source === '邮件' || source === '电子邮件') {
    const from = /^(?:发件人|From)\s*[:：]\s*([^\n]+)/im.exec(payload)
    const line = senderLine.exec(payload)
    const hasSender = line && !field.test(line[1].trim())
    return [
      {
        source,
        sender: from?.[1].trim() ?? (hasSender ? line[1].trim() : '发件人未注明'),
        body: from ? payload.replace(from[0], '').trim() : hasSender ? line[2].trim() : payload,
        group: false
      }
    ]
  }
  if (/^(?:待办|通知|灵感|收集箱|随手记|截图文字|参考资料)$/.test(source)) {
    return [{ source, sender: '', body: payload, group: false }]
  }
  const messages: Incoming[] = []
  for (const raw of payload.split(/\r?\n/)) {
    const line = raw
      .trim()
      .replace(/^\[?\d{1,2}:\d{2}\]?\s+/, '')
      .replace(/^([^:：\n]{1,24}?)\s+\d{1,2}:\d{2}(?:\s*[:：]\s*|\s+)/, '$1：')
      // 时间里的冒号不能当发件人分隔符，否则「12月12日24:00」会被拆成
      // 发件人「材料截止时间为12月12日24」+ 正文「00」。先转成「24点00」。
      .replace(/(?<!\d)(\d{1,2})\s*[:：]\s*([0-5]\d)(?!\d)/g, (_m, h: string, mm: string) =>
        Number(h) === 24 ? '23点59' : h + '点' + mm
      )
    if (!line) continue
    const split = senderLine.exec(line)
    if (split && !field.test(split[1].trim()) && !/^\d+$/.test(split[1])) {
      messages.push({ source, sender: split[1].trim(), body: split[2].trim(), group: false })
    } else if (messages.length) {
      // 群聊里没有「发件人：」的行通常是上一条消息的续行（如截止时间、材料要求），
      // 必须并回同一条消息，否则日期会被拆到另一个条目里，日程识别直接失效。
      messages[messages.length - 1].body += '\n' + line
    } else {
      messages.push({ source, sender: '', body: line, group: false })
    }
  }
  return messages.map((m) => ({ ...m, group: source.startsWith('群聊') || messages.length > 1 }))
}

export function stamp(at?: number): string {
  return at === undefined ? '待补充' : formatDateLabel(at) + ' ' + formatTime(at)
}
export function summarize(body: string): string {
  const lines = body
    .split(/[\n。；]/)
    .map((s) => s.trim())
    .filter(Boolean)
  return (lines.find((s) => action.test(s) || meeting.test(s) || /[?？]/.test(s)) ?? lines[0] ?? '').slice(
    0,
    120
  )
}
export function classify(m: Incoming, state: ConciergeState, now: number) {
  const body = scheduleNoticeText(m.body)
  const vip =
    !!m.sender && state.vip.some((name) => m.sender === name || m.sender.split(/\s*</)[0].trim() === name)
  const mention = state.aliases.some((name) => m.body.includes('@' + name))
  const parts = body
    .split(/[\n；;。，,]/)
    .map((s) => s.trim())
    .filter(Boolean)
  const explicitTime = /(?:^|\n)(?:会议时间|开始时间|时间|日期)\s*[:：]\s*([^\n，,。；;]+)/.exec(body)?.[1]
  const scheduleClause = parts.find(
    (s) => !/截止|截至|DDL/i.test(s) && meeting.test(s) && normalizeExpression(s, now).timeFound
  )
  const image = body ? m.imageCandidate : undefined
  const parsed = image ? undefined : localParse(body, now).candidates[0]
  const card = parsed?.startExpression && parsed.startExpression === parsed.sourceText ? parsed : undefined
  const norm = normalizeExpression(card?.startExpression ?? explicitTime ?? scheduleClause ?? body, now)
  const dated = !!image || norm.dateFound || norm.timeFound
  const dueClause = parts.find((s) => isDeadlineExpression(s) || /(?:点|时|分|[:：]\d{2})前/.test(s))
  const deadline = image ? image.deadlineAt : dueClause
    ? ((/(?:后|过).{0,8}(?:截止|提交)|(?:分钟|小时)后/.test(dueClause)
        ? normalizeExpression(dueClause, now).startAt
        : undefined) ?? resolveDeadlineAt(dueClause, now))
    : undefined
  const urgent =
    /立刻|立即|马上.{0,10}(?:确认|回复|处理)|紧急|突发|临时(?:改|变|取消|调整)|来不及|紧迫/.test(
      m.body.replace(/(?:不必|无需|不用|不需要|并不|非|不)(?:立刻|立即|紧急)/g, '')
    ) ||
    (deadline !== undefined && deadline >= now && deadline - now < 2 * HOUR_MS)
  const p0 = vip || urgent
  const noise =
    greeting.test(m.body.trim()) ||
    (m.group &&
      !mention &&
      !dated &&
      !(m.sourceMediaId && taskTopic(body)) &&
      !state.keywords.some((k) => m.body.toLowerCase().includes(k.toLowerCase())))
  const wanted = !!body && (m.source === '待办' || action.test(body))
  const isSchedule =
    (dated && (wanted || meeting.test(body) || !!dueClause || /邮件|通知|截图|收集箱/.test(m.source))) ||
    meeting.test(body)
  const kind: InboxItem['kind'] = isSchedule ? '日程' : wanted ? '待办' : '参考资料'
  const candidate = image ?? (isSchedule ? parsed : undefined)
  const title = image?.title ?? card?.title ?? /^(?:主题|标题|任务)[:：]\s*(.+)/m.exec(body)?.[1]?.trim() ?? candidate?.title ?? summarize(body)
  const location = /(?:地点|地址)\s*[:：]\s*([^\r\n，,。；;]+)/.exec(body)?.[1]?.trim() || candidate?.location
  const reply = mention || /[?？]|请.{0,8}(?:回复|确认|反馈)|等你(?:回复|确认)/.test(m.body)
  const item: InboxItem = {
    id: state.nextId,
    source: m.source,
    sender: m.sender,
    body: m.body,
    title: (title || summarize(m.body)).slice(0, 80),
    at: now,
    kind,
    reply,
    buffered: false,
    done: false,
    location: image?.location ?? location,
    deadline,
    startAt: image ? image.startAt : isSchedule ? norm.startAt : undefined,
    endAt: image ? image.endAt : isSchedule ? norm.endAt : undefined,
    sourceMediaId: m.sourceMediaId ?? image?.sourceMediaId,
    ...(image?.evidence ? { evidence: image.evidence } : {})
  }
  return { item, p0, urgent, noise: !p0 && noise }
}
export function scheduleCard(i: InboxItem): string {
  const end = i.startAt !== undefined && i.endAt !== undefined && i.endAt > i.startAt && i.deadline === undefined
    ? ' 至 ' + (formatDateLabel(i.startAt) === formatDateLabel(i.endAt) ? formatTime(i.endAt) : stamp(i.endAt))
    : ''
  return (
    '#' +
    i.id +
    ' ' +
    i.title +
    ' | ' +
    stamp(i.startAt) + end +
    ' | ' +
    (i.location ?? '地点未注明') +
    ' | ' +
    (i.deadline ? '截止 ' + stamp(i.deadline) : '截止未注明')
  )
}
export function digest(s: ConciergeState): string {
  const batch = s.items.filter((i) => i.buffered)
  const groups = [
    ['需尽快回复', batch.filter((i) => i.reply)],
    ['已提取待办', batch.filter((i) => i.kind === '日程' || i.kind === '待办')],
    ['仅需知晓', batch.filter((i) => !i.reply && i.kind === '参考资料')]
  ] as const
  batch.forEach((i) => {
    i.buffered = false
  })
  const lines = groups
    .filter(([, items]) => items.length)
    .map(
      ([label, items]) =>
        '【' +
        label +
        '】\n' +
        items
          .map((i) =>
            i.kind === '日程'
              ? (i.sender ? i.sender + '：' : '') + scheduleCard(i)
              : '#' + i.id + ' ' + (i.sender ? i.sender + '：' : '') + summarize(i.body)
          )
          .join('\n')
    )
  return (
    '[专注复盘简报]\n核心摘要：' +
    (lines.length ? '\n' + lines.join('\n') : '没有需要处理的暂存消息。') +
    (batch.some((i) => i.kind === '日程') ? '\n建议动作：回复“确认写入 #编号”安排日程。' : '')
  )
}
