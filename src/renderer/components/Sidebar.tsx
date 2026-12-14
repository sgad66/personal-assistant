import React, { useLayoutEffect, useRef, useState } from 'react'
import type { AccessStatus } from '@shared/ipc-contracts'
import ShieldSwitch from './ShieldSwitch'
import { useShieldStore } from '../stores/shield-store'
import { useNavigationStore, type Page } from '../stores/navigation-store'
import { aiStatusLabel } from '../ui-text'
import { usePreferencesStore } from '../stores/preferences-store'
import { usePixelStore } from '../pixel/pixel-store'
import { skyModeOfHour } from '../pixel/sky-math'
import Icon, { type IconName } from './Icon'
import { Avatar } from '../profile/Avatar'
import PageHelp from './PageHelp'

interface SidebarProps {
  readonly page: Page
  readonly stationUnread?: boolean
  readonly aiStatus: AccessStatus
  readonly theme: 'light' | 'dark'
  readonly onNavigate: (page: Page) => void
  readonly onEnterFocus: () => void
  readonly onToggleTheme: () => void
  readonly onShowMini: () => void
}

type NavTarget = Page | 'focus'

const NAV_ITEMS: readonly { page: NavTarget; label: string; icon: IconName; shortcut?: string }[] = [
  { page: 'home', label: '今天', icon: 'today', shortcut: 'Ctrl+1' },
  { page: 'agent', label: '对话', icon: 'bubble', shortcut: 'Ctrl+2' },
  { page: 'week', label: '日程', icon: 'week', shortcut: 'Ctrl+3' },
  { page: 'goals', label: '目标', icon: 'target', shortcut: 'Ctrl+4' },
  { page: 'focus', label: '专注', icon: 'focus' },
  { page: 'friends', label: '好友', icon: 'friends', shortcut: 'Ctrl+6' },
  { page: 'community', label: '社群', icon: 'community', shortcut: 'Ctrl+7' },
  { page: 'station', label: '监控站', icon: 'globe' },
  { page: 'more', label: '更多', icon: 'more', shortcut: 'Ctrl+5' }
]

