import { useId, useState } from 'react'
import type { Delivery } from './delivery-check-data'
import { feedbackCheck, readReportFeedback, reportCategory, saveReportFeedback } from './report-feedback'

interface Props {
  readonly assignmentId: string
  readonly title: string
  readonly check: Delivery
  readonly update: (patch: Partial<Delivery>) => boolean
}

export default function ReportFeedback({ assignmentId, title, check, update }: Props) {
  const category = check.reportCategory ?? (reportCategory(title) || reportCategory(check.sourceFileName ?? ''))
  const types = useId()
  const [editing, setEditing] = useState(false)
  const [draftCategory, setDraftCategory] = useState<string>()
  const [quote, setQuote] = useState('')
  const [rows, setRows] = useState(readReportFeedback)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const applicable = rows.filter(row => row.category === category && row.assignmentId !== assignmentId)
  const captured = rows.filter(row => row.assignmentId === assignmentId)

  function selectCategory() {
    const next = (draftCategory ?? category).trim()
    if (next && next !== category && !update({ reportCategory: next })) return undefined
    setDraftCategory(undefined)
    return next
  }

  function record() {
    setError('')
    setStatus('')
    const next = selectCategory()
    const comment = quote.trim()
    if (!next || !comment) return
    const action = feedbackCheck(comment)
    try {
      const current = readReportFeedback()
      const existing = current.find(row => row.category === next && row.check === action)
      if (existing) {
        setRows(current)
        setQuote('')
        setStatus('同类报告已包含这条检查项。')
        return
      }
      const learned = { id: crypto.randomUUID(), category: next, assignmentId,
        assignmentTitle: title, quote: comment, check: action }
      const updated = [...current, learned]
      saveReportFeedback(updated)
      setRows(updated)
      setQuote('')
      setStatus('已保存，将用于后续' + next + '。')
    } catch {
      setError('反馈未能保存，请重试。')
    }
  }

  return <section className="delivery-feedback" aria-label="个人检查清单">
    <div className="delivery-heading">
      <h4>个人检查清单</h4>
      {category && <span>{category}</span>}
    </div>
    {applicable.map(row => <div key={row.id} className="delivery-feedback-item">
      <label>
        <input type="checkbox" checked={check.personalChecks?.[row.id] === true}
          onChange={event => update({ personalChecks: { ...check.personalChecks, [row.id]: event.target.checked } })} />
        <span>{row.check}</span>
      </label>
      <details>
        <summary>查看老师反馈</summary>
        <blockquote>{row.assignmentTitle} · {row.quote}</blockquote>
      </details>
    </div>)}
    <details className="delivery-feedback-editor" onToggle={event => setEditing(event.currentTarget.open)}>
      <summary>记录老师反馈</summary>
      {editing && <>
        <label>报告类型
        <input type="text" list={types} maxLength={40} placeholder="例如：实验报告" value={draftCategory ?? category}
          onChange={event => setDraftCategory(event.target.value)} />
        </label>
        <datalist id={types}>{[...new Set(rows.map(row => row.category))].map(type => <option key={type} value={type} />)}</datalist>
        {draftCategory?.trim() && draftCategory.trim() !== category && <button type="button" className="btn btn-quiet btn-sm"
          onClick={() => { selectCategory() }}>使用此类型</button>}
        <label>老师的原话
          <textarea rows={2} maxLength={300} placeholder="例如：图表没标单位" value={quote}
            onChange={event => setQuote(event.target.value)} />
        </label>
        <button type="button" className="btn btn-quiet btn-sm" onClick={record}
          disabled={!(draftCategory ?? category).trim() || !quote.trim()}>保存到同类报告</button>
        {captured.length > 0 && <ul aria-label="已记录的反馈">{captured.map(row => <li key={row.id}>{row.quote}</li>)}</ul>}
      </>}
    </details>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
