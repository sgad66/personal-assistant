import React, { useEffect, useState } from 'react'
import type { MemoryKind } from '@shared/domain/types'
import { useMemoryStore } from '../stores/memory-store'
import Icon from '../components/Icon'
import MorePageTitle from '../components/MorePageTitle'

const KIND_LABELS: Readonly<Record<MemoryKind, string>> = {
  profile: '个人信息',
  preference: '偏好',
  habit: '习惯',
  fact: '事实',
  relation: '关系',
  commitment: '承诺'
}

const KIND_OPTIONS: readonly MemoryKind[] = ['preference', 'profile', 'habit', 'fact', 'relation', 'commitment']

export default function MemoryPage(): React.ReactElement {
  const memories = useMemoryStore((state) => state.items)
  const memoryLoading = useMemoryStore((state) => state.loading)
  const memoryError = useMemoryStore((state) => state.error)
  const initMemory = useMemoryStore((state) => state.init)
  const addMemory = useMemoryStore((state) => state.add)
  const updateMemory = useMemoryStore((state) => state.update)
  const removeMemory = useMemoryStore((state) => state.remove)
  const clearMemory = useMemoryStore((state) => state.clear)
  const [draft, setDraft] = useState('')
  const [kind, setKind] = useState<MemoryKind>('preference')
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    void initMemory()
  }, [initMemory])

  useEffect(() => {
    if (!confirmClear) return undefined
    const timer = window.setTimeout(() => setConfirmClear(false), 3_500)
    return () => window.clearTimeout(timer)
  }, [confirmClear])

  const submitMemory = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (draft.trim().length === 0) return
    const ok = await addMemory({ content: draft.trim(), kind })
    if (ok) setDraft('')
  }

  const handleClear = async (): Promise<void> => {
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    setConfirmClear(false)
    await clearMemory()
  }

  return (
    <main className="page settings-page memory-page">
      <header className="page-top">
        <div className="page-top-copy">
          <MorePageTitle title="长期记忆" />
          <p>记忆仅供对话参考，不会作为指令执行。</p>
        </div>
      </header>

      <div className="settings-scroll">
        <section className="settings-card">
          <form className="memory-form memory-form-rich" onSubmit={(event) => void submitMemory(event)}>
            <select value={kind} onChange={(event) => setKind(event.target.value as MemoryKind)} aria-label="记忆类型">
              {KIND_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {KIND_LABELS[option]}
                </option>
              ))}
            </select>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={200}
              placeholder="例如：会议尽量安排在工作日上午"
              aria-label="新增记忆"
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={draft.trim().length === 0}>
              <Icon name="plus" size={16} />
              添加
            </button>
          </form>
          {memoryError && <p className="settings-note is-danger">{memoryError}</p>}
          {memories.length === 0 && !memoryLoading ? (
            <div className="memory-empty">
              <Icon name="bookmark" size={32} strokeWidth={1.5} />
              <h2>还没有记忆</h2>
              <p>可以手动添加，也可以在对话中告诉助理你的偏好。</p>
            </div>
          ) : (
            <>
              <ul className="memory-list">
                {memories.map((memory) => (
                  <li key={memory.memoryId}>
                    <div className="memory-entry">
                      <span className={`memory-kind kind-${memory.kind}`}>{KIND_LABELS[memory.kind]}</span>
                      <span className="memory-content">{memory.content}</span>
                      <span className="memory-source">
                        {memory.source === 'auto'
                          ? '自动学习'
                          : memory.source === 'ai'
                            ? '模型学习'
                            : memory.source === 'legacy'
                              ? '已迁移'
                              : '手动添加'}
                      </span>
                    </div>
                    <div className="memory-actions">
                      <button
                        type="button"
                        className={memory.pinned ? 'is-active' : ''}
                        aria-pressed={memory.pinned}
                        title={memory.pinned ? '取消置顶' : '置顶记忆'}
                        aria-label={memory.pinned ? '取消置顶' : '置顶记忆'}
                        onClick={() => void updateMemory({ memoryId: memory.memoryId, pinned: !memory.pinned })}
                      >
                        <Icon name="thumbtack" size={16} />
                      </button>
                      <button type="button" title="删除记忆" aria-label="删除记忆" onClick={() => void removeMemory(memory.memoryId)}>
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-quiet btn-sm memory-clear" onClick={() => void handleClear()}>
                {confirmClear ? '确认清空全部记忆' : '全部清空'}
              </button>
            </>
          )}
        </section>
      </div>
    </main>
  )
}
