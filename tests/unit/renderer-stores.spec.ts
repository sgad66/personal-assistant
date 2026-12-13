// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentStreamEvent, ConversationMessageDto, ConversationTurn } from '@shared/ipc-contracts'
import type { WeekView } from '@shared/domain/types'
import { planImportBatch } from '@shared/import/plan'
import { DAY_MS, getWeekStart } from '@shared/time-kit'
import { useAgentStore } from '@renderer/stores/agent-store'
import { useImportStore } from '@renderer/stores/import-store'
import { useMindStore } from '@renderer/stores/mind-store'
import { useScheduleStore } from '@renderer/stores/schedule-store'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

afterEach(() => {
  useAgentStore.getState().resetLocalState()
  useAgentStore.setState(useAgentStore.getInitialState())
  useImportStore.getState().cancelBatch()
  useMindStore.setState(useMindStore.getInitialState())
  useScheduleStore.setState(useScheduleStore.getInitialState())
  vi.unstubAllGlobals()
})

it('matches queue entries to original File objects even with rejected files and duplicate names', () => {
  const rejected = new File(['image'], 'capture.png')
  const accepted = new File(['first'], 'notes.txt')
  const duplicate = new File(['other'], 'notes.txt')
  const files = [rejected, accepted, duplicate]
  const store = useImportStore.getState()
  store.enqueue(planImportBatch(files), files)
  expect(store.fileAt(0)).toBe(accepted)
  expect(store.fileAt(1)).toBe(duplicate)
  expect(store.fileAt(2)).toBe(rejected)
  expect(useImportStore.getState().batch?.files.map((file) => file.phase)).toEqual(['queued', 'queued', 'skipped'])
})

it('defers reload during an awaited submission and keeps busy until its IPC promise settles', async () => {
  let emit!: (event: AgentStreamEvent) => void
  const waiting = deferred<ConversationTurn>()
  const message = (messageId: string, role: 'user' | 'assistant'): ConversationMessageDto => ({
    messageId, role, content: messageId, status: 'parsed', modality: 'text', createdAt: 1
  })
  const turn: ConversationTurn = { userMessage: message('question', 'user'), assistantMessage: message('reply', 'assistant'), state: 'idle' }
  const history = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([turn.userMessage, turn.assistantMessage])
  const switchConversation = vi.fn()
  vi.stubGlobal('pa', {
    agent: {
      onStream: (listener: (event: AgentStreamEvent) => void) => { emit = listener },
      history, switchConversation, submit: () => waiting.promise
    }
  })
  await useAgentStore.getState().init()
  const completion = useAgentStore.getState().sendParts([{ kind: 'text', text: '导入文件' }], { awaitCompletion: true })
  const { clientMessageId, localMessageId } = useAgentStore.getState().pending[0]!
  emit({ kind: 'delta', clientMessageId, text: '正在解析' })
  await useAgentStore.getState().reload()
  expect(history).toHaveBeenCalledTimes(1)
  expect(useAgentStore.getState().messages[0]?.messageId).toBe(localMessageId)
  expect(useAgentStore.getState().pending[0]?.streamingText).toBe('正在解析')
  emit({ kind: 'turn', clientMessageId, turn })
  expect(useAgentStore.getState().busy).toBe(true)
  expect(await useAgentStore.getState().switchConversation('old')).toBe(false)
  expect(switchConversation).not.toHaveBeenCalled()
  waiting.resolve(turn)
  expect(await completion).toBe(true)
  expect(history).toHaveBeenCalledTimes(2)
  expect(useAgentStore.getState().busy).toBe(false)
  expect(useAgentStore.getState().messages).toEqual([turn.userMessage, turn.assistantMessage])
})

it('guards a pending decision against double clicks, navigation and stale replies after reset', async () => {
  const waiting = deferred<ConversationTurn>()
  const resolve = vi.fn(() => waiting.promise)
  vi.stubGlobal('pa', { agent: { resolve } })
  const store = useAgentStore.getState()
  const confirmation = store.resolve({ kind: 'confirm_candidates', selectedIndexes: [0] })
  expect(useAgentStore.getState().busy).toBe(true)
  expect(await store.resolve({ kind: 'reject_candidates' })).toBe(false)
  expect(await store.switchConversation('archived')).toBe(false)
  expect(await store.sendText('新输入')).toBe(false)
  expect(resolve).toHaveBeenCalledTimes(1)
  store.resetLocalState()
  const message = { content: '旧对话', status: 'parsed', modality: 'text', createdAt: 1 } as const
  waiting.resolve({
    userMessage: { ...message, messageId: '1', role: 'user' },
    assistantMessage: { ...message, messageId: '2', role: 'assistant' },
    state: 'idle'
  })
  expect(await confirmation).toBe(false)
  expect(useAgentStore.getState().messages).toEqual([])
  expect(useAgentStore.getState().busy).toBe(false)
})

it('ignores a late history read and an out-of-order switch response', async () => {
  const oldest = deferred<object>()
  const latest = deferred<object>()
  const history = deferred<ConversationMessageDto[]>()
  vi.stubGlobal('pa', { agent: {
    history: () => history.promise,
    switchConversation: vi.fn().mockReturnValueOnce(oldest.promise).mockReturnValueOnce(latest.promise)
  } })
  const staleReload = useAgentStore.getState().reload()
  const first = useAgentStore.getState().switchConversation('first')
  const second = useAgentStore.getState().switchConversation('second')
  latest.resolve({ activeConversationId: 'second', conversations: [], messages: [] })
  expect(await second).toBe(true)
  oldest.resolve({ activeConversationId: 'first', conversations: [], messages: [] })
  expect(await first).toBe(false)
  history.resolve([{ messageId: 'stale', role: 'user', content: 'stale', status: 'parsed', modality: 'text', createdAt: 0 }])
  await staleReload
  expect(useAgentStore.getState().activeConversationId).toBe('second')
  expect(useAgentStore.getState().messages).toEqual([])
})

