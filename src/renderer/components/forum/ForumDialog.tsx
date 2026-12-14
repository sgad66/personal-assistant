import { useEffect, useRef, type PropsWithChildren } from 'react'
import { useForumStore } from '../../stores/forum-store'
import Icon from '../Icon'
import PageHelp from '../PageHelp'

export function Notice() {
  const notice = useForumStore(s => s.notice)
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => useForumStore.setState({ notice: undefined }), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])
  return notice ? <div className="fw-notice" role={notice.error ? 'alert' : 'status'}>
    <Icon name={notice.error ? 'alert' : 'check'} size={16}/>{notice.text}
  </div> : null
}

export function ForumDialog({ title, close, children, variant = '', help }: PropsWithChildren<{
  title: string; close: () => void; variant?: 'drawer' | 'photo' | 'small' | ''; help?: 'post' | 'community' | 'imports'
}>) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog aria-label={title} aria-modal="true" className={'fw-dialog ' + variant} ref={ref}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); close() }}
    onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) close() }}>
    <div className="fw-dialog-inner">
      <header className="fw-row"><h2>{title}</h2>
        {help && <PageHelp topic={help}/>}
        <button type="button" className="fw-icon" aria-label="关闭" onClick={close}><Icon name="close" size={19}/></button>
      </header>
      {children}
      <Notice/>
    </div>
  </dialog>
}
