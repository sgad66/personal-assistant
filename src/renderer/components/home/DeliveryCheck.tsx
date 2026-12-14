import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { PluginTools } from '../PluginTools'
import { DOCUMENT_ACCEPT, readChatAttachment } from '../../chat-attachment'
import { LIMITS } from '@shared/schemas'
import { noteText, personalNotes, localNotes } from '@shared/delivery-notes'
import type { DeliveryNote } from '@shared/ipc-contracts'
import Icon from '../Icon'
import PageHelp from '../PageHelp'
import { refreshChecklist, type Delivery, type Material } from './delivery-check-data'
import ReportFeedback from './ReportFeedback'

const reviewLabels = { missing: '正文未找到', manual: '需人工核对', found: '正文有依据' }

// Only offer short excerpts from explicit submission lists. The user chooses what to keep.
function localSuggestions(source: string): string[] {
  const quotes = new Set<string>()
  let inList = false
  for (const line of source.split(/[。！？；;\r\n]/)) {
    const sentence = line.trim()
    if (!sentence) continue
    if (/无[需须]|不[必用需得要]|禁止|可不|不要求/.test(sentence)) {
      inList = false
      continue
    }
    const bullet = /^(?:[（(]?\d{1,2}[.．、)）]|[-*•])\s*(.+)/.exec(sentence)
    let list: string | undefined
    if (inList && bullet) {
      list = bullet[1]
    } else {
      list = /(?:提交|上交|交付|上传)(?:[^：:、，,]{0,12}[：:])?(.*)/.exec(sentence)?.[1]?.trim()
      inList = list === ''
    }
    if (!list) continue
    for (const part of list.split(/、|，|,|以及|[和及与]/)) {
      const quote = part.trim()
      if (quote.length <= 60 && /报告|代码|源码|截图|视频|录屏|压缩包|文件|文档|图表|记录表|演示文稿|PDF|PPT/i.test(quote)) {
        quotes.add(quote)
      }
    }
  }
  return [...quotes]
}

function selectedQuote(area: HTMLTextAreaElement, source: string): string {
  // A textarea counts CRLF as one character. Keep the exact original text in saved quotes.
  let { selectionStart: start, selectionEnd: end } = area
  for (const match of source.matchAll(/\r\n/g)) {
    if (match.index >= end) break
    if (match.index < start) start++
    end++
  }
  return source.slice(start, end).trim()
}

function revealQuote(area: HTMLTextAreaElement, quote: string) {
  const visible = quote.replace(/\r\n?/g, '\n')
  const start = area.value.indexOf(visible)
  if (start < 0) return
  const end = start + visible.length
  area.focus()
  area.setSelectionRange(start, end)
  area.scrollIntoView?.({ block: 'nearest' })
  if (area.scrollHeight <= area.clientHeight) return

  // Chromium doesn't scroll to programmatic selections. Measure the wrapped lines up to the quote.
  const measure = area.cloneNode(false) as HTMLTextAreaElement
  measure.style.cssText = `position:fixed;visibility:hidden;width:${area.offsetWidth}px;height:0;min-height:0;overflow-y:scroll`
  measure.value = area.value.slice(0, end)
  area.after(measure)
  area.scrollTop = measure.scrollHeight - area.clientHeight / 2
  measure.remove()
}

