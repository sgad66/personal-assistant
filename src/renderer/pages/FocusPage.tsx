import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  FOCUS_HISTORY_LIMIT, FOCUS_TASK_LIMIT, FOCUS_TEXT_LIMIT,
  type FocusMode, type FocusReply, type FocusRequest
} from '@shared/focus'
import Icon from '../components/Icon'
import { usePreferencesStore } from '../stores/preferences-store'

const MODES = [
  { id: 'ask', label: '提问', icon: 'bubble', pending: '正在思考…' },
  { id: 'research', label: '查资料', icon: 'globe', pending: '正在查找资料…' },
  { id: 'summarize', label: '总结', icon: 'note', pending: '正在整理要点…' }
] as const

interface Session {
  task: string
  startedAt: number
}

interface Exchange {
  prompt: string
  reply: FocusReply
}

function ElapsedTime({ startedAt }: { startedAt: number }): React.ReactElement {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const tick = window.setInterval(() => setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000)
    return () => window.clearInterval(tick)
  }, [startedAt])
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':')
  return <div role="timer" aria-label="已专注" className="focus-elapsed"><Icon name="clock" size={26} />{clock}</div>
}

export default function FocusPage({ onExit }: { onExit: () => void }): React.ReactElement {
  const [task, setTask] = useState('')
  const [session, setSession] = useState<Session>()
  const confirm = useRef<HTMLDialogElement>(null)
  const leave = (): void => {
    if (!session) onExit()
    else confirm.current?.showModal()
  }

  return (
    <main className="focus-workspace" onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || confirm.current?.open) return
      event.preventDefault()
      leave()
    }}>
      <header className="focus-top">
        <span><Icon name="focus" size={28} />专注模式</span>
        <button type="button" onClick={leave}>
          {session ? '结束专注' : <><Icon name="arrowLeft" size={22} />返回</>}
        </button>
      </header>

      {session ? <FocusDesk {...session} /> : (
        <form className="focus-setup" onSubmit={(event) => {
          event.preventDefault()
          if (task.trim()) setSession({ task: task.trim(), startedAt: Date.now() })
        }}>
          <h1>现在想专注做什么？</h1>
          <div className="focus-surface focus-task-input">
            <input autoFocus aria-label="专注任务" autoComplete="off" maxLength={FOCUS_TASK_LIMIT}
              placeholder="例如，整理这周的读书笔记" value={task} onChange={event => setTask(event.target.value)} />
            <button className="focus-primary" disabled={!task.trim()} type="submit">
              开始专注<Icon name="arrowRight" size={22} />
            </button>
          </div>
          <p>专注时，我可以帮你答疑、查资料和总结。</p>
        </form>
      )}

      {session && (
        <dialog ref={confirm} className="focus-surface focus-end" aria-labelledby="focus-end-title">
          <h2 id="focus-end-title">结束本次专注？</h2>
          <p>退出后会清空本次对话，请先复制需要保留的内容。</p>
          <div>
            <button type="button" onClick={() => confirm.current?.close()}>继续专注</button>
            <button type="button" className="focus-primary" onClick={onExit}>结束并退出</button>
          </div>
        </dialog>
      )}
    </main>
  )
}

