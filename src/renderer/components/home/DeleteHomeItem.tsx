import React, { useState } from 'react'
import DrawerLayer from '../DrawerLayer'
import Icon from '../Icon'

export default function DeleteHomeItem({ kind, text, onDelete }: {
  readonly kind: '待办' | '随想'
  readonly text: string
  readonly onDelete: () => void
}): React.ReactElement {
  const [open, setOpen] = useState(false)
  const label = '删除' + kind
  return (
    <>
      <button type="button" className="btn btn-quiet btn-sm" aria-label={label} title={label}
        aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="trash" size={15} />
      </button>
      {open && (
        <DrawerLayer label={label} busy={false} onDismiss={() => setOpen(false)}>
          <section className="confirm-card home-delete-card">
            <h3>删除这条{kind}？</h3>
            <p>{text}</p>
            <div className="confirm-actions">
              <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>取消</button>
              <button type="button" className="btn btn-danger" onClick={() => {
                setOpen(false)
                onDelete()
              }}>确认删除</button>
            </div>
          </section>
        </DrawerLayer>
      )}
    </>
  )
}
