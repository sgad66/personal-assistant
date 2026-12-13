import { randomUUID } from 'node:crypto'
import type {
  ConversationMessage,
  ConversationSession,
  ConversationThread,
  PendingIntent
} from '@shared/domain/types'
import type {
  ConversationListResponse,
  ConversationSummaryItemDto,
  NewConversationOutcome
} from '@shared/ipc-contracts'
import { fail, ok, type Result } from '@shared/result'
import type { DataStore, DbShape } from './data-store'

const MAX_ARCHIVED_CONVERSATIONS = 50
const LEGACY_ACTIVE_ID = 'conv_current'

function generateConversationId(now: number, avoidId?: string): string {
  const build = (): string => `conv_${now.toString(36)}_${randomUUID().slice(0, 8)}`
  let candidate = build()
  if (avoidId && candidate === avoidId) {
    candidate = build()
  }
  return candidate
}

function cleanSnippet(text: string): string {
  return text
    .replace(/【附件】/g, '')
    .replace(/【图片】/g, '')
    .replace(/【语音(?:\s*\d+\s*秒)?】/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function deriveConversationTitle(messages: readonly ConversationMessage[]): string {
  for (const message of messages) {
    if (message.role !== 'user') continue
    const cleaned = cleanSnippet(message.content)
    if (cleaned.length > 0) return truncate(cleaned, 28)
  }
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    const cleaned = cleanSnippet(message.content)
    if (cleaned.length > 0) return truncate(cleaned, 28)
  }
  const firstUser = messages.find((message) => message.role === 'user')
  if (firstUser) {
    if (firstUser.modality === 'image' || firstUser.media?.some((item) => item.kind === 'image')) {
      return '图片对话'
    }
    if (firstUser.modality === 'voice' || firstUser.media?.some((item) => item.kind === 'voice')) {
      return '语音对话'
    }
  }
  return '历史对话'
}

function deriveConversationPreview(messages: readonly ConversationMessage[]): string {
  const last = messages[messages.length - 1]
  if (!last) return ''
  const cleaned = cleanSnippet(last.content)
  if (cleaned.length > 0) return truncate(cleaned, 64)
  if (last.media?.some((item) => item.kind === 'image') || last.modality === 'image') {
    return '【图片】'
  }
  if (last.media?.some((item) => item.kind === 'voice') || last.modality === 'voice') {
    return '【语音】'
  }
  return truncate(last.content.replace(/\s+/g, ' ').trim(), 64)
}

function buildSummaryItems(draft: DbShape): ConversationListResponse {
  const activeId = draft.activeConversationId ?? LEGACY_ACTIVE_ID
  const archived = (draft.conversations ?? [])
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(
      (thread): ConversationSummaryItemDto => ({
        conversationId: thread.conversationId,
        title: thread.title,
        preview: deriveConversationPreview(thread.messages),
        messageCount: thread.messages.length,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        isActive: false
      })
    )

  if (draft.messages.length === 0) {
    return { activeConversationId: activeId, items: archived }
  }

  const activeItem: ConversationSummaryItemDto = {
    conversationId: activeId,
    title: deriveConversationTitle(draft.messages),
    preview: deriveConversationPreview(draft.messages),
    messageCount: draft.messages.length,
    createdAt: draft.messages[0]?.createdAt ?? draft.session.updatedAt,
    updatedAt: draft.messages[draft.messages.length - 1]?.createdAt ?? draft.session.updatedAt,
    isActive: true
  }
  return {
    activeConversationId: activeId,
    items: [activeItem, ...archived]
  }
}

function archiveCurrent(draft: DbShape, now: number): string | undefined {
  if (draft.messages.length === 0) return undefined
  const archiveId =
    draft.activeConversationId && draft.activeConversationId !== LEGACY_ACTIVE_ID
      ? draft.activeConversationId
      : generateConversationId(now)
  const messages = draft.messages.slice(-500)
  const thread: ConversationThread = {
    conversationId: archiveId,
    title: deriveConversationTitle(messages),
    messages,
    ...(draft.summary ? { summary: draft.summary } : {}),
    createdAt: messages[0]?.createdAt ?? now,
    updatedAt: messages[messages.length - 1]?.createdAt ?? now
  }
  const rest = (draft.conversations ?? []).filter((item) => item.conversationId !== archiveId)
  draft.conversations = [thread, ...rest]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_ARCHIVED_CONVERSATIONS)
  return archiveId
}

export function appendMessageToDraft(draft: DbShape, message: ConversationMessage): void {
  draft.messages.push(message)
  if (draft.messages.length > 500) draft.messages = draft.messages.slice(-500)
}

export class ConversationRepository {
  constructor(private readonly store: DataStore) {}

  appendMessage(message: ConversationMessage): Result<ConversationMessage> {
    return this.store.write((draft) => {
      appendMessageToDraft(draft, message)
      return message
    })
  }