const SECONDARY_PAGES: readonly Page[] = ['board', 'memory', 'settings', 'plugins']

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
  stationUnread,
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
  const section = useNavigationStore(state => state.settingsSection)
  const topic = page === 'settings' ? section : page
  const indicator = useNavIndicator(navRef, activeNavPage, uiStyle === 'classic' && !vertical)
  const go = (target: NavTarget): void => {
    if (target === 'focus') onEnterFocus()
    else onNavigate(target)
  }

  const pixel = uiStyle === 'pixel16'
  const nebula = uiStyle === 'nebula'
  const showSun = pixel ? isNight : theme === 'dark'
  const layout = vertical ? 'side-dock' : 'sidebar top-dock app-topbar' + (pixel ? ' px-topbar' : nebula ? ' nebula-topbar' : '')
  const tabClass = vertical ? 'side-entry' : pixel ? 'pixel-tab' : 'dock-tab'
  const toolClass = vertical ? 'side-tool' : pixel ? 'pixel-btn px-tool-sq' : 'dock-tool'
  const shield = useShieldStore(s => s.view)
  const shieldLabel = shield?.active ? '保护中' : shield?.pausedUntil ? '已暂停' : shield?.enabled ? '已开启' : '未开启'
  const shieldSettings = (
    <button type="button" className={toolClass + ' shield-tool'} aria-label="专注护盾" aria-haspopup="dialog"
      data-active={!!shield?.active} data-enabled={!!shield?.enabled && !shield.pausedUntil}
      title={'专注护盾设置 · ' + shieldLabel} onClick={() => useNavigationStore.getState().showPanel('shield')}>
      <Icon name="shield" size={vertical ? 16 : 18} />
      {vertical && <span>{shield?.active ? '保护中' : shield?.pausedUntil ? '已暂停' : '专注护盾'}</span>}
    </button>
  )
  const toggleLabel = pixel ? '切换白昼或星夜' : '切换深浅模式'
  return (
    <><header className={layout}>
      <div className={vertical ? 'side-brand profile-brand' : 'dock-brand app-topbar-brand profile-brand'}>
        <button type="button" className="profile-entry" title="个人主页 · 成就与回放" aria-label="个人主页"
          data-page="profile" aria-current={page === 'profile' ? 'page' : undefined} onClick={() => go('profile')}>
          <Avatar />
        </button>
        <button type="button" className="dock-brand-name" title="回到今天" aria-label="回到今天"
          onClick={() => go('home')}>AI 日程</button>
      </div>
      <nav id="top-nav-bar" ref={navRef} aria-label="主导航"
        className={vertical ? 'side-pages' : 'dock-nav app-topbar-nav' + (pixel ? ' pixel-panel' : indicator ? ' has-indicator' : '')}>
        {indicator && <span className="dock-indicator" aria-hidden="true"
          style={{ transform: 'translateX(' + indicator.left + 'px)', width: indicator.width }} />}
        {NAV_ITEMS.map(item => {
          const active = activeNavPage === item.page
          const unread = item.page === 'station' && stationUnread
          const icon = <Icon name={item.icon} size={vertical ? 19 : 16} strokeWidth={pixel ? 2 : 1.7} />
          const label = item.page === 'focus' ? '专注模式'
            : unread ? '监控站有新消息'
            : item.page === 'more' ? '更多 · AI ' + aiStatusLabel(aiStatus) : item.label
          return (
            <button key={item.page} type="button" data-page={item.page}
              aria-current={active ? 'page' : undefined} aria-label={item.label} aria-description={unread ? '有新消息' : undefined}
              className={tabClass + (active ? ' is-active' : '')}
              title={label + (item.shortcut ? '（' + item.shortcut + '）' : '')}
              onClick={() => go(item.page)}>
              {unread ? <i className="station-nav-icon" aria-hidden="true">{icon}<b className="station-dot" /></i> : icon}
              <span>{item.label}</span>
              {item.page === 'more' && !vertical && !nebula && (
                <span aria-hidden="true" className={'status-dot dock-status-dot ' + (aiStatus === 'local' ? 'is-local' : 'is-online')} />
              )}
            </button>
          )
        })}
      </nav>
      <div className={vertical ? 'side-tools' : 'dock-actions app-topbar-actions'}>
        {vertical && <div className="side-shield">
          {shieldSettings}
          <ShieldSwitch placement="sidebar" onResult={error => {
            if (error) useNavigationStore.getState().showPanel('shield')
          }} />
        </div>}
        {!vertical && SECONDARY_PAGES.includes(page) && (
          <button type="button" className={toolClass + ' dock-back'} onClick={() => go('more')} aria-label="返回更多" title="返回更多">
            <Icon name="chevronLeft" size={16} />
          </button>
        )}
        {pixel && (
          <button type="button" className={toolClass} onClick={toggleCrt}
            aria-pressed={crtEnabled} aria-label="开关 CRT 扫描线滤镜" title="开关 CRT 扫描线滤镜">
            <Icon name="crt" size={17} />
          </button>
        )}
        {!nebula && (
          <button type="button" className={toolClass} onClick={pixel ? quickSwitchDayNight : onToggleTheme}
            title={showSun ? '切换到浅色模式' : '切换到深色模式'} aria-label={toggleLabel}>
            <Icon name={showSun ? 'sun' : 'moon'} size={17} />
          </button>
        )}
        {!vertical && shieldSettings}
        <button type="button" className={toolClass} onClick={onShowMini} title="小窗模式" aria-label="打开右下角小窗">
          <Icon name="mini" size={17} />
        </button>
        {!vertical && <PageHelp key={topic} topic={topic} placement="topbar"/>}
      </div>
    </header>
    {vertical && <PageHelp key={topic} topic={topic} placement="corner"/>}</>
  )
}
