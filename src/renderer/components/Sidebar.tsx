import React from 'react'
import type { AccessStatus } from '@shared/ipc-contracts'
import type { Page } from '../stores/navigation-store'
import { aiStatusLabel } from '../ui-text'
import { usePixelStore } from '../pixel/pixel-store'
import { skyModeOfHour } from '../pixel/sky-math'
import Icon from './Icon'

interface SidebarProps {
  readonly page: Page
  readonly aiStatus: AccessStatus
  readonly theme: 'light' | 'dark'
  readonly onNavigate: (page: Page) => void
  readonly onToggleTheme: () => void
  readonly onShowMini: () => void
  readonly onOpenWalkie: () => void
}

const NAV_ITEMS: readonly { page: Page; label: string; glyph: string }[] = [
  { page: 'home', label: '今天', glyph: '☀' },
  { page: 'agent', label: '对话', glyph: '✦' },
  { page: 'week', label: '日程', glyph: '📅' },
  { page: 'goals', label: '目标', glyph: '◎' },
  { page: 'more', label: '更多', glyph: '⊞' }
]

const SECONDARY_PAGES: readonly Page[] = ['board', 'darkroom', 'settings']

export default function Sidebar({
  page,
  aiStatus,
  onNavigate,
  onShowMini,
  onOpenWalkie
}: SidebarProps): React.ReactElement {
  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)
  const isTimeLapsePlaying = usePixelStore((state) => state.isTimeLapsePlaying)
  const sfxEnabled = usePixelStore((state) => state.sfxEnabled)
  const crtEnabled = usePixelStore((state) => state.crtEnabled)
  const toggleTimeLapse = usePixelStore((state) => state.toggleTimeLapse)
  const toggleSfx = usePixelStore((state) => state.toggleSfx)
  const toggleCrt = usePixelStore((state) => state.toggleCrt)
  const quickSwitchDayNight = usePixelStore((state) => state.quickSwitchDayNight)
  const playSfx = usePixelStore((state) => state.playSfx)

  const isNight = skyModeOfHour(minutesOfDay / 60) === 'night'

  const go = (target: Page): void => {
    playSfx('blip')
    onNavigate(target)
  }

  return (
    <header className="sidebar top-dock px-topbar">
      <button type="button" className="dock-brand px-brand" onClick={() => go('home')} aria-label="回到今天">
        <span className="px-brand-icon pixel-panel" aria-hidden="true">
          <svg viewBox="0 0 12 12" width="18" height="18" fill="none">
            <rect x="3" y="1" width="6" height="1" fill="currentColor" />
            <rect x="3" y="10" width="6" height="1" fill="currentColor" />
            <rect x="1" y="3" width="1" height="6" fill="currentColor" />
            <rect x="10" y="3" width="1" height="6" fill="currentColor" />
            <rect x="2" y="2" width="1" height="1" fill="currentColor" />
            <rect x="9" y="2" width="1" height="1" fill="currentColor" />
            <rect x="2" y="9" width="1" height="1" fill="currentColor" />
            <rect x="9" y="9" width="1" height="1" fill="currentColor" />
            <rect x="5" y="3" width="1" height="4" fill="#FF6B35" />
            <rect x="6" y="6" width="3" height="1" fill="#FF6B35" />
          </svg>
        </span>
        <span className="dock-brand-name pixel-text-shadow">AI 日程</span>
        <span className="px-version-badge font-pixel-num">16-BIT</span>
      </button>

      <nav id="top-nav-bar" className="dock-nav pixel-panel" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const active = page === item.page || (item.page === 'more' && SECONDARY_PAGES.includes(page))
          return (
            <button
              key={item.page}
              type="button"
              data-page={item.page}
              className={`pixel-tab ${active ? 'active is-active' : ''}`}
              aria-label={item.label}
              title={item.page === 'more' ? `更多 · AI ${aiStatusLabel(aiStatus)}` : item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => go(item.page)}
            >
              <span aria-hidden="true">{item.glyph}</span>
              <span>{item.label}</span>
              {item.page === 'more' && (
                <span
                  className={`px-nav-dot ${aiStatus === 'local' ? 'is-local' : 'is-online'}`}
                  aria-hidden="true"
                />
              )}
            </button>
          )
        })}
      </nav>

      <div className="dock-actions px-top-actions">
        {SECONDARY_PAGES.includes(page) && (
          <button
            type="button"
            className="pixel-btn px-tool-pill"
            onClick={() => go('more')}
            aria-label="返回更多"
            title="返回更多"
          >
            <Icon name="chevronLeft" size={14} />
            <span>更多</span>
          </button>
        )}

        <button
          type="button"
          className="pixel-btn px-tool-pill"
          onClick={() => {
            playSfx('blip')
            onOpenWalkie()
          }}
          aria-label="打开长按空格对讲机"
          title="长按空格对讲机 · 切回本页 Ctrl+V / 微信等外部软件按 Ctrl+Shift+V 或 Alt+V 召唤 UFO"
        >
          <span>🎙</span>
          <span className="px-hide-sm">对讲机</span>
        </button>

        <button
          type="button"
          className={`pixel-btn px-tool-pill ${isTimeLapsePlaying ? 'is-active' : ''}`}
          onClick={toggleTimeLapse}
          title="开启/暂停 24 小时像素昼夜流转"
        >
          <span>{isTimeLapsePlaying ? '❚❚' : '▶'}</span>
          <span className="px-hide-sm">{isTimeLapsePlaying ? '暂停' : '昼夜演示'}</span>
        </button>

        <button
          type="button"
          className="pixel-btn px-tool-sq"
          onClick={toggleSfx}
          aria-label="开关 8-bit 芯片音效"
          title="开关 8-bit 芯片音效"
        >
          {sfxEnabled ? '🔊' : '🔇'}
        </button>

        <button
          type="button"
          className={`pixel-btn px-tool-sq ${crtEnabled ? 'is-active' : ''}`}
          onClick={toggleCrt}
          aria-label="开关 CRT 扫描线滤镜"
          title="开关复古 CRT 扫描线滤镜"
        >
          📺
        </button>

        <button
          type="button"
          className="pixel-btn px-tool-sq"
          onClick={quickSwitchDayNight}
          aria-label="切换白昼或星夜"
          title="一键切换白昼 / 像素极光夜"
        >
          {isNight ? '☀' : '☾'}
        </button>

        <button
          type="button"
          className="pixel-btn px-tool-sq"
          onClick={() => {
            playSfx('blip')
            onShowMini()
          }}
          aria-label="打开右下角小窗"
          title="小窗模式"
        >
          ⧉
        </button>
      </div>
    </header>
  )
}