  deleteMessage(messageId: string, now: number): Result<{ messageId: string }> {
    const exists = this.store.read((draft) =>
      draft.messages.some((message) => message.messageId === messageId)
    )
    if (!exists.ok) return fail('E_VALIDATION_FAILED', '该对话已不存在')
    if (!exists.data) return fail('E_VALIDATION_FAILED', '该对话已不存在')
    return this.store.write((draft) => {
      draft.messages = draft.messages.filter((message) => message.messageId !== messageId)
      for (const event of draft.events) {
        if (event.evidence?.messageId === messageId) delete event.evidence
      }
      draft.summary = undefined
      draft.session = { state: 'idle', updatedAt: now }
      return { messageId }
    })
  }

  listMessages(limit = 200): Result<ConversationMessage[]> {
    return this.store.read((draft) => draft.messages.slice(-limit))
  }

  getSession(): ConversationSession {
    return this.store.snapshot().session
  }

  saveSession(patch: Partial<ConversationSession>, now: number): Result<ConversationSession> {
    return this.store.write((draft) => {
      draft.session = { ...draft.session, ...patch, updatedAt: now }
      return draft.session
    })
  }

  setPendingIntent(intent: PendingIntent | undefined, now: number): Result<ConversationSession> {
    return this.saveSession({ pendingIntent: intent }, now)
  }

  lastClientMessageId(): string | undefined {
    return this.store.session.lastClientMessageId
  }

  markClientMessageId(clientMessageId: string, now: number): Result<ConversationSession> {
    return this.saveSession({ lastClientMessageId: clientMessageId }, now)
  }

  listConversations(): Result<ConversationListResponse> {
    return this.store.read((draft) => buildSummaryItems(draft))
  }

  startNewConversation(now: number): Result<NewConversationOutcome> {
    return this.store.write((draft) => {
      const archivedConversationId = archiveCurrent(draft, now)
      const nextActiveId = generateConversationId(now, archivedConversationId)
      draft.activeConversationId = nextActiveId
      draft.messages = []
      delete draft.summary
      draft.session = { state: 'idle', updatedAt: now }
      const list = buildSummaryItems(draft)
      return {
        activeConversationId: nextActiveId,
        ...(archivedConversationId ? { archivedConversationId } : {}),
        conversations: list.items
      }
    })
  }

  switchConversation(
    conversationId: string,
    now: number
  ): Result<{
    activeConversationId: string
    messages: ConversationMessage[]
    conversations: readonly ConversationSummaryItemDto[]
  }> {
    const snap = this.store.snapshot()
    const currentActiveId = snap.activeConversationId ?? LEGACY_ACTIVE_ID
    if (conversationId === currentActiveId) {
      return ok({
        activeConversationId: currentActiveId,
        messages: snap.messages,
        conversations: buildSummaryItems(snap).items
      })
    }
    if (!(snap.conversations ?? []).some((item) => item.conversationId === conversationId)) {
      return fail('E_VALIDATION_FAILED', '该历史对话已不存在')
    }
    return this.store.write((draft) => {
      const existing = draft.conversations ?? []
      const target = existing.find((item) => item.conversationId === conversationId)
      if (!target) {
        throw new Error('该历史对话已不存在')
      }
      draft.conversations = existing.filter((item) => item.conversationId !== conversationId)
      archiveCurrent(draft, now)
      draft.conversations = (draft.conversations ?? []).filter(
        (item) => item.conversationId !== target.conversationId
      )
      draft.activeConversationId = target.conversationId
      draft.messages = target.messages.slice(-500)
      if (target.summary) {
        draft.summary = target.summary
      } else {
        delete draft.summary
      }
      draft.session = { state: 'idle', updatedAt: now }
      return {
        activeConversationId: target.conversationId,
        messages: draft.messages.slice(),
        conversations: buildSummaryItems(draft).items
      }
    })
  }

  deleteConversation(
    conversationId: string,
    now: number
  ): Result<{
    conversationId: string
    activeConversationId: string
    messages: ConversationMessage[]
    conversations: readonly ConversationSummaryItemDto[]
  }> {
    const snap = this.store.snapshot()
    const currentActiveId = snap.activeConversationId ?? LEGACY_ACTIVE_ID
    const isActiveTarget = conversationId === currentActiveId && snap.messages.length > 0
    const isArchivedTarget = (snap.conversations ?? []).some(
      (item) => item.conversationId === conversationId
    )
    if (!isActiveTarget && !isArchivedTarget) {
      return fail('E_VALIDATION_FAILED', '该历史对话已不存在')
    }
    return this.store.write((draft) => {
      const activeId = draft.activeConversationId ?? LEGACY_ACTIVE_ID
      const messages = conversationId === activeId ? draft.messages :
        draft.conversations?.find(item => item.conversationId === conversationId)?.messages ?? []
      const removed = new Set(messages.map(item => item.messageId))
      for (const event of draft.events) {
        if (event.evidence?.messageId && removed.has(event.evidence.messageId)) delete event.evidence
      }
      if (conversationId === activeId) {
        draft.messages = []
        delete draft.summary
        draft.session = { state: 'idle', updatedAt: now }
        draft.activeConversationId = generateConversationId(now, conversationId)
      } else {
        draft.conversations = (draft.conversations ?? []).filter(
          (item) => item.conversationId !== conversationId
        )
      }
      const list = buildSummaryItems(draft)
      return {
        conversationId,
        activeConversationId: list.activeConversationId,
        messages: draft.messages.slice(),
        conversations: list.items
      }
    })
  }
}
