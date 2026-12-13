import React, { useEffect, useState } from 'react'
import { clearAllMediaPreviews } from '../../media-preview-cache'
import { useAgentStore } from '../../stores/agent-store'
import { useGoalStore } from '../../stores/goal-store'
import { useImportStore } from '../../stores/import-store'
import { useMemoryStore } from '../../stores/memory-store'
import { useMindStore } from '../../stores/mind-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useReminderStore } from '../../stores/reminder-store'
import { useScheduleStore } from '../../stores/schedule-store'
import Icon from '../Icon'
import { THOUGHTS_STORAGE_KEY } from '../home/thoughts'
import { FOCUS_GRAPH_KEY, FOCUS_POSITIONS_KEY } from '../home/focus-graph-storage'
import { useReviewBookStore } from '../home/review-book-storage'

export default function DataSettings(): React.ReactElement {
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetTip, setResetTip] = useState<string | undefined>(undefined)
  const [resetError, setResetError] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (!confirmReset || resetBusy) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setConfirmReset(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmReset, resetBusy])

  const handleResetLocalRecords = async (): Promise<void> => {
    if (resetBusy) return
    setResetBusy(true)
    setResetTip(undefined)
    setResetError(undefined)
    try {
      const result = await window.pa.app.resetLocalRecords()
      try {
        localStorage.removeItem('pa-habits')
        localStorage.removeItem('pa-focus')
        localStorage.removeItem('pa-memories-v1')
        localStorage.removeItem(THOUGHTS_STORAGE_KEY)
        localStorage.removeItem(FOCUS_GRAPH_KEY)
        localStorage.removeItem(FOCUS_POSITIONS_KEY)
        localStorage.removeItem('pa-home-assignments-v1')
        localStorage.removeItem('pa-focus-progress-v1')
        localStorage.removeItem('pa-routes-v1')
        useReviewBookStore.getState().clear()
      } catch {
        // ignore storage access errors
      }
      usePreferencesStore.getState().clearMemories()
      clearAllMediaPreviews()
      useAgentStore.getState().resetLocalState()
      useReminderStore.getState().clearAll()
      useScheduleStore.getState().closeDetail()
      useImportStore.getState().cancelBatch()
      useImportStore.setState({ highlightedEventId: undefined, highlightedUntil: undefined })

      await Promise.allSettled([
        useScheduleStore.getState().refresh(),
        useGoalStore.getState().refresh(),
        useMemoryStore.getState().refresh(),
        useMindStore.getState().refresh()
      ])

      setConfirmReset(false)

      const parts = [
        result.clearedEvents > 0 ? `日程 ${result.clearedEvents} 条` : undefined,
        result.clearedMessages > 0 ? `对话 ${result.clearedMessages} 条` : undefined,
        result.clearedGoals > 0 ? `目标 ${result.clearedGoals} 条` : undefined,
        result.clearedMemories > 0 ? `记忆 ${result.clearedMemories} 条` : undefined,
        result.clearedMindFragments > 0 ? `灵感碎片 ${result.clearedMindFragments} 条` : undefined,
        result.clearedScreenshots > 0 ? `截图 ${result.clearedScreenshots} 张` : undefined,
        result.clearedMonitorLogs > 0 ? `监听日志 ${result.clearedMonitorLogs} 条` : undefined
      ].filter((item): item is string => Boolean(item))

      setResetTip(parts.length > 0 ? `已清空本地记录：${parts.join('、')}` : '已清空所有本地记录')
    } catch (error) {
      setResetError(error instanceof Error ? error.message : '重置本地记录失败，请重试')
    } finally {
      setResetBusy(false)
    }
  }

  return (
    <section className="settings-card">
      <header className="settings-head">
        <h2>数据与隐私</h2>
        <p>日程、记忆与布局都保存在本机用户数据目录。</p>
      </header>
      <p className="settings-note">
        对话媒体与日程来源片段保存在本机。截图过期或内容重复时会自动清理，日程仍可保留对应的识别片段。
        对话页的「连接设置」默认开启隐私沙盒。开启后截图与语音由本机识别，云模型会收到经过规则脱敏的文字和必要上下文。
        联网搜索和设备同步各自按设置运行。
      </p>
      <div className="settings-row">
        <div className="settings-row-copy">
          <strong>重置本地记录</strong>
          <p>
            清空本机保存的所有日程、对话、目标、长期记忆、随想、待办事项、复盘日记、灵感碎片、桌面监听日志、习惯打卡与原始截图；
            保留 AI 连接密钥、本地模型与界面偏好设置。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm is-danger-text"
          disabled={resetBusy}
          onClick={() => {
            setResetTip(undefined)
            setResetError(undefined)
            setConfirmReset(true)
          }}
        >
          重置本地记录
        </button>
      </div>
      {confirmReset && (
        <div className="settings-danger-confirm" role="alertdialog" aria-label="确认重置本地记录">
          <div>
            <strong>确认清空所有本地记录？</strong>
            <p>
              此操作不可撤销，所有本地日程、对话历史、目标、长期记忆、随想、待办事项、灵感碎片、习惯打卡与原始截图将被永久清除。
              AI 密钥与偏好设置不受影响。
            </p>
          </div>
          <div className="settings-danger-confirm-actions">
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              disabled={resetBusy}
              onClick={() => setConfirmReset(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={resetBusy}
              onClick={() => void handleResetLocalRecords()}
            >
              <Icon name="trash" size={14} />
              {resetBusy ? '正在重置…' : '确认重置'}
            </button>
          </div>
        </div>
      )}
      {resetTip && <p className="settings-note">{resetTip}</p>}
      {resetError && <p className="settings-note is-danger">{resetError}</p>}
    </section>
  )
}
