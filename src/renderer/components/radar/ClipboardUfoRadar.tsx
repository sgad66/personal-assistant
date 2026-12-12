import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { ClipboardSnapshotDto } from '@shared/ipc-contracts'
import { parseClipboardCapture, type UfoCaptureDraft, type UfoCaptureTarget } from '@shared/capture/ufo-capture'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import { useScheduleStore } from '../../stores/schedule-store'
import { useGoalStore } from '../../stores/goal-store'
import { useMindStore } from '../../stores/mind-store'
import { useMemoryStore } from '../../stores/memory-store'
import { useAgentStore } from '../../stores/agent-store'
import { useNavigationStore, type Page } from '../../stores/navigation-store'
import { usePreferencesStore, usesClassicComponents } from '../../stores/preferences-store'
import { validateImage } from '../../input-collector'
import UfoDissolveCanvas from './UfoDissolveCanvas'
import ClassicExtractCanvas from './ClassicExtractCanvas'

type Phase = 'idle' | 'beaming' | 'card' | 'warping'

interface ActiveCapture {
  readonly draft: UfoCaptureDraft
  readonly imageFile?: File
  readonly imagePreviewUrl?: string
}

interface RadarToast {
  readonly text: string
  readonly targetPage: Page
  readonly actionLabel: string
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function toDatetimeLocalValue(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function nextWholeHour(now: number): number {
  const d = new Date(now)
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return d.getTime()
}

function base64ToFile(base64: string, fileName: string, mimeType: string): File {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new File([bytes], fileName, { type: mimeType })
}

function kindLabel(kind: UfoCaptureTarget, isImage?: boolean, isClassic?: boolean): string {
  if (isClassic) {
    if (isImage) return '截图摘录'
    if (kind === 'schedule') return '日程摘录'
    if (kind === 'todo') return '待办摘录'
    return '焦点摘录'
  }
  if (isImage) return '截图视觉捕获'
  if (kind === 'schedule') return '像素日程卡'
  if (kind === 'todo') return '像素待办卡'
  return '像素焦点卡'
}

export default function ClipboardUfoRadar(): React.ReactElement | null {
  const navigate = useNavigationStore((state) => state.navigate)
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const theme = usePreferencesStore((state) => state.theme)
  const isClassic = usesClassicComponents(uiStyle)

  const [phase, setPhase] = useState<Phase>('idle')
  const [capture, setCapture] = useState<ActiveCapture | null>(null)
  const [adjusting, setAdjusting] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [toast, setToast] = useState<RadarToast | null>(null)

  const [editKind, setEditKind] = useState<UfoCaptureTarget>('schedule')
  const [editTitle, setEditTitle] = useState('')
  const [editTimeStr, setEditTimeStr] = useState('')
  const [editLocation, setEditLocation] = useState('')
  const [editNote, setEditNote] = useState('')

  const previewUrlRef = useRef<string | undefined>(undefined)
  const lastTriggerAtRef = useRef(0)
  const beamTimerRef = useRef<number | null>(null)
  const warpTimerRef = useRef<number | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      if (previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current)
      }
      previewUrlRef.current = undefined
    }
  }, [])

  const resetCapture = useCallback(() => {
    if (beamTimerRef.current !== null) {
      window.clearTimeout(beamTimerRef.current)
      beamTimerRef.current = null
    }
    if (warpTimerRef.current !== null) {
      window.clearTimeout(warpTimerRef.current)
      warpTimerRef.current = null
    }
    revokePreview()
    setPhase('idle')
    setCapture(null)
    setAdjusting(false)
    setCommitting(false)
  }, [revokePreview])

  useEffect(() => {
    return () => {
      if (beamTimerRef.current !== null) window.clearTimeout(beamTimerRef.current)
      if (warpTimerRef.current !== null) window.clearTimeout(warpTimerRef.current)
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
      revokePreview()
    }
  }, [revokePreview])

  const showToast = useCallback((next: RadarToast) => {
    setToast(next)
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5500)
  }, [])

  const openWithDraft = useCallback(
    (draft: UfoCaptureDraft, imageFile?: File, imagePreviewUrl?: string) => {
      if (beamTimerRef.current !== null) window.clearTimeout(beamTimerRef.current)
      if (warpTimerRef.current !== null) window.clearTimeout(warpTimerRef.current)
      revokePreview()
      previewUrlRef.current = imagePreviewUrl

      setCapture({
        draft,
        ...(imageFile ? { imageFile } : {}),
        ...(imagePreviewUrl ? { imagePreviewUrl } : {})
      })
      setEditKind(draft.kind)
      setEditTitle(draft.title)
      const editableTime = draft.isDeadlineOnly ? draft.deadlineAt ?? draft.startAt : draft.startAt
      setEditTimeStr(editableTime !== undefined ? toDatetimeLocalValue(editableTime) : '')
      setEditLocation(draft.location ?? '')
      setEditNote(draft.note ?? '')
      setAdjusting(false)
      setCommitting(false)
      setPhase('beaming')
    },
    [revokePreview]
  )

  const openFromSnapshot = useCallback(
    (snap: ClipboardSnapshotDto) => {
      if (snap.kind === 'image' && snap.imageBase64 && snap.imageDataUrl) {
        const mime = snap.imageMimeType ?? 'image/png'
        const file = base64ToFile(snap.imageBase64, snap.fileName || 'clipboard.png', mime)
        const validation = validateImage(file.size, file.type)
        if (!validation.ok) {
          showToast({
            text: validation.message ?? '剪贴板图片过大或格式不支持',
            targetPage: 'agent',
            actionLabel: '知道了'
          })
          return
        }
        const imageDraft: UfoCaptureDraft = {
          kind: 'schedule',
          title: '剪贴板截图解析',
          note: '确认后自动提取截图文字并入库',
          rawText: '【剪贴板截图】',
          tags: isClassic ? ['截图摘录', '素笺识别'] : ['截图捕获', '像素光束'],
          isImage: true
        }
        openWithDraft(imageDraft, file, snap.imageDataUrl)
        return
      }

      if (snap.kind === 'text' && snap.text) {
        const draft = parseClipboardCapture(snap.text, Date.now())
        openWithDraft(draft)
        return
      }

      showToast({
        text: isClassic
          ? '剪贴板里还没有文字或截图，先 Ctrl+C 复制后再按 Ctrl+V 摘录'
          : '剪贴板里还没有文字或截图，先 Ctrl+C 复制后再召唤 UFO',
        targetPage: 'home',
        actionLabel: '知道了'
      })
    },
    [openWithDraft, showToast, isClassic]
  )

  useEffect(() => {
    const offGlobal = window.pa?.desktop?.onClipboardUfo?.((snap) => {
      lastTriggerAtRef.current = Date.now()
      openFromSnapshot(snap)
    })

    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      if (event.key.toLowerCase() !== 'v') return
      if (document.querySelector('[aria-modal="true"]')) return
      if (!event.shiftKey && (isEditableElement(event.target) || isEditableElement(document.activeElement))) {
        return
      }
      if (!window.pa?.desktop?.readClipboard) return
      event.preventDefault()
      lastTriggerAtRef.current = Date.now()
      void window.pa.desktop.readClipboard().then(openFromSnapshot)
    }

    const onPaste = (event: ClipboardEvent): void => {
      if (Date.now() - lastTriggerAtRef.current < 350) return
      if (document.querySelector('[aria-modal="true"]')) return
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return
      const clipboard = event.clipboardData
      if (!clipboard) return

      const files = Array.from(clipboard.files ?? [])
      const itemFiles = Array.from(clipboard.items ?? [])
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null)
      const imageFile = files.find((f) => f.type.startsWith('image/')) ?? itemFiles[0]

      if (imageFile) {
        const validation = validateImage(imageFile.size, imageFile.type)
        if (!validation.ok) return
        event.preventDefault()
        lastTriggerAtRef.current = Date.now()
        const url = URL.createObjectURL(imageFile)
        const imageDraft: UfoCaptureDraft = {
          kind: 'schedule',
          title: '剪贴板截图解析',
          note: '确认后自动提取截图文字并入库',
          rawText: '【剪贴板截图】',
          tags: isClassic ? ['截图摘录', '素笺识别'] : ['截图捕获', '像素光束'],
          isImage: true
        }
        openWithDraft(imageDraft, imageFile, url)
        return
      }

      const text = clipboard.getData('text/plain')?.trim()
      if (!text) return
      event.preventDefault()
      lastTriggerAtRef.current = Date.now()
      const draft = parseClipboardCapture(text, Date.now())
      openWithDraft(draft)
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('paste', onPaste)
    return () => {
      offGlobal?.()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('paste', onPaste)
    }
  }, [openFromSnapshot, openWithDraft, isClassic])

  const handleConfirm = useCallback(async () => {
    if (!capture || committing || phase === 'warping') return
    setCommitting(true)
    const { draft, imageFile } = capture
    const resolvedTitle = editTitle.trim() || draft.title
    const resolvedLoc = editLocation.trim()
    const resolvedNote = editNote.trim()
    const parsedTime = editTimeStr ? new Date(editTimeStr).getTime() : draft.deadlineAt ?? draft.startAt
    const validStart = parsedTime !== undefined && Number.isFinite(parsedTime) ? parsedTime : undefined

    setPhase('warping')
    await new Promise<void>((resolve) => {
      warpTimerRef.current = window.setTimeout(() => {
        warpTimerRef.current = null
        resolve()
      }, isClassic ? 240 : 320)
    })

    if (draft.isImage && imageFile) {
      try {
        const bytes = await imageFile.arrayBuffer()
        const staged = await window.pa.agent.stageTempFile({
          fileName: imageFile.name || 'clipboard.png',
          mimeType: imageFile.type || 'image/png',
          bytes
        })
        await useAgentStore.getState().init()
        const noteText = resolvedNote && resolvedNote !== '确认后自动提取截图文字并入库' ? resolvedNote : ''
        const promptParts = [
          {
            kind: 'image' as const,
            tempFilePath: staged.tempFilePath,
            byteSize: imageFile.size,
            mimeType: (imageFile.type || 'image/png') as 'image/png' | 'image/jpeg' | 'image/webp'
          },
          ...(noteText ? [{ kind: 'text' as const, text: noteText }] : [])
        ]
        const sent = await useAgentStore.getState().sendParts(promptParts)
        if (!sent) throw new Error('暂时无法提交截图')
        resetCapture()
        navigate('agent')
        showToast({
          text: isClassic ? '已将截图摘录并送入对话识别' : 'UFO 已把截图送入对话识别！',
          targetPage: 'agent',
          actionLabel: '查看识别'
        })
      } catch {
        setPhase('card')
        setCommitting(false)
        showToast({ text: '截图读取失败，请再试一次', targetPage: 'agent', actionLabel: '去对话' })
      }
      return
    }

    if (editKind === 'schedule') {
      const editedTime = validStart ?? nextWholeHour(Date.now())
      const duration = draft.endAt && draft.startAt ? Math.max(30 * 60 * 1000, draft.endAt - draft.startAt) : 60 * 60 * 1000
      const startAt = draft.isDeadlineOnly ? editedTime - duration : editedTime
      const endAt = startAt + duration
      const outcome = await useScheduleStore.getState().createEvent({
        title: resolvedTitle,
        startAt,
        endAt,
        ...(resolvedLoc ? { location: resolvedLoc } : {}),
        ...(resolvedNote ? { note: resolvedNote } : {}),
        ...(draft.isDeadlineOnly ? { isDeadlineOnly: true, deadlineAt: editedTime } : {})
      })
      if (!outcome) {
        setCommitting(false)
        setPhase('card')
        showToast({ text: '日程没能保存，内容已保留，可以再试一次', targetPage: 'week', actionLabel: '看日程' })
        return
      }
      resetCapture()
      showToast({
        text: `已入库日程「${resolvedTitle}」· ${formatDateLabel(editedTime)} ${formatTime(editedTime)}`,
        targetPage: 'week',
        actionLabel: '看日程'
      })
      return
    }

    if (editKind === 'todo') {
      const onceAt = validStart ?? Date.now() + 2 * 60 * 60 * 1000
      const ok = await useGoalStore.getState().create({
        title: resolvedTitle,
        instruction: [resolvedTitle, resolvedLoc ? `地点：${resolvedLoc}` : '', resolvedNote].filter(Boolean).join(' · '),
        cadence: 'once',
        onceAt
      })
      if (!ok) {
        setCommitting(false)
        setPhase('card')
        showToast({ text: '待办没能保存，内容已保留，可以再试一次', targetPage: 'goals', actionLabel: '看目标' })
        return
      }
      resetCapture()
      showToast({
        text: `已加入待办跟进「${resolvedTitle}」`,
        targetPage: 'goals',
        actionLabel: '看目标'
      })
      return
    }

    const content = [resolvedTitle, resolvedLoc, resolvedNote, draft.rawText]
      .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
      .join(' · ')
    const dropped = await useMindStore.getState().dropFragment({ text: draft.rawText || content })
    if (!dropped) {
      setCommitting(false)
      setPhase('card')
      showToast({ text: '碎片没能保存，内容已保留，可以再试一次', targetPage: 'home', actionLabel: '看焦点' })
      return
    }
    const remembered = await useMemoryStore.getState().add({ content: content.slice(0, 140), kind: 'fact', pinned: true })
    resetCapture()
    showToast({
      text: remembered ? `已收进灵感库与近期焦点「${resolvedTitle}」` : '已收进灵感库，近期焦点保存失败',
      targetPage: 'home',
      actionLabel: '看焦点'
    })
  }, [capture, committing, phase, editKind, editTitle, editLocation, editNote, editTimeStr, resetCapture, navigate, showToast, isClassic])

  useEffect(() => {
    if (phase !== 'card' && phase !== 'beaming') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        resetCapture()
        return
      }
      if (phase === 'beaming' && event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        setPhase('card')
        return
      }
      if (phase === 'card' && event.key === 'Enter' && !event.shiftKey) {
        const active = document.activeElement
        if (active instanceof HTMLButtonElement && active.classList.contains('is-adjust')) return
        if (active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) return
        event.preventDefault()
        void handleConfirm()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [phase, resetCapture, handleConfirm])

  const sendToAgent = (): void => {
    if (!capture) return
    const text = capture.draft.rawText
    resetCapture()
    if (text && !capture.draft.isImage) {
      useAgentStore.getState().setSeedPrompt(text)
    }
    navigate('agent')
  }

  return (
    <>
      {phase !== 'idle' && capture && (
        <div
          className={`ufo-radar-backdrop ${isClassic ? 'is-classic' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={isClassic ? '剪贴板素笺摘录' : 'UFO 剪贴板捕获'}
        >
          <div className="ufo-radar-scrim" onClick={resetCapture} />
          <div className={`ufo-stage ${isClassic ? 'is-classic' : ''} ${phase === 'warping' ? 'is-warping' : ''}`}>
            {phase === 'beaming' ? (
              <div
                className={`ufo-dissolve-wrap ${isClassic ? 'classic-extract-wrap' : ''}`}
                onClick={() => setPhase('card')}
                title="点击可立即展开整理卡片"
              >
                {isClassic ? (
                  <ClassicExtractCanvas
                    rawText={capture.draft.rawText}
                    imageUrl={capture.imagePreviewUrl}
                    theme={theme}
                    onComplete={() => setPhase('card')}
                  />
                ) : (
                  <UfoDissolveCanvas
                    rawText={capture.draft.rawText}
                    imageUrl={capture.imagePreviewUrl}
                    onComplete={() => setPhase('card')}
                  />
                )}
              </div>
            ) : (
              !isClassic && (
                <>
                  <PixelUfoSvg />
                  <div className="ufo-beam-cone" aria-hidden="true" />
                </>
              )
            )}

            {(phase === 'card' || phase === 'warping') && (
              <div className="pixel-task-card">
                <div className="pixel-card-header">
                  <div className="pixel-card-badge-row">
                    {isClassic && <span className="classic-card-dot" aria-hidden="true" />}
                    <span className={`pixel-pill is-${editKind}`}>
                      {kindLabel(editKind, capture.draft.isImage, isClassic)}
                    </span>
                    {capture.draft.isDeadlineOnly && editKind === 'schedule' && (
                      <span className="pixel-pill is-meta">仅截止 · 周期提醒</span>
                    )}
                    {capture.draft.timeLabel && <span className="pixel-pill is-meta">{capture.draft.timeLabel}</span>}
                    {editLocation && <span className="pixel-pill is-meta">@ {editLocation}</span>}
                  </div>
                  <button
                    type="button"
                    className="pixel-close-btn"
                    onClick={resetCapture}
                    aria-label="关闭捕获卡片"
                  >
                    ×
                  </button>
                </div>

                <div className="pixel-card-body">
                  {capture.imagePreviewUrl && (
                    <img src={capture.imagePreviewUrl} alt="剪贴板截图" className="pixel-card-thumb" />
                  )}

                  {!adjusting ? (
                    <>
                      <h3 className="pixel-card-title">{editTitle || capture.draft.title}</h3>
                      <div className="pixel-card-meta-line">
                        <span>
                          {editTimeStr
                            ? `时间：${formatDateLabel(new Date(editTimeStr).getTime())} ${formatTime(new Date(editTimeStr).getTime())}`
                            : capture.draft.isImage
                              ? '确认后将直接调用图像识别解析日程'
                              : '未含具体时刻 · 可点「调整」补充或直接入库'}
                        </span>
                        {editLocation && <span>地点：{editLocation}</span>}
                      </div>
                      {editNote && <div className="pixel-card-note">备注：{editNote}</div>}
                    </>
                  ) : (
                    <div className="pixel-adjust-grid">
                      {!capture.draft.isImage && (
                        <label className="pixel-adjust-field">
                          <span>入库类型</span>
                          <select
                            value={editKind}
                            onChange={(e) => setEditKind(e.target.value as UfoCaptureTarget)}
                          >
                            <option value="schedule">日程安排</option>
                            <option value="todo">待办跟进</option>
                            <option value="note">灵感 / 近期焦点</option>
                          </select>
                        </label>
                      )}
                      <label className="pixel-adjust-field">
                        <span>标题</span>
                        <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                      </label>
                      {!capture.draft.isImage && editKind !== 'note' && (
                        <label className="pixel-adjust-field">
                          <span>时间</span>
                          <input
                            type="datetime-local"
                            value={editTimeStr}
                            onChange={(e) => setEditTimeStr(e.target.value)}
                          />
                        </label>
                      )}
                      {!capture.draft.isImage && (
                        <label className="pixel-adjust-field">
                          <span>地点</span>
                          <input
                            value={editLocation}
                            placeholder="例如：老地方"
                            onChange={(e) => setEditLocation(e.target.value)}
                          />
                        </label>
                      )}
                      <label className="pixel-adjust-field is-full">
                        <span>备注 / 提醒</span>
                        <input value={editNote} onChange={(e) => setEditNote(e.target.value)} />
                      </label>
                    </div>
                  )}
                </div>

                <div className="pixel-card-actions">
                  <button type="button" className="pixel-btn-link" onClick={sendToAgent}>
                    转对话细聊
                  </button>
                  <div className="pixel-btn-group">
                    <button
                      type="button"
                      className="pixel-btn is-adjust"
                      onClick={() => setAdjusting((prev) => !prev)}
                      disabled={committing}
                    >
                      {adjusting ? '收起调整' : '调整'}
                    </button>
                    <button
                      type="button"
                      className="pixel-btn is-confirm"
                      onClick={() => void handleConfirm()}
                      disabled={committing}
                    >
                      {committing ? '入库中…' : '确认 (Enter)'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="pixel-radar-toast" role="status">
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => {
              const page = toast.targetPage
              setToast(null)
              navigate(page)
            }}
          >
            {toast.actionLabel}
          </button>
        </div>
      )}
    </>
  )
}

function PixelUfoSvg(): React.ReactElement {
  return (
    <svg className="ufo-craft" viewBox="0 0 32 16" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="11" y="1" width="10" height="1" fill="#7df9ff" />
      <rect x="9" y="2" width="14" height="2" fill="#aef8f2" />
      <rect x="11" y="2" width="3" height="1" fill="#ffffff" />
      <rect x="8" y="4" width="16" height="2" fill="#38bdf8" />
      <rect x="5" y="6" width="22" height="2" fill="#334155" />
      <rect x="3" y="8" width="26" height="3" fill="#1e293b" />
      <rect x="4" y="8" width="24" height="1" fill="#94a3b8" />
      <rect x="6" y="9" width="2" height="1" fill="#22f3e8" />
      <rect x="11" y="9" width="2" height="1" fill="#ff7e5f" />
      <rect x="15" y="9" width="2" height="1" fill="#fde047" />
      <rect x="19" y="9" width="2" height="1" fill="#ff7e5f" />
      <rect x="24" y="9" width="2" height="1" fill="#22f3e8" />
      <rect x="8" y="11" width="16" height="2" fill="#475569" />
      <rect x="12" y="13" width="8" height="2" fill="#22f3e8" />
    </svg>
  )
}
