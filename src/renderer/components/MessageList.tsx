import React, { useEffect, useRef, useState } from 'react'
import type {
  ConversationMessageDto,
  FailurePresentationDto,
  MessageMediaAttachment,
  MessageQuote,
  RetryAffordance,
  UiAction
} from '@shared/ipc-contracts'
import { formatTime } from '@shared/time-kit'
import { UI_TEXT } from '@shared/message-catalog'
import { extractHttpUrls } from '@shared/web/rules'
import { resolveMediaPreviewUrl } from '../media-preview-cache'
import { wasMessageStreamed, type PendingAsk } from '../stores/agent-store'
import { useScheduleStore } from '../stores/schedule-store'
import Icon from './Icon'
import Mascot from './Mascot'
import VoicePlayer from './VoicePlayer'

export type RetryState = 'idle' | 'auto_retrying' | 'auto_retry_failed' | 'manual_retrying'

interface MessageListProps {
  readonly messages: readonly ConversationMessageDto[]
  readonly pending: readonly PendingAsk[]
  readonly busy: boolean
  readonly onRetry: () => void
  readonly onSuggestion?: (text: string) => void
  readonly failure?: FailurePresentationDto
  readonly retry?: RetryAffordance
  readonly retryState?: RetryState
  readonly retryStartedAt?: number
  readonly onReselect?: (kind: 'image' | 'voice') => void
  readonly onOpenSettings?: () => void
  readonly onUseText?: () => void
  readonly onQuote?: (message: ConversationMessageDto, excerpt?: string) => void
  readonly onDelete?: (message: ConversationMessageDto) => Promise<boolean>
  readonly onOpenGoals?: () => void
}

const EXAMPLE_PROMPTS = [
  { icon: 'calendar', text: '明天下午三点开项目周会' },
  { icon: 'moon', text: '周五 22:00 到周六 02:00 机房值班' },
  { icon: 'note', text: '下周三上午碰一下方案' }
] as const

