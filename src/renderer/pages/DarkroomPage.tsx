import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { CrystalCard, MindFragment } from '@shared/ipc-contracts'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import { useMindStore } from '../stores/mind-store'
import { useNavigationStore } from '../stores/navigation-store'
import { useAgentStore } from '../stores/agent-store'
import KickoffCard from '../components/mind/KickoffCard'
import Icon from '../components/Icon'

async function makeThumbDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const img = new Image()
    const objUrl = URL.createObjectURL(file)
    img.onload = () => {
      try {
        const maxSide = 320
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(undefined)
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.78))
      } catch {
        resolve(undefined)
      } finally {
        URL.revokeObjectURL(objUrl)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objUrl)
      resolve(undefined)
    }
    img.src = objUrl
  })
}

function excerpt(text: string, max = 38): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= max ? flat : `${flat.slice(0, max)}…`
}

export default function DarkroomPage(): React.ReactElement {
  const view = useMindStore((s) => s.view)
  const loading = useMindStore((s) => s.loading)
  const dropping = useMindStore((s) => s.dropping)
  const sweeping = useMindStore((s) => s.sweeping)
  const generatingKickoff = useMindStore((s) => s.generatingKickoff)
  const init = useMindStore((s) => s.init)
  const dropFragment = useMindStore((s) => s.dropFragment)
  const deleteFragment = useMindStore((s) => s.deleteFragment)
  const runSweep = useMindStore((s) => s.runSweep)
  const generateKickoff = useMindStore((s) => s.generateKickoff)
  const acknowledgeKickoff = useMindStore((s) => s.acknowledgeKickoff)
  const archiveCrystal = useMindStore((s) => s.archiveCrystal)
  const dismissSpark = useMindStore((s) => s.dismissSpark)

  const navigate = useNavigationStore((s) => s.navigate)
  const setSeedPrompt = useAgentStore((s) => s.setSeedPrompt)

  const [text, setText] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [recording, setRecording] = useState(false)
  const [kickoffOpen, setKickoffOpen] = useState(false)
  const [statusHint, setStatusHint] = useState<string | null>(null)
  const [expandedCrystalId, setExpandedCrystalId] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recStartRef = useRef(0)
  const streamRef = useRef<MediaStream | null>(null)
  const unmountedRef = useRef(false)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!statusHint) return
    const t = window.setTimeout(() => setStatusHint(null), 5000)
    return () => window.clearTimeout(t)
  }, [statusHint])

  const fragments = view?.fragments ?? []
  const floatingOrbs = useMemo(() => fragments.filter((f) => !f.crystalId), [fragments])
  const crystals = view?.crystals ?? []
  const sparks = view?.activeSparks ?? []
  const latestKickoff = view?.latestKickoff
  const fragmentById = useMemo(() => new Map(fragments.map((f) => [f.fragmentId, f])), [fragments])
  const selectedOrb: MindFragment | undefined = selectedId ? fragmentById.get(selectedId) : undefined

  // Build gossamer filament connections between floating orbs that share semantic tokens
  const filaments = useMemo(() => {
    const links: Array<{ x1: number; y1: number; x2: number; y2: number; key: string; warm: boolean }> = []
    for (let i = 0; i < floatingOrbs.length; i += 1) {
      const a = floatingOrbs[i]!
      const setA = new Set(a.tokens)
      for (let j = i + 1; j < floatingOrbs.length; j += 1) {
        const b = floatingOrbs[j]!
        const overlap = b.tokens.filter((t) => setA.has(t))
        if (overlap.length > 0) {
          const cross =
            (a.polarity === 'idea' && b.polarity === 'struggle') ||
            (b.polarity === 'idea' && a.polarity === 'struggle')
          links.push({
            x1: a.x * 100,
            y1: a.y * 100,
            x2: b.x * 100,
            y2: b.y * 100,
            key: `${a.fragmentId}-${b.fragmentId}`,
            warm: cross
          })
          if (links.length >= 24) return links
        }
      }
    }
    return links
  }, [floatingOrbs])

  const talkAbout = (prompt: string): void => {
    setSeedPrompt(prompt)
    navigate('agent')
  }

  const submitText = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || dropping) return
    setText('')
    const emitted = await dropFragment({ text: trimmed })
    const failure = useMindStore.getState().error
    if (failure) {
      setText((current) => current || trimmed)
      setStatusHint(`没能放进暗房：${failure}`)
      return
    }
    if (emitted.some((e) => e.kind === 'crystal')) {
      setStatusHint('几枚相关碎片刚刚在暗房里显影成卡了')
    } else if (emitted.some((e) => e.kind === 'serendipity')) {
      setStatusHint('一条旧灵感与这条碎片擦出了火花')
    }
  }

  const handleImageFile = async (file: File, extraText?: string): Promise<void> => {
    if (!file.type.startsWith('image/')) {
      setStatusHint('目前支持拖入或粘贴图片截图')
      return
    }
    const [imageDataUrl, staged] = await Promise.all([
      makeThumbDataUrl(file),
      window.pa.agent
        .stageTempFile({
          fileName: file.name || `capture-${Date.now()}.png`,
          mimeType: file.type,
          bytes: await file.arrayBuffer()
        })
        .catch(() => undefined)
    ])
    const emitted = await dropFragment({
      ...(extraText ? { text: extraText } : {}),
      ...(imageDataUrl ? { imageDataUrl } : {}),
      ...(staged?.tempFilePath ? { tempFilePath: staged.tempFilePath, mimeType: file.type } : {})
    })
    if (emitted.some((e) => e.kind === 'crystal')) {
      setStatusHint('暗房显影完成了一张新卡片')
    } else {
      setStatusHint('画面已沉入暗房，等待与其它灵感聚拢')
    }
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const items = event.clipboardData?.items
    if (!items) return
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        event.preventDefault()
        const file = item.getAsFile()
        if (file) void handleImageFile(file, text.trim() || undefined)
        setText('')
        return
      }
    }
  }

  const toggleVoice = async (): Promise<void> => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop()
      setRecording(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (unmountedRef.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recStartRef.current = Date.now()
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        if (streamRef.current === stream) streamRef.current = null
        if (unmountedRef.current) return
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        const durationMs = Math.max(1000, Date.now() - recStartRef.current)
        void (async () => {
          const staged = await window.pa.agent
            .stageTempFile({
              fileName: `darkroom-voice-${Date.now()}.webm`,
              mimeType: 'audio/webm',
              bytes: await blob.arrayBuffer()
            })
            .catch(() => undefined)
          if (staged?.tempFilePath) {
            await dropFragment({
              tempFilePath: staged.tempFilePath,
              mimeType: 'audio/webm',
              durationMs
            })
            setStatusHint('语音微光已落入暗房')
          }
        })()
      }
      recorder.start()
      recorderRef.current = recorder
      setRecording(true)
    } catch {
      setStatusHint('未能打开麦克风，可以直接输入文字或粘贴截图')
    }
  }

  const handleSweep = async (): Promise<void> => {
    const res = await runSweep()
    if (res.sparksAdded > 0 || res.crystalsAdded > 0) {
      setStatusHint(`碰撞完成：发现 ${res.sparksAdded} 处跨时灵感连接、${res.crystalsAdded} 枚新显影卡片`)
    } else {
      setStatusHint('暂未出现新的聚合或缝合火花，继续随手丢碎片即可')
    }
  }

  return (
    <main
      className={`page darkroom-page ${dragging ? 'is-dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        const file = e.dataTransfer.files?.[0]
        if (file) void handleImageFile(file)
      }}
    >
      <div className="darkroom-chamber">
        <div className="darkroom-ambient-glow" aria-hidden="true" />

        <header className="darkroom-hud">
          <div className="darkroom-hud-left">
            <span className="darkroom-eyebrow">AMBIENT DARKROOM</span>
            <h1>思维暗房</h1>
            <span className="darkroom-counters">
              {floatingOrbs.length} 枚微光漂浮 · {crystals.length} 张已显影
            </span>
          </div>
          <div className="darkroom-hud-actions">
            <button
              type="button"
              className="darkroom-pill-btn"
              disabled={sweeping || fragments.length < 2}
              onClick={() => void handleSweep()}
              title="立即检索历史与今天的语义碰撞"
            >
              <Icon name="spark" size={14} />
              <span>{sweeping ? '碰撞中…' : '碰撞灵感'}</span>
            </button>
            <button
              type="button"
              className={`darkroom-pill-btn ${kickoffOpen ? 'is-active' : ''}`}
              onClick={async () => {
                if (!kickoffOpen && !latestKickoff) {
                  await generateKickoff()
                }
                setKickoffOpen((v) => !v)
              }}
            >
              <Icon name="clock" size={14} />
              <span>{generatingKickoff ? '整理中…' : '启动包'}</span>
            </button>
          </div>
        </header>

        <div className="darkroom-scroll">
          {statusHint && (
            <div className="darkroom-status-pill" role="status">
              {statusHint}
            </div>
          )}

        {kickoffOpen && (
          <div className="darkroom-kickoff-drawer">
            {latestKickoff ? (
              <KickoffCard
                pack={latestKickoff}
                busy={generatingKickoff}
                onRegenerate={() => void generateKickoff()}
                onStartStep={(prompt) => talkAbout(prompt)}
                onAcknowledge={(id) => {
                  void acknowledgeKickoff(id)
                  setKickoffOpen(false)
                }}
              />
            ) : (
              <div className="darkroom-kickoff-empty">
                <span>正在整理今天的对话与碎片…</span>
              </div>
            )}
          </div>
        )}

        {sparks.length > 0 && (
          <section className="serendipity-rail" aria-label="灵感碎片缝合提示">
            {sparks.slice(0, 2).map((spark) => (
              <div key={spark.sparkId} className="serendipity-card">
                <div className="serendipity-badge">
                  <Icon name="spark" size={13} />
                  <span>灵感缝合 · {spark.olderAgeLabel} ↔ 现在</span>
                </div>
                <p>{spark.message}</p>
                <div className="serendipity-actions">
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() =>
                      talkAbout(
                        `顺着这条跨时间连接继续聊聊：\n「${spark.olderExcerpt}」与「${spark.newerExcerpt}」\n提示：${spark.message}`
                      )
                    }
                  >
                    顺着想想
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => void dismissSpark(spark.sparkId)}
                  >
                    知道了
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        <div className="darkroom-stage">
          <svg
            className="darkroom-filaments"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {filaments.map((line) => (
              <line
                key={line.key}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                className={line.warm ? 'is-warm' : ''}
              />
            ))}
          </svg>

          {loading && fragments.length === 0 ? (
            <div className="darkroom-empty">正在唤醒暗房里的微光…</div>
          ) : floatingOrbs.length === 0 && crystals.length === 0 ? (
            <div className="darkroom-empty">
              <div className="empty-orbit" aria-hidden="true" />
              <h2>不必建文件夹，也不用打标签</h2>
              <p>
                随手丢进半句话、一个链接、一张报错截图或一段语音。它们会化作微光漂浮在这里；
                当 3–4 枚相关的碎片自然聚拢，暗房就会替你显影出全貌。
              </p>
            </div>
          ) : (
            floatingOrbs.map((orb, idx) => (
              <button
                key={orb.fragmentId}
                type="button"
                className={`darkroom-orb is-${orb.hue} ${selectedId === orb.fragmentId ? 'is-focused' : ''}`}
                style={
                  {
                    left: `${orb.x * 100}%`,
                    top: `${orb.y * 100}%`,
                    '--float-delay': `${(idx % 7) * -1.4}s`
                  } as React.CSSProperties
                }
                onClick={() => setSelectedId((curr) => (curr === orb.fragmentId ? null : orb.fragmentId))}
                aria-label={`查看碎片：${excerpt(orb.content, 20)}`}
              >
                <span className="orb-core" aria-hidden="true" />
                <span className="orb-whisper">{excerpt(orb.content, 20)}</span>
              </button>
            ))
          )}

          {selectedOrb && (
            <div className="orb-popover" role="dialog" aria-label="碎片细节">
              <div className="orb-popover-meta">
                <span className={`orb-kind is-${selectedOrb.hue}`}>
                  {selectedOrb.kind === 'error'
                    ? '报错 / 卡点'
                    : selectedOrb.kind === 'link'
                      ? '链接灵感'
                      : selectedOrb.kind === 'image'
                        ? '截图画面'
                        : selectedOrb.kind === 'voice'
                          ? '语音碎片'
                          : '随想'}
                </span>
                <span>
                  {formatDateLabel(selectedOrb.createdAt)} {formatTime(selectedOrb.createdAt)}
                </span>
              </div>
              {selectedOrb.imageDataUrl && (
                <img className="orb-popover-img" src={selectedOrb.imageDataUrl} alt="碎片截图" />
              )}
              <p className="orb-popover-text">{selectedOrb.content}</p>
              <div className="orb-popover-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => talkAbout(`接着这条暗房碎片聊聊：\n${selectedOrb.content}`)}
                >
                  聊聊这条
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => {
                    void deleteFragment(selectedOrb.fragmentId)
                    setSelectedId(null)
                  }}
                >
                  移出暗房
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => setSelectedId(null)}
                >
                  收起
                </button>
              </div>
            </div>
          )}
        </div>

        {crystals.length > 0 && (
          <section className="crystal-shelf" aria-label="已显影的思维卡片">
            {crystals.map((card: CrystalCard) => {
              const members = card.fragmentIds
                .map((id) => fragmentById.get(id))
                .filter((f): f is MindFragment => Boolean(f))
              const expanded = expandedCrystalId === card.crystalId
              return (
                <article key={card.crystalId} className="crystal-card">
                  <div className="crystal-head">
                    <span className="crystal-eyebrow">
                      思维显影 · {card.fragmentIds.length} 枚碎片聚拢
                    </span>
                    <button
                      type="button"
                      className="crystal-archive"
                      onClick={() => void archiveCrystal(card.crystalId)}
                      title="归档这张卡片"
                      aria-label="归档卡片"
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </div>
                  <h3>{card.title}</h3>
                  <p className="crystal-synthesis">{card.synthesis}</p>
                  <div className="crystal-tags">
                    {card.keywords.map((kw) => (
                      <span key={kw} className="crystal-tag">
                        #{kw}
                      </span>
                    ))}
                  </div>
                  {expanded && members.length > 0 && (
                    <ul className="crystal-sources">
                      {members.map((m) => (
                        <li key={m.fragmentId}>
                          <span>{formatDateLabel(m.createdAt)}</span>
                          <p>{excerpt(m.content, 68)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="crystal-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        talkAbout(
                          `我们基于这张暗房显影卡片继续深化：\n${card.title}\n${card.synthesis}`
                        )
                      }
                    >
                      展开深聊
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm"
                      onClick={() => setExpandedCrystalId(expanded ? null : card.crystalId)}
                    >
                      {expanded ? '收起原碎片' : `查看 ${members.length} 枚原碎片`}
                    </button>
                  </div>
                </article>
              )
            })}
          </section>
        )}
        </div>

        <form className="darkroom-drop-bar" onSubmit={submitText}>
          <input
            ref={fileInputRef}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void handleImageFile(file, text.trim() || undefined)
            }}
          />
          <button
            type="button"
            className="drop-tool"
            aria-label="丢入截图或照片"
            title="丢入截图 / 照片"
            onClick={() => fileInputRef.current?.click()}
          >
            <Icon name="image" size={17} />
          </button>
          <button
            type="button"
            className={`drop-tool ${recording ? 'is-recording' : ''}`}
            aria-label={recording ? '停止录音' : '丢入语音碎片'}
            title={recording ? '点击结束录音' : '语音丢入暗房'}
            onClick={() => void toggleVoice()}
          >
            <Icon name="mic" size={17} />
          </button>
          <textarea
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void submitText()
              }
            }}
            placeholder="随手丢半句话、链接、报错信息，或直接粘贴/拖入截图…（不用分类）"
            aria-label="投入暗房碎片"
          />
          <button
            type="submit"
            className="drop-submit"
            disabled={!text.trim() || dropping}
            aria-label="沉入暗房"
          >
            <Icon name="arrowUp" size={16} />
          </button>
        </form>

        {dragging && (
          <div className="darkroom-drag-veil">
            <span>松手让它沉入暗房</span>
          </div>
        )}
      </div>
    </main>
  )
}
