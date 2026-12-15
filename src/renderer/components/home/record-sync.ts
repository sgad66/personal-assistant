import { z } from 'zod'
import { formatLocalDate } from '@shared/time-kit'
import { REVIEW_NOTE_LIMIT, reviewDateSchema } from '@shared/daily-review'
import type { RecordEntry, RecordReply, RecordRequest, RecordExtra } from '@shared/record-sync'
import { ASSIGNMENTS_STORAGE_KEY } from './assignment-storage'
import { THOUGHTS_STORAGE_KEY, cleanThoughtHtml } from './thoughts'
import { REVIEW_STORAGE_KEY, useReviewBookStore } from './review-book-storage'

// Preserve fields that have no mobile editor. Never turn an unreadable store into an empty list.
const todo = z.object({
  id: z.string(), title: z.string(), done: z.boolean(), due: z.string(),
  completedAt: z.number().optional(), parentId: z.string().optional(), delivery: z.object({ source: z.string().optional() }).passthrough().optional(),
  location: z.string().optional(), minutes: z.number().optional(),
  phoneFile: z.object({ name: z.string(), data: z.string() }).optional(), phoneReport: z.string().optional()
}).passthrough()
const thought = z.object({
  id: z.string(), text: z.string(), html: z.string().optional(), updatedAt: z.number()
}).passthrough()
const pages = z.record(reviewDateSchema, z.object({
  note: z.string().optional(), review: z.string().optional()
}).passthrough())

function readHome() {
  return {
    todos: todo.array().parse(JSON.parse(localStorage.getItem(ASSIGNMENTS_STORAGE_KEY) ?? '[]')),
    thoughts: thought.array().parse(JSON.parse(localStorage.getItem(THOUGHTS_STORAGE_KEY) ?? '[]')),
    book: pages.parse(JSON.parse(localStorage.getItem(REVIEW_STORAGE_KEY) ?? '{}'))
  }
}

type Home = ReturnType<typeof readHome>
type Value = NonNullable<RecordEntry['value']>

function project(home: Home, detailed: boolean): Map<string, Value> {
  const rows = new Map<string, Value>()
  function details(value: RecordExtra) {
    return detailed && Object.values(value).some(v => v !== undefined) ? value : undefined
  }
  for (const row of home.todos) rows.set('todo:' + row.id, {
    text: row.title, done: row.done, due: row.due, extra: details({
      deadline: row.due || undefined, place: row.location, minutes: row.minutes, parent: row.parentId,
      source: row.delivery?.source || undefined, file: row.phoneFile, report: row.phoneReport
    })
  })
  for (const row of home.thoughts) rows.set('thought:' + row.id, {
    text: row.text, day: formatLocalDate(row.updatedAt), extra: details({ html: row.html })
  })
  for (const [day, page] of Object.entries(home.book)) {
    if (page.note || page.review) rows.set('review:review-' + day, { text: page.note ?? '', day, ai: page.review, extra: details({ summary: page.review }) })
  }
  return rows
}

function same(a?: Value, b?: Value): boolean {
  return a?.text === b?.text && !!a?.done === !!b?.done && JSON.stringify(a?.extra) === JSON.stringify(b?.extra)
}