export default function DeliveryCheck({ initial, save, assignmentId, title }: {
  initial?: Delivery
  save: (check: Delivery) => boolean
  assignmentId: string
  title: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const draftInput = useRef<HTMLInputElement>(null)
  const errorMessage = useRef<HTMLParagraphElement>(null)
  const [check, setCheck] = useState<Delivery>(initial ?? { source: '', materials: [], receipt: false })
  const [opened, setOpened] = useState(false)
  const [previous, setPrevious] = useState<Delivery>()
  const [showSource, setShowSource] = useState(false)
  const [expanded, setExpanded] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [draft, setDraft] = useState<string>()
  const [findings, setFindings] = useState<DeliveryNote[]>()
  const { source, sourceFileName, materials, receipt } = check
  const hasTasks = materials.length > 0
  const savedNotes = useMemo(() => check.notes ? personalNotes(source, check.notes) :
    materials.length ? localNotes(source, materials) : [], [check.notes, source, materials])
  const notes: DeliveryNote[] = findings ?? savedNotes
  const listed = new Set(materials.map(item => item.quote))
  const available = suggestions.filter(quote => !listed.has(quote))
  const busy = Boolean(pending)
  const characterCount = source.replace(/\s/g, '').length
  const checked = materials.filter(item => item.confirmed).length

  useEffect(() => {
    if (error) errorMessage.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error])

  function changeDraft(value?: string) {
    setDraft(value)
    setFindings(undefined)
    setError('')
  }

  function update(patch: Partial<Delivery>, undo?: Delivery) {
    const next = { ...check, ...patch }
    if (!save(next)) {
      setError('保存失败，请检查本地存储空间。')
      return false
    }
    setCheck(next)
    setPrevious(undo)
    if (patch.source !== undefined && patch.source !== source) {
      setSuggestions([])
      changeDraft()
    }
    setError('')
    return true
  }

  function replace(item: Material, patch: Partial<Material>) {
    update({ materials: materials.map(row => row === item ? { ...row, ...patch } : row) })
  }

  function append(quote: string) {
    if (!quote || !source.includes(quote) || listed.has(quote)) return setError('请先选中原文中尚未加入清单的任务。')
    if (update({ materials: [...materials, { quote, manual: true }] })) setShowSource(true)
  }

  function locate(quote: string) {
    if (!showSource) flushSync(() => setShowSource(true))
    revealQuote(text.current!, quote)
  }

  async function review() {
    const reply = await window.pa.agent.deliveries({ source, draft: draft ?? '' })
    if (Array.isArray(reply)) throw new Error('请从系统托盘退出并重启助手后使用 AI 查漏。')
    if (!reply.notes.length) throw new Error('未找到有原文依据的核对项，已保留原清单。请对照提交要求复核。')
    if (draft !== undefined) {
      setFindings(reply.notes)
    } else {
      update({ notes: reply.notes.map(({ quote, text }) => ({ quote, text })) }, check)
    }
  }

  async function split() {
    setSuggestions([])
    try {
      const reply = await window.pa.agent.deliveries(source)
      // A hot-reloaded renderer may still be connected to the old string-array IPC.
      let result = reply
      if (Array.isArray(reply)) {
        const legacy = reply.map(quote => ({ quote }))
        result = { materials: legacy, notes: legacy.length ? localNotes(source, legacy) : [] }
      }
      if (!result.materials.length && !result.notes.length) {
        throw new Error('没有找到可核对的内容。可选中原文后点「添加选段」。')
      }
      if (update(refreshChecklist(check, result), hasTasks ? check : undefined)) {
        setShowSource(false)
        setExpanded('')
        dialog.current!.scrollTop = 0
      }
    } catch (reason) {
      setSuggestions(localSuggestions(source))
      throw reason
    }
  }

  async function run(operation: () => Promise<void>, message = '处理中…') {
    setPending(message)
    setError('')
    try {
      await operation()
    } catch (reason) {
      setError(reason instanceof Error
        ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
        : '操作失败，请重试。')
    } finally {
      setPending('')
    }
  }

  const sourceStatus = <span role="status">
    {pending || (characterCount > 0 && <>
      {sourceFileName ? <>已导入 <bdi>{sourceFileName}</bdi></> : '已有原文'} · {characterCount} 字
    </>)}
  </span>

  return <>
    <button className="btn btn-quiet btn-sm" onClick={() => {
      setShowSource(false)
      setExpanded('')
      setOpened(true)
      dialog.current?.showModal()
    }}>交付检查</button>
    <dialog className="delivery-check" aria-label="交付检查" ref={dialog} onClose={() => { setOpened(false); changeDraft() }}
      onCancel={event => { if (busy) event.preventDefault() }}>
      <header>
        <h3>交付检查</h3>
        <PageHelp topic="delivery"/>
        <button type="button" className="delivery-icon" aria-label="关闭" disabled={busy} onClick={() => dialog.current?.close()}>
          <Icon name="close" size={19} />
        </button>
      </header>
      <fieldset disabled={busy}>
        <div className="delivery-source">
          {hasTasks ? <button type="button" className="delivery-doc" aria-expanded={showSource}
            title={showSource ? '收起原文' : '查看原文'} onClick={() => setShowSource(!showSource)}>
            <Icon name="note" size={16} />{sourceStatus}<Icon name="chevronRight" size={15} />
          </button> : <>
            <input ref={fileInput} hidden type="file" accept={DOCUMENT_ACCEPT} aria-label="导入要求" onChange={event => {
              const file = event.currentTarget.files?.[0]
              if (!file) return
              event.currentTarget.value = ''
              void run(async () => {
                const part = await readChatAttachment(file, 'file')
                if (part.kind === 'text') update({ source: part.text, sourceFileName: file.name, notes: undefined, receipt: false })
              }, '正在读取 ' + file.name + '…')
            }} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileInput.current?.click()}>
              <Icon name="attach" size={15} />{sourceFileName ? '更换文件' : '选择文件'}
            </button>
            {sourceStatus}
          </>}
          <button className={hasTasks ? 'btn btn-quiet btn-sm' : 'btn btn-primary btn-sm'} disabled={!source.trim()}
            onClick={() => void run(split, '正在整理任务和注意事项…')}>
            <Icon name={hasTasks ? 'refresh' : 'spark'} size={15} />{hasTasks ? '重新拆解' : 'AI 拆分清单'}
          </button>
        </div>
        <section hidden={hasTasks && !showSource} className="delivery-editor">
          <label>提交要求原文
            <textarea ref={text} rows={5} value={source} maxLength={LIMITS.attachmentChars}
              readOnly={hasTasks} placeholder="粘贴要求，或导入 PDF、DOCX、文本文件"
              onChange={event => update({ source: event.target.value, sourceFileName: undefined, notes: undefined, receipt: false })} />
          </label>
          <div>
            <small>拆分只发送要求原文。{hasTasks && '移除全部任务后可修改原文。'}</small>
            <button className="btn btn-quiet btn-sm" onClick={() => append(selectedQuote(text.current!, source))}>添加选段</button>
          </div>
        </section>
        {previous && <div className="delivery-undo">清单已更新。
          <button className="btn btn-quiet btn-sm" onClick={() => update({ ...previous, notes: previous.notes })}>撤销</button>
        </div>}
        {error && <p role="alert" ref={errorMessage}>{error}</p>}
        {available.length > 0 && <section className="delivery-suggestions">
          <b>原文候选，点击添加</b>
          <div>{available.map(quote => <button type="button" key={quote} className="btn btn-ghost btn-sm"
            onClick={() => append(quote)}>＋ {quote}</button>)}</div>
        </section>}
        {hasTasks && <section aria-label="任务拆解" className="delivery-tasks">
          <div className="delivery-heading">
            <h4>任务拆解</h4>
            <span aria-live="polite">已核对 {checked} / {materials.length}</span>
          </div>
          <progress max={materials.length} value={checked} aria-label="任务核对进度" />
          {materials.map(item => {
            const name = item.text || item.quote
            const active = expanded === item.quote
            return <div className="delivery-row" key={item.quote}>
              <label>
                <input type="checkbox" checked={!!item.confirmed} onChange={event => replace(item, { confirmed: event.target.checked })} />
                <span>{name}</span>
              </label>
              <button type="button" className="delivery-icon" title="定位原文" aria-label={'定位原文：' + name}
                onClick={() => locate(item.quote)}><Icon name="arrowUp" size={16} className="delivery-arrow" /></button>
              <button type="button" className="delivery-icon" aria-label={'更多操作：' + name} aria-expanded={active}
                title="关联文件或移除" onClick={() => setExpanded(active ? '' : item.quote)}>•••</button>
              {item.path && <small title={item.path} className="delivery-path"><Icon name="attach" size={13} />
                {item.path.split(/[\\/]/).pop()}</small>}
              {active && <div className="delivery-actions">
                {item.path ? <button className="btn btn-ghost btn-sm" onClick={() => replace(item, { path: undefined })}>解除关联</button> :
                  <button className="btn btn-ghost btn-sm" onClick={() => void run(async () => {
                    const path = await window.pa.agent.pickResource()
                    if (path) {
                      replace(item, { path })
                      setExpanded('')
                    }
                  })}>关联文件</button>}
                <small>只保存文件路径，完成后请自行勾选。</small>
                <button className="btn btn-quiet btn-sm" onClick={() => {
                  update({ materials: materials.filter(row => row !== item) }, check)
                  setExpanded('')
                }}>移除</button>
              </div>}
            </div>
          })}
        </section>}
        {opened && <ReportFeedback assignmentId={assignmentId} title={title} check={check} update={update} />}
        {(hasTasks || notes.length > 0 || !!source.trim()) && <section className="delivery-notes" aria-label="注意事项">
          <div className="delivery-heading">
            <h4><Icon name="bookmark" size={16} />注意事项</h4>
            <PluginTools type="check" requirements={source} draft={draft}/>
            <button type="button" className="btn btn-ghost btn-sm" aria-expanded={draft !== undefined}
              onClick={() => changeDraft(draft === undefined ? '' : undefined)}>
              {draft === undefined ? '对照提交稿' : '移除提交稿'}
            </button>
            <button type="button" className="btn btn-primary btn-sm" disabled={!source.trim() || (draft !== undefined && !draft.trim())}
              onClick={() => void run(review, '正在查漏…')}>
              <Icon name="spark" size={15} />{pending === '正在查漏…' ? pending : 'AI 查漏'}
            </button>
          </div>
          {draft === undefined ? <small>{!check.notes && notes.length > 0
            ? '当前是本地摘选。点「AI 查漏」检查完整要求，也可对照提交稿。'
            : '按要求原文查漏。添加提交稿后，还能对照正文检查。'}</small> : <>
            <div className="delivery-heading">
              <small>提交稿正文 · {draft.length} 字</small>
              <input type="file" hidden ref={draftInput} accept={DOCUMENT_ACCEPT} aria-label="导入提交稿"
                onChange={event => {
                  const file = event.currentTarget.files?.[0]
                  if (!file) return
                  event.currentTarget.value = ''
                  void run(async () => {
                    const part = await readChatAttachment(file, 'file')
                    if (part.kind === 'text') changeDraft(part.text)
                  }, '正在读取提交稿…')
                }} />
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => draftInput.current?.click()}>
                <Icon name="attach" size={14} />导入提交稿
              </button>
            </div>
            <textarea aria-label="提交稿正文" rows={4} value={draft} maxLength={LIMITS.attachmentChars}
              placeholder="粘贴报告正文，或导入 PDF、DOCX、文本文件" onChange={event => changeDraft(event.target.value)} />
            <small>点「AI 查漏」会将要求和提交稿文字发给已配置的文字模型。图片和附件需自行核对。关闭弹窗后不保留提交稿。</small>
          </>}
          {findings && <p role="status">正文未找到 {findings.filter(note => note.status === 'missing').length} 项 · 需人工核对 {findings.filter(note => note.status === 'manual').length} 项</p>}
          {notes.length ? <ul>{notes.map(note => <li key={note.quote + (note.text || '')}>
            <button type="button" className="delivery-locate" title="定位原文" onClick={() => locate(note.quote)}>
              <span>{note.status && <b data-status={note.status}>{reviewLabels[note.status]}</b>}{noteText(note)}</span>
              <Icon name="arrowUp" className="delivery-arrow" size={14} />
            </button>
            {note.evidence && <blockquote>{note.evidence}</blockquote>}
          </li>)}</ul> : <p>{hasTasks ? '暂无核对问题，点击「AI 查漏」重新检查原文。' : '可以直接查漏，或先拆分任务清单。'}</p>}
        </section>}
        {hasTasks && <label className="delivery-receipt">
          <input type="checkbox" checked={receipt} onChange={event => update({ receipt: event.target.checked })} />已确认提交回执
        </label>}
      </fieldset>
    </dialog>
  </>
}
