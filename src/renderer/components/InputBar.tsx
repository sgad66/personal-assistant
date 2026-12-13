import React, { useCallback, useEffect, useRef, useState } from 'react'
import type {
  AccessStatus,
  AiChannelKind,
  ChannelAvailability,
  InputPart,
  ImagePart,
  MessageQuote,
  PresetId,
  VoicePart
} from '@shared/ipc-contracts'
import { translate, UI_TEXT } from '@shared/message-catalog'
import { LIMITS } from '@shared/schemas'
import { DEFAULT_CHANNEL_STATES, preflightInput } from '@shared/ai/capability-gate'
import { detectEndpointRisk } from '@shared/ai/endpoint-guard'
import { formatDuration, validateImage, validateText, validateVoice } from '../input-collector'
import { transcodeAudioBlobToWav } from '../audio-wav'
import { getLocalMediaPreview, registerLocalMediaPreview, releaseLocalMediaPreview } from '../media-preview-cache'
import { useMicrophoneRecording } from '../use-microphone-recording'
import { compressImageFile } from '../chat-attachment'
import { usePreferencesStore } from '../stores/preferences-store'
import { usePageDraft } from '../use-page-draft'
import Icon from './Icon'
import VoicePlayer from './VoicePlayer'
import DrawerLayer from './DrawerLayer'

interface InputBarProps {
  readonly disabled: boolean
  readonly onSend: (parts: InputPart[]) => Promise<boolean>
  readonly seedText?: string
  readonly onSeedConsumed?: () => void
  readonly suggestions?: readonly string[]
  readonly channelStates?: Readonly<Record<AiChannelKind, ChannelAvailability>>
  readonly onBlockedByCapability?: (channel: AiChannelKind) => void
  readonly onOpenSettings?: () => void
  readonly aiStatus?: AccessStatus
  readonly bindings?: Readonly<Record<AiChannelKind, { readonly presetId: PresetId; readonly endpoint: string }>>
  readonly requestMediaPicker?: 'image' | 'voice'
  readonly onPickerConsumed?: () => void
  readonly quoted?: readonly MessageQuote[]
  readonly onRemoveQuote?: (messageId: string) => void
}

