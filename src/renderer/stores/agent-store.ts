import { create } from 'zustand'
import type {
  AgentStreamEvent,
  ConversationMessageDto,
  ConversationSummaryItemDto,
  ConversationTurn,
  FailurePresentationDto,
  InputPart,
  MessageMediaAttachment,
  MessageQuote,
  ResolutionCommand,
  RetryAffordance,
  SubmitEnvelope
} from '@shared/ipc-contracts'
import type { ConflictItem, ConversationState, ParsePreview } from '@shared/domain/types'
import { translate } from '@shared/message-catalog'
import { chooseQuickTask, quickTaskWindow } from '@shared/context/quick-task'
import { readAssignments } from '../components/home/assignment-storage'
import { readProgress } from '../focus-progress'
import { buildEnvelope } from '../input-collector'
import { invalidateMediaPreview } from '../media-preview-cache'


export type RetryState = 'idle' | 'auto_retrying' | 'auto_retry_failed' | 'manual_retrying'

export interface PendingAsk {
  readonly clientMessageId: string
  readonly localMessageId: string
  readonly stage: string
  readonly streamingText?: string
  readonly startedAt: number
}

interface SendOptions {
  readonly retryOf?: string
  readonly attachment?: SubmitEnvelope['attachment']
  readonly quotes?: readonly MessageQuote[]
  readonly awaitCompletion?: boolean
}

interface AgentState {
  messages: ConversationMessageDto[]
  conversationState: ConversationState
  parsePreview?: ParsePreview
  candidates?: readonly ParsePreview[]
  conflicts?: readonly ConflictItem[]
  busy: boolean
  pending: readonly PendingAsk[]
  quoted: readonly MessageQuote[]
  error?: string
  lastEnvelope?: SubmitEnvelope
  lastTurn?: ConversationTurn
  failure?: FailurePresentationDto
  retry?: RetryAffordance
  retryState?: RetryState
  retryStartedAt?: number
  lastFailedModality?: ConversationMessageDto['modality']
  mediaPickerRequest?: 'image' | 'voice'
  initialized: boolean
  seedPrompt?: string
  activeConversationId?: string
  conversations: readonly ConversationSummaryItemDto[]
  init: () => Promise<void>
  reload: () => Promise<void>
  loadConversations: () => Promise<void>
  startNewConversation: () => Promise<{ readonly ok: boolean; readonly archivedConversationId?: string }>
  switchConversation: (conversationId: string) => Promise<boolean>
  deleteConversation: (conversationId: string) => Promise<boolean>
  sendText: (text: string) => Promise<boolean>
  sendParts: (parts: readonly InputPart[], options?: SendOptions) => Promise<boolean>
  resolve: (command: ResolutionCommand) => Promise<boolean>
  retryLast: () => Promise<boolean>
  deleteMessage: (messageId: string) => Promise<boolean>
  appendMessage: (message: ConversationMessageDto) => void
  reselectMedia: (kind: 'image' | 'voice') => void
  consumeMediaPicker: () => void
  setSeedPrompt: (text: string) => void
  consumeSeedPrompt: () => void
  clearError: () => void
  quoteMessage: (message: ConversationMessageDto, excerpt?: string) => void
  removeQuote: (messageId: string) => void
  clearQuotes: () => void
  resetLocalState: () => void
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cleaned = error.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, '')
    return cleaned.length > 0 ? cleaned : '操作失败，请重试'
  }
  return '操作失败，请重试'
}

function optimisticContent(parts: readonly InputPart[], attachment?: SubmitEnvelope['attachment']): string {
  if (attachment) {
    return [`【附件】${attachment.name}`, attachment.question].filter(Boolean).join('\n').slice(0, 1000)
  }
  const pieces: string[] = []
  for (const part of parts) {
    if (part.kind === 'text') pieces.push(part.text)
    else if (part.kind === 'voice') pieces.push(`【语音 ${Math.round(part.durationMs / 1000)} 秒】`)
    else pieces.push('【图片】')
  }
  return pieces.join(' ').slice(0, 1000)
}

