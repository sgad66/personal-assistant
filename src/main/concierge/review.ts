import type { DbShape } from '../storage/data-store'
import type { ScheduleService } from '../services/schedule-service'
import { addDays, formatTime, HOUR_MS, MINUTE_MS, normalizeExpression, startOfDay } from '@shared/time-kit'
import { errorText } from '@shared/message-catalog'
import { type ConciergeState, markEventDone, stamp } from './inbox'

interface ReviewTask {
  key: string
  title: string
  startAt: number
  duration: number
}
function tasks(s: ConciergeState, db: DbShape): ReviewTask[] {
  const scheduled = db.events
    .filter(
      (e) =>
        e.status === 'active' &&
        !s.completedEvents.includes(e.eventId) &&
        (e.isDeadlineOnly ||
          /任务|待办|写|做|复习|提交|检查点|里程碑|完成|报告|准备|整理|作业|修改/.test(e.title))
    )
    .map((e) => ({ key: e.eventId, title: e.title, startAt: e.startAt, duration: e.endAt - e.startAt }))
  const collected = s.items
    .filter((i) => !i.done && !i.eventId && !i.buffered && (i.kind === '待办' || i.kind === '日程'))
    .map((i) => ({
      key: '#' + i.id,
      title: i.title,
      startAt: i.startAt ?? i.at,
      duration: i.startAt && i.endAt ? i.endAt - i.startAt : 30 * MINUTE_MS
    }))
  return [...scheduled, ...collected].sort((a, b) => a.startAt - b.startAt)
}
function nextSlot(task: ReviewTask, db: DbShape, s: ConciergeState, now: number): number | undefined {
  const day = addDays(startOfDay(now), 1)
  let start = day + 9 * HOUR_MS
  const occupied = [
    ...db.events.filter((e) => e.status === 'active' && e.eventId !== task.key),
    ...s.items
      .filter((i) => !i.done && !i.eventId && '#' + i.id !== task.key && i.startAt && i.endAt)
      .map((i) => ({ startAt: i.startAt!, endAt: i.endAt! }))
  ].sort((a, b) => a.startAt - b.startAt)
  for (const event of occupied) {
    if (event.startAt >= start + task.duration) break
    start = Math.max(start, event.endAt)
  }
  return start + task.duration <= day + 22 * HOUR_MS ? start : undefined
}
function nextPrompt(s: ConciergeState, db: DbShape, now: number, list: ReviewTask[]): string {
  const current = list.find((t) => t.key === s.review[0])
  if (!current) return '[睡前复盘]\n核心摘要：今天的事项已复盘完毕。'
  const slot = nextSlot(current, db, s, now)
  return (
    '[睡前复盘]\n核心摘要：待处理 ' +
    s.review.length +
    ' 项。当前是「' +
    current.title +
    '」。\n建议动作：[顺延至明天] [改期] [直接取消]，已完成可回复“已完成”。\n明日建议：' +
    (slot
      ? formatTime(slot) + ' 开始，预留 ' + Math.ceil(current.duration / MINUTE_MS) + ' 分钟。'
      : '明日日程已满，请指定其他时间。')
  )
}
export function startReview(s: ConciergeState, db: DbShape, now: number): string {
  const today = startOfDay(now)
  const list = tasks(s, db).filter((t) => t.startAt >= today && t.startAt < addDays(today, 1))
  s.review = list.map((t) => t.key)
  const titles = list.map((t) => t.title).join('、')
  return nextPrompt(s, db, now, list) + (titles ? '\n今日未完成：' + titles : '')
}
export function reviewChoice(
  text: string,
  s: ConciergeState,
  db: DbShape,
  now: number,
  schedule: ScheduleService
): string | undefined {
  if (!s.review.length || !/^(?:顺延至明天|顺延到明天|改期|直接取消|已完成)(?:$|[：:，,\s]|到|至)/.test(text))
    return
  const list = tasks(s, db)
  const current = list.find((t) => t.key === s.review[0])
  if (!current) {
    s.review = s.review.filter((key) => list.some((t) => t.key === key))
    return nextPrompt(s, db, now, list)
  }
  const item = s.items.find((i) => '#' + i.id === current.key)
  let result: string
  if (text === '直接取消' || text === '已完成') {
    if (item) {
      item.done = true
      if (text === '直接取消') item.cancelled = true
      else item.completedAt = now
    } else if (text === '直接取消') {
      const removed = schedule.cancelEvent(current.key, now)
      if (!removed.ok) return '[睡前复盘]\n核心摘要：' + errorText(removed.error.code)
    } else markEventDone(s, current.key, now)
    result = text === '已完成' ? '已完成，辛苦了。' : '已取消。'
  } else {
    const next = text.startsWith('顺延')
      ? nextSlot(current, db, s, now)
      : normalizeExpression(text, now).startAt
    if (!next || next <= now) return '[睡前复盘]\n建议动作：回复“改期到后天下午三点”等具体时间。'
    const endAt = next + current.duration
    if (item) {
      item.startAt = next
      item.endAt = endAt
      if (item.checkAt !== undefined) item.checkAt = next
    } else {
      const deadlineAt = db.events.find((e) => e.eventId === current.key)?.deadlineAt
      const changed = schedule.updateEvent(current.key, { startAt: next, endAt, deadlineAt }, { now })
      if (!changed.ok)
        return (
          '[睡前复盘]\n核心摘要：' + errorText(changed.error.code) + '\n建议动作：回复“改期到…”选择空闲时段。'
        )
    }
    result = '已改到 ' + stamp(next) + '。'
  }
  s.review.shift()
  return nextPrompt(s, db, now, list) + '\n处理结果：「' + current.title + '」' + result
}
