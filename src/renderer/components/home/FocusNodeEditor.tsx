import React, { useLayoutEffect, useRef, useState } from 'react'
import type { FocusGraph } from '@shared/focus-graph'
import PageHelp from '../PageHelp'

export default function FocusNodeEditor({ node, onClose, onSave, onRemove, onPick, error }: {
  readonly node: FocusGraph['nodes'][number]
  readonly onClose: () => void
  readonly onSave: (node: FocusGraph['nodes'][number]) => void
  readonly onRemove: () => void
  readonly onPick: (node: FocusGraph['nodes'][number]) => void
  readonly error: string
}): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const [title, setTitle] = useState(node.title)
  const [detail, setDetail] = useState(node.detail)

  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog className="home-week-create focus-node-editor" ref={dialog} onClose={onClose} aria-label="编辑焦点">
      <form onSubmit={(event) => {
        event.preventDefault()
        if (title.trim() && detail.trim()) onSave({ ...node, title: title.trim(), detail: detail.trim() })
      }}>
        <div className="guide-heading"><h3>编辑焦点</h3><PageHelp topic="node"/></div>
        <label>
          标题
          <input value={title} required maxLength={24} onChange={(event) => setTitle(event.target.value)} />
        </label>
        {error && <p className="focus-feedback" role="alert">{error}</p>}
        <label>
          详情
          <textarea value={detail} required maxLength={160} rows={3} onChange={(event) => setDetail(event.target.value)} />
        </label>
        <footer className="focus-actions">
          <button type="button" className="btn btn-danger btn-sm" onClick={onRemove}>删除</button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => onPick(node)}>追问</button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => dialog.current?.close()}>取消</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim() || !detail.trim()}>保存</button>
        </footer>
      </form>
    </dialog>
  )
}
