import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { VoicePart } from '@shared/ipc-contracts'
import { useNavigationStore } from '../../stores/navigation-store'
import { useAgentStore } from '../../stores/agent-store'
import { usePreferencesStore, usesClassicComponents } from '../../stores/preferences-store'
import { DOCUMENT_ACCEPT, IMAGE_ACCEPT, readChatAttachment } from '../../chat-attachment'
import { LIMITS } from '@shared/schemas'
import { transcodeAudioBlobToWav } from '../../audio-wav'
import { registerLocalMediaPreview } from '../../media-preview-cache'
import { pixelEvents } from '../../pixel/pixel-store'
import './quick-attachment.css'
import Icon from '../Icon'

interface QuickCaptureProps {
  readonly onMore: () => void
  readonly seedDraft?: string
  readonly onSeedDraftConsumed?: () => void
}

interface Feedback {
  readonly tone: 'ok' | 'warn' | 'error'
  readonly text: string
}

const MAX_RECORD_MS = 60_000

const PROMPT_TEMPLATES: readonly { readonly label: string; readonly text: string }[] = [
  { label: '📅 新建日程', text: '明天上午 10 点安排项目评审会' },
  { label: '🎯 设定目标', text: '每天晚上 9 点提醒我复盘今天' },
  { label: '⚡ 模型对比', text: '对比一下豆包、DeepSeek 和本机解析的区别' }
]

