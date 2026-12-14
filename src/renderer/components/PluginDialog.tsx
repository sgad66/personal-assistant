import { useEffect, useRef, type ReactNode } from 'react'
import Icon from './Icon'

export default function PluginDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="plugin-dialog" aria-label={title}
    onCancel={event => event.stopPropagation()} onClose={event => { event.stopPropagation(); close() }}>
    <header><h2>{title}</h2><button type="button" aria-label="关闭" className="icon-button" onClick={() => dialog.current?.close()}>
      <Icon name="close" size={18}/>
    </button></header>
    {children}
  </dialog>
}