it('returns to the current week while an older request is still loading', async () => {
  const current = getWeekStart(Date.now())
  const weekMs = 7 * DAY_MS
  const older = deferred<WeekView>()
  const weekView = (weekStart: number): WeekView => ({
    weekStart, weekEndExclusive: weekStart + weekMs, days: [], totalCount: 0, revision: 1
  })
  const week = vi.fn().mockReturnValueOnce(older.promise).mockResolvedValueOnce(weekView(current))
  vi.stubGlobal('pa', { schedule: { week } })
  useScheduleStore.setState({ week: weekView(current) })
  const pending = useScheduleStore.getState().load(current - weekMs)
  expect(await useScheduleStore.getState().goToCurrentWeek(current)).toBe('loaded')
  older.resolve(weekView(current - weekMs))
  await pending
  expect(week).toHaveBeenLastCalledWith({ weekStart: current })
  expect(useScheduleStore.getState().week?.weekStart).toBe(current)
})

it('keeps a pending week when a schedule notification triggers a refresh', async () => {
  const next = getWeekStart(Date.now()) + 7 * DAY_MS
  const older = deferred<WeekView>()
  const latest = { weekStart: next, weekEndExclusive: next + 7 * DAY_MS, revision: 2, totalCount: 0, days: [] }
  const week = vi.fn().mockReturnValueOnce(older.promise).mockResolvedValueOnce(latest)
  vi.stubGlobal('pa', { schedule: { week } })
  const pending = useScheduleStore.getState().load(next)
  useScheduleStore.getState().invalidate(2)
  expect(week).toHaveBeenLastCalledWith({ weekStart: next })
  older.resolve({ ...latest, revision: 1 })
  await pending
  expect(useScheduleStore.getState()).toMatchObject({ weekAnchor: next, week: latest, loading: false })
})

it('ignores a detail response after changing selection or dismissing the drawer', async () => {
  const first = deferred<object>()
  const closing = deferred<object>()
  const detail = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce({ eventId: 'new' })
    .mockReturnValueOnce(closing.promise)
  vi.stubGlobal('pa', { schedule: { detail } })
  const schedule = useScheduleStore.getState()
  const previous = schedule.openDetail('old')
  await schedule.openDetail('new')
  first.resolve({ eventId: 'old' })
  await previous
  expect(useScheduleStore.getState().detail?.eventId).toBe('new')
  const last = schedule.openDetail('last')
  schedule.closeDetail()
  closing.resolve({ eventId: 'last' })
  await last
  expect(useScheduleStore.getState()).toMatchObject({ detail: undefined, detailOpen: false })
})

it('reports a saved change even when reloading the details fails', async () => {
  const detail = vi.fn().mockResolvedValueOnce({ eventId: 'saved' }).mockRejectedValueOnce(new Error('无法读取'))
  const saved = { eventId: 'saved', conflicts: [] }
  const update = vi.fn().mockResolvedValue(saved)
  vi.stubGlobal('pa', { schedule: { detail, update, week: vi.fn().mockResolvedValue({ revision: 3 }) } })
  const schedule = useScheduleStore.getState()
  await schedule.openDetail('saved')
  expect(await schedule.updateEvent({ eventId: 'saved', title: '新标题' })).toEqual(saved)
  expect(update).toHaveBeenCalledTimes(1)
  expect(useScheduleStore.getState().error).toContain('已保存修改')
  expect(useScheduleStore.getState().detailOpen).toBe(false)
})

it('does not replace the open event drawer when another event is updated', async () => {
  const detail = vi.fn().mockResolvedValue({ eventId: 'drawer' })
  vi.stubGlobal('pa', { schedule: {
    detail, update: vi.fn().mockResolvedValue({ eventId: 'reminder' }),
    week: vi.fn().mockResolvedValue({ revision: 4 })
  } })
  await useScheduleStore.getState().openDetail('drawer')
  await useScheduleStore.getState().updateEvent({ eventId: 'reminder', deadlineReminderIntervalHours: 12 })
  expect(detail).toHaveBeenCalledTimes(1)
  expect(useScheduleStore.getState().detail?.eventId).toBe('drawer')
})

it('reports all darkroom IPC errors and clears the kickoff loading state', async () => {
  const fail = vi.fn().mockRejectedValue(new Error('请求失败'))
  vi.stubGlobal('pa', { mind: {
    updateSettings: fail, deleteFragment: fail, acknowledgeKickoff: fail, archiveCrystal: fail, dismissSpark: fail,
    dismissRescue: fail, previewRescue: fail, generateKickoff: fail, dropFragment: fail, runSweep: fail
  } })
  const store = useMindStore.getState()
  for (const operation of [
    () => store.updateSettings({}), () => store.deleteFragment('id'), () => store.acknowledgeKickoff('id'),
    () => store.archiveCrystal('id'), () => store.dismissSpark('id'), () => store.dismissRescue('id')
  ]) {
    expect(await operation()).toBe(false)
    expect(useMindStore.getState().error).toBe('请求失败')
  }
  expect(await store.previewRescue()).toEqual({ reason: '请求失败' })
  expect(await store.dropFragment({ text: '一条碎片' })).toBeUndefined()
  expect(await store.runSweep()).toBeUndefined()
  expect(await store.generateKickoff()).toBeUndefined()
  expect(useMindStore.getState()).toMatchObject({ generatingKickoff: false, dropping: false, sweeping: false, error: '请求失败' })
})