function optimisticMedia(parts: readonly InputPart[]): MessageMediaAttachment[] | undefined {
  const media: MessageMediaAttachment[] = []
  for (const part of parts) {
    if (part.kind === 'image') {
      media.push({
        kind: 'image',
        mediaId: `local:${part.tempFilePath}`,
        mimeType: part.mimeType
      })
    } else if (part.kind === 'voice') {
      media.push({
        kind: 'voice',
        mediaId: `local:${part.tempFilePath}`,
        mimeType: 'audio/wav',
        durationMs: part.durationMs
      })
    }
  }
  return media.length > 0 ? media : undefined
}

function replaceUserMessage(
  messages: readonly ConversationMessageDto[],
  clientMessageId: string,
  userMessage: ConversationMessageDto
): ConversationMessageDto[] {
  const localId = `local_${clientMessageId}`
  const index = messages.findIndex(
    (message) => message.messageId === localId || message.messageId === userMessage.messageId
  )
  const existing = index >= 0 ? messages[index] : undefined
  const merged =
    userMessage.media && userMessage.media.length > 0
      ? userMessage
      : existing?.media && existing.media.length > 0
        ? { ...userMessage, media: existing.media }
        : userMessage
  const next = messages.filter(
    (message, i) => i === index || (message.messageId !== localId && message.messageId !== userMessage.messageId)
  )
  const at = index >= 0 ? next.indexOf(messages[index]!) : -1
  if (at >= 0) next[at] = merged
  else next.push(merged)
  return next
}

const streamedMessageIds = new Set<string>()

export function wasMessageStreamed(messageId: string): boolean {
  return streamedMessageIds.has(messageId)
}

function recordStreamedMessage(messageId: string): void {
  if (streamedMessageIds.size >= 200) {
    const first = streamedMessageIds.values().next().value
    if (first !== undefined) streamedMessageIds.delete(first)
  }
  streamedMessageIds.add(messageId)
}

function markMessagesDisplayed(messages: readonly ConversationMessageDto[]): void {
  for (const message of messages) {
    if (message.role === 'assistant') {
      recordStreamedMessage(message.messageId)
    }
  }
}

function applyTurn(
  set: (partial: Partial<AgentState> | ((state: AgentState) => Partial<AgentState>)) => void,
  turn: ConversationTurn,
  clientMessageId?: string
): void {
  set((state) => {
    const prevPending =
      clientMessageId !== undefined
        ? state.pending.find((item) => item.clientMessageId === clientMessageId)
        : undefined
    if (prevPending?.streamingText && prevPending.streamingText.length > 0) {
      recordStreamedMessage(turn.assistantMessage.messageId)
    }
    let messages =
      clientMessageId !== undefined
        ? replaceUserMessage(state.messages, clientMessageId, turn.userMessage)
        : state.messages.some((message) => message.messageId === turn.userMessage.messageId)
          ? state.messages.slice()
          : [...state.messages, turn.userMessage]
    if (!messages.some((message) => message.messageId === turn.assistantMessage.messageId)) {
      messages = [...messages, turn.assistantMessage]
    }
    const pending =
      clientMessageId !== undefined
        ? state.pending.filter((item) => item.clientMessageId !== clientMessageId)
        : state.pending
    return {
      messages,
      pending,
      conversationState: turn.state,
      parsePreview: turn.parsePreview,
      candidates: turn.candidates,
      conflicts: turn.conflicts,
      error: undefined,
      lastTurn: turn,
      failure: turn.failure,
      retry: turn.retry,
      retryState: turn.retryState ?? 'idle',
      retryStartedAt: undefined,
      lastFailedModality:
        turn.assistantMessage.status === 'failed' ? turn.assistantMessage.modality : undefined
    }
  })
}

let streamSubscribed = false