function apply(home: Home, change: RecordRequest['changes'][number], current: Value | undefined, detailed: boolean): string | undefined {
  const { key, before, after } = change
  if (same(after, current) || (!after && current?.ai && !current.text)) return
  // An AI summary can exist before the first handwritten note for this day.
  const emptyPage = key.startsWith('review:') && !before?.text && !current?.text && !after?.extra?.summary && !before?.extra
  if (!emptyPage && !same(before, current)) return current ? '两端内容不同' : '电脑已删除这条记录'
  if (Array.from(document.querySelectorAll<HTMLElement>('[data-record-edit]')).some(el =>
    el.dataset.recordEdit === key && (el.tagName !== 'TEXTAREA' || el === document.activeElement))) {
    return '电脑正在编辑，请先完成编辑'
  }
  const id = key.slice(key.indexOf(':') + 1)
  const now = Date.now()
  if (key.startsWith('todo:')) {
    const row = home.todos.find(item => item.id === id)
    if (!after) {
      if (row?.delivery || row?.phoneFile || home.todos.some(item => item.parentId === id)) return '含交付资料或子任务，请在电脑删除'
      home.todos = home.todos.filter(item => item.id !== id)
    } else {
      if (!after.text.trim() || after.text.length > 120) return '待办标题应为 1 到 120 个字符'
      const done = !!after.done
      const target: Home['todos'][number] = row ?? { id, due: '', title: after.text, done: false }
      if (detailed) {
        const x = after.extra
        if (x?.parent && x.parent !== row?.parentId &&
          (x.parent === id || !home.todos.some(r => r.id === x.parent && !r.parentId) ||
            home.todos.some(r => r.parentId === id))) return '请先同步父任务，且只支持一级子任务'
        if (row?.delivery?.source && row.delivery.source !== x?.source) return '已有交付原文，请在电脑更换'
        Object.assign(target, {
          due: x?.deadline ?? '', location: x?.place, minutes: x?.minutes,
          parentId: x?.parent, phoneFile: x?.file, phoneReport: x?.report,
          delivery: row?.delivery ?? (x?.source ? { source: x.source, materials: [], receipt: false } : undefined)
        })
      }
      if (target.done !== done) target.completedAt = done ? now : undefined
      Object.assign(target, { title: after.text, done })
      if (!row) home.todos.push(target)
    }
  } else if (key.startsWith('thought:')) {
    const row = home.thoughts.find(item => item.id === id)
    if ((!detailed || !after) && row?.html && /<(?:b|strong|u|s|strike|ul|li)\b/i.test(row.html)) return '电脑随想含富文本排版，可保留两份'
    const html = detailed && after?.extra?.html ? cleanThoughtHtml(after.extra.html) : undefined
    if (!after) home.thoughts = home.thoughts.filter(item => item.id !== id)
    else if (!after.text.trim()) return '随想不能为空'
    else if (row) {
      row.text = after.text
      row.html = html
      row.updatedAt = now
    } else home.thoughts.unshift({ id, text: after.text, html, updatedAt: now })
  } else {
    const day = id.slice('review-'.length)
    const note = after?.text ?? ''
    if (note.length > REVIEW_NOTE_LIMIT) return '复盘手记最多 6000 个字符'
    const page = home.book[day] ?? {}
    const review = after?.extra?.summary || page.review
    if (note || review) home.book[day] = { ...page, note, review }
    else delete home.book[day]
  }
  return undefined
}

function persist(home: Home, dirty: Set<string>): void {
  if (dirty.has('todo')) {
    localStorage.setItem(ASSIGNMENTS_STORAGE_KEY, JSON.stringify(home.todos))
    window.dispatchEvent(new Event('pa:assignments'))
  }
  if (dirty.has('thought')) localStorage.setItem(THOUGHTS_STORAGE_KEY, JSON.stringify(home.thoughts))
  if (dirty.has('review')) {
    localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(home.book))
    useReviewBookStore.setState({ pages: home.book })
  }
  if (dirty.size) window.dispatchEvent(new Event('pa:records'))
}

// Cursors live as long as the window. A restart or a large deletion batch triggers a full comparison.
export function createRecordSync() {
  let epoch = crypto.randomUUID()
  let revision = 0
  let previous = new Map<string, Value>()
  const versions = new Map<string, number>()
  return (request: RecordRequest): RecordReply => {
    const home = readHome()
    const detailed = !!request.details
    const original = project(home, detailed)
    const issues = new Map<string, string | undefined>()
    const dirty = new Set<string>()
    for (const change of request.changes) {
      const current = original.get(change.key)
      const issue = apply(home, change, current, detailed)
      issues.set(change.key, issue)
      if (!issue && !same(current, change.after)) dirty.add(change.key.split(':')[0]!)
    }
    persist(home, dirty)
    const rows = dirty.size ? project(home, detailed) : original
    if (versions.size - rows.size > 1024) {
      epoch = crypto.randomUUID()
      versions.clear()
      previous.clear()
    }
    const [origin, position] = request.cursor?.split('/') ?? []
    const since = Number(position)
    const full = origin !== epoch || !Number.isSafeInteger(since) || since < 0 || since > revision
    const next = revision + 1
    const mark = (key: string): void => {
      revision = next
      versions.set(key, revision)
    }
    for (const [key, value] of rows) {
      if (JSON.stringify(value) !== JSON.stringify(previous.get(key))) mark(key)
    }
    for (const key of previous.keys()) if (!rows.has(key)) mark(key)
    previous = rows
    const keys = full ? new Set(rows.keys()) : new Set<string>()
    if (!full) for (const [key, version] of versions) if (version > since) keys.add(key)
    for (const key of issues.keys()) keys.add(key)
    const entries = Array.from(keys, key => ({ key, value: rows.get(key), issue: issues.get(key) }))
    return { cursor: epoch + '/' + revision, full, entries }
  }
}
