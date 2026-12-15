import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AiChannelKind, InputPart } from '@shared/ipc-contracts'
import { quickTaskWindow } from '@shared/context/quick-task'
import { DEFAULT_CHANNEL_STATES, inputHintOf } from '@shared/ai/capability-gate'
import { useNavigationStore } from '../stores/navigation-store'
import { hasOpenModal } from '../modal'
import { PluginTools } from '../components/PluginTools'
import { useAgentStore, type RetryState } from '../stores/agent-store'
import { useAppStore } from '../stores/app-store'
import { useImportStore } from '../stores/import-store'
import { detectFormat } from '@shared/import/detect'
import { decodeTextBytes } from '@shared/import/decode'
import { extractText } from '@shared/import/extract'
import { encodeImportHeader, importTextBudget } from '@shared/import/header'
import { nextImportAction, type ImportDecisionFacts } from '@shared/import/runner'
import { sanitizeFileName } from '@shared/import/text'
import { selectTimeClueWindow } from '@shared/import/time-clues'
import type { ImportTextFormat } from '@shared/import/limits'
import type { ImportPanelContext } from '../components/ImportContextBlock'
import InputBar from '../components/InputBar'
import MessageList from '../components/MessageList'
import ActionPanel from '../components/ActionPanel'
import TaskMergeSuggestions from '../components/TaskMergeSuggestions'
import ConversationHistoryDrawer from '../components/ConversationHistoryDrawer'
import Icon from '../components/Icon'
import { aiStatusShortLabel } from '../ui-text'
import { sourceDisplayNameOf } from '@shared/ai/failure-text'

interface AgentPageProps {
  readonly onOpenSettings: () => void
}

const FIRST_BYTE_HINT_MS = 8_000

