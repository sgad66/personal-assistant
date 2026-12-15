import type { SourceEvidence } from './domain/types'
import { DAY_MS, normalizeExpression, startOfDay } from './time-kit'

export type TaskSourceKind = '截图' | '邮件' | '手记'

export interface TaskSource {
  readonly id: string
  readonly kind: TaskSourceKind
  readonly title: string
  readonly text: string
  readonly at: number
  readonly sender?: string
  readonly mediaId?: string
  readonly region?: SourceEvidence['region']
}

export interface TaskMerge {
  readonly title: string
  readonly sources: readonly TaskSource[]
}

export const TASK_SOURCE_AGE = 14 * DAY_MS

const eventName = /答辩|评审会|组会|研讨会|面试|讲座/
const dateLead = /^(?:(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]|(?:这|本|下)?(?:周|星期)[一二三四五六日天]|今天|明天|后天)+\s*/
const timeLead = /^(?:上午|中午|下午|晚上|早上)?\s*(?:[零〇一二两三四五六七八九十\d]{1,3}[点时](?:半|\d{1,2}分?)?|\d{1,2}[:：]\d{2})\s*/
const genericName = /^(?:本次|这次|这场|同一场|我们组|学校|线上|线下|毕业|开题|中期|预|复试|项目)*$/

function topics(text: string): string[] {
  return text.split(/[\n。；;，,！？!?]/).flatMap(clause => {
    const event = eventName.exec(clause)
    if (!event) return []
    const subject = clause.slice(0, event.index)
      .replace(/^.*?[：:](?!\d)/, '')
      .replace(/^(?:关于|请于|定于|提醒|记得|准备|参加|确认|这场|本次|这次|我们组的|我的|我们的|「|《|\s)+/, '')
      .replace(dateLead, '').replace(timeLead, '')
      .replace(/^(?:进行|举行|参加|安排|开始|的|是|\s)+/, '').trim()
    const round = /^\s*[（(]?(第[一二三四五六七八九十\d]+[组场轮])/.exec(clause.slice(event.index + event[0].length))
    return subject.length <= 32 ? [subject + event[0] + (round?.[1] ?? '')] : []
  })
}

export function taskTopic(text: string): string | undefined {
  const names = [...new Set(topics(text))]
  // A source covering several named meetings is not evidence for any one of them.
  const specific = names.filter(name => !genericName.test(name.replace(eventName, '')))
  if (specific.length === 1) return specific[0]
  const kinds = new Set(names.map(name => eventName.exec(name)?.[0]))
  if (!specific.length && kinds.size === 1) return names.sort((a, b) => b.length - a.length)[0]
  return undefined
}

function identify(source: TaskSource) {
  const title = taskTopic(source.title)
  const fromText = source.text.length <= 32_000 ? taskTopic(source.text) : undefined
  const topic = title && !genericName.test(title.replace(eventName, '')) ? title : fromText ?? title
  if (!topic || /取消|改期|改到|延期|推迟|另行通知/.test(source.text)) return
  const bounded = source.text.split(/[\n。；;，,]/).filter(line =>
    !/截止|截至|之前|点前|提交时间|预计|大概/.test(line))
  const time = normalizeExpression(bounded.join('，'), source.at)
  return {
    source, title: topic, kind: eventName.exec(topic)![0],
    key: topic.replace(/[\s《》「」"'“”·]/g, '').toLowerCase(),
    generic: genericName.test(topic.replace(eventName, '')),
    date: time.dateFound && time.startAt !== undefined ? startOfDay(time.startAt) : undefined,
    startAt: time.dateFound && time.timeFound ? time.startAt : undefined
  }
}

type Matchable = NonNullable<ReturnType<typeof identify>>

function conflict(left: Matchable, right: Matchable): boolean {
  return (left.date !== undefined && right.date !== undefined && left.date !== right.date) ||
    (left.startAt !== undefined && right.startAt !== undefined && left.startAt !== right.startAt)
}

function sameEvent(left: Matchable, right: Matchable): boolean {
  if (left.kind !== right.kind) return false
  if (!left.generic && !right.generic) return left.key === right.key
  return left.startAt !== undefined && left.startAt === right.startAt &&
    (left.generic && right.key.endsWith(left.key) || right.generic && left.key.endsWith(right.key))
}

function ambiguous(source: Matchable, other: Matchable, all: readonly Matchable[]): boolean {
  return all.some(alternative => sameEvent(source, alternative) && !conflict(source, alternative) &&
    (conflict(other, alternative) || !other.generic && !alternative.generic && other.key !== alternative.key))
}

export function suggestTaskMerges(sources: readonly TaskSource[], now: number): TaskMerge[] {
  const identified = sources.filter(source => source.at >= now - TASK_SOURCE_AGE)
    .map(identify).filter(row => row !== undefined)
  const groups: TaskMerge[] = []
  const used = new Set<string>()
  // Prefer named items as anchors. Check every pair so an undated source cannot bridge two events.
  for (const anchor of [...identified].sort((a, b) => Number(a.generic) - Number(b.generic))) {
    if (used.has(anchor.source.id)) continue
    const group = [anchor]
    for (const row of identified) {
      if (row === anchor || used.has(row.source.id) || !sameEvent(anchor, row)) continue
      if (group.some(item => conflict(item, row)) ||
        ambiguous(anchor, row, identified) || ambiguous(row, anchor, identified)) continue
      group.push(row)
    }
    if (new Set(group.map(row => row.source.kind)).size < 2) continue
    group.forEach(row => used.add(row.source.id))
    groups.push({ title: anchor.title, sources: group.map(row => row.source) })
  }
  return groups
}
