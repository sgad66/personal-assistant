import React from 'react'
import { useAppStore } from '../stores/app-store'
import { useNavigationStore, type Page } from '../stores/navigation-store'
import { aiStatusLabel } from '../ui-text'
import Icon, { type IconName } from '../components/Icon'

const ENTRIES: readonly { page: Page; title: string; hint: string; icon: IconName }[] = [
  {
    page: 'darkroom',
    title: '思维暗房',
    hint: '随手接住半句话、链接和截图，碎片聚拢后显影成卡',
    icon: 'darkroom'
  },
  {
    page: 'board',
    title: '自定义看板',
    hint: '今日节奏、打卡、专注计时等组件，可增删与排序',
    icon: 'calendar'
  },
  {
    page: 'settings',
    title: '设置',
    hint: '偏好、长期记忆、连接与密钥、数据与隐私',
    icon: 'settings'
  }
]

export default function MorePage(): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const aiStatus = useAppStore((state) => state.home?.aiStatus ?? 'local')

  return (
    <main className="page more-page">
      <header className="page-top">
        <div className="page-top-copy">
          <h1>更多</h1>
          <p>AI 状态：{aiStatusLabel(aiStatus)}</p>
        </div>
      </header>

      <ul className="more-list">
        {ENTRIES.map((entry) => (
          <li key={entry.page}>
            <button type="button" className="more-row" onClick={() => navigate(entry.page)}>
              <span className="more-row-icon" aria-hidden="true">
                <Icon name={entry.icon} size={18} />
              </span>
              <span className="more-row-copy">
                <strong>{entry.title}</strong>
                <span>{entry.hint}</span>
              </span>
              <Icon name="chevronRight" size={16} />
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