export default function MessageList({
  messages,
  pending,
  busy,
  onRetry,
  onSuggestion,
  failure,
  retry,
  retryState,
  onReselect,
  onOpenSettings,
  onUseText,
  onQuote,
  onDelete,
  onOpenGoals
}: MessageListProps): React.ReactElement {
  const selectionRef = useSelectionRef()
  const [confirmId, setConfirmId] = useState<string | undefined>(undefined)
  const [deletingId, setDeletingId] = useState<string | undefined>(undefined)
  const [deleteErrorId, setDeleteErrorId] = useState<string | undefined>(undefined)
  const [lightbox, setLightbox] = useState<{ readonly url: string; readonly mediaId?: string } | undefined>(
    undefined
  )

  useEffect(() => {
    if (!lightbox) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setLightbox(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightbox])

  if (messages.length === 0 && pending.length === 0 && !busy) {
    return (
      <div className="agent-empty">
        <Icon name="bubble" size={36} strokeWidth={1.5} />
        <h2>今天想安排什么？</h2>
        <p>输入时间和事项，或选一个例子修改。</p>
        <div className="prompt-chips" role="group" aria-label="日程示例">
          {EXAMPLE_PROMPTS.map(({ icon, text }) => (
            <button key={text} type="button" className="prompt-example" onClick={() => onSuggestion?.(text)}>
              <Icon name={icon} size={17} />
              <span>{text}</span>
              <Icon name="arrowRight" size={16} />
            </button>
          ))}
        </div>
      </div>
    )
  }

  const lastAssistantId = [...messages].reverse().find((message) => message.role === 'assistant')?.messageId
  const actions = failure?.actions ?? []

  const askDelete = (message: ConversationMessageDto): void => {
    if (busy) return
    setConfirmId(message.messageId)
    setDeleteErrorId(undefined)
  }

  const cancelDelete = (): void => {
    setConfirmId(undefined)
    setDeleteErrorId(undefined)
  }

  const confirmDelete = async (message: ConversationMessageDto): Promise<void> => {
    if (!onDelete || deletingId !== undefined) return
    setDeletingId(message.messageId)
    setDeleteErrorId(undefined)
    const removed = await onDelete(message)
    setDeletingId(undefined)
    if (removed) setConfirmId(undefined)
    else setDeleteErrorId(message.messageId)
  }

  return (
    <div className="message-list">
      {messages.map((message) => {
        const isLatestFailure =
          message.role === 'assistant' &&
          message.status === 'failed' &&
          message.messageId === lastAssistantId &&
          failure !== undefined
        const retrying = isLatestFailure && (retryState === 'auto_retrying' || retryState === 'manual_retrying')
        const animate =
          message.role === 'assistant' &&
          message.messageId === lastAssistantId &&
          message.status !== 'failed' &&
          !wasMessageStreamed(message.messageId)
        return (
          <div key={message.messageId} className={`message-row ${message.role}`}>
            {message.role === 'assistant' && (
              <span className="message-avatar" aria-hidden="true">
                <Mascot mood={message.status === 'failed' ? 'surprised' : 'happy'} size={28} />
              </span>
            )}
            <div className={`message-stack ${message.role}`}>
              <div
                className={`bubble ${message.role} ${message.status === 'failed' ? 'is-failed' : ''}`}
                data-message-id={message.messageId}
              >
                {message.quotes && message.quotes.length > 0 && (
                  <QuoteBlock quotes={message.quotes} tone={message.role} />
                )}
                {message.media && message.media.length > 0 && (
                  <MessageMediaStrip
                    media={message.media}
                    tone={message.role}
                    onPreviewImage={(url, mediaId) => setLightbox({ url, mediaId })}
                  />
                )}
                {(() => {
                  const hasImg = message.media?.some((m) => m.kind === 'image') ?? false
                  const hasVoice = message.media?.some((m) => m.kind === 'voice') ?? false
                  let displayText = message.content
                  if (hasImg) displayText = displayText.replace(/\s*【图片】/g, '')
                  if (hasVoice) displayText = displayText.replace(/\s*【语音(?:\s*\d+\s*秒)?】/g, '')
                  displayText = displayText.trim()
                  if (!displayText) return null
                  if (hasVoice && message.role === 'user') {
                    return (
                      <div className="msg-voice-transcript">
                        <RichMessageText text={displayText} />
                      </div>
                    )
                  }
                  return animate ? <RevealText text={displayText} /> : <RichMessageText text={displayText} />
                })()}
                <WebLinkChips text={message.content} />
                {message.role === 'assistant' && message.relatedEventId && (
                  <button type="button" className="goal-chip"
                    onClick={() => void useScheduleStore.getState().openDetail(message.relatedEventId!, true)}>
                    <Icon name="note" size={13} />
                    <span>日程与来源凭证</span>
                    <Icon name="arrowRight" size={13} />
                  </button>
                )}
                {message.role === 'assistant' && message.relatedGoalId && onOpenGoals && (
                  <button type="button" className="goal-chip" onClick={onOpenGoals}>
                    <Icon name="target" size={13} />
                    <span>目标跟进</span>
                    <Icon name="arrowRight" size={13} />
                  </button>
                )}
                {message.role === 'assistant' && message.sourceLabel && (
                  <span className="bubble-source">{message.sourceLabel}</span>
                )}
                {isLatestFailure && actions.length > 0 && (
                  <div className="failure-actions">
                    {actions.map((action) => (
                      <button
                        key={action}
                        type="button"
                        className="failure-action"
                        disabled={retrying}
                        onClick={() =>
                          handleAction(action, {
                            onRetry,
                            retry,
                            onReselect,
                            onOpenSettings,
                            onUseText
                          })
                        }
                      >
                        {action === 'retry' && <Icon name="refresh" size={13} />}
                        {actionLabel(action, retry)}
                      </button>
                    ))}
                  </div>
                )}
                {retrying && <span className="retry-progress">{UI_TEXT.retryingFirst}</span>}
              </div>
              {confirmId === message.messageId ? (
                <div className="bubble-meta is-confirming" role="group" aria-label="确认删除这条消息">
                  <span className="delete-warning">删除这条消息？</span>
                  <button
                    type="button"
                    className="delete-confirm"
                    disabled={deletingId === message.messageId}
                    onClick={() => void confirmDelete(message)}
                  >
                    {deletingId === message.messageId ? '删除中…' : '删除'}
                  </button>
                  <button
                    type="button"
                    className="delete-cancel"
                    disabled={deletingId === message.messageId}
                    onClick={cancelDelete}
                  >
                    取消
                  </button>
                  {deleteErrorId === message.messageId && (
                    <span className="delete-error">删除失败，请重试</span>
                  )}
                </div>
              ) : (
                <div className="bubble-meta">
                  <span>{formatTime(message.createdAt)}</span>
                  {message.modality !== 'text' && <span>{modalityLabel(message.modality)}</span>}
                  {onQuote && (
                    <button
                      type="button"
                      className="quote-trigger"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        const selection = window.getSelection()
                        const picked =
                          selection && !selection.isCollapsed && selectionRef.current?.messageId === message.messageId
                            ? selectionRef.current.text
                            : undefined
                        selectionRef.current = undefined
                        selection?.removeAllRanges()
                        onQuote(message, picked)
                      }}
                    >
                      引用
                    </button>
                  )}
                  {onDelete && !message.messageId.startsWith('local_') && (
                    <button
                      type="button"
                      className="message-delete"
                      disabled={busy}
                      title={busy ? '正在处理，请稍后再试' : '删除这条消息'}
                      onClick={() => askDelete(message)}
                    >
                      删除
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )
      })}
      {pending.map((item) => (
        <div key={item.clientMessageId} className="message-row assistant">
          <span className="message-avatar" aria-hidden="true">
            <Mascot mood="thinking" size={28} />
          </span>
          {item.streamingText && item.streamingText.length > 0 ? (
            <div className="bubble assistant is-streaming">
              <RichMessageText text={item.streamingText} />
              <span className="stream-caret" aria-hidden="true" />
            </div>
          ) : (
            <div className="bubble assistant is-pending">
              <span className="pending-stage">{item.stage}</span>
              <span className="typing" aria-label={item.stage}>
                <span />
                <span />
                <span />
              </span>
            </div>
          )}
        </div>
      ))}
      {busy && pending.length === 0 && (
        <div className="message-row assistant">
          <span className="message-avatar" aria-hidden="true">
            <Mascot mood="thinking" size={28} />
          </span>
          <div className="typing" aria-label="正在思考">
            <span />
            <span />
            <span />
          </div>
        </div>
      )}
      {lightbox && (
        <div
          className="px-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="图片放大预览"
          onClick={() => setLightbox(undefined)}
        >
          <div className="px-lightbox-inner pixel-panel" onClick={(e) => e.stopPropagation()}>
            <div className="px-lightbox-bar">
              {lightbox.mediaId?.startsWith('img_shot_') && (
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => void window.pa.screenshots?.openInFolder?.(lightbox.mediaId!)}
                >
                  定位原文件
                </button>
              )}
              <button
                type="button"
                className="pixel-btn px-chip-close px-lightbox-close"
                aria-label="关闭预览"
                onClick={() => setLightbox(undefined)}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
            <img src={lightbox.url} alt="图片放大预览" />
          </div>
        </div>
      )}
    </div>
  )
}

function MessageMediaStrip({
  media,
  tone,
  onPreviewImage
}: {
  readonly media: readonly MessageMediaAttachment[]
  readonly tone: 'user' | 'assistant'
  readonly onPreviewImage: (url: string, mediaId: string) => void
}): React.ReactElement {
  return (
    <div className="msg-media-strip">
      {media.map((item) => (
        <MessageMediaItem key={item.mediaId} item={item} tone={tone} onPreviewImage={onPreviewImage} />
      ))}
    </div>
  )
}

function MessageMediaItem({
  item,
  tone,
  onPreviewImage
}: {
  readonly item: MessageMediaAttachment
  readonly tone: 'user' | 'assistant'
  readonly onPreviewImage: (url: string, mediaId: string) => void
}): React.ReactElement {
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    void resolveMediaPreviewUrl(item.mediaId).then((resolved) => {
      if (!active) return
      setUrl(resolved)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [item.mediaId])

  if (item.kind === 'image') {
    if (url) {
      return (
        <button
          type="button"
          className="msg-image-btn"
          title="点击放大查看原始截图"
          onClick={() => onPreviewImage(url, item.mediaId)}
        >
          <img className="msg-image-preview" src={url} alt={item.fileName || '原始截图'} />
        </button>
      )
    }
    const isArchivedShot = item.mediaId.startsWith('img_shot_')
    return (
      <span className="msg-media-fallback">
        {loading ? '图片加载中…' : isArchivedShot ? '原始截图已过期或重复，已自动清理' : '图片不可用'}
      </span>
    )
  }

  if (url) {
    return <VoicePlayer url={url} durationMs={item.durationMs} tone={tone} />
  }
  return <span className="msg-media-fallback">{loading ? '语音加载中…' : '语音不可用'}</span>
}

function openUrlSafely(url: string): void {
  void window.pa?.desktop?.openExternal?.(url)
}

function formatUrlHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '')
  } catch {
    return '网页'
  }
}

