import { useRef } from 'react'
import { useNavigationStore, type ContextTab } from '../stores/navigation-store'
import Icon, { type IconName } from '../components/Icon'
import { TripPanel } from './TripPanel'
import { DelayPanel } from './DelayPanel'
import { GatherPanel } from './GatherPanel'
import { ShieldPanel } from './ShieldPanel'
import './context.css'

const tabs: [ContextTab, IconName, string][] = [
  ['trip', 'pin', '顺路任务'], ['delay', 'repeat', '联动调整'], ['gather', 'friends', '多人邀约'],
  ['shield', 'moon', '专注护盾'], ['privacy', 'bookmark', '隐私与来源']
]

export default function ContextPage({ onSettings }: { onSettings: () => void }) {
  const tab = useNavigationStore(s => s.contextTab)
  const navigate = useNavigationStore(s => s.navigate)
  const scroll = useRef<HTMLElement>(null)
  return <main className="page context-page" ref={scroll}>
    <header className="page-top">
      <div className="page-top-copy"><h1>情境助手</h1></div>
      <button className="btn btn-quiet btn-sm" onClick={() => navigate('week')}><Icon name="week" size={15} />查看日程</button>
    </header>
    <nav className="context-tabs" aria-label="情境功能">
      {tabs.map(([key, icon, name]) => <button key={key} aria-pressed={tab === key} onClick={() => {
        navigate('context', { contextTab: key })
        if (scroll.current) scroll.current.scrollTop = 0
      }}><Icon name={icon} size={17} />{name}</button>)}
    </nav>
    <div className="context-content">
      {tab === 'trip' && <TripPanel />}
      {tab === 'delay' && <DelayPanel />}
      {tab === 'gather' && <GatherPanel />}
      {tab === 'shield' && <ShieldPanel />}
      {tab === 'privacy' && <div className="ctx-grid">
        <section className="ctx-card">
          <h2><Icon name="bookmark" />隐私沙盒</h2>
          <p>在 AI 服务设置中查看沙盒开关。开启后，截图和敏感信息优先在本机处理。发给文字模型的内容会经过脱敏。</p>
          <p>可以先检查取件码、订单、姓名等是否已识别。自动识别可能遗漏，上传前请移除不想分享的信息。</p>
          <button className="btn btn-primary" onClick={onSettings}>查看隐私沙盒设置</button>
        </section>
        <section className="ctx-card">
          <h2><Icon name="search" />回看原始凭证</h2>
          <p>从对话录入日程，点开确认卡或日程详情中的来源，核对时间、地点和原文。旧记录或已清理的素材可能缺少凭证。</p>
          <p>行程改动和好友报备分别确认。多人邀约只在你生成链接后开放，不会自动下单或付款。</p>
          <button className="btn btn-secondary" onClick={() => navigate('agent')}>前往对话</button>
        </section>
      </div>}
    </div>
  </main>
}