export default function QuickCapture({
  onMore,
  seedDraft,
  onSeedDraftConsumed
}: QuickCaptureProps): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const sendParts = useAgentStore((state) => state.sendParts)
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const sendKeyMode = usePreferencesStore((state) => state.sendKeyMode)

  const [text, setText] = useState('')
  const [feedback, setFeedback] = useState<Feedback | undefined>(undefined)
  const [menuOpen, setMenuOpen] = useState(false)
  const [recording, setRecording] = useState(false)
  const [attachment, setAttachment] = useState<{ file: File; kind: 'file' | 'image'; previewUrl?: string }>()

  const menuRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const imageRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const barRef = useRef<HTMLFormElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordStartRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const stopGuardRef = useRef<number | null>(null)

  useEffect(() => {
    if (!seedDraft) return
    setText(seedDraft)
    onSeedDraftConsumed?.()
    inputRef.current?.focus()
  }, [seedDraft, onSeedDraftConsumed])

  const cleanupRecording = useCallback(() => {
    if (stopGuardRef.current !== null) {
      window.clearTimeout(stopGuardRef.current)
      stopGuardRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    recorderRef.current = null
    setRecording(false)
  }, [])

  useEffect(() => {
    return () => {
      const recorder = recorderRef.current
      if (recorder) {
        recorder.onstop = null
        if (recorder.state !== 'inactive') recorder.stop()
      }
      cleanupRecording()
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [cleanupRecording])

  useEffect(() => {
    if (!menuOpen) return
    const outside = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        addRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menuOpen])

  const showFeedback = (next: Feedback): void => {
    setFeedback(next)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setFeedback(undefined), 5_000)
  }

  const pulseInput = (): void => {
    pixelEvents.notifyTyping()
    const el = barRef.current
    if (!el) return
    el.classList.remove('px-input-pulse')
    void el.offsetWidth
    el.classList.add('px-input-pulse')
  }

  const choose = (event: React.ChangeEvent<HTMLInputElement>, kind: 'file' | 'image'): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) {
      const previewUrl = kind === 'image' ? URL.createObjectURL(file) : undefined
      setAttachment({ file, kind, previewUrl })
      setFeedback(undefined)
    }
    inputRef.current?.focus()
  }

  const fillTemplate = (prompt: string): void => {
    setText(prompt)
    setMenuOpen(false)
    pulseInput()
    inputRef.current?.focus()
  }

  const stageAndSendVoice = async (
    chunks: Blob[],
    mimeType: string,
    durationMs: number
  ): Promise<void> => {
    if (chunks.length === 0) {
      showFeedback({ tone: 'warn', text: '没有录到声音，请再试一次' })
      return
    }
    try {
      const blob = new Blob(chunks, { type: mimeType || 'audio/webm' })
      const wavBytes = await transcodeAudioBlobToWav(blob)
      const playableBlob = wavBytes ? new Blob([wavBytes], { type: 'audio/wav' }) : blob
      const staged = await window.pa.agent.stageTempFile(
        wavBytes
          ? { fileName: 'voice.wav', mimeType: 'audio/wav', bytes: wavBytes }
          : { fileName: 'voice.webm', mimeType: mimeType || 'audio/webm', bytes: await blob.arrayBuffer() }
      )
      registerLocalMediaPreview(staged.tempFilePath, URL.createObjectURL(playableBlob))
      const part: VoicePart = {
        kind: 'voice',
        tempFilePath: staged.tempFilePath,
        durationMs: Math.max(1_000, Math.min(MAX_RECORD_MS, durationMs))
      }
      if (uiStyle === 'pixel16') pixelEvents.notifySubmit()
      void useAgentStore.getState().init()
      navigate('agent')
      void sendParts([part])
    } catch {
      showFeedback({ tone: 'error', text: '语音保存失败，请改用文字或到对话页重试' })
    }
  }

  const toggleVoice = async (): Promise<void> => {
    if (attachment) return
    if (recording) {
      const rec = recorderRef.current
      if (rec && rec.state !== 'inactive') rec.stop()
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      if (text.trim()) useAgentStore.getState().setSeedPrompt(text)
      onMore()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const recorder = new MediaRecorder(stream)
      recorderRef.current = recorder
      chunksRef.current = []
      recordStartRef.current = Date.now()
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      recorder.onstop = () => {
        const dur = Date.now() - recordStartRef.current
        const chunks = chunksRef.current
        const mime = recorder.mimeType
        chunksRef.current = []
        cleanupRecording()
        void stageAndSendVoice(chunks, mime, dur)
      }
      recorder.start(200)
      setRecording(true)
      stopGuardRef.current = window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop()
      }, MAX_RECORD_MS)
    } catch {
      cleanupRecording()
      showFeedback({ tone: 'error', text: '无法访问麦克风，请允许麦克风权限' })
    }
  }

  const submit = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault()
    const trimmed = text.trim()
    if (!trimmed && !attachment) {
      inputRef.current?.focus()
      return
    }
    setMenuOpen(false)
    setFeedback(undefined)
    void useAgentStore.getState().init()
    let parts
    try {
      parts = attachment
        ? [await readChatAttachment(attachment.file, attachment.kind)]
        : [{ kind: 'text' as const, text: trimmed }]
    } catch {
      showFeedback({ tone: 'error', text: '附件读取失败，请重试。' })
      return
    }
    const attachmentMeta = attachment ? { name: attachment.file.name, question: trimmed } : undefined
    const firstPart = parts[0]
    if (attachment?.kind === 'image' && firstPart?.kind === 'image') {
      registerLocalMediaPreview(
        firstPart.tempFilePath,
        attachment.previewUrl ?? URL.createObjectURL(attachment.file)
      )
    }
    if (uiStyle === 'pixel16') {
      pixelEvents.notifySubmit()
      pixelEvents.pokeMascot(false)
    }
    setText('')
    setAttachment(undefined)
    navigate('agent')
    void sendParts(parts, attachmentMeta ? { attachment: attachmentMeta } : undefined)
  }

  if (usesClassicComponents(uiStyle)) {
    return (
      <div className="quick-capture-block">
        {attachment && (
          <div className="capture-attachment">
            {attachment.kind === 'image' && attachment.previewUrl ? (
              <img className="px-quick-thumb" src={attachment.previewUrl} alt="待发送图片预览" />
            ) : (
              <Icon name={attachment.kind === 'image' ? 'image' : 'note'} size={16} />
            )}
            <span title={attachment.file.name}>{attachment.file.name}</span>
            <button type="button" onClick={() => setAttachment(undefined)} aria-label="移除附件">
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
        <form className="quick-capture-field" onSubmit={(e) => void submit(e)}>
          <div className="capture-add" ref={menuRef}>
            <button
              type="button"
              className="quick-mark"
              ref={addRef}
              aria-label="添加附件或快捷模板"
              title="添加文件、图片或快捷指令"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Icon name="plus" size={18} />
            </button>
            {menuOpen && (
              <div className="capture-menu" role="group" aria-label="附件与快捷指令">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    setMenuOpen(false)
                    imageRef.current?.click()
                  }}
                >
                  <Icon name="image" size={16} />
                  选择图片
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    setMenuOpen(false)
                    fileRef.current?.click()
                  }}
                >
                  <Icon name="note" size={16} />
                  选择文件
                </button>
                {PROMPT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      setText(tpl.text)
                      inputRef.current?.focus()
                    }}
                  >
                    <Icon name="spark" size={15} />
                    {tpl.label.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+\s*/, '')}
                  </button>
                ))}
              </div>
            )}
            <input type="file" hidden accept={DOCUMENT_ACCEPT} ref={fileRef} onChange={(e) => choose(e, 'file')} />
            <input type="file" hidden accept={IMAGE_ACCEPT} ref={imageRef} onChange={(e) => choose(e, 'image')} />
          </div>
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              const shouldSend =
                (sendKeyMode === 'enter' && !event.shiftKey) ||
                (sendKeyMode === 'shift_enter' && event.shiftKey)
              if (shouldSend) void submit()
            }}
            maxLength={LIMITS.textChars}
            placeholder={
              recording
                ? '正在聆听语音，再次点击停止发送…'
                : attachment
                  ? '可附上问题，或直接发送附件'
                  : '记一件事，或向助理提问…'
            }
            aria-label="快速记录一件事"
            spellCheck={false}
          />
          <div className="quick-field-actions">
            <button
              type="button"
              className={`tool-button quick-voice-btn ${recording ? 'is-recording' : ''}`}
              onClick={() => void toggleVoice()}
              title={recording ? '点击停止录音并发送' : '点击开始语音录入'}
              disabled={!!attachment}
            >
              <Icon name="mic" size={16} />
              <span>{recording ? '录音中' : '语音'}</span>
            </button>
            <button
              type="button"
              className="tool-button"
              onClick={() => {
                if (text.trim()) useAgentStore.getState().setSeedPrompt(text)
                onMore()
              }}
              title="前往完整对话页面"
            >
              <span>更多</span>
            </button>
            <button
              type="submit"
              className="send-button"
              disabled={!attachment && !text.trim()}
              aria-label="发送"
            >
              <Icon name="send" size={17} />
            </button>
          </div>
        </form>

        {feedback && (
          <div className={`quick-feedback is-${feedback.tone}`} role="status">
            <span>{feedback.text}</span>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="px-capture-wrap">
      {attachment && (
        <div className="capture-attachment pixel-panel">
          {attachment.kind === 'image' && attachment.previewUrl ? (
            <img className="px-quick-thumb" src={attachment.previewUrl} alt="待发送图片预览" />
          ) : (
            <Icon name={attachment.kind === 'image' ? 'image' : 'note'} size={15} />
          )}
          <span title={attachment.file.name}>{attachment.file.name}</span>
          <button
            type="button"
            className="pixel-btn px-chip-close"
            onClick={() => setAttachment(undefined)}
            aria-label="移除附件"
          >
            ✕
          </button>
        </div>
      )}

      {menuOpen && (
        <div id="quick-actions-popover" ref={menuRef} className="px-quick-popover pixel-panel" role="group" aria-label="快捷指令与附件">
          <button
            type="button"
            className="pixel-btn px-pop-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.currentTarget.blur()
              setMenuOpen(false)
              imageRef.current?.click()
            }}
          >
            🖼 选择图片
          </button>
          <button
            type="button"
            className="pixel-btn px-pop-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.currentTarget.blur()
              setMenuOpen(false)
              fileRef.current?.click()
            }}
          >
            📄 选择文件
          </button>
          {PROMPT_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              className="pixel-btn px-pop-btn"
              onClick={() => fillTemplate(tpl.text)}
            >
              {tpl.label}
            </button>
          ))}
        </div>
      )}

      <form id="main-input-bar" ref={barRef} className="px-input-bar pixel-panel" onSubmit={(e) => void submit(e)}>
        <div className="capture-add">
          <button
            type="button"
            id="plus-btn"
            ref={addRef}
            className="pixel-btn px-sq-btn font-pixel-num"
            aria-label="快捷指令或附件"
            title="快捷指令 / 图片 / 文件"
            aria-expanded={menuOpen}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setMenuOpen((v) => !v)
            }}
          >
            +
          </button>
          <input type="file" hidden accept={DOCUMENT_ACCEPT} ref={fileRef} onChange={(e) => choose(e, 'file')} />
          <input type="file" hidden accept={IMAGE_ACCEPT} ref={imageRef} onChange={(e) => choose(e, 'image')} />
        </div>

        <input
          id="ai-input"
          ref={inputRef}
          className="px-command-input"
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            pulseInput()
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            const shouldSend =
              (sendKeyMode === 'enter' && !event.shiftKey) ||
              (sendKeyMode === 'shift_enter' && event.shiftKey)
            if (shouldSend) void submit()
          }}
          maxLength={LIMITS.textChars}
          placeholder={recording ? '正在聆听语音，再次点击停止发送…' : attachment ? '可附上问题，或直接发送附件…' : '记一件事，或向助理提问...'}
          aria-label="快速记录一件事"
          spellCheck={false}
        />

        <div className="px-input-actions">
          <button
            type="button"
            id="voice-btn"
            className={`pixel-btn px-voice-btn ${recording ? 'listening' : ''}`}
            onClick={() => void toggleVoice()}
            title={recording ? '点击停止录音并识别' : '按点击开始语音录入'}
            disabled={!!attachment}
          >
            <div className="px-eq" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
            <span className="px-hide-xs">{recording ? '聆听中' : '语音'}</span>
          </button>

          <button
            type="button"
            className="pixel-btn px-more-input-btn px-hide-xs"
            onClick={() => {
              if (text.trim()) useAgentStore.getState().setSeedPrompt(text)
              onMore()
            }}
            title="前往完整对话页面"
          >
            更多
          </button>

          <button
            type="submit"
            className="pixel-btn px-send-btn"
            aria-label="发送"
            title="发送 / 记录"
          >
            ➤
          </button>
        </div>
      </form>

      {feedback && (
        <div className={`px-capture-toast pixel-panel is-${feedback.tone}`} role="status">
          <span>{feedback.text}</span>
          <button type="button" className="pixel-btn px-chip-close" onClick={() => setFeedback(undefined)}>
            ✕
          </button>
        </div>
      )}
    </div>
  )
}