export default function InputBar({
  disabled,
  onSend,
  seedText,
  onSeedConsumed,
  suggestions,
  channelStates,
  onBlockedByCapability,
  onOpenSettings,
  aiStatus,
  bindings,
  requestMediaPicker,
  onPickerConsumed,
  quoted,
  onRemoveQuote
}: InputBarProps): React.ReactElement {
  const [text, setText] = usePageDraft()
  const [attachments, setAttachments] = useState<InputPart[]>([])
  const [localError, setLocalError] = useState<string | undefined>(undefined)
  const [sending, setSending] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [blockedChannel, setBlockedChannel] = useState<AiChannelKind | undefined>(undefined)
  const [preparing, setPreparing] = useState(0)
  const [confirmation, setConfirmation] = useState<{
    kind: 'dropImage' | 'endpoint'
    parts: readonly InputPart[]
  }>()
  const busy = disabled || sending || preparing > 0
  const sendKeyMode = usePreferencesStore((state) => state.sendKeyMode)

  const ownedPreviews = useRef(new Set<string>())
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const states: Readonly<Record<AiChannelKind, ChannelAvailability>> = channelStates ?? DEFAULT_CHANNEL_STATES
  const voiceReady = states.asr === 'available'
  const visionReady = states.vision === 'available'

  useEffect(() => {
    const owned = ownedPreviews.current
    return () => {
      for (const path of owned) releaseLocalMediaPreview(path)
      owned.clear()
    }
  }, [])

  useEffect(() => {
    if (!seedText) return
    setText(seedText)
    onSeedConsumed?.()
    textareaRef.current?.focus()
  }, [seedText, onSeedConsumed])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(160, Math.max(46, el.scrollHeight))}px`
  }, [text])

  const blockedMessageOf = useCallback(
    (channel: AiChannelKind): string => {
      if (aiStatus === 'deepseek_text_only' && channel !== 'text' && states[channel] !== 'available') {
        return translate(channel === 'vision' ? 'ai.strict.visionBlocked' : 'ai.strict.asrBlocked')
      }
      if (states[channel] === 'unsupported') {
        return translate(channel === 'vision' ? 'ai.gap.deepseekVision' : 'ai.gap.deepseekAsr')
      }
      if (channel === 'vision') return translate('ai.gap.confirmDropImage')
      return translate('ai.gap.keepFallback')
    },
    [states, aiStatus]
  )

  const blockChannel = useCallback(
    (channel: AiChannelKind): void => {
      setLocalError(blockedMessageOf(channel))
      setBlockedChannel(channel)
      onBlockedByCapability?.(channel)
    },
    [blockedMessageOf, onBlockedByCapability]
  )

  const stageVoice = useCallback(async (chunks: Blob[], mimeType: string, durationMs: number): Promise<void> => {
    const validation = validateVoice(durationMs)
    if (!validation.ok) {
      setLocalError(validation.message ?? '语音超出限制')
      return
    }
    if (chunks.length === 0) {
      setLocalError('没有录到声音，请再试一次')
      return
    }
    setPreparing(count => count + 1)
    try {
      const blob = new Blob(chunks, { type: mimeType || 'audio/webm' })
      const wavBytes = await transcodeAudioBlobToWav(blob)
      if (!mountedRef.current) return
      const playableBlob = wavBytes ? new Blob([wavBytes], { type: 'audio/wav' }) : blob
      const staged = await window.pa.agent.stageTempFile(
        wavBytes
          ? { fileName: 'voice.wav', mimeType: 'audio/wav', bytes: wavBytes }
          : { fileName: 'voice.webm', mimeType: mimeType || 'audio/webm', bytes: await blob.arrayBuffer() }
      )
      if (!mountedRef.current) return
      ownedPreviews.current.add(staged.tempFilePath)
      registerLocalMediaPreview(staged.tempFilePath, URL.createObjectURL(playableBlob))
      const part: VoicePart = {
        kind: 'voice',
        tempFilePath: staged.tempFilePath,
        durationMs: Math.max(1_000, durationMs)
      }
      setAttachments((current) => [...current, part])
      setLocalError(undefined)
    } catch {
      setLocalError('语音保存失败，请重试')
    } finally {
      setPreparing(count => count - 1)
    }
  }, [])

  const { recording, stopping, elapsed, mountedRef, start: startRecording, stop: stopRecording } =
    useMicrophoneRecording({
      blocked: busy || !voiceReady,
      trackElapsed: true,
      onRecorded: (chunks, mimeType, durationMs) => void stageVoice(chunks, mimeType, durationMs),
      onError: () => setLocalError('无法访问麦克风，请在系统设置中允许麦克风权限')
    })

  const partsLimitMessage = '最多包含 ' + LIMITS.inputParts + ' 项，文字算一项。请分开发送。'
  const tooManyParts = attachments.length + (text.trim() ? 1 : 0) > LIMITS.inputParts
  const pickImages = async (files: File[]): Promise<void> => {
    if (!files.length || busy || recording || confirmation) return
    if (!visionReady) {
      blockChannel('vision')
      return
    }
    if (files.length + attachments.length + (text.trim() ? 1 : 0) > LIMITS.inputParts) {
      setLocalError(partsLimitMessage)
      return
    }
    for (const file of files) {
      const validation = validateImage(file.size, file.type)
      if (!validation.ok) {
        setLocalError(validation.message ?? '图片不符合要求')
        return
      }
    }
    setPreparing(count => count + 1)
    setLocalError(undefined)
    let added = 0
    try {
      // Stage in selection order so each candidate links back to the right image.
      for (const file of files) {
        const compressed = await compressImageFile(file)
        if (!mountedRef.current) return
        const staged = await window.pa.agent.stageTempFile({
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          bytes: compressed.bytes
        })
        if (!mountedRef.current) return
        ownedPreviews.current.add(staged.tempFilePath)
        registerLocalMediaPreview(staged.tempFilePath, URL.createObjectURL(file))
        const part: ImagePart = {
          kind: 'image',
          tempFilePath: staged.tempFilePath,
          byteSize: compressed.byteSize,
          mimeType: compressed.mimeType
        }
        setAttachments((current) => [...current, part])
        added++
      }
    } catch {
      setLocalError(added ? '已添加 ' + added + ' 张图片，其余图片未能添加，请重试。' : '图片保存失败，请重试')
    } finally {
      setPreparing(count => count - 1)
      textareaRef.current?.focus()
    }
  }

  const deliver = async (parts: readonly InputPart[]): Promise<void> => {
    setSending(true)
    try {
      const ok = await onSend([...parts])
      if (ok) {
        for (const part of parts) {
          if (part.kind !== 'text') ownedPreviews.current.delete(part.tempFilePath)
        }
        for (const path of ownedPreviews.current) releaseLocalMediaPreview(path)
        ownedPreviews.current.clear()
        // A clarification request can still be in flight when the next draft is typed.
        setText(current => current === text ? '' : current)
        setAttachments([])
        setLocalError(undefined)
        setBlockedChannel(undefined)
      }
    } catch {
      setLocalError('发送失败，已保留输入内容，请重试。')
    } finally {
      setSending(false)
      textareaRef.current?.focus()
    }
  }

  const send = async (): Promise<void> => {
    if (busy || recording || confirmation || tooManyParts) return
    const trimmed = text.trim()
    const validation = validateText(trimmed)
    if (!validation.ok) {
      setLocalError(validation.message ?? '输入超出限制')
      return
    }
    const parts: InputPart[] = [
      ...(trimmed.length > 0 ? [{ kind: 'text' as const, text: trimmed }] : []),
      ...attachments
    ]
    if (parts.length === 0) return
    const decision = preflightInput(
      parts.map((part) => ({ kind: part.kind })),
      states
    )
    if (decision.kind === 'reject') {
      setLocalError(translate(decision.messageKey))
      setBlockedChannel(decision.code === 'E_OCR_UNSUPPORTED' ? 'vision' : 'asr')
      return
    }
    if (decision.kind === 'confirm_drop_image') {
      setConfirmation({ kind: 'dropImage', parts })
      return
    }
    if (hasEndpointRisk(parts)) {
      setConfirmation({ kind: 'endpoint', parts })
      return
    }
    setBlockedChannel(undefined)
    await deliver(parts)
  }

  const hasEndpointRisk = (parts: readonly InputPart[]): boolean => {
    if (!bindings) return false
    for (const part of parts) {
      if (part.kind === 'text') continue
      const channel: AiChannelKind = part.kind === 'voice' ? 'asr' : 'vision'
      const binding = bindings[channel]
      if (!binding) continue
      const risk = detectEndpointRisk({
        channel,
        presetId: binding.presetId,
        endpoint: binding.endpoint
      })
      if (risk) return true
    }
    return false
  }

  useEffect(() => {
    if (!requestMediaPicker) return
    if (requestMediaPicker === 'image') {
      fileInputRef.current?.click()
    } else if (!recording) {
      void startRecording()
    }
    onPickerConsumed?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestMediaPicker, onPickerConsumed])

  const confirmSend = async (): Promise<void> => {
    if (!confirmation || busy) return
    const drop = confirmation.kind === 'dropImage'
    const parts = drop ? confirmation.parts.filter((part) => part.kind !== 'image') : confirmation.parts
    if (drop && hasEndpointRisk(parts)) {
      setConfirmation({ kind: 'endpoint', parts })
      return
    }
    setConfirmation(undefined)
    if (parts.length) await deliver(parts)
  }

  const overLimit = text.length > LIMITS.textChars
  const canSend = !busy && !overLimit && !tooManyParts && !recording && (text.trim().length > 0 || attachments.length > 0)
  const voiceTitle = voiceReady ? '录一段语音' : `语音不可用：${blockedMessageOf('asr')}`
  const imageTitle = visionReady ? '选择图片' : `图片不可用：${blockedMessageOf('vision')}`

  return (
    <footer className="composer-wrap">
      {suggestions && suggestions.length > 0 && text.length === 0 && attachments.length === 0 && (
        <div className="composer-suggestions">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="prompt-chip is-small"
              disabled={sending}
              onClick={() => {
                setText(suggestion)
                textareaRef.current?.focus()
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <div
        className={`composer ${dragging ? 'is-dragging' : ''} ${recording ? 'is-recording' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          void pickImages(Array.from(event.dataTransfer.files).filter(file => file.type.startsWith('image/')))
        }}
      >
        {quoted && quoted.length > 0 && (
          <div className="composer-quotes">
            {quoted.map((quote) => (
              <span key={quote.messageId} className={`composer-quote ${quote.role}`}>
                <span className="composer-quote-label">{quote.role === 'user' ? '引用你的话' : '引用回答'}</span>
                <span className="composer-quote-text">{quote.excerpt}</span>
                <button
                  type="button"
                  aria-label="移除引用"
                  onClick={() => onRemoveQuote?.(quote.messageId)}
                >
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {(localError || tooManyParts) && (
          <div className="composer-error" role="alert">
            <span>{tooManyParts ? partsLimitMessage : localError}</span>
            {!tooManyParts && blockedChannel !== undefined && onOpenSettings && (
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => {
                  onOpenSettings()
                  setLocalError(undefined)
                  setBlockedChannel(undefined)
                }}
              >
                打开 AI 设置
              </button>
            )}
            {!tooManyParts && (
              <button
                type="button"
                onClick={() => {
                  setLocalError(undefined)
                  setBlockedChannel(undefined)
                }}
                aria-label="关闭"
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
        )}

        {confirmation && (
          <DrawerLayer key={confirmation.kind} label="确认发送" busy={false} onDismiss={() => setConfirmation(undefined)}>
            <section className="confirm-card">
              <h3>{translate(confirmation.kind === 'dropImage' ? 'ai.gap.confirmDropImage' : 'ai.fail.endpointConfirm')}</h3>
              <p>{confirmation.kind === 'dropImage'
                ? '继续后仅发送文字和语音。取消后保留全部附件。'
                : '本次发送不会修改端点、预设或密钥。取消后保留全部附件。'}</p>
              <div className="confirm-actions">
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmation(undefined)}>
                  取消
                </button>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void confirmSend()}>
                  {confirmation.kind === 'dropImage' ? '不含图片发送' : '仍然发送'}
                </button>
              </div>
            </section>
          </DrawerLayer>
        )}

        {preparing > 0 && <p className="composer-preparing" role="status">正在处理附件…</p>}
        {attachments.length > 0 && (
          <div className="attachment-row">
            {attachments.map((part, index) => {
              const previewUrl = 'tempFilePath' in part ? getLocalMediaPreview(part.tempFilePath) : undefined
              return (
                <span key={`${part.kind}-${index}`} className={`attachment-chip ${part.kind === 'voice' ? 'is-voice' : ''}`}>
                  {part.kind === 'image' && previewUrl ? (
                    <img className="px-attach-thumb" src={previewUrl} alt="已选图片预览" />
                  ) : part.kind === 'voice' && previewUrl ? (
                    <VoicePlayer url={previewUrl} durationMs={part.durationMs} compact tone="attachment" />
                  ) : (
                    <>
                      <Icon name={part.kind === 'voice' ? 'mic' : 'image'} size={14} />
                      <span>{part.kind === 'voice' ? `语音 ${formatDuration(part.durationMs)}` : '图片'}</span>
                    </>
                  )}
                  {part.kind === 'image' && <span className="attachment-label">
                    <span>图片</span>{attachments.length > 1 && ' ' + (index + 1)}
                  </span>}
                  <button
                    type="button"
                    aria-label={attachments.length > 1 ? '移除附件 ' + (index + 1) : '移除附件'}
                    disabled={sending}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (part.kind !== 'text') {
                        ownedPreviews.current.delete(part.tempFilePath)
                        releaseLocalMediaPreview(part.tempFilePath)
                      }
                      setAttachments((current) => current.filter((_item, i) => i !== index))
                      setLocalError(undefined)
                      textareaRef.current?.focus()
                    }}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </span>
              )
            })}
          </div>
        )}

        {recording ? (
          <div className="recording-strip">
            <span className="recording-dot" aria-hidden="true" />
            <span className="recording-label">录音中 {formatDuration(elapsed)}</span>
            <span className="recording-wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={stopRecording} disabled={stopping}>
              {stopping ? '处理中…' : '停止并添加'}
            </button>
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            aria-label="对话输入框"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.ctrlKey || event.metaKey || event.altKey) return
              if (event.key !== 'Enter') return
              const shouldSend =
                (sendKeyMode === 'enter' && !event.shiftKey) ||
                (sendKeyMode === 'shift_enter' && event.shiftKey)
              if (shouldSend) {
                event.preventDefault()
                void send()
              }
            }}
            onPaste={(event) => {
              const files = Array.from(event.clipboardData.files).filter(item => item.type.startsWith('image/'))
              if (files.length) {
                event.preventDefault()
                void pickImages(files)
              }
            }}
            placeholder={UI_TEXT.inputPlaceholder}
            rows={2}
            maxLength={LIMITS.textChars}
          />
        )}

        <div className="composer-toolbar">
          <div className="composer-tools">
            <button
              type="button"
              className={`tool-button ${voiceReady ? '' : 'is-blocked'}`}
              aria-disabled={voiceReady ? undefined : 'true'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.currentTarget.blur()
                if (!voiceReady) {
                  blockChannel('asr')
                  return
                }
                void startRecording()
              }}
              disabled={busy || recording}
              title={voiceTitle}
              aria-label="语音"
            >
              <Icon name="mic" size={18} />
              <span>语音</span>
            </button>
            <button
              type="button"
              className={`tool-button ${visionReady ? '' : 'is-blocked'}`}
              aria-disabled={visionReady ? undefined : 'true'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.currentTarget.blur()
                if (!visionReady) {
                  blockChannel('vision')
                  return
                }
                fileInputRef.current?.click()
              }}
              disabled={busy || recording}
              title={imageTitle}
              aria-label="图片"
            >
              <Icon name="image" size={18} />
              <span>图片</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              hidden
              onChange={(event) => {
                void pickImages(Array.from(event.target.files ?? []))
                event.target.value = ''
                textareaRef.current?.focus()
              }}
            />
          </div>

          <div className="composer-submit">
            {text.length > 0 && (
              <span className={`char-count ${overLimit ? 'is-over' : ''}`}>
                {text.length}/{LIMITS.textChars}
              </span>
            )}
            <button
              type="button"
              className="send-button"
              onClick={() => void send()}
              disabled={!canSend}
              aria-label="发送"
            >
              <Icon name="send" size={18} />
            </button>
          </div>
        </div>
      </div>

      <p className="composer-hint">
        {sendKeyMode === 'enter' ? 'Enter 发送，Shift+Enter 换行' : 'Shift+Enter 发送，Enter 换行'}
        {' · '}选中消息文字可引用追问
      </p>
    </footer>
  )
}
