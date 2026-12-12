import React, { useLayoutEffect, useRef, useState } from 'react'
import type { AccessStatus } from '@shared/ipc-contracts'
import type { Page } from '../stores/navigation-store'
import { aiStatusLabel } from '../ui-text'
import { usePreferencesStore } from '../stores/preferences-store'
import { usePixelStore } from '../pixel/pixel-store'
import { skyModeOfHour } from '../pixel/sky-math'
import Icon, { type IconName } from './Icon'

interface SidebarProps {
  readonly page: Page
  readonly aiStatus: AccessStatus
  readonly theme: 'light' | 'dark'
  readonly onNavigate: (page: Page) => void
  readonly onEnterFocus: () => void
  readonly onToggleTheme: () => void
  readonly onShowMini: () => void
}

type NavTarget = Page | 'focus'

const NAV_ITEMS: readonly { page: NavTarget; label: string; glyph: string; icon: IconName; shortcut?: string }[] = [
  { page: 'home', label: '今天', glyph: '☀', icon: 'today', shortcut: 'Ctrl+1' },
  { page: 'agent', label: '对话', glyph: '✦', icon: 'spark', shortcut: 'Ctrl+2' },
  { page: 'week', label: '日程', glyph: '📅', icon: 'week', shortcut: 'Ctrl+3' },
  { page: 'goals', label: '目标', glyph: '◎', icon: 'target', shortcut: 'Ctrl+4' },
  { page: 'focus', label: '专注', glyph: '', icon: 'focus' },
  { page: 'friends', label: '好友', glyph: '', icon: 'friends', shortcut: 'Ctrl+6' },
  { page: 'community', label: '社群', glyph: '', icon: 'community', shortcut: 'Ctrl+7' },
  { page: 'more', label: '更多', glyph: '⊞', icon: 'more', shortcut: 'Ctrl+5' }
]

const SECONDARY_PAGES: readonly Page[] = ['board', 'memory', 'settings']

const NEBULA_LINKS: readonly { page: Page; label: string; shortcut: string }[] = [
  { page: 'home', label: '今日', shortcut: 'Ctrl+1' },
  { page: 'agent', label: '对话', shortcut: 'Ctrl+2' },
  { page: 'week', label: '本周', shortcut: 'Ctrl+3' },
  { page: 'goals', label: '目标', shortcut: 'Ctrl+4' },
  { page: 'friends', label: '好友', shortcut: 'Ctrl+6' },
  { page: 'community', label: '社群', shortcut: 'Ctrl+7' }
]

interface IndicatorBox {
  readonly left: number
  readonly width: number
}