export const useAgentStore = create<AgentState>((set, get) => {
  const submissions = new Set<string>()
  let transitionSeq = 0
  let historySeq = 0
  let listSeq = 0
  let transitioning = false
  let reloadDeferred = false

  const flushReload = (): void => {
    if (!reloadDeferred || transitioning || get().busy) return
    reloadDeferred = false
    void get().reload()
  }

  const beginTransition = (): number => {
    transitioning = true
    historySeq += 1
    listSeq += 1
    return ++transitionSeq
  }

  const finishTransition = (seq: number): void => {
    if (seq !== transitionSeq) return
    transitioning = false
    flushReload()
  }

  const handleStream = (event: AgentStreamEvent): void => {
    if (!get().pending.some((ask) => ask.clientMessageId === event.clientMessageId)) return
    if (event.kind === 'accepted') {
      set((state) => ({
        messages: replaceUserMessage(state.messages, event.clientMessageId, event.userMessage),
        pending: state.pending.map((item) =>
          item.clientMessageId === event.clientMessageId ? { ...item, stage: '正在理解你的输入…' } : item
        )
      }))
      return
    }
    if (event.kind === 'progress') {
      set((state) => ({
        pending: state.pending.map((item) =>
          item.clientMessageId === event.clientMessageId ? { ...item, stage: event.stage } : item
        )
      }))
      return
    }
    if (event.kind === 'delta') {
      set((state) => ({
        pending: state.pending.map((item) =>
          item.clientMessageId === event.clientMessageId
            ? { ...item, stage: '正在生成回复…', streamingText: event.text }
            : item
        )
      }))
      return
    }
    if (event.kind === 'turn') {
      applyTurn(set, event.turn, event.clientMessageId)
      void get().loadConversations()
      return
    }
    set((state) => {
      const pending = state.pending.filter((item) => item.clientMessageId !== event.clientMessageId)
      const localId = `local_${event.clientMessageId}`
      return {
        pending,
        retryStartedAt: undefined,
        retryState: 'idle',
        messages: state.messages.map((message) =>
          message.messageId === localId ? { ...message, status: 'failed' as const } : message
        ),
        error: event.errorText
      }
    })
  }

  return {
    messages: [],
    conversationState: 'idle',
    busy: false,
    pending: [],
    quoted: [],
    initialized: false,
    seedPrompt: undefined,
    retryState: 'idle',
    activeConversationId: undefined,
    conversations: [],

    init: async () => {
      if (!streamSubscribed) {
        streamSubscribed = true
        window.pa.agent.onStream(handleStream)
      }
      if (get().initialized) return
      set({ initialized: true })
      const seq = transitionSeq
      const listRequest = ++listSeq
      try {
        const [history, list] = await Promise.all([
          window.pa.agent.history({ limit: 100 }),
          window.pa.agent.listConversations?.()
        ])
        if (seq !== transitionSeq || transitioning) return
        markMessagesDisplayed(history)
        set((state) => {
          const nextConversations = list && listRequest === listSeq
            ? {
                activeConversationId: list.activeConversationId,
                conversations: list.items,
                ...(list.pendingConflict && state.conversationState === 'idle' && !state.busy
                  ? { conversationState: 'conflict' as const, ...list.pendingConflict }
                  : {})
              }
            : {}
          if (state.messages.length === 0) return { messages: history, ...nextConversations }
          const known = new Set(state.messages.map((message) => message.messageId))
          const older = history.filter((message) => !known.has(message.messageId))
          return older.length > 0
            ? { messages: [...older, ...state.messages], ...nextConversations }
            : nextConversations
        })
      } catch (error) {
        if (seq === transitionSeq) set({ initialized: false, error: errorMessage(error) })
      }
    },

    reload: async () => {
      if (transitioning || get().busy) {
        reloadDeferred = true
        return
      }
      const seq = ++historySeq
      const listRequest = ++listSeq
      try {
        const [history, list] = await Promise.all([
          window.pa.agent.history({ limit: 200 }),
          window.pa.agent.listConversations?.()
        ])
        if (seq !== historySeq) return
        markMessagesDisplayed(history)
        set({
          messages: history,
          ...(list && listRequest === listSeq
            ? { activeConversationId: list.activeConversationId, conversations: list.items }
            : {})
        })
      } catch (error) {
        if (seq === historySeq) set({ error: errorMessage(error) })
      }
    },

    loadConversations: async () => {
      if (transitioning) return
      const seq = ++listSeq
      try {
        const list = await window.pa.agent.listConversations?.()
        if (list && seq === listSeq) {
          set({ activeConversationId: list.activeConversationId, conversations: list.items })
        }
      } catch {
        // 列表刷新失败不打断当前对话
      }
    },

    startNewConversation: async () => {
      if (get().busy || transitioning) return { ok: false }
      const seq = beginTransition()
      set({ error: undefined })
      try {
        const outcome = await window.pa.agent.newConversation()
        if (seq !== transitionSeq) return { ok: false }
        streamedMessageIds.clear()
        set({
          messages: [],
          activeConversationId: outcome.activeConversationId,
          conversations: outcome.conversations,
          conversationState: 'idle',
          parsePreview: undefined,
          candidates: undefined,
          conflicts: undefined,
          quoted: [],
          error: undefined,
          lastEnvelope: undefined,
          lastTurn: undefined,
          failure: undefined,
          retry: undefined,
          retryState: 'idle',
          retryStartedAt: undefined,
          lastFailedModality: undefined
        })
        return {
          ok: true,
          ...(outcome.archivedConversationId
            ? { archivedConversationId: outcome.archivedConversationId }
            : {})
        }
      } catch (error) {
        if (seq === transitionSeq) set({ error: errorMessage(error) })
        return { ok: false }
      } finally {
        finishTransition(seq)
      }
    },

    switchConversation: async (conversationId) => {
      if (get().busy) return false
      const seq = beginTransition()
      set({ error: undefined })
      try {
        const outcome = await window.pa.agent.switchConversation({ conversationId })
        if (seq !== transitionSeq) return false
        streamedMessageIds.clear()
        markMessagesDisplayed(outcome.messages)
        set({
          messages: [...outcome.messages],
          activeConversationId: outcome.activeConversationId,
          conversations: outcome.conversations,
          conversationState: 'idle',
          parsePreview: undefined,
          candidates: undefined,
          conflicts: undefined,
          quoted: [],
          error: undefined,
          lastEnvelope: undefined,
          lastTurn: undefined,
          failure: undefined,
          retry: undefined,
          retryState: 'idle',
          retryStartedAt: undefined,
          lastFailedModality: undefined
        })
        return true
      } catch (error) {
        if (seq === transitionSeq) set({ error: errorMessage(error) })
        return false
      } finally {
        finishTransition(seq)
      }
    },

    deleteConversation: async (conversationId) => {
      if (get().busy || transitioning) return false
      const seq = beginTransition()
      set({ error: undefined })
      try {
        const currentActiveId = get().activeConversationId
        const outcome = await window.pa.agent.deleteConversation({ conversationId })
        if (seq !== transitionSeq) return false
        markMessagesDisplayed(outcome.messages)
        const activeReplaced =
          conversationId === currentActiveId || outcome.activeConversationId !== currentActiveId
        set({
          activeConversationId: outcome.activeConversationId,
          conversations: outcome.conversations,
          error: undefined,
          ...(activeReplaced
            ? {
                messages: [...outcome.messages],
                conversationState: 'idle',
                parsePreview: undefined,
                candidates: undefined,
                conflicts: undefined,
                quoted: [],
                lastEnvelope: undefined,
                lastTurn: undefined,
                failure: undefined,
                retry: undefined,
                retryState: 'idle',
                retryStartedAt: undefined,
                lastFailedModality: undefined
              }
            : {})
        })
        return true
      } catch (error) {
        if (seq === transitionSeq) set({ error: errorMessage(error) })
        return false
      } finally {
        finishTransition(seq)
      }
    },

    sendText: (text) => get().sendParts([{ kind: 'text', text }]),

    sendParts: async (parts, options) => {
      if (parts.length === 0 || transitioning || (get().busy && submissions.size === 0)) return false
      const quoted = options?.quotes && options.quotes.length > 0 ? options.quotes : get().quoted
      const part = parts.length === 1 ? parts[0] : undefined
      const taskWindow = !options?.attachment && part?.kind === 'text' ? quickTaskWindow(part.text) : undefined
      const nextSteps = new Map<string, string>()
      if (taskWindow) {
        for (const row of readProgress()) {
          if (!row.actual && row.assignmentId && row.next && !nextSteps.has(row.assignmentId)) {
            nextSteps.set(row.assignmentId, row.next.slice(0, 240))
          }
        }
      }
      const quickTask = taskWindow ? chooseQuickTask(taskWindow, readAssignments(), nextSteps) : undefined
      const envelope: SubmitEnvelope = {
        ...buildEnvelope(parts),
        ...(options?.attachment ? { attachment: options.attachment } : {}),
        ...(options?.retryOf ? { retryOf: options.retryOf } : {}),
        ...(quickTask ? { quickTask } : {}),
        ...(quoted.length > 0 ? { quotes: quoted } : {})
      }

      historySeq += 1
      submissions.add(envelope.clientMessageId)
      const localMessageId = `local_${envelope.clientMessageId}`
      const localMedia = optimisticMedia(parts)
      const optimistic: ConversationMessageDto = {
        messageId: localMessageId,
        role: 'user',
        content: optimisticContent(parts, options?.attachment),
        modality: envelope.modality,
        createdAt: Date.now(),
        status: 'parsed',
        ...(quoted.length > 0 ? { quotes: quoted } : {}),
        ...(localMedia ? { media: localMedia } : {})
      }
      set((state) => {
        const pending = [
          ...state.pending,
          {
            clientMessageId: envelope.clientMessageId,
            localMessageId,
            stage: '正在发送…',
            startedAt: Date.now()
          }
        ]
        return {
          messages: [...state.messages, optimistic],
          pending,
          busy: true,
          error: undefined,
          lastEnvelope: envelope,
          retryStartedAt: Date.now(),
          quoted: [],
          ...(options?.retryOf ? { retryState: 'manual_retrying' as const } : {})
        }
      })

      const submit = async (): Promise<boolean> => {
        try {
          const turn = await window.pa.agent.submit(envelope)
          if (!submissions.has(envelope.clientMessageId)) return false
          handleStream({ kind: 'turn', clientMessageId: envelope.clientMessageId, turn })
          return true
        } catch (error) {
          handleStream({ kind: 'failed', clientMessageId: envelope.clientMessageId, errorText: errorMessage(error) })
          return false
        } finally {
          if (submissions.delete(envelope.clientMessageId)) {
            set({ busy: submissions.size > 0 })
            flushReload()
          }
        }
      }
      const completion = submit()
      if (options?.awaitCompletion) return completion
      void completion
      return true
    },

    resolve: async (command) => {
      if (get().busy || transitioning) return false
      const seq = transitionSeq
      historySeq += 1
      set({ busy: true, error: undefined })
      try {
        const turn = await window.pa.agent.resolve(command)
        if (seq !== transitionSeq) return false
        applyTurn(set, turn)
        void get().loadConversations()
        return true
      } catch (error) {
        if (seq === transitionSeq) set({ error: errorMessage(error) })
        return false
      } finally {
        if (seq === transitionSeq) {
          set({ busy: false })
          flushReload()
        }
      }
    },

    retryLast: async () => {
      const { lastEnvelope, retry, lastTurn, busy } = get()
      if (busy || transitioning) return false
      if (!lastEnvelope) {
        set({ error: '没有可重试的内容，请重新输入' })
        return false
      }
      const affordance: RetryAffordance =
        retry ?? { available: true, kind: lastEnvelope.parts.some((part) => part.kind !== 'text') ? 'media' : 'text' }
      if (affordance.kind === 'text') {
        return get().sendParts(lastEnvelope.parts, { attachment: lastEnvelope.attachment })
      }
      if (!affordance.available) {
        set({ error: translate('ai.fail.mediaExpired'), retryState: 'idle' })
        return false
      }
      const retryOf = lastTurn?.assistantMessage.messageId
      return get().sendParts(lastEnvelope.parts, { attachment: lastEnvelope.attachment, retryOf })
    },

    reselectMedia: (kind) => set({ mediaPickerRequest: kind, error: undefined }),
    consumeMediaPicker: () => set({ mediaPickerRequest: undefined }),

    deleteMessage: async (messageId) => {
      set({ error: undefined })
      try {
        await window.pa.agent.deleteMessage({ messageId })
        set((state) => ({
          messages: state.messages.filter((message) => message.messageId !== messageId),
          quoted: state.quoted.filter((quote) => quote.messageId !== messageId),
          conversationState: 'idle',
          parsePreview: undefined,
          candidates: undefined,
          conflicts: undefined,
          lastEnvelope: undefined,
          lastTurn: undefined,
          failure: undefined,
          retry: undefined,
          retryState: 'idle',
          retryStartedAt: undefined,
          lastFailedModality: undefined
        }))
        void get().loadConversations()
        return true
      } catch (error) {
        set({ error: errorMessage(error) })
        return false
      }
    },

    setSeedPrompt: (text) => set({ seedPrompt: text }),
    consumeSeedPrompt: () => set({ seedPrompt: undefined }),
    clearError: () => set({ error: undefined }),

    appendMessage: (message) =>
      set((state) =>
        state.messages.some((item) => item.messageId === message.messageId)
          ? {}
          : { messages: [...state.messages, message] }
      ),

    quoteMessage: (message, excerpt) =>
      set((state) => {
        if (state.quoted.some((quote) => quote.messageId === message.messageId)) {
          return { quoted: state.quoted.filter((quote) => quote.messageId !== message.messageId) }
        }
        const text = (excerpt ?? message.content).trim().slice(0, 500)
        if (text.length === 0) return {}
        return {
          quoted: [...state.quoted, { messageId: message.messageId, role: message.role, excerpt: text }].slice(-5)
        }
      }),
    removeQuote: (messageId) =>
      set((state) => ({ quoted: state.quoted.filter((quote) => quote.messageId !== messageId) })),
    clearQuotes: () => set({ quoted: [] }),
    resetLocalState: () => {
      beginTransition()
      transitioning = false
      reloadDeferred = false
      submissions.clear()
      streamedMessageIds.clear()
      set({
        messages: [],
        conversationState: 'idle',
        parsePreview: undefined,
        candidates: undefined,
        conflicts: undefined,
        busy: false,
        pending: [],
        quoted: [],
        error: undefined,
        lastEnvelope: undefined,
        lastTurn: undefined,
        failure: undefined,
        retry: undefined,
        retryState: 'idle',
        retryStartedAt: undefined,
        lastFailedModality: undefined,
        seedPrompt: undefined,
        activeConversationId: undefined,
        conversations: []
      })
    }
  }
})

useAgentStore.subscribe((state, previous) => {
  if (state.messages === previous.messages) return
  const retained = new Set(state.messages.flatMap((message) => message.media?.map((part) => part.mediaId) ?? []))
  for (const message of previous.messages) {
    for (const part of message.media ?? []) {
      if (part.mediaId.startsWith('local:') && !retained.has(part.mediaId)) invalidateMediaPreview(part.mediaId)
    }
  }
})
