// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { beforeEach, expect, it } from 'vitest'
import { recordRequest, type RecordRequest } from '@shared/record-sync'
import { createRecordSync } from '@renderer/components/home/record-sync'
import { useReviewBookStore } from '@renderer/components/home/review-book-storage'

const todoKey = 'pa-home-assignments-v1'
const ideaKey = 'pa-home-thoughts-v1'
const bookKey = 'pa-home-review-book-v1'
const task = { id: 'a', title: '计划', done: false, due: '2026-12-14T16:00', location: '图书馆', delivery: { materials: [{ name: 'private.pdf' }] } }
const read = (key: string) => JSON.parse(localStorage.getItem(key)!)
const none: RecordRequest = { changes: [] }

beforeEach(() => {
  document.body.replaceChildren()
  localStorage.clear()
  useReviewBookStore.getState().clear()
  localStorage.setItem(todoKey, JSON.stringify([task]))
})

it('sends deltas to two cursors, including deletions, and recovers from a renderer restart', () => {
  const sync = createRecordSync()
  const one = sync(none)
  expect(one.full).toBe(true)
  expect(JSON.stringify(one)).not.toContain('private.pdf')
  expect(sync({ cursor: one.cursor, changes: [] })).toEqual({ full: false, cursor: one.cursor, entries: [] })
  localStorage.setItem(ideaKey, JSON.stringify([{ id: 'a', text: '灵感', updatedAt: 10 }]))
  const two = sync({ cursor: one.cursor, changes: [] })
  expect(two.entries.map(e => e.key)).toEqual(['thought:a'])
  localStorage.removeItem(todoKey)
  expect(sync({ cursor: two.cursor, changes: [] }).entries).toEqual([{ key: 'todo:a' }])
  expect(sync({ cursor: one.cursor, changes: [] }).entries).toHaveLength(2)
  expect(createRecordSync()({ cursor: two.cursor, changes: [] }).full).toBe(true)
})

it('replays completion safely, preserves delivery details and rejects stale changes', () => {
  const sync = createRecordSync()
  const change = { key: 'todo:a', before: { text: '计划' }, after: { text: '安排', done: true } }
  sync({ changes: [change] })
  const completed = read(todoKey)[0]
  expect(completed).toMatchObject({ ...task, title: '安排', done: true, completedAt: expect.any(Number) })
  sync({ changes: [change] })
  expect(read(todoKey)).toEqual([completed])
  const stale = sync({ changes: [{ ...change, after: { text: '旧的修改' } }] })
  expect(stale.entries[0]?.issue).toBeTruthy()
  expect(read(todoKey)).toEqual([completed])
  expect(sync({ changes: [{ key: change.key, before: change.after }] }).entries[0]?.issue).toContain('交付')
})

it('writes only plain text, protects formatted originals and does not send HTML', () => {
  localStorage.setItem(ideaKey, JSON.stringify([{ id: 'old', text: '原文', html: '<b>原文</b>', updatedAt: 1 }]))
  const sync = createRecordSync()
  const result = sync({ changes: [
    { key: 'thought:old', before: { text: '原文' }, after: { text: '改过' } },
    { key: 'thought:added', after: { text: '<img src=x>' } }
  ] })
  expect(result.entries.find(e => e.key === 'thought:old')?.issue).toContain('富文本')
  expect(JSON.stringify(result)).not.toContain('<b>')
  expect(read(ideaKey)[0].html).toBeUndefined()
  expect(read(ideaKey)[1].html).toBe('<b>原文</b>')
})

it('syncs the handwritten page while keeping the generated review read-only', () => {
  const day = '2026-12-14'
  const key = 'review:review-' + day
  localStorage.setItem(bookKey, JSON.stringify({ [day]: { note: '今天', review: '自动复盘' } }))
  const sync = createRecordSync()
  const result = sync({ changes: [{ key, before: { text: '今天' }, after: { text: '写完了' } }] })
  expect(result.entries.find(e => e.key === key)?.value?.ai).toBe('自动复盘')
  expect(useReviewBookStore.getState().pages[day]?.note).toBe('写完了')
  sync({ changes: [{ key, before: { text: '写完了' } }] })
  expect(read(bookKey)[day].review).toBe('自动复盘')
  expect(read(bookKey)[day].note).toBe('')
  sync({ changes: [{ key, after: { text: '手机新建手记' } }] })
  expect(read(bookKey)[day]).toMatchObject({ note: '手机新建手记', review: '自动复盘' })
})

it('syncs detailed fields, file and formatted text without exposing desktop file paths', () => {
  const sync = createRecordSync()
  const f = { name: '任务.txt', data: 'eA==' }
  const extra = { deadline: '2026-12-28T11:30', place: '教室', file: f }
  sync({ details: true, changes: [
    { key: 'todo:mobile', after: { text: '实验', extra } },
    { key: 'todo:part', after: { text: '子项', extra: { parent: 'mobile' } } },
    { key: 'thought:rich', after: { text: '加粗', extra: { html: '<b onclick="bad()">加粗</b>' } } }
  ] })
  expect(read(todoKey)[1]).toMatchObject({ due: extra.deadline, location: extra.place, phoneFile: f })
  expect(read(todoKey)[2].parentId).toBe('mobile')
  expect(read(ideaKey)[0].html).toBe('<b>加粗</b>')
  expect(JSON.stringify(sync({ details: true, changes: [] }))).not.toContain('private.pdf')
})

it('blocks malformed keys, invalid dates and duplicate writes in a batch', () => {
  const add = { key: 'todo:a', after: { text: 'a' } }
  for (const changes of [[add, add], [{ ...add, key: 'review:review-2026-02-30' }], [{ ...add, key: '__proto__' }], [{ key: 'todo:no-operation' }]]) {
    expect(recordRequest.safeParse({ changes }).success).toBe(false)
  }
})

it('protects the desktop draft and fails closed if a local list cannot be read', () => {
  document.body.innerHTML = '<form data-record-edit="todo:a"></form>'
  const sync = createRecordSync()
  expect(sync({ changes: [{ key: 'todo:a', before: { text: '计划' }, after: { text: '改' } }] }).entries[0]?.issue).toContain('正在编辑')
  localStorage.setItem(ideaKey, 'broken')
  expect(() => sync(none)).toThrow()
  expect(localStorage.getItem(ideaKey)).toBe('broken')
})
