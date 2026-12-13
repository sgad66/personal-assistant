import { useState } from 'react'
import { MINUTE_MS } from '@shared/time-kit'
import type { FocusTimer } from '@shared/focus-timer'
import { checkpoint, nextAction, saveProgress, type Progress } from '../focus-progress'
import { useMicrophoneRecording } from '../use-microphone-recording'
import { transcodeAudioBlobToWav } from '../audio-wav'
import Icon from '../components/Icon'

export default function FocusReview({ timer, previous, onSave, cancel, exit }: {
  exit: () => void
  timer: FocusTimer
  previous?: Progress
  onSave: (row: Progress, end: boolean) => void
  cancel: () => void
}) {
  const [draft, setDraft] = useState(() => checkpoint(timer, previous))
  const [actual, setActual] = useState('')
  const [editedNext, setEditedNext] = useState(false)
  const next = editedNext || draft.note === previous?.note ? draft.next : nextAction(draft.note) || draft.next
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const focused = Math.round(draft.spentMs / MINUTE_MS)

  async function transcribe(chunks: Blob[], mime: string, duration: number) {
    setBusy(true)
    setError('')
    try {
      const wav = await transcodeAudioBlobToWav(new Blob(chunks, { type: mime }))
      const text = wav && await window.pa.focus.transcribe(wav, duration)
      if (!text) throw new Error()
      setDraft(row => ({ ...row, note: [row.note, text].filter(Boolean).join('\n') }))
    } catch {
      setError('未能转写，请检查语音识别配置或直接输入。')
    } finally {
      setBusy(false)
    }
  }
  const mic = useMicrophoneRecording({ blocked: busy, onRecorded: transcribe,
    onError: () => setError('无法访问麦克风，请检查权限。') })

  function save(end: boolean) {
    if (!draft.step.trim()) return setError('请填写步骤名称。')
    if (done && (!Number.isInteger(Number(actual)) || Number(actual) <= 0 || Number(actual) > 1440)) {
      return setError('请确认实际耗时（1–1440 分钟）。')
    }
    const row = { ...draft, next, step: draft.step.trim(), actual: done ? Number(actual) : undefined, savedAt: Date.now() }
    try {
      saveProgress(row)
      onSave(row, end)
    } catch {
      setError('未能保存，请检查本地存储空间。')
    }
  }

  return <section className="focus-review">
    <label>步骤<input value={draft.step} maxLength={160} onChange={e => setDraft({ ...draft, step: e.target.value })} /></label>
    <div>
      <div className="focus-review-line">
        <label htmlFor="focus-note">做到哪里了？</label>
        <button className="focus-button" disabled={busy} onClick={() => mic.recording ? mic.stop() : void mic.start()}>
          <Icon name="mic" size={15} />{busy ? '处理中…' : mic.recording ? '停止并转写' : '语音记进度'}
        </button>
      </div>
      <textarea id="focus-note" rows={3} value={draft.note} placeholder="第二组数据跑完了，第三组参数还没核对"
        onChange={e => setDraft({ ...draft, note: e.target.value })} />
    </div>
    <div>
      <div className="focus-review-line">
        <label htmlFor="focus-resource">资料与位置</label>
        <button className="focus-button" disabled={busy || mic.recording} onClick={async () => {
          setBusy(true)
          try {
            const path = await window.pa.agent.pickResource()
            if (path) setDraft(row => ({ ...row, resource: [row.resource, path].filter(Boolean).join(' · ') }))
          } catch {
            setError('未能关联资料。')
          } finally {
            setBusy(false)
          }
        }}><Icon name="attach" size={15} />关联本地资料</button>
      </div>
      <input id="focus-resource" value={draft.resource} placeholder="实验指导书，第 4 页"
        onChange={e => setDraft({ ...draft, resource: e.target.value })} />
    </div>
    <label>下一步<input value={next} placeholder="核对第三组参数"
      onChange={e => {
        setEditedNext(true)
        setDraft({ ...draft, next: e.target.value })
      }} /></label>
    <small>预计 {draft.planned} 分钟 · 累计专注 {focused} 分钟</small>
    <label><input type="checkbox" checked={done} onChange={e => setDone(e.target.checked)} /> 我已完成这个步骤，纳入估时复盘</label>
    {done && <label>实际用时（分钟）<input type="number" min={1} max={1440} value={actual}
      placeholder={String(focused)} onChange={e => setActual(e.target.value)} /></label>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button className="focus-button" onClick={cancel}>取消</button>
      <button className="focus-button" disabled={busy || mic.recording} onClick={exit}>结束并退出</button>
      {!done && timer.phase === 'paused' && <button disabled={busy || mic.recording} className="focus-button"
        onClick={() => save(false)}>保存进度</button>}
      <button disabled={busy || mic.recording} className="focus-button focus-primary" onClick={() => save(true)}>
        {done ? '确认完成并退出' : '保存并退出'}</button>
    </footer>
  </section>
}
