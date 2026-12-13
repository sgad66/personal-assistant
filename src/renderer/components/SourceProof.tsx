import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SourceEvidence } from '@shared/domain/types'
import { resolveMediaPreviewUrl } from '../media-preview-cache'
import '../styles/source-proof.css'

interface ProofProps {
  readonly evidence?: SourceEvidence
  readonly mediaId?: string
  readonly expanded?: boolean
}

function ProofImage({ evidence, mediaId }: { evidence: SourceEvidence; mediaId: string }): React.ReactElement {
  const [url, setUrl] = useState<string | null>()
  const [zoomed, setZoomed] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const box = evidence.region
  useLayoutEffect(() => {
    const view = viewport.current
    const img = image.current
    if (!view || !img) return
    const center = () => {
      const x = box ? (box.left + box.right) / 2 : 0.5
      const y = box ? (box.top + box.bottom) / 2 : 0
      view.scrollLeft = Math.max(0, img.clientWidth * x - view.clientWidth / 2)
      view.scrollTop = Math.max(0, img.clientHeight * y - view.clientHeight / 2)
    }
    center()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(center)
    observer.observe(img)
    return () => observer.disconnect()
  }, [box, url, zoomed])
  useEffect(() => {
    let active = true
    void resolveMediaPreviewUrl(mediaId).then(result => {
      if (active) setUrl(result)
    }, () => { if (active) setUrl(null) })
    return () => { active = false }
  }, [mediaId])
  if (!url) return <p>{url === null ? '原图已过期或不可用' : '正在加载本机截图…'}</p>
  const label = zoomed ? '缩小来源截图' : '放大来源截图'
  return (
    <div className="source-proof-scroll" ref={viewport}>
      <button type="button" className="source-proof-image" title={label} aria-label={label}
        aria-pressed={zoomed} onClick={() => setZoomed(value => !value)}>
        <img ref={image} src={url} alt="来源截图" />
        {box && <span className="source-proof-region" aria-label="对应文字区域" style={{
          left: `${box.left * 100}%`, top: `${box.top * 100}%`,
          width: `${(box.right - box.left) * 100}%`, height: `${(box.bottom - box.top) * 100}%`
        }} />}
      </button>
    </div>
  )
}

export default function SourceProof({ evidence, mediaId, expanded }: ProofProps): React.ReactElement | null {
  const [open, setOpen] = useState(expanded === true)
  if (!evidence || typeof evidence.excerpt !== 'string') return null
  const { excerpt, highlight } = evidence
  const index = highlight ? excerpt.indexOf(highlight) : -1
  return (
    <details className="source-proof" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>来源凭证 · {evidence.label}</summary>
      {open && <>
        {excerpt && <blockquote>{index >= 0 && highlight ? <>
          {excerpt.slice(0, index)}<mark>{highlight}</mark>{excerpt.slice(index + highlight.length)}
        </> : excerpt}</blockquote>}
        {mediaId && <ProofImage key={mediaId} evidence={evidence} mediaId={mediaId} />}
      </>}
    </details>
  )
}