export default function AgentPage({ onOpenSettings }: AgentPageProps): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const init = useAgentStore((state) => state.init)
  const sendParts = useAgentStore((state) => state.sendParts)
  const resolve = useAgentStore((state) => state.resolve)
  const retryLast = useAgentStore((state) => state.retryLast)
  const deleteMessage = useAgentStore((state) => state.deleteMessage)
  const clearError = useAgentStore((state) => state.clearError)
  const clearQuotes = useAgentStore((state) => state.clearQuotes)
  const loadConversations = useAgentStore((state) => state.loadConversations)
  const startNewConversation = useAgentStore((state) => state.startNewConversation)
  const switchConversation = useAgentStore((state) => state.switchConversation)
  const deleteConversation = useAgentStore((state) => state.deleteConversation)
  const reselectMedia = useAgentStore((state) => state.reselectMedia)
  const consumeMediaPicker = useAgentStore((state) => state.consumeMediaPicker)
  const messages = useAgentStore((state) => state.messages)
  const conversations = useAgentStore((state) => state.conversations)
  const busy = useAgentStore((state) => state.busy)
  const pending = useAgentStore((state) => state.pending)
  const quoted = useAgentStore((state) => state.quoted)
  const quoteMessage = useAgentStore((state) => state.quoteMessage)
  const removeQuote = useAgentStore((state) => state.removeQuote)
  const error = useAgentStore((state) => state.error)
  const conversationState = useAgentStore((state) => state.conversationState)
  const seedPrompt = useAgentStore((state) => state.seedPrompt)
  const consumeSeedPrompt = useAgentStore((state) => state.consumeSeedPrompt)
  const failure = useAgentStore((state) => state.failure)
  const retry = useAgentStore((state) => state.retry)
  const retryState = useAgentStore((state) => state.retryState)
  const retryStartedAt = useAgentStore((state) => state.retryStartedAt)
  const mediaPickerRequest = useAgentStore((state) => state.mediaPickerRequest)
  const aiStatus = useAppStore((state) => state.home?.aiStatus ?? 'local')
  const sandbox = useAppStore((state) => state.home?.privacySandbox)
  const channelStates = useAppStore((state) => state.home?.aiChannelStates)
  const bindings = useAppStore((state) => state.home?.aiBindings)
  const batch = useImportStore((state) => state.batch)
  const markReading = useImportStore((state) => state.markReading)
  const markFileResult = useImportStore((state) => state.markFileResult)
  const applyTurn = useImportStore((state) => state.applyTurn)
  const fileAt = useImportStore((state) => state.fileAt)
  const setHighlight = useImportStore((state) => state.setHighlight)

  const [localSeed, setLocalSeed] = useState<string | undefined>(undefined)
  const [importContext, setImportContext] = useState<ImportPanelContext | undefined>(undefined)
  const [derivedRetryState, setDerivedRetryState] = useState<RetryState>('idle')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [newChatNotice, setNewChatNotice] = useState<{ readonly archivedId?: string } | undefined>(undefined)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const newChatActionRef = useRef<() => Promise<void>>(async () => undefined)
  const resolvedStates = channelStates ?? DEFAULT_CHANNEL_STATES
  const localText = aiStatus === 'local' || bindings?.text.endpoint === 'local'

  useEffect(() => {
    void init()
  }, [init])

  useLayoutEffect(() => {
    const node = scrollRef.current
    if (!node || !messages.length) return
    // A queued scroll event can arrive after text reflows but before ResizeObserver.
    // Only scrolling up can opt out of following the latest reply.
    let follow = true
    let lastTop = node.scrollTop
    const rememberPosition = (): void => {
      const top = node.scrollTop
      if (node.scrollHeight - node.clientHeight - top <= 24) follow = true
      else if (top < lastTop) follow = false
      lastTop = top
    }
    const scrollToLatest = (): void => {
      if (!follow) return
      node.scrollTop = node.scrollHeight
      lastTop = node.scrollTop
    }
    scrollToLatest()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(scrollToLatest)
    observer.observe(node)
    for (const child of node.children) observer.observe(child)
    node.addEventListener('scroll', rememberPosition, { passive: true })
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', rememberPosition)
    }
  }, [messages.length, messages.at(-1)?.messageId, conversationState])

  useEffect(() => {
    if (!busy || retryStartedAt === undefined) {
      setDerivedRetryState('idle')
      return
    }
    const timer = window.setTimeout(() => setDerivedRetryState('auto_retrying'), FIRST_BYTE_HINT_MS)
    return () => window.clearTimeout(timer)
  }, [busy, retryStartedAt])

  const handleBlockedByCapability = (_channel: AiChannelKind): void => {
    void _channel
  }

  const handleSend = async (parts: InputPart[]): Promise<boolean> => {
    setNewChatNotice(undefined)
    const text = parts.length === 1 && parts[0]?.kind === 'text' ? parts[0].text : undefined
    if (conversationState === 'clarifying' && text && !quickTaskWindow(text)) {
      return resolve({ kind: 'supplement', text })
    }
    return sendParts(parts)
  }

  const handleNewConversation = async (): Promise<void> => {
    if (busy) return
    setHistoryOpen(false)
    if (messages.length === 0) {
      clearError()
      clearQuotes()
      setImportContext(undefined)
      window.requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus())
      return
    }
    const res = await startNewConversation()
    if (res.ok) {
      setImportContext(undefined)
      setNewChatNotice(res.archivedConversationId ? { archivedId: res.archivedConversationId } : {})
      window.setTimeout(() => {
        document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
      }, 0)
    }
  }

  const handleOpenHistory = (): void => {
    setHistoryOpen(true)
    void loadConversations()
  }

  const handleSelectConversation = async (conversationId: string): Promise<void> => {
    if (busy) return
    const ok = await switchConversation(conversationId)
    if (ok) {
      setImportContext(undefined)
      setNewChatNotice(undefined)
      setHistoryOpen(false)
    }
  }

  const handleDeleteConversation = async (conversationId: string): Promise<boolean> => {
    const ok = await deleteConversation(conversationId)
    if (ok && newChatNotice?.archivedId === conversationId) {
      setNewChatNotice(undefined)
    }
    return ok
  }

  newChatActionRef.current = handleNewConversation

  useEffect(() => {
    if (!newChatNotice) return
    const timer = window.setTimeout(() => setNewChatNotice(undefined), 5_000)
    return () => window.clearTimeout(timer)
  }, [newChatNotice])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return
      if (event.key.toLowerCase() !== 'n') return
      if (event.defaultPrevented || event.isComposing || hasOpenModal()) return
      event.preventDefault()
      void newChatActionRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const readOne = async (index: number): Promise<void> => {
    markReading(index)
    const file = fileAt(index)
    if (!file) {
      markFileResult(index, { phase: 'failed', failureKind: 'unreadable', reasonKey: 'import.readFailed' })
      return
    }
    const started = Date.now()
    let buffer: ArrayBuffer
    try {
      buffer = await file.arrayBuffer()
    } catch {
      if (fileAt(index) !== file) return
      markFileResult(index, {
        phase: 'failed',
        failureKind: 'unreadable',
        reasonKey: 'import.readFailed'
      })
      return
    }
    if (fileAt(index) !== file) return
    const decoded = decodeTextBytes(new Uint8Array(buffer))
    if (!decoded.ok) {
      const binary = decoded.reason === 'binary'
      markFileResult(index, {
        phase: 'failed',
        failureKind: binary ? 'no_text' : 'decode',
        reasonKey: binary ? 'import.noText' : 'import.decodeFailed'
      })
      return
    }
    const format = detectFormat(file.name)
    const textFormat: ImportTextFormat =
      format === 'md' || format === 'csv' || format === 'ics' || format === 'json' ? format : 'txt'
    const extracted = extractText(textFormat, decoded.text)
    if (extracted.text.trim().length < 1) {
      markFileResult(index, { phase: 'failed', failureKind: 'no_text', reasonKey: 'import.noText' })
      return
    }
    const fileName = sanitizeFileName(file.name)
    const probe = encodeImportHeader({
      ext: textFormat,
      bytes: file.size,
      chars: extracted.text.length,
      clipped: false,
      fileName
    })
    const win = selectTimeClueWindow(extracted.text, importTextBudget(probe.length))
    if (!win.hasClue) {
      markFileResult(index, {
        phase: 'no_schedule',
        reasonKey: 'import.noScheduleFound',
        durationMs: Date.now() - started
      })
      return
    }
    const header = encodeImportHeader({
      ext: textFormat,
      bytes: file.size,
      chars: win.originalChars,
      clipped: win.clipped,
      fileName
    })
    const body = win.text.slice(0, importTextBudget(header.length))
    markFileResult(index, {
      phase: 'submitting',
      readableChars: body.length,
      originalChars: win.originalChars,
      clipped: win.clipped,
      durationMs: Date.now() - started
    })
    setImportContext({
      fileName,
      readableChars: body.length,
      originalChars: win.originalChars,
      clipped: win.clipped,
      submittedPreview: body,
      fileIndex: index + 1,
      fileTotal: batch?.files.length ?? 1
    })
    const ok = await sendParts([{ kind: 'text', text: `${header}\n${body}` }], { awaitCompletion: true })
    if (fileAt(index) !== file) return
    if (!ok) {
      markFileResult(index, {
        phase: 'failed',
        failureKind: 'parse',
        reasonKey: 'import.decodeFailed',
        durationMs: Date.now() - started
      })
      return
    }
    const turn = useAgentStore.getState().lastTurn
    if (!turn) {
      markFileResult(index, { phase: 'failed', failureKind: 'parse' })
      return
    }
    const facts: ImportDecisionFacts = {
      state: turn.state,
      candidateCount: turn.candidates?.length ?? 0,
      ...(turn.createdEventId ? { createdEventId: turn.createdEventId } : {}),
      ...(turn.errorCode ? { errorCode: turn.errorCode } : {})
    }
    applyTurn(facts)
    if (turn.createdEventId) {
      setHighlight(turn.createdEventId, Date.now() + 3_000)
    }
  }

  useEffect(() => {
    if (!batch || busy) return
    const action = nextImportAction(batch)
    if (action.kind !== 'read') return
    const file = useImportStore.getState().batch?.files[action.index]
    if (!file || file.phase !== 'queued') return
    void readOne(action.index)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch, busy])

  useEffect(() => {
    if (!batch || batch.phase !== 'awaiting_decision' || busy) return
    const turn = useAgentStore.getState().lastTurn
    if (!turn) return
    if (['candidate_select', 'confirming', 'conflict', 'clarifying'].includes(turn.state)) return
    applyTurn({
      state: turn.state,
      candidateCount: turn.candidates?.length ?? 0,
      ...(turn.createdEventId ? { createdEventId: turn.createdEventId } : {}),
      ...(turn.errorCode ? { errorCode: turn.errorCode } : {})
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch?.phase, busy, conversationState])

  const handleUseText = (): void => {
    clearError()
    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  }

  const seedText = seedPrompt ?? localSeed
  const handleSeedConsumed = (): void => {
    if (seedPrompt) consumeSeedPrompt()
    setLocalSeed(undefined)
  }
  const effectiveRetryState: RetryState = busy ? derivedRetryState : retryState ?? 'idle'
  const archivedCount = conversations.filter((item) => !item.isActive).length

  return (
    <main className="page agent-page">
      <header className="page-top agent-rail">
        <div className="page-top-copy chat-summary">
          <div className="chat-heading">
            <h1>对话</h1>
            <span className="chat-provider" title={inputHintOf(aiStatus, resolvedStates, bindings)}>
              <span className={`status-dot ${localText || resolvedStates.text !== 'available' ? 'is-local' : 'is-online'}`} aria-hidden="true" />
              {localText ? '本地解析'
                : bindings ? sourceDisplayNameOf(bindings.text.presetId) : aiStatusShortLabel(aiStatus)}
            </span>
          </div>
          <div className="chat-capabilities" aria-label="输入能力">
            {(['text', 'vision', 'asr'] as const).map((channel, index) => {
              const ready = resolvedStates[channel] === 'available'
              const label = ['文字', '图片', '语音'][index]
              const localMedia = channel !== 'text' && (sandbox || bindings?.[channel].endpoint === 'local')
              const hint = label + (ready ? localMedia ? '在本机识别' : '可用' : '当前不可用')
              return (
                <span key={channel} title={hint} aria-label={hint} className={ready ? '' : 'is-unavailable'}>
                  <Icon name={(['note', 'image', 'mic'] as const)[index]} size={13} />
                  {label}
                </span>
              )
            })}
          </div>
          {sandbox !== undefined && (
            <button type="button" className="chat-capabilities privacy-status" onClick={onOpenSettings}
              title={sandbox ? '在本机处理图片、录音和敏感消息。点击查看连接设置。' : '当前允许按云端配置发送原件。点击查看连接设置。'}>
              <Icon name={sandbox ? 'check' : 'alert'} size={13} />
              隐私沙盒 · {sandbox ? '已开启' : '已关闭'}
            </button>
          )}
        </div>
        <div className="page-top-actions agent-rail-actions">
          <PluginTools type="ai"/>
          <button
            type="button"
            className="btn btn-primary btn-sm agent-rail-btn agent-new-chat-btn"
            aria-label="新对话"
            disabled={busy}
            title={busy ? '正在生成回复，请稍候' : '开启新对话 (Ctrl+Shift+N)'}
            onClick={() => void handleNewConversation()}
          >
            <Icon name="plus" size={15} />
            <span>新对话</span>
          </button>
          <nav className="agent-rail-nav" aria-label="对话导航">
            <button
              type="button"
              className="btn btn-quiet btn-sm agent-rail-btn agent-history-btn"
              aria-label="历史对话"
              aria-expanded={historyOpen}
              aria-haspopup="dialog"
              title="查看并切换历史对话"
              onClick={handleOpenHistory}
            >
              <Icon name="history" size={15} />
              <span>历史对话</span>
              {archivedCount > 0 && <span className="agent-history-count">{archivedCount}</span>}
            </button>
            <button
              type="button"
              className="btn btn-quiet btn-sm agent-rail-btn"
              title="查看本周日程"
              aria-label="本周日程"
              onClick={() => navigate('week')}
            >
              <Icon name="week" size={15} />
              <span>本周日程</span>
            </button>
          </nav>
        </div>
        <div className="agent-rail-foot">
          <button
            type="button"
            className="btn btn-quiet btn-sm agent-rail-btn"
            title="配置 AI 连接"
            aria-label="连接设置"
            onClick={onOpenSettings}
          >
            <Icon name="settings" size={15} />
            <span>连接设置</span>
          </button>
        </div>
      </header>

      <div className="agent-body">
        <div className="agent-scroll" ref={scrollRef}>
        <MessageList
          messages={messages}
          pending={pending}
          busy={busy}
          onRetry={() => void retryLast()}
          onSuggestion={(text) => setLocalSeed(text)}
          failure={failure}
          retry={retry}
          retryState={effectiveRetryState}
          retryStartedAt={retryStartedAt}
          onReselect={(kind) => reselectMedia(kind)}
          onOpenSettings={onOpenSettings}
          onUseText={handleUseText}
          onQuote={(message, excerpt) => {
            quoteMessage(message, excerpt)
            window.setTimeout(() => {
              document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
            }, 0)
          }}
          onDelete={(message) => deleteMessage(message.messageId)}
          onOpenGoals={() => navigate('goals')}
        />
        <ActionPanel
          conversationState={conversationState}
          onResolve={(command) => void resolve(command)}
          onReparse={() => void resolve({ kind: 'reparse' })}
          importContext={importContext}
        />
        <TaskMergeSuggestions lastMessageId={messages.at(-1)?.messageId} />
      </div>

      {error && (
        <div className="banner banner-danger agent-error" role="alert">
          <Icon name="alert" size={18} />
          <span>{error}</span>
          <div className="banner-actions">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => void retryLast()}>
              重试
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={clearError}>
              关闭
            </button>
          </div>
        </div>
      )}

      {newChatNotice && (
        <div className="agent-new-toast" role="status">
          <span>已开启新对话，旧对话已保存到「历史」</span>
          <div className="agent-new-toast-actions">
            {newChatNotice.archivedId && (
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => void handleSelectConversation(newChatNotice.archivedId!)}
              >
                切回上一段
              </button>
            )}
            <button
              type="button"
              className="agent-new-toast-close"
              aria-label="关闭提示"
              onClick={() => setNewChatNotice(undefined)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>
      )}

      <InputBar
        disabled={busy && pending.length === 0}
        onSend={handleSend}
        seedText={seedText}
        onSeedConsumed={handleSeedConsumed}
        channelStates={resolvedStates}
        onBlockedByCapability={handleBlockedByCapability}
        onOpenSettings={onOpenSettings}
        aiStatus={aiStatus}
        bindings={sandbox ? undefined : bindings}
        requestMediaPicker={mediaPickerRequest}
        onPickerConsumed={consumeMediaPicker}
        quoted={quoted}
        onRemoveQuote={removeQuote}
      />
      </div>

      {historyOpen && (
        <ConversationHistoryDrawer
          busy={busy}
          conversations={conversations}
          hasActiveMessages={messages.length > 0}
          onClose={() => setHistoryOpen(false)}
          onNewConversation={handleNewConversation}
          onSelectConversation={handleSelectConversation}
          onDeleteConversation={handleDeleteConversation}
        />
      )}
    </main>
  )
}
