import { useEffect, useState, type RefObject } from 'react'

const actions = [
  { command: 'bold', label: '加粗', key: 'KeyB', shortcut: 'Ctrl+B', icon: <b>B</b> },
  { command: 'underline', label: '下划线', key: 'KeyU', shortcut: 'Ctrl+U', icon: <u>U</u> },
  { command: 'strikeThrough', label: '删除线', key: 'KeyX', shortcut: 'Ctrl+Shift+X', icon: <s>S</s> },
  { command: 'insertUnorderedList', label: '分点', key: 'Digit8', shortcut: 'Ctrl+Shift+8',
    icon: <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true" fill="currentColor">
      {[4, 9, 14].map(y => <g key={y}><circle cx="2" cy={y} r="1.2"/><rect x="6" y={y - .8} width="11" height="1.6" rx=".8"/></g>)}
    </svg> }
] as const

export function PostBodyEditor({ editor }: { editor: RefObject<HTMLDivElement> }) {
  const [active, setActive] = useState<string[]>([])
  function refresh() {
    if (document.activeElement === editor.current) {
      setActive(actions.filter(a => document.queryCommandState(a.command)).map(a => a.command))
    }
  }
  useEffect(() => {
    document.addEventListener('selectionchange', refresh)
    return () => document.removeEventListener('selectionchange', refresh)
  }, [editor])
  function toggle(command: string) {
    editor.current?.focus()
    document.execCommand(command)
    refresh()
  }
  return <div className="fw-compose">
    <div className="fw-row fw-format" role="group" aria-label="正文格式">
      <span id="fw-body-label">正文</span>
      {actions.map(({ command, label, shortcut, icon }) =>
        <button type="button" key={command} aria-label={label} title={label + ' (' + shortcut + ')'}
          aria-keyshortcuts={shortcut.replace('Ctrl', 'Control')} aria-pressed={active.includes(command)}
          onMouseDown={event => event.preventDefault()} onClick={() => toggle(command)}>
          {icon}
        </button>)}
    </div>
    <div ref={editor} className="fw-rich fw-body-editor" contentEditable role="textbox"
      aria-labelledby="fw-body-label" aria-required="true" aria-multiline="true"
      data-placeholder="分享你的用法、经验或有趣的故事…"
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return
        const action = actions.find(a => a.key === event.code && a.shortcut.includes('Shift') === event.shiftKey)
        if (!action) return
        event.preventDefault()
        if (!event.repeat) toggle(action.command)
      }}
      onPaste={event => {
        event.preventDefault()
        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
      }}
      onDrop={event => event.preventDefault()}/>
  </div>
}
