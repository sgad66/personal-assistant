import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { guides, type Topic } from './page-guides'
import { locations } from './guide-locations'
import Spotlight, { findTarget, type SpotlightStep } from './onboarding/Spotlight'
import Icon from './Icon'

function GuideDialog({ topic, scope, close }: { topic: Topic; scope: HTMLElement; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [name, ...steps] = guides[topic]
  const [targets, setTargets] = useState<SpotlightStep[]>([])
  const [active, setActive] = useState<SpotlightStep>()
  const index = active ? targets.indexOf(active) : -1
  const prev = () => setActive(targets[index - 1])
  const next = () => index + 1 < targets.length ? setActive(targets[index + 1]) : close()

  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    // 切页动画和异步数据都可能晚于问号。新增模块时保留正在看的那一步。
    const modules: SpotlightStep[] = locations[topic].map(([selector, title, body]) => ({ selectors: [selector], title, body }))
    const refresh = () => {
      const visible = modules.filter(step => findTarget(step.selectors, scope))
      setTargets(visible)
      setActive(current => current && visible.includes(current) ? current : undefined)
    }
    refresh()
    const observer = new MutationObserver(refresh)
    observer.observe(scope, { childList: true, subtree: true })
    scope.addEventListener('animationend', refresh)
    window.addEventListener('resize', refresh)
    return () => {
      observer.disconnect()
      scope.removeEventListener('animationend', refresh)
      window.removeEventListener('resize', refresh)
      el.close()
    }
  }, [scope, topic])
  useLayoutEffect(() => {
    if (!active) ref.current?.querySelector<HTMLButtonElement>('.guide-content button')?.focus({ preventScroll: true })
  }, [active])
  return createPortal(
    <dialog ref={ref} aria-labelledby={active ? 'ob-title' : titleId} aria-describedby={active ? 'ob-body' : undefined}
      className={active ? 'guide-tour' : 'page-guide'}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing || event.defaultPrevented || !targets.length) return
        if (event.key === 'ArrowLeft') prev()
        else if (event.key === 'ArrowRight' || (active && event.key === 'Enter' && !(event.target instanceof HTMLButtonElement))) next()
        else return
        event.preventDefault()
      }}
      onCancel={event => { event.stopPropagation(); event.preventDefault(); close() }}
      onClick={event => {
        event.stopPropagation()
        if (event.target === event.currentTarget || (event.target as Element).classList.contains('ob-layer')) close()
      }}>
      {active && <Spotlight step={active} index={index} total={targets.length} scope={scope}
        prev={prev} next={next} overview={() => setActive(undefined)} close={close}/>}
      <div className="guide-content" hidden={!!active}>
        <header>
          <h2 id={titleId}>{name} · 使用指南</h2>
          <button type="button" className="icon-button" onClick={close} aria-label="关闭使用指南">
            <Icon name="close" size={18}/>
          </button>
        </header>
        <ol tabIndex={0} aria-label="使用步骤">
          {steps.map(([title, detail]) => <li key={title}><h3>{title}</h3><p>{detail}</p></li>)}
        </ol>
        {!!targets.length && <footer>
          <span>本页可定位 {targets.length} 个模块</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={next}>
            查看位置<Icon name="arrowRight" size={15}/>
          </button>
        </footer>}
      </div>
    </dialog>, document.body)
}

export default function PageHelp({ topic, placement = 'inline' }: {
  topic: Topic
  placement?: 'inline' | 'corner' | 'topbar'
}) {
  const [scope, setScope] = useState<HTMLElement>()
  const label = guides[topic][0] + '使用指南'
  return <>
    <button type="button" className={'guide-trigger guide-' + placement} aria-label={label}
      aria-haspopup="dialog" title={label} onClick={event => {
        const local = event.currentTarget.closest<HTMLElement>('dialog, [role="dialog"], .focus-workspace, .focus-float')
        setScope(local ?? document.querySelector<HTMLElement>('.app-main') ?? document.body)
      }}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9.25"/>
        <path d="M9 9a3 3 0 0 1 6 .2c0 2.3-3 2.3-3 4.5"/>
        <circle cx="12" cy="17" r="1.1" fill="currentColor" stroke="none"/>
      </svg>
    </button>
    {scope && <GuideDialog topic={topic} scope={scope} close={() => setScope(undefined)}/>}
  </>
}
