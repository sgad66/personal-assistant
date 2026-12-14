import React, { useId, useRef, useState } from 'react'
import Icon from '../Icon'
import PageHelp from '../PageHelp'
import { HOME_LAYOUT_KEY, HOME_VIEWS, type HomeLayout, type HomeView } from './home-layout'

export default function HomeLayoutEditor({ layout, onSave, pixel }: {
  readonly layout: HomeLayout
  readonly onSave: (layout: HomeLayout) => void
  readonly pixel: boolean
}): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [draft, setDraft] = useState(layout)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState<HomeView>()
  const [dropTarget, setDropTarget] = useState<HomeView>()
  const buttonClass = pixel ? 'pixel-btn' : 'btn btn-quiet btn-sm'

  function swapPositions(from: number, to: number): void {
    const order = [...draft.order]
    const view = order[from]
    const other = order[to]
    if (!view || !other || from === to) return
    order[from] = other
    order[to] = view
    setDraft({ ...draft, order })
  }

  function endDrag(): void {
    setDragging(undefined)
    setDropTarget(undefined)
  }

  function save(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    try {
      localStorage.setItem(HOME_LAYOUT_KEY, JSON.stringify(draft))
    } catch {
      setError('布局未能保存，请重试。')
      return
    }
    onSave(draft)
    dialog.current?.close()
  }

  return (
    <>
      <button type="button" className={buttonClass + ' home-layout-edit'} title="编辑首页" aria-label="编辑" aria-haspopup="dialog" onClick={() => {
        setDraft(layout)
        setError('')
        dialog.current?.showModal()
      }}><Icon name="settings" size={17} /><span className="sr-only">编辑</span></button>
      <dialog ref={dialog} className="home-layout-dialog" aria-labelledby={titleId} onClose={endDrag}>
        <form onSubmit={save}>
          <div className="guide-heading"><h2 id={titleId}>编辑首页</h2><PageHelp topic="layout"/></div>
          <div className="home-layout-options">
            {([
              { key: 'compactClock', label: '时钟位置' },
              { key: 'dockedCapture', label: '输入框位置' }
            ] as const).map(({ key, label }) => (
              <div className="home-layout-position" key={key} role="radiogroup" aria-label={label}>
                <span>{label}</span>
                {[false, true].map((left) => (
                  <label key={String(left)}>
                    {left ? '居左' : '居中'}
                    <input type="radio" name={key} checked={draft[key] === left}
                      onChange={() => setDraft({ ...draft, [key]: left })} />
                  </label>
                ))}
              </div>
            ))}
          </div>
          <fieldset className="home-layout-order">
            <legend>板块顺序</legend>
            <p id={titleId + '-order'}>拖动交换位置，第一项为默认板块。</p>
            <ol onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(undefined)
            }}>
              {draft.order.map((id, index) => {
                const definition = HOME_VIEWS.find((view) => view.id === id)
                if (!definition) return null
                return (
                  <li key={id}>
                    <button
                      type="button"
                      draggable
                      className="home-layout-tile"
                      data-default={index === 0}
                      data-dragging={dragging === id}
                      data-drop-target={dropTarget === id}
                      aria-label={definition.label + (index === 0 ? '（默认）' : '')}
                      aria-describedby={titleId + '-order'}
                      aria-keyshortcuts="ArrowLeft ArrowRight"
                      title="拖动，或按左右方向键交换位置"
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                        event.preventDefault()
                        swapPositions(index, index + (event.key === 'ArrowLeft' ? -1 : 1))
                      }}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', id)
                        setDragging(id)
                      }}
                      onDragOver={(event) => {
                        if (!dragging || dragging === id) return
                        event.preventDefault()
                        event.dataTransfer.dropEffect = 'move'
                        setDropTarget(id)
                      }}
                      onDrop={(event) => {
                        if (!dragging) return
                        event.preventDefault()
                        swapPositions(draft.order.indexOf(dragging), index)
                        endDrag()
                      }}
                      onDragEnd={endDrag}
                    >
                      <Icon name={definition.icon} size={16} />
                      <span>{definition.label}</span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </fieldset>
          {error && <p className="assignment-error" role="alert">{error}</p>}
          <footer>
            <button type="button" className={buttonClass} onClick={() => dialog.current?.close()}>取消</button>
            <button type="submit" className={pixel ? 'pixel-btn' : 'btn btn-primary btn-sm'}>保存</button>
          </footer>
        </form>
      </dialog>
    </>
  )
}