function RichMessageText({ text }: { readonly text: string }): React.ReactElement {
  const parts: Array<string | { readonly url: string; readonly key: string }> = []
  const regex = /(https?:\/\/[^\s<>"'`\])）}，。、；；！？!?]+)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let count = 0
  while ((match = regex.exec(text)) !== null) {
    const start = match.index
    const raw = match[1].replace(/[.,;:!?)\]}>'"]+$/u, '')
    if (start > lastIndex) {
      parts.push(text.slice(lastIndex, start))
    }
    if (raw) {
      parts.push({ url: raw, key: `${start}-${count++}` })
      lastIndex = start + raw.length
    } else {
      lastIndex = start + match[1].length
    }
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }

  return (
    <p>
      {parts.map((part, idx) =>
        typeof part === 'string' ? (
          <React.Fragment key={idx}>{part}</React.Fragment>
        ) : (
          <button
            key={part.key}
            type="button"
            className="msg-link"
            title={`在默认浏览器打开 ${part.url}`}
            onClick={() => openUrlSafely(part.url)}
          >
            {part.url}
          </button>
        )
      )}
    </p>
  )
}

function WebLinkChips({ text }: { readonly text: string }): React.ReactElement | null {
  const urls = extractHttpUrls(text)
  if (urls.length === 0) return null
  return (
    <div className="web-link-chips">
      {urls.slice(0, 4).map((url) => (
        <button
          key={url}
          type="button"
          className="web-link-chip"
          title={url}
          onClick={() => openUrlSafely(url)}
        >
          <Icon name="arrowRight" size={12} />
          <span>打开网页 · {formatUrlHost(url)}</span>
        </button>
      ))}
    </div>
  )
}

function RevealText({ text }: { readonly text: string }): React.ReactElement {
  const [shown, setShown] = useState(0)

  useEffect(() => {
    setShown(0)
    if (text.length === 0) return undefined
    const chunk = Math.max(6, Math.ceil(text.length / 18))
    let index = 0
    const timer = window.setInterval(() => {
      index = Math.min(text.length, index + chunk)
      setShown(index)
      if (index >= text.length) window.clearInterval(timer)
    }, 16)
    return () => window.clearInterval(timer)
  }, [text])

  if (shown >= text.length) {
    return <RichMessageText text={text} />
  }

  return (
    <p>
      {text.slice(0, shown)}
      {shown < text.length && <span className="stream-caret" aria-hidden="true" />}
    </p>
  )
}

function QuoteBlock({
  quotes,
  tone
}: {
  readonly quotes: readonly MessageQuote[]
  readonly tone: 'user' | 'assistant'
}): React.ReactElement {
  return (
    <div className="bubble-quotes">
      {quotes.map((quote) => (
        <blockquote key={quote.messageId} className={`quote-chip ${tone}`}>
          <span className="quote-role">{quote.role === 'user' ? '引用你的话' : '引用回答'}</span>
          <span className="quote-text">{quote.excerpt}</span>
        </blockquote>
      ))}
    </div>
  )
}

function useSelectionRef(): React.MutableRefObject<{ messageId: string; text: string } | undefined> {
  const ref = useRef<{ messageId: string; text: string } | undefined>(undefined)

  useEffect(() => {
    const onSelectionChange = (): void => {
      ref.current = undefined
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) return
      const text = selection.toString().trim()
      if (text.length === 0) return
      const node = selection.anchorNode
      const element = node instanceof Element ? node : node?.parentElement
      const bubble = element?.closest('[data-message-id]')
      const messageId = bubble?.getAttribute('data-message-id')
      if (messageId) ref.current = { messageId, text: text.slice(0, 500) }
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [])

  return ref
}

interface ActionHandlers {
  readonly onRetry: () => void
  readonly retry?: RetryAffordance
  readonly onReselect?: (kind: 'image' | 'voice') => void
  readonly onOpenSettings?: () => void
  readonly onUseText?: () => void
}

function handleAction(action: UiAction, handlers: ActionHandlers): void {
  if (action === 'retry') {
    handlers.onRetry()
    return
  }
  if (action === 'reselect_media') {
    const kind = handlers.retry?.mediaKind ?? 'image'
    handlers.onReselect?.(kind)
    return
  }
  if (action === 'use_text') {
    handlers.onUseText?.()
    return
  }
  handlers.onOpenSettings?.()
}

function actionLabel(action: UiAction, retry?: RetryAffordance): string {
  if (action === 'retry') {
    if (retry?.kind === 'media') {
      return retry.mediaKind === 'voice' ? UI_TEXT.retryVoice : UI_TEXT.retryImage
    }
    return UI_TEXT.retryText
  }
  if (action === 'reselect_media') {
    return retry?.mediaKind === 'voice' ? UI_TEXT.reselectVoice : UI_TEXT.reselectImage
  }
  if (action === 'use_text') return '仅按文字继续'
  if (action === 'open_settings' || action === 'update_key' || action === 'change_model') return '打开 AI 设置'
  if (action === 'switch_preset') return '切换预设'
  if (action === 'exit_strict') return '退出严格模式'
  return '继续'
}

function modalityLabel(modality: ConversationMessageDto['modality']): string {
  if (modality === 'voice') return '语音'
  if (modality === 'image') return '图片'
  if (modality === 'composite') return '组合输入'
  return '文字'
}
