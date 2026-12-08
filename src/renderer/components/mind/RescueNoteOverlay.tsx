import React from 'react'
import type { RescueNote } from '@shared/ipc-contracts'
import Icon from '../Icon'

interface RescueNoteOverlayProps {
  readonly note: RescueNote
  readonly onDismiss: (rescueId: string) => void
}

export default function RescueNoteOverlay({
  note,
  onDismiss
}: RescueNoteOverlayProps): React.ReactElement {
  return (
    <aside className="rescue-note" role="dialog" aria-label="高光急救便签">
      <div className="rescue-pin" aria-hidden="true" />
      <button
        type="button"
        className="rescue-close"
        aria-label="收起这张便签"
        onClick={() => onDismiss(note.rescueId)}
      >
        <Icon name="close" size={14} />
      </button>

      <div className="rescue-stamp">{note.evidenceDateLabel} · 留存证据</div>
      <p className="rescue-handwriting">{note.handwrittenNote}</p>

      <blockquote className="rescue-quote">
        {note.imageDataUrl && (
          <img className="rescue-thumb" src={note.imageDataUrl} alt="当时拍下的瞬间" />
        )}
        <span>“{note.evidenceExcerpt}”</span>
      </blockquote>

      <div className="rescue-foot">
        <button
          type="button"
          className="rescue-accept"
          onClick={() => onDismiss(note.rescueId)}
        >
          收下这张便签
        </button>
      </div>
    </aside>
  )
}
