import { useEffect, useState } from 'react'
import { suggestTaskMerges, type TaskMerge, type TaskSource } from '@shared/task-merge'
import { pendingTaskMerge, readAssignments, saveTaskMerge } from './home/assignment-storage'
import { readThoughts } from './home/thoughts'
import TaskSources from './home/TaskSources'
import './task-merge.css'

async function loadSuggestions(): Promise<TaskMerge[]> {
  const sources = await window.pa.agent.taskSources()
  const notes = readThoughts().slice(0, 120).map((note): TaskSource => ({
    id: 'thought:' + note.id, kind: '手记', title: '', text: note.text.slice(0, 32_000), at: note.updatedAt
  }))
  const items = readAssignments()
  return suggestTaskMerges([...sources, ...notes], Date.now()).filter(merge => pendingTaskMerge(items, merge))
}

function key(merge: TaskMerge): string {
  return merge.sources.map(source => source.id).sort().join('|')
}

export default function TaskMergeSuggestions({ lastMessageId }: { readonly lastMessageId?: string }) {
  const [suggestions, setSuggestions] = useState<TaskMerge[]>([])
  const [saved, setSaved] = useState<TaskMerge>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!window.pa.agent.taskSources) return
    let current = true
    void loadSuggestions().then(result => {
      if (current) setSuggestions(result)
    }, () => undefined)
    return () => { current = false }
  }, [lastMessageId, saved])

  async function mergeTask(suggestion: TaskMerge): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const current = await loadSuggestions()
      // Re-read the inbox and the local notes before writing a task.
      const merge = current.find(row => key(row) === key(suggestion))
      if (!merge || !saveTaskMerge(merge)) {
        setSuggestions(current)
        setError('来源或待办已更新，请重新核对合并建议。')
        return
      }
      setSuggestions(current.filter(row => row !== merge))
      setSaved(merge)
    } catch {
      setError('未能保存合并后的待办，请重试。')
    } finally {
      setBusy(false)
    }
  }

  if (!suggestions.length && !saved && !error) return null
  return <section className="task-merge-suggestions" aria-label="任务合并建议">
    {suggestions.map(suggestion => <details key={key(suggestion)} className="task-merge-card">
      <summary>建议合并「{suggestion.title}」 · {suggestion.sources.length} 个来源</summary>
      <TaskSources sources={suggestion.sources} />
      <button type="button" className="btn btn-primary btn-sm" disabled={busy}
        onClick={() => void mergeTask(suggestion)}>合并到待办</button>
    </details>)}
    {saved && <details className="task-merge-card">
      <summary><span role="status">已合并到待办「{saved.title}」</span> · 查看来源</summary>
      <TaskSources sources={saved.sources} />
    </details>}
    {error && <p role="alert">{error}</p>}
  </section>
}
