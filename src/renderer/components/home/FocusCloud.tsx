import React, { useEffect, useId, useRef, useState } from 'react'
import { FOCUS_WINDOW_MS } from '@shared/focus-words'
import type { FocusGraph } from '@shared/focus-graph'
import type { WeekView } from '@shared/domain/types'
import { usePreferencesStore, usesClassicComponents } from '../../stores/preferences-store'
import Icon from '../Icon'
import AssignmentTodos from './AssignmentTodos'
import HomeWeekTimeline from './HomeWeekTimeline'
import HomeLayoutEditor from './HomeLayoutEditor'
import { HOME_VIEWS, type HomeLayout, type HomeView } from './home-layout'
import ThoughtsPanel from './ThoughtsPanel'
import type { Thought } from './thoughts'
import FocusGraphView from './FocusGraphView'
import FocusNodeEditor from './FocusNodeEditor'
import { EMPTY_GRAPH, FOCUS_GRAPH_KEY, FOCUS_POSITIONS_KEY, readFocusGraph } from './focus-graph-storage'
import '../../styles/focus-cloud.css'

type FocusNode = FocusGraph['nodes'][number]

interface FocusCloudProps {
  readonly onPick: (node: FocusNode) => void
  readonly week?: WeekView
  readonly now: number
  readonly thoughts: readonly Thought[]
  readonly onThoughtsChange: (thoughts: readonly Thought[]) => void
  readonly layout: HomeLayout
  readonly onSaveLayout: (layout: HomeLayout) => void
  readonly focusOnly?: boolean
}

function HomeViewButtons({ view, onChangeView, layout, onSaveLayout, pixel }: {
  readonly view: HomeView
  readonly onChangeView: (view: HomeView) => void
  readonly layout: HomeLayout
  readonly onSaveLayout: (layout: HomeLayout) => void
  readonly pixel: boolean
}): React.ReactElement {
  const buttonClass = pixel ? 'pixel-btn px-reset-btn' : 'btn btn-quiet btn-sm'
  return (
    <div className="focus-view-buttons" role="group" aria-label="首页内容">
      {layout.order.map((id) => {
        const definition = HOME_VIEWS.find((item) => item.id === id)
        if (!definition) return null
        return (
          <button key={id} type="button" data-view={id} className={buttonClass + ' focus-week-button focus-view-button'}
            aria-pressed={view === id} onClick={() => onChangeView(id)}>
            <Icon name={definition.icon} size={14} />
            {definition.label}
          </button>
        )
      })}
      <HomeLayoutEditor layout={layout} onSave={onSaveLayout} pixel={pixel} />
    </div>
  )
}

