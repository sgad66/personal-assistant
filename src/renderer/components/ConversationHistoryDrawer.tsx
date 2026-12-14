import React, { useState } from 'react'
import type { ConversationSummaryItemDto } from '@shared/ipc-contracts'
import { DAY_MS, formatDateLabel, formatTime, startOfDay } from '@shared/time-kit'
import Icon from './Icon'
import DrawerLayer from './DrawerLayer'
import PageHelp from './PageHelp'

interface ConversationHistoryDrawerProps {
  readonly busy: boolean
  readonly conversations: readonly ConversationSummaryItemDto[]
  readonly hasActiveMessages: boolean
  readonly onClose: () => void
  readonly onNewConversation: () => Promise<void>
  readonly onSelectConversation: (conversationId: string) => Promise<void>
  readonly onDeleteConversation: (conversationId: string) => Promise<boolean>
}

function formatConversationTime(ts: number): string {
  const todayStart = startOfDay(Date.now())
  const targetStart = startOfDay(ts)
  if (targetStart === todayStart) return `今天 ${formatTime(ts)}`
  if (targetStart === todayStart - DAY_MS) return `昨天 ${formatTime(ts)}`
  return `${formatDateLabel(ts)} ${formatTime(ts)}`
}

export default function ConversationHistoryDrawer({
  busy,
  conversations,
  hasActiveMessages,
  onClose,
  onNewConversation,
  onSelectConversation,
  onDeleteConversation
}: ConversationHistoryDrawerProps): React.ReactElement {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | undefined>(undefined)
  const [deletingId, setDeletingId] = useState<string | undefined>(undefined)
  const [deleteErrorId, setDeleteErrorId] = useState<string | undefined>(undefined)

  const handleConfirmDelete = async (conversationId: string): Promise<void> => {
    if (busy || deletingId !== undefined) return
    setDeletingId(conversationId)
    setDeleteErrorId(undefined)
    const ok = await onDeleteConversation(conversationId)
    setDeletingId(undefined)
    if (ok) {
      setConfirmDeleteId(undefined)
    } else {
      setDeleteErrorId(conversationId)
    }
  }

  return (
    <DrawerLayer label="历史对话" busy={deletingId !== undefined} onDismiss={onClose}
      onEscape={() => {
        if (confirmDeleteId === undefined) onClose()
        else {
          setConfirmDeleteId(undefined)
          setDeleteErrorId(undefined)
        }
      }}>
      <aside className="event-drawer history-drawer">
        <div className="history-drawer-head">
          <div>
            <h2>历史对话</h2>
            <p className="history-drawer-sub">切换或新建对话不会影响日程、目标与长期记忆</p>
          </div>
          <PageHelp topic="history"/>
          <button
            type="button"
            className="btn btn-quiet btn-sm history-drawer-close"
            aria-label="关闭历史对话"
            disabled={deletingId !== undefined}
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary history-drawer-new"
          disabled={busy || deletingId !== undefined}
          onClick={() => void onNewConversation()}
        >
          <Icon name="plus" size={16} />
          开启新对话
        </button>

        {!hasActiveMessages && (
          <div className="history-current-pill">
            <span className="status-dot is-online" aria-hidden="true" />
            <span>当前为新对话</span>
          </div>
        )}

        <div className="history-list">
          {conversations.length === 0 ? (
            <div className="history-empty">
              <p>还没有历史对话</p>
              <span>点击「新对话」后，先前的对话记录会自动保存在这里。</span>
            </div>
          ) : (
            conversations.map((item) => {
              const confirming = confirmDeleteId === item.conversationId
              const deleting = deletingId === item.conversationId
              return (
                <article
                  key={item.conversationId}
                  className={`history-item ${item.isActive ? 'is-active' : ''}`}
                >
                  <button
                    type="button"
                    className="history-item-main"
                    disabled={busy || deletingId !== undefined}
                    onClick={() => void onSelectConversation(item.conversationId)}
                  >
                    <div className="history-item-top">
                      <strong className="history-item-title">{item.title}</strong>
                      {item.isActive && <span className="history-active-tag">当前</span>}
                    </div>
                    {item.preview && <p className="history-item-preview">{item.preview}</p>}
                  </button>
                  <div className="history-item-foot">
                    <span className="history-item-meta">
                      {formatConversationTime(item.updatedAt)} · {item.messageCount} 条消息
                    </span>
                    {confirming ? (
                      <div className="history-item-confirm" role="group" aria-label="确认删除该对话">
                        <span>确认删除？</span>
                        <button
                          type="button"
                          className="history-item-confirm-btn is-danger"
                          disabled={deleting}
                          onClick={() => void handleConfirmDelete(item.conversationId)}
                        >
                          {deleting ? '删除中…' : '删除'}
                        </button>
                        <button
                          type="button"
                          className="history-item-confirm-btn"
                          disabled={deleting}
                          onClick={() => {
                            setConfirmDeleteId(undefined)
                            setDeleteErrorId(undefined)
                          }}
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="history-item-delete"
                        aria-label={`删除对话 ${item.title}`}
                        disabled={busy || deletingId !== undefined}
                        onClick={() => {
                          setConfirmDeleteId(item.conversationId)
                          setDeleteErrorId(undefined)
                        }}
                      >
                        <Icon name="trash" size={13} />
                        <span>删除</span>
                      </button>
                    )}
                  </div>
                  {deleteErrorId === item.conversationId && (
                    <p className="history-item-error">删除失败，请重试</p>
                  )}
                </article>
              )
            })
          )}
        </div>
      </aside>
    </DrawerLayer>
  )
}
