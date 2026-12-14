import { useLayoutEffect, useRef } from 'react'
import type { Kind } from '../achievements'
import type { StarType } from './atlas'
import { texture } from './bodies'

export const kindIcon: Record<Kind, StarType> = { 小事: '微光', 大事: '星体', 目标: '奇点' }

export function StarIcon({ type, kind, progress = 0 }: { type: StarType; kind?: Kind; progress?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!.getContext('2d')!
    c.clearRect(0, 0, 128, 128)
    c.imageSmoothingQuality = 'high'
    c.drawImage(texture(type, type === '胚星' ? Math.round(progress / 5) : 0).canvas, 0, 0, 128, 128)
  }, [type, progress])
  return <canvas ref={ref} width={128} height={128} aria-hidden="true" className="art-glyph"
    data-kind={kind} data-star={type} />
}
