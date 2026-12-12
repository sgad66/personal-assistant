import React, { useLayoutEffect, useRef, useState } from 'react'
import type { FocusGraph } from '@shared/focus-graph'
import { FOCUS_POSITIONS_KEY } from './focus-graph-storage'
import { layoutFocusCloud } from './focus-cloud-layout'

type Positions = Record<number, { readonly x: number; readonly y: number }>
const NODE_HEIGHT = 36

function readPositions(): Positions {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FOCUS_POSITIONS_KEY) ?? 'null')
    if (saved && typeof saved === 'object') {
      return Object.fromEntries(Object.entries(saved).filter(([id, point]) =>
        /^\d+$/.test(id) && point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ))
    }
  } catch {
    // The automatic layout is available without storage.
  }
  return {}
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export default function FocusGraphView({ graph, onSelect }: {
  readonly graph: FocusGraph
  readonly onSelect: (node: FocusGraph['nodes'][number]) => void
}): React.ReactElement {
  const canvas = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(360)
  const [positions, setPositions] = useState(readPositions)
  const [moving, setMoving] = useState<{ id: number; x: number; y: number }>()
  const drag = useRef<{ x: number; y: number; startX: number; startY: number; moved: boolean }>()
  const suppressClick = useRef(false)

  useLayoutEffect(() => {
    const element = canvas.current
    if (!element) return
    const measure = (): void => setWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const boxes = graph.nodes.map(({ title }) => ({
    width: Math.min(width - 24, 190, Math.max(70, title.length * 15 + 22)),
    height: NODE_HEIGHT
  }))
  const layout = layoutFocusCloud(boxes, { width: width - 20, gap: 14, minHeight: 280 })
  const height = Math.max(280, layout.height)
  const points = new Map(graph.nodes.map(({ id }, index) => {
    const box = boxes[index]!
    const automatic = layout.placements[index] ?? { x: 0, y: 0 }
    const saved = positions[id]
    const active = moving?.id === id ? moving : undefined
    return [id, {
      x: clamp(active?.x ?? (saved ? saved.x * width : automatic.x + width / 2), box.width / 2 + 6, width - box.width / 2 - 6),
      y: clamp(active?.y ?? (saved ? saved.y * height : automatic.y + height / 2), NODE_HEIGHT / 2 + 6, height - NODE_HEIGHT / 2 - 6),
      width: box.width
    }]
  }))

  return (
    <div className="focus-graph" ref={canvas} role="group" aria-label="近期焦点导图" style={{ minHeight: height }}>
      <svg className="focus-graph-lines" aria-hidden="true">
        {graph.links.map(([a, b], index) => {
          const start = points.get(a)
          const end = points.get(b)
          if (!start || !end) return null
          return <line key={index} x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
        })}
      </svg>
      {graph.nodes.map((node, index) => {
        const point = points.get(node.id)!
        return (
          <button
            type="button"
            key={node.id}
            className={`focus-node focus-graph-node ${index === 0 ? 'hero-word' : 'major-word'}${moving?.id === node.id ? ' is-dragging' : ''}`}
            aria-label={node.title}
            title={node.title}
            style={{ left: point.x, top: point.y, width: point.width, height: NODE_HEIGHT }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              suppressClick.current = false
              drag.current = { x: point.x, y: point.y, startX: event.clientX, startY: event.clientY, moved: false }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              const start = drag.current
              if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return
              const dx = event.clientX - start.startX
              const dy = event.clientY - start.startY
              if (!start.moved && Math.hypot(dx, dy) < 5) return
              start.moved = true
              setMoving({ id: node.id, x: start.x + dx, y: start.y + dy })
            }}
            onPointerUp={(event) => {
              const start = drag.current
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
              drag.current = undefined
              if (!start?.moved) return
              suppressClick.current = true
              setMoving(undefined)
              const next = {
                ...positions,
                [node.id]: {
                  x: (start.x + event.clientX - start.startX) / width,
                  y: (start.y + event.clientY - start.startY) / height
                }
              }
              setPositions(next)
              try { localStorage.setItem(FOCUS_POSITIONS_KEY, JSON.stringify(next)) } catch {
                // The new position is still available on the current page.
              }
            }}
            onLostPointerCapture={() => {
              drag.current = undefined
              setMoving(undefined)
            }}
            onClick={(event) => {
              if (event.detail && suppressClick.current) {
                suppressClick.current = false
                return
              }
              onSelect(node)
            }}
          >
            {node.title}
          </button>
        )
      })}
    </div>
  )
}