export default function FocusCloud({ layout, onSaveLayout, week, now, thoughts, onThoughtsChange, onPick, focusOnly = false }: FocusCloudProps): React.ReactElement {
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const pixel = !usesClassicComponents(uiStyle)
  const buttonClass = pixel ? 'pixel-btn px-reset-btn' : 'btn btn-quiet btn-sm'
  const [activeView, setView] = useState<HomeView>(layout.order[0] ?? 'focus')
  const view = focusOnly ? 'focus' : activeView
  const [graph, setGraph] = useState(readFocusGraph)
  const [generation, setGeneration] = useState(0)
  const [selected, setSelected] = useState<FocusNode>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const resetDialog = useRef<HTMLDialogElement>(null)
  const thoughtsPane = useRef<HTMLDivElement>(null)
  const resetTitleId = useId()
  const request = useRef(0)

  useEffect(() => () => { request.current += 1 }, [])

  function saveGraph(next: FocusGraph): boolean {
    try {
      localStorage.setItem(FOCUS_GRAPH_KEY, JSON.stringify(next))
    } catch {
      setError('近期焦点未能保存，请重试。')
      return false
    }
    setGraph(next)
    setError('')
    return true
  }

  function replaceGraph(next: FocusGraph): void {
    if (!saveGraph(next)) return
    try {
      localStorage.removeItem(FOCUS_POSITIONS_KEY)
    } catch {
      // The new graph can still use its automatic layout.
    }
    setSelected(undefined)
    setGeneration((value) => value + 1)
    setNotice('')
  }

  async function update(): Promise<void> {
    if (busy) return
    const run = ++request.current
    const cutoff = Date.now() - FOCUS_WINDOW_MS
    const recent = thoughts.filter(({ updatedAt }) => updatedAt >= cutoff)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 24)
      .map(({ text, updatedAt }) => ({ text: text.trim().slice(0, 400), updatedAt }))
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next = await window.pa.agent.generateFocusGraph(recent)
      if (run === request.current) {
        if (next.nodes.length) replaceGraph(next)
        else setNotice('近期对话和随想中暂无可生成的焦点。')
      }
    } catch (cause) {
      if (run === request.current) {
        const message = cause instanceof Error ? cause.message.replace(/^Error invoking remote method .*?: Error: /, '') : ''
        setError(message || '近期焦点生成失败，请重试。')
      }
    } finally {
      if (run === request.current) setBusy(false)
    }
  }

  const stageClass = pixel ? 'cloud-stage pixel-panel' : 'focus-board-surface'
  const headerClass = pixel ? 'px-cloud-head' : 'focus-cloud-head'
  const hasGraph = graph.nodes.length > 0

  return (
    <section className={pixel ? 'px-cloud-section' : 'focus-cloud focus-board'} aria-label="首页详情">
      <header className={headerClass}>
        {!focusOnly && <HomeViewButtons view={view} onChangeView={setView} layout={layout} pixel={pixel} onSaveLayout={(next) => {
          const first = next.order[0]
          if (first && first !== layout.order[0]) setView(first)
          onSaveLayout(next)
        }} />}
        {view === 'focus' && hasGraph && (
          <div className="focus-actions" aria-label="近期焦点操作" role="group">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void update()}>
              <Icon name="refresh" size={14} />
              {busy ? '生成中…' : '更新'}
            </button>
            <button type="button" className={buttonClass} disabled={busy} onClick={() => resetDialog.current?.showModal()}>
              重置
            </button>
          </div>
        )}
      </header>

      <div id={pixel ? 'word-cloud-stage' : undefined} className={stageClass} data-view={view}>
        {/* Keep local drafts intact while switching between the four home panels. */}
        <div hidden={view !== 'assignments'}><AssignmentTodos now={now} /></div>
        <div hidden={view !== 'thoughts'} ref={thoughtsPane}>
          <ThoughtsPanel thoughts={thoughts} onChange={onThoughtsChange} />
        </div>
        {view === 'week' && <HomeWeekTimeline week={week} />}
        {view === 'focus' && (
          <>
            {error && <p className="focus-feedback" role="alert">{error}</p>}
            {notice && <p className="focus-feedback" role="status">{notice}</p>}
            {hasGraph ? <FocusGraphView key={generation} graph={graph} onSelect={(node) => {
              if (!busy) {
                setError('')
                setSelected(node)
              }
            }} />
            : (
              <div className="focus-empty" aria-busy={busy}>
                <span className="focus-empty-icon"><Icon name="target" size={24} /></span>
                <h3>近期焦点</h3>
                <p role="status">{busy ? '正在整理近期对话和随想…' : '把近 14 天的对话和随想整理成思维导图。'}</p>
                <div className="focus-actions">
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void update()}>
                    <Icon name="more" size={15} />
                    {busy ? '生成中…' : '生成导图'}
                  </button>
                  {!focusOnly && <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
                    setView('thoughts')
                    window.requestAnimationFrame(() => thoughtsPane.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus())
                  }}>
                    <Icon name="note" size={15} />写随想
                  </button>}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <dialog className="home-week-create focus-node-editor" ref={resetDialog} aria-labelledby={resetTitleId}>
        <h3 id={resetTitleId}>重置近期焦点</h3>
        <p>清空当前导图及节点修改。</p>
        <footer className="focus-actions">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => resetDialog.current?.close()}>取消</button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => {
            request.current += 1
            setBusy(false)
            replaceGraph(EMPTY_GRAPH)
            resetDialog.current?.close()
          }}>清空导图</button>
        </footer>
      </dialog>

      {selected && view === 'focus' && (
        <FocusNodeEditor key={selected.id} node={selected} onPick={(node) => {
          setSelected(undefined)
          onPick(node)
        }} error={error} onClose={() => setSelected(undefined)}
          onSave={(change) => {
            if (saveGraph({ ...graph, nodes: graph.nodes.map((node) => node.id === change.id ? change : node) })) {
              setSelected(undefined)
            }
          }}
          onRemove={() => {
            const next = {
              nodes: graph.nodes.filter(({ id }) => id !== selected.id),
              links: graph.links.filter(([a, b]) => a !== selected.id && b !== selected.id)
            }
            if (saveGraph(next)) setSelected(undefined)
          }} />
      )}
    </section>
  )
}
