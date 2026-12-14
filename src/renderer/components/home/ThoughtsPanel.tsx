import React, { useId, useRef, useState } from 'react'
import { formatTime } from '@shared/time-kit'
import { cleanThoughtHtml, THOUGHTS_STORAGE_KEY, type Thought } from './thoughts'
import DeleteHomeItem from './DeleteHomeItem'
import Icon from '../Icon'
import './assignment-todos.css'
import './thoughts.css'

interface ThoughtsPanelProps {
  readonly thoughts: readonly Thought[]
  readonly onChange: (thoughts: readonly Thought[]) => void
}

const FORMAT_ACTIONS = [
  { command: 'bold', label: '加粗', symbol: <b>B</b> },
  { command: 'underline', label: '下划线', symbol: <u>U</u> },
  { command: 'strikeThrough', label: '删除线', symbol: <s>S</s> },
  { command: 'insertUnorderedList', label: '项目符号', symbol: '• ≡' }
] as const

function formatUpdatedAt(updatedAt: number): string {
  const date = new Date(updatedAt)
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${formatTime(updatedAt)}`
}

export default function ThoughtsPanel({ thoughts, onChange }: ThoughtsPanelProps): React.ReactElement {
  const headingId = useId()
  const editor = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string>()
  const [error, setError] = useState('')

  function save(next: readonly Thought[]): boolean {
    try {
      localStorage.setItem(THOUGHTS_STORAGE_KEY, JSON.stringify(next))
    } catch {
      setError('随想未能保存，请重试。')
      return false
    }
    setError('')
    onChange(next)
    return true
  }

  function clearForm(): void {
    editor.current?.replaceChildren()
    setDraft('')
    setEditing(undefined)
  }

  function editThought(thought: Thought): void {
    const input = editor.current
    if (!input) return
    if (thought.html) input.innerHTML = thought.html
    else input.textContent = thought.text
    setEditing(thought.id)
    setDraft(thought.text)
    input.focus()
  }

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const input = editor.current
    if (!input) return
    const text = input.innerText.trim()
    if (!text) return

    const content = { text, html: cleanThoughtHtml(input.innerHTML), updatedAt: Date.now() }
    const next = editing
      ? thoughts.map((thought) => thought.id === editing ? { ...thought, ...content } : thought)
      : [{ id: crypto.randomUUID(), ...content }, ...thoughts]
    if (save(next)) {
      clearForm()
      input.focus()
    }
  }

  return (
    <section className="assignment-panel" aria-labelledby={headingId}>
      <h3 id={headingId}>随想</h3>
      <form className="assignment-form thought-form" data-record-edit={editing && 'thought:' + editing} onSubmit={submit}>
        <div className="thought-compose">
          <span id={headingId + '-input'}>想法</span>
          <div className="thought-toolbar" role="group" aria-label="随想格式">
            {FORMAT_ACTIONS.map(({ command, label, symbol }) => (
              <button key={command} type="button" className="btn btn-quiet btn-sm" title={label} aria-label={label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  editor.current?.focus()
                  document.execCommand(command)
                }}>
                {symbol}
              </button>
            ))}
          </div>
          <div
            ref={editor}
            className="thought-editor thought-text"
            role="textbox"
            aria-labelledby={headingId + '-input'}
            aria-multiline="true"
            contentEditable
            data-placeholder="记下刚冒出来的想法…"
            onInput={(event) => setDraft(event.currentTarget.innerText)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
              event.preventDefault()
              event.currentTarget.closest('form')?.requestSubmit()
            }}
            onPaste={(event) => {
              event.preventDefault()
              document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
            }}
            onDrop={(event) => event.preventDefault()}
          />
        </div>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!draft.trim()} title="Ctrl+Enter 保存">
          <Icon name={editing ? 'check' : 'pencil'} size={15} />
          {editing ? '保存修改' : '记录随想'}
        </button>
        {editing && <button type="button" className="btn btn-quiet btn-sm" onClick={clearForm}>取消编辑</button>}
      </form>
      {error && <p role="alert" className="assignment-error">{error}</p>}
      {thoughts.length > 0 ? (
        <ul className="assignment-list thought-list" aria-label="随想记录">
          {thoughts.map((thought) => (
            <li key={thought.id}>
              <div className="assignment-text">
                <time className="thought-updated" dateTime={new Date(thought.updatedAt).toISOString()}>
                  {formatUpdatedAt(thought.updatedAt)}
                </time>
                {thought.html
                  ? <div className="thought-text" dangerouslySetInnerHTML={{ __html: thought.html }} />
                  : <div className="thought-text">{thought.text}</div>}
              </div>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => editThought(thought)}>编辑</button>
              <DeleteHomeItem kind="随想" text={thought.text} onDelete={() => {
                if (save(thoughts.filter(({ id }) => id !== thought.id)) && editing === thought.id) clearForm()
              }} />
            </li>
          ))}
        </ul>
      ) : <p className="assignment-empty">暂无随想。</p>}
    </section>
  )
}