function useNavIndicator(
  navRef: React.RefObject<HTMLElement>,
  activeKey: string,
  enabled: boolean
): IndicatorBox | null {
  const [box, setBox] = useState<IndicatorBox | null>(null)

  useLayoutEffect(() => {
    const nav = navRef.current
    if (!enabled || !nav) return
    const measure = (): void => {
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]')
      setBox(active ? { left: active.offsetLeft, width: active.offsetWidth } : null)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [navRef, activeKey, enabled])

  return box
}

export default function Sidebar({
  page,
  aiStatus,
  theme,
  onNavigate,
  onEnterFocus,
  onToggleTheme,
  onShowMini
}: SidebarProps): React.ReactElement {
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)
  const crtEnabled = usePixelStore((state) => state.crtEnabled)
  const toggleCrt = usePixelStore((state) => state.toggleCrt)
  const quickSwitchDayNight = usePixelStore((state) => state.quickSwitchDayNight)

  const isNight = skyModeOfHour(minutesOfDay / 60) === 'night'
  const navRef = useRef<HTMLElement>(null)
  const activeNavPage = SECONDARY_PAGES.includes(page) ? 'more' : page
  const vertical = usePreferencesStore((state) => state.navPosition === 'left')
  const indicator = useNavIndicator(navRef, activeNavPage, uiStyle === 'classic' && !vertical)
  const go = (target: NavTarget): void => {
    if (target === 'focus') onEnterFocus()
    else onNavigate(target)
  }

  if (vertical) {
    return (
      <header className="side-dock">
        <button className="side-brand" title="回到今天" onClick={() => onNavigate('home')}>AI 日程</button>
        <nav id="top-nav-bar" aria-label="主导航">
          {NAV_ITEMS.map(item => (
            <button key={item.page} data-page={item.page}
              aria-current={activeNavPage === item.page ? 'page' : undefined}
              title={item.shortcut ? `${item.label}（${item.shortcut}）` : '专注模式'} onClick={() => go(item.page)}>
              <Icon name={item.icon} size={19} />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="side-tools">
          {uiStyle === 'pixel16' && (
            <button onClick={toggleCrt} aria-pressed={crtEnabled} title="开关 CRT 扫描线滤镜">CRT</button>
          )}
          {uiStyle !== 'nebula' && (
            <button onClick={uiStyle === 'pixel16' ? quickSwitchDayNight : onToggleTheme}
              title="切换明暗" aria-label="切换明暗">
              <Icon name={(uiStyle === 'pixel16' ? isNight : theme === 'dark') ? 'sun' : 'moon'} size={17} />
            </button>
          )}
          <button onClick={onShowMini} title="小窗模式" aria-label="打开右下角小窗"><Icon name="calendar" size={17} /></button>
        </div>
      </header>
    )
  }

  if (uiStyle === 'nebula') {
    return (
      <header className="sidebar nebula-topbar app-topbar">
        <button
          type="button"
          className="nebula-brand app-topbar-brand"
          onClick={() => onNavigate('home')}
          aria-label="回到今日"
        >
          <span className="nebula-brand-mark" aria-hidden="true" />
          AI 日程 <em>Nebula</em>
        </button>
        <nav className="nebula-links app-topbar-nav" aria-label="主导航">
          {NEBULA_LINKS.map((item) => {
            const active = page === item.page
            return (
              <button
                key={item.page}
                type="button"
                data-page={item.page}
                className={active ? 'is-active' : ''}
                aria-current={active ? 'page' : undefined}
                title={`${item.label}（${item.shortcut}）`}
                onClick={() => onNavigate(item.page)}
              >
                {item.label}
              </button>
            )
          })}
          <button type="button" data-page="focus" title="专注模式" onClick={onEnterFocus}>专注</button>
          <button
            type="button"
            data-page="more"
            className={`nebula-more ${page === 'more' || SECONDARY_PAGES.includes(page) ? 'is-active' : ''}`}
            aria-label={`更多与设置 · AI ${aiStatusLabel(aiStatus)}`}
            title="更多与设置（Ctrl+5）"
            onClick={() => onNavigate('more')}
          >
            <span aria-hidden="true" />
            <span aria-hidden="true" />
            <span aria-hidden="true" />
          </button>
        </nav>
        <div className="app-topbar-actions" />
      </header>
    )
  }

  if (uiStyle === 'classic') {
    return (
      <header className="sidebar top-dock app-topbar">
        <button
          type="button"
          className="dock-brand app-topbar-brand"
          onClick={() => onNavigate('home')}
          aria-label="回到今天"
        >
          <span className="dock-brand-name">AI 日程</span>
        </button>

        <nav
          ref={navRef}
          className={`dock-nav app-topbar-nav ${indicator ? 'has-indicator' : ''}`}
          aria-label="主导航"
        >
          {indicator && (
            <span
              className="dock-indicator"
              aria-hidden="true"
              style={{ transform: `translateX(${indicator.left}px)`, width: indicator.width }}
            />
          )}
          {NAV_ITEMS.map((item) => {
            const active = page === item.page || (item.page === 'more' && SECONDARY_PAGES.includes(page))
            return (
              <button
                key={item.page}
                type="button"
                data-page={item.page}
                className={`dock-tab ${active ? 'is-active' : ''}`}
                aria-label={item.label}
                title={
                  item.page === 'more'
                    ? `更多 · AI ${aiStatusLabel(aiStatus)}（${item.shortcut}）`
                    : item.shortcut ? `${item.label}（${item.shortcut}）` : '专注模式'
                }
                aria-current={active ? 'page' : undefined}
                onClick={() => go(item.page)}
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
            )
          })}
        </nav>

        <div className="dock-actions app-topbar-actions">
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
            aria-label="切换深浅模式"
            title={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
          >
            <Icon name={theme === 'light' ? 'moon' : 'sun'} size={16} />
          </button>
        </div>
      </header>
    )
  }

  return (
    <header className="sidebar top-dock px-topbar app-topbar">
      <button type="button" className="dock-brand px-brand app-topbar-brand" onClick={() => go('home')} aria-label="回到今天">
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

      <nav id="top-nav-bar" className="dock-nav pixel-panel app-topbar-nav" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const active = page === item.page || (item.page === 'more' && SECONDARY_PAGES.includes(page))
          return (
            <button
              key={item.page}
              type="button"
              data-page={item.page}
              className={`pixel-tab ${active ? 'active is-active' : ''}`}
              aria-label={item.label}
              title={item.page === 'more' ? `更多 · AI ${aiStatusLabel(aiStatus)}` : item.page === 'focus' ? '专注模式' : item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => go(item.page)}
            >
              <span aria-hidden="true">{item.glyph || <Icon name={item.icon} size={14} />}</span>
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

      <div className="dock-actions px-top-actions app-topbar-actions">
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
          onClick={() => onShowMini()}
          aria-label="打开右下角小窗"
          title="小窗模式"
        >
          ⧉
        </button>
      </div>
    </header>
  )
}
