import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConversationRepository } from '@main/storage/conversation-repository'
import { DataStore, createEmptyDb, type DbShape } from '@main/storage/data-store'
import type { ConversationMessage } from '@shared/domain/types'

function msg(
  id: string,
  role: 'user' | 'assistant',
  content: string,
  createdAt = 1_000,
  modality: ConversationMessage['modality'] = 'text'
): ConversationMessage {
  return {
    messageId: id,
    role,
    content,
    modality,
    createdAt,
    status: 'parsed'
  }
}

describe('多对话归档与切换（ConversationRepository）', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('开启新对话时归档当前非空对话并重置会话上下文', () => {
    const initial: DbShape = {
      ...createEmptyDb(1_000),
      messages: [
        msg('m1', 'user', '明天下午三点开项目周会，记得叫上设计同学', 1_100),
        msg('m2', 'assistant', '好的，已为你安排好项目周会。', 1_200)
      ],
      summary: {
        text: '用户安排了项目周会',
        coversUntil: 'm2',
        messageCount: 2,
        updatedAt: 1_200
      },
      session: {
        state: 'clarifying',
        pendingInput: '项目周会',
        updatedAt: 1_200
      }
    }
    const store = new DataStore({ initial, clock: () => 2_000 })
    const repo = new ConversationRepository(store)

    const res = repo.startNewConversation(2_000)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.data.archivedConversationId).toBeTruthy()
    expect(res.data.activeConversationId).not.toBe(res.data.archivedConversationId)
    expect(res.data.conversations).toHaveLength(1)

    const archivedItem = res.data.conversations[0]!
    expect(archivedItem.isActive).toBe(false)
    expect(archivedItem.title).toBe('明天下午三点开项目周会，记得叫上设计同学')
    expect(archivedItem.preview).toBe('好的，已为你安排好项目周会。')
    expect(archivedItem.messageCount).toBe(2)

    const snap = store.snapshot()
    expect(snap.messages).toEqual([])
    expect(snap.summary).toBeUndefined()
    expect(snap.session.state).toBe('idle')
    expect(snap.session.pendingInput).toBeUndefined()
    expect(snap.activeConversationId).toBe(res.data.activeConversationId)
    expect(snap.conversations).toHaveLength(1)
    expect(snap.conversations?.[0]?.summary?.text).toBe('用户安排了项目周会')
  })

  it('当前对话为空时开启新对话不会产生空白历史记录', () => {
    const initial: DbShape = {
      ...createEmptyDb(1_000),
      session: {
        state: 'clarifying',
        pendingInput: '半截输入',
        updatedAt: 1_000
      }
    }
    const store = new DataStore({ initial, clock: () => 2_000 })
    const repo = new ConversationRepository(store)

    const res = repo.startNewConversation(2_000)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.data.archivedConversationId).toBeUndefined()
    expect(res.data.conversations).toHaveLength(0)
    expect(store.snapshot().conversations).toEqual([])
    expect(store.snapshot().session.state).toBe('idle')
  })

  it('旧版数据（无 activeConversationId）可正常列出、置为当前 no-op 并归档', () => {
    const initial: DbShape = {
      ...createEmptyDb(1_000),
      messages: [msg('m1', 'user', '周五交周报', 1_500)]
    }
    const store = new DataStore({ initial, clock: () => 2_000 })
    const repo = new ConversationRepository(store)

    const listed = repo.listConversations()
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.data.activeConversationId).toBe('conv_current')
    expect(listed.data.items).toHaveLength(1)
    expect(listed.data.items[0]?.isActive).toBe(true)

    const noop = repo.switchConversation('conv_current', 2_100)
    expect(noop.ok).toBe(true)
    expect(store.revision).toBe(0)

    const started = repo.startNewConversation(2_200)
    expect(started.ok).toBe(true)
    if (!started.ok) return
    expect(started.data.archivedConversationId).toBeTruthy()
    expect(started.data.archivedConversationId).not.toBe('conv_current')
  })

  it('switchConversation 会原子互换当前对话与目标历史对话并保留各自摘要', () => {
    const store = new DataStore({ initial: createEmptyDb(1_000), clock: () => 2_000 })
    const repo = new ConversationRepository(store)

    repo.appendMessage(msg('a1', 'user', '第一段对话的问题', 1_100))
    repo.appendMessage(msg('a2', 'assistant', '第一段对话的回答', 1_200))
    store.write((draft) => {
      draft.summary = { text: '摘要A', coversUntil: 'a2', messageCount: 2, updatedAt: 1_200 }
    })

    const firstNew = repo.startNewConversation(2_000)
    expect(firstNew.ok).toBe(true)
    if (!firstNew.ok || !firstNew.data.archivedConversationId) return
    const convA = firstNew.data.archivedConversationId

    repo.appendMessage(msg('b1', 'user', '第二段对话的问题', 2_100))
    repo.appendMessage(msg('b2', 'assistant', '第二段对话的回答', 2_200))
    store.write((draft) => {
      draft.summary = { text: '摘要B', coversUntil: 'b2', messageCount: 2, updatedAt: 2_200 }
      draft.session = { state: 'confirming', updatedAt: 2_200 }
    })
    const convB = store.snapshot().activeConversationId!

    const switched = repo.switchConversation(convA, 3_000)
    expect(switched.ok).toBe(true)
    if (!switched.ok) return

    expect(switched.data.activeConversationId).toBe(convA)
    expect(switched.data.messages.map((m) => m.messageId)).toEqual(['a1', 'a2'])
    expect(store.snapshot().summary?.text).toBe('摘要A')
    expect(store.snapshot().session.state).toBe('idle')

    const archivedB = store.snapshot().conversations?.find((item) => item.conversationId === convB)
    expect(archivedB).toBeDefined()
    expect(archivedB?.messages.map((m) => m.messageId)).toEqual(['b1', 'b2'])
    expect(archivedB?.summary?.text).toBe('摘要B')

    const revBeforeNoop = store.revision
    const noop = repo.switchConversation(convA, 3_100)
    expect(noop.ok).toBe(true)
    expect(store.revision).toBe(revBeforeNoop)

    const missing = repo.switchConversation('conv_not_exists', 3_200)
    expect(missing.ok).toBe(false)
    expect(store.revision).toBe(revBeforeNoop)
  })

  it('deleteConversation 支持删除历史对话、清空当前对话，且无效 ID 不改动数据', () => {
    const store = new DataStore({ initial: createEmptyDb(1_000), clock: () => 2_000 })
    const repo = new ConversationRepository(store)

    repo.appendMessage(msg('a1', 'user', '旧对话一', 1_100))
    const newRes = repo.startNewConversation(2_000)
    expect(newRes.ok).toBe(true)
    if (!newRes.ok || !newRes.data.archivedConversationId) return
    const archivedId = newRes.data.archivedConversationId

    repo.appendMessage(msg('b1', 'user', '当前对话二', 2_100))
    const activeId = store.snapshot().activeConversationId!

    const delArchived = repo.deleteConversation(archivedId, 2_500)
    expect(delArchived.ok).toBe(true)
    if (!delArchived.ok) return
    expect(store.snapshot().conversations).toHaveLength(0)
    expect(store.snapshot().messages.map((m) => m.messageId)).toEqual(['b1'])

    const delMissing = repo.deleteConversation('conv_missing', 2_600)
    expect(delMissing.ok).toBe(false)

    const delActive = repo.deleteConversation(activeId, 2_700)
    expect(delActive.ok).toBe(true)
    if (!delActive.ok) return
    expect(delActive.data.messages).toEqual([])
    expect(delActive.data.activeConversationId).not.toBe(activeId)
    expect(store.snapshot().messages).toEqual([])
    expect(store.snapshot().session.state).toBe('idle')
  })

  it('归档超过 50 条历史对话时仅保留最近更新的 50 条', () => {
    const store = new DataStore({ initial: createEmptyDb(1_000), clock: () => 10_000 })
    const repo = new ConversationRepository(store)

    for (let i = 1; i <= 55; i += 1) {
      repo.appendMessage(msg(`m_${i}`, 'user', `第 ${i} 条对话`, 1_000 + i * 100))
      const res = repo.startNewConversation(1_050 + i * 100)
      expect(res.ok).toBe(true)
    }

    const archived = store.snapshot().conversations ?? []
    expect(archived).toHaveLength(50)
    expect(archived[0]?.title).toBe('第 55 条对话')
    expect(archived[49]?.title).toBe('第 6 条对话')
  })

  it('磁盘持久化往返可完整保留 activeConversationId 与 conversations', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-conv-persist-'))
    dirs.push(dir)
    const filePath = join(dir, 'data.json')

    const store1 = new DataStore({ filePath, clock: () => 5_000 })
    const repo1 = new ConversationRepository(store1)
    repo1.appendMessage(msg('m1', 'user', '测试磁盘持久化', 4_100))
    const newRes = repo1.startNewConversation(5_000)
    expect(newRes.ok).toBe(true)
    if (!newRes.ok) return
    repo1.appendMessage(msg('m2', 'user', '新对话里的消息', 5_100))

    const store2 = new DataStore({ filePath, clock: () => 6_000 })
    const snap2 = store2.snapshot()
    expect(snap2.activeConversationId).toBe(newRes.data.activeConversationId)
    expect(snap2.messages.map((m) => m.messageId)).toEqual(['m2'])
    expect(snap2.conversations).toHaveLength(1)
    expect(snap2.conversations?.[0]?.title).toBe('测试磁盘持久化')
  })
})
