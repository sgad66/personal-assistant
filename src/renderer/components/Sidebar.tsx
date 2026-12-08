import React from 'react'
import type { AccessStatus } from '@shared/ipc-contracts'
import type { Page } from '../stores/navigation-store'
import { aiStatusLabel } from '../ui-text'
import Icon, { type IconName } from './Icon'
import Mascot from './Mascot'

interface SidebarProps {
  readonly page: Page
  readonly aiStatus: AccessStatus
  readonly theme: 'light' | 'dark'
  readonly onNavigate: (page: Page) => void
  readonly onToggleTheme: () => void
  readonly onShowMini: () => void
}

const NAV_ITEMS: readonly { page: Page; label: string; icon: IconName }[] = [
  { page: 'home', label: '今日', icon: 'today' },
  { page: 'agent', label: '对话', icon: 'spark' },
  { page: 'darkroom', label: '暗房', icon: 'darkroom' },
  { page: 'week', label: '本周', icon: 'week' },
  { page: 'board', label: '看板', icon: 'calendar' },
  { page: 'goals', label: '目标', icon: 'target' }
]

export default function Sidebar({
  page,
  aiStatus,
  theme,
  onNavigate,
  onToggleTheme,
  onShowMini
}: SidebarProps): React.ReactElement {
  return (
    <header className="sidebar top-dock">
      <button type="button" className="dock-brand" onClick={() => onNavigate('home')} aria-label="回到今日">
        <Mascot mood="happy" size={28} />
        <span className="dock-brand-name">AI 日程</span>
      </button>

      <nav className="dock-nav" aria-label="主导航">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.page}
            type="button"
            data-page={item.page}
            className={`dock-tab ${page === item.page ? 'is-active' : ''}`}
            aria-label={item.label}
            title={item.label}
            aria-current={page === item.page ? 'page' : undefined}
            onClick={() => onNavigate(item.page)}
          >
            <Icon name={item.icon} size={15} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="dock-actions">
        <button
          type="button"
          className={`dock-tool ${page === 'settings' ? 'is-active' : ''}`}
          onClick={() => onNavigate('settings')}
          aria-label="打开设置"
          title={`设置 · ${aiStatusLabel(aiStatus)}`}
        >
          <span className={`status-dot dock-status-dot ${aiStatus === 'local' ? 'is-local' : 'is-online'}`} aria-hidden="true" />
          <Icon name="settings" size={16} />
        </button>

        <button
          type="button"
          className="dock-tool"
          onClick={onShowMini}
          aria-label="打开右下角小窗"
          title="小窗模式"
        >
          <Icon name="calendar" size={16} />
        </button>

        <button
          type="button"
          className="dock-tool"
          onClick={onToggleTheme}
          aria-label="切换主题"
          title={theme === 'light' ? '深色模式' : '浅色模式'}
        >
          <Icon name={theme === 'light' ? 'moon' : 'sun'} size={16} />
        </button>
      </div>
    </header>
  )
}