function FocusDesk({ task, startedAt }: Session): React.ReactElement {
  const [mode, setMode] = useState<FocusMode>('ask')
  const [draft, setDraft] = useState('')
  const [turns, setTurns] = useState<Exchange[]>([])
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const active = useRef<FocusRequest | null>(null)
  const sendKey = usePreferencesStore(state => state.sendKeyMode)
  const hasChat = turns.length > 0 || Boolean(pending)
  const text = draft.trim()
  const tooLong = text.length > FOCUS_TEXT_LIMIT
  const canSend = !tooLong && Boolean(text || mode === 'research' || (mode === 'summarize' && turns.length))
  const summaryScope = turns.length > FOCUS_HISTORY_LIMIT / 2 ? `最近 ${FOCUS_HISTORY_LIMIT / 2} 轮对话` : '本次对话'
  const placeholder = mode === 'ask' ? '围绕这件事，问我一个问题…'
    : mode === 'research' ? '输入关键词或网址，留空搜索当前任务…'
    : turns.length ? `粘贴要总结的内容，留空总结${summaryScope}…` : '粘贴要总结的内容…'

  useEffect(() => () => {
    if (active.current) {
      active.current = null
      void window.pa.focus.cancel()
    }
  }, [])

  useLayoutEffect(() => {
    const node = log.current
    if (!node) return
    // For long answers leave the beginning of the response in view.
    const last = node.lastElementChild as HTMLElement | null
    node.scrollTop = last ? last.offsetTop : node.scrollHeight
  }, [turns, pending])

  const stop = (): void => {
    active.current = null
    void window.pa.focus.cancel()
    setPending('')
    input.current?.focus()
  }

  const send = async (): Promise<void> => {
    if (active.current || !canSend) return
    const history = turns.slice(-FOCUS_HISTORY_LIMIT / 2).flatMap(({ prompt, reply }) => [
      { role: 'user' as const, content: prompt }, { role: 'assistant' as const, content: reply.content }
    ])
    const prompt = text || (mode === 'research' ? '查资料 · ' + task : '总结' + summaryScope)
    const request = { mode, task, text, history }
    active.current = request
    setPending(prompt)
    setError('')
    try {
      const reply = await window.pa.focus.ask(request)
      if (active.current !== request || !reply) return
      setTurns(previous => [...previous, { prompt, reply }])
      setDraft('')
      setMode('ask')
    } catch (reason) {
      if (active.current !== request) return
      const message = reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : ''
      setError(message || '暂时无法获取回答，请重试。')
    } finally {
      if (active.current === request) {
        active.current = null
        setPending('')
        input.current?.focus()
      }
    }
  }

  return (
    <section className={`focus-desk${hasChat ? ' has-chat' : ''}`}>
      <div className="focus-heading">
        <ElapsedTime startedAt={startedAt} />
        <h1 title={task}>{task}</h1>
      </div>
      {hasChat && (
        <div className="focus-log" ref={log} role="log" aria-label="本次对话">
          {turns.map(({ prompt, reply }, index) => (
            <React.Fragment key={index}>
              <FocusPrompt text={prompt} />
              <FocusAnswer reply={reply} />
            </React.Fragment>
          ))}
          {pending && (
            <>
              <FocusPrompt text={pending} />
              <p className="focus-wait" role="status">{MODES.find(item => item.id === mode)?.pending}</p>
            </>
          )}
        </div>
      )}
      {error && (
        <div className="focus-error" role="alert">{error}
          <button type="button" onClick={() => void send()}>重试</button>
        </div>
      )}
      <form className="focus-surface focus-composer" onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}>
        {tooLong && <p className="focus-error" role="alert">每次最多发送 {FOCUS_TEXT_LIMIT} 字，请分段发送。</p>}
        <textarea ref={input} rows={2} autoFocus aria-label="专注对话"
          placeholder={pending ? '等待助手回复…' : placeholder} readOnly={!!pending}
          value={pending ? '' : draft}
          onChange={event => { setDraft(event.target.value); setError('') }}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
            if ((sendKey === 'shift_enter') === event.shiftKey) {
              event.preventDefault()
              void send()
            }
          }} />
        <div className="focus-tools">
          {MODES.map(item => (
            <button type="button" key={item.id} disabled={!!pending} aria-pressed={mode === item.id}
              onClick={() => { setMode(item.id); setError(''); input.current?.focus() }}>
              <Icon name={item.icon} size={20} />{item.label}
            </button>
          ))}
          {pending ? (
            <button key="stop" className="focus-primary" type="button" onClick={stop} aria-label="停止生成" title="停止生成">
              <span className="focus-stop" />
            </button>
          ) : (
            <button key="send" className="focus-primary" type="submit" disabled={!canSend} aria-label="发送"
              title={sendKey === 'enter' ? '发送（Enter）' : '发送（Shift+Enter）'}>
              <Icon name="arrowUp" size={24} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </form>
    </section>
  )
}

function FocusPrompt({ text }: { text: string }): React.ReactElement {
  if (text.length < 260 && text.split('\n').length < 6) return <p className="focus-prompt">{text}</p>
  return (
    <details className="focus-prompt">
      <summary>{text.slice(0, 54).replace(/\s+/g, ' ')}…</summary>
      <p>{text}</p>
    </details>
  )
}

function FocusAnswer({ reply }: { reply: FocusReply }): React.ReactElement {
  const [error, setError] = useState('')
  const open = async (url: string): Promise<void> => {
    try {
      const result = await window.pa.desktop.openExternal(url)
      setError(result.opened ? '' : result.error || '无法打开网页')
    } catch {
      setError('无法打开网页')
    }
  }
  return (
    <article className="focus-answer">
      <p>{reply.content}</p>
      {reply.sources?.map(({ title, url }, index) => (
        <button type="button" key={url} title={url} onClick={() => void open(url)}>
          <span aria-hidden="true">[{index + 1}]</span> {title}
        </button>
      ))}
      {error && <p role="alert">{error}</p>}
    </article>
  )
}
