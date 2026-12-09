import React from 'react'
import type { AccessStatus } from '@shared/ipc-contracts'
import type { Page } from '../stores/navigation-store'
import { aiStatusLabel } from '../ui-text'
import Icon, { type IconName } from './Icon'

interface SidebarProps {
  readonly page: Page
  readonly aiStatus: AccessStatus
  readonly theme: 'light' | 'dark'
  readonly onNavigate: (page: Page) => void
  readonly onToggleTheme: () => void
  readonly onShowMini: () => void
}

const NAV_ITEMS: readonly { page: Page; label: string; icon: IconName }[] = [
  { page: 'home', label: '今天', icon: 'today' },
  { page: 'agent', label: '对话', icon: 'spark' },
  { page: 'week', label: '日程', icon: 'week' },
  { page: 'goals', label: '目标', icon: 'target' },
  { page: 'more', label: '更多', icon: 'more' }
]

const SECONDARY_PAGES: readonly Page[] = ['board', 'darkroom', 'settings']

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
      <button type="button" className="dock-brand" onClick={() => onNavigate('home')} aria-label="回到今天">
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
            title={item.page === 'more' ? `更多 · AI ${aiStatusLabel(aiStatus)}` : item.label}
            aria-current={page === item.page ? 'page' : undefined}
            onClick={() => onNavigate(item.page)}
          >
            <Icon name={item.icon} size={15} />
            <span>{item.label}</span>
            {item.page === 'more' && (
              <span
                className={`status-dot dock-status-dot ${aiStatus === 'local' ? 'is-local' : 'is-online'}`}
                aria-hidden="true"
              />
            )}
          </button>
        ))}
      </nav>

      <div className="dock-actions">
        {SECONDARY_PAGES.includes(page) && (
          <button
            type="button"
            className="dock-back"
            onClick={() => onNavigate('more')}
            aria-label="返回更多"
            title="返回更多"
          >
            <Icon name="chevronLeft" size={15} />
            <span>更多</span>
          </button>
        )}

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
