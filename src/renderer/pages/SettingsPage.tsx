import React, { useEffect, useRef } from 'react'
import { useNavigationStore } from '../stores/navigation-store'
import Icon from '../components/Icon'
import { SETTINGS_SECTIONS } from '../components/settings/sections'
import GeneralSettings from '../components/settings/GeneralSettings'
import NotifySettings from '../components/settings/NotifySettings'
import VisionSettings from '../components/settings/VisionSettings'
import AiConnectSettings from '../components/settings/AiConnectSettings'
import DeviceSyncSettings from '../components/settings/DeviceSyncSettings'
import SocialSettings from '../components/settings/SocialSettings'
import DataSettings from '../components/settings/DataSettings'

interface SettingsPageProps {
  readonly onOpenAiSettings: () => void
}

export default function SettingsPage({ onOpenAiSettings }: SettingsPageProps): React.ReactElement {
  const section = useNavigationStore((state) => state.settingsSection)
  const setSection = useNavigationStore((state) => state.setSettingsSection)
  const pageRef = useRef<HTMLElement>(null)
  const current = SETTINGS_SECTIONS.find((item) => item.key === section) ?? SETTINGS_SECTIONS[0]

  useEffect(() => {
    pageRef.current?.scrollTo({ top: 0 })
  }, [section])

  return (
    <main className="page settings-page has-nav" ref={pageRef}>
      <header className="page-top">
        <div className="page-top-copy">
          <span className="eyebrow">SETTINGS</span>
          <h1>设置</h1>
          <p>按类别慢慢调成适合你的样子，改动立即生效。</p>
        </div>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="设置分类">
          {SETTINGS_SECTIONS.map((item) => {
            const active = item.key === current.key
            return (
              <button
                key={item.key}
                type="button"
                className={`settings-nav-item ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                title={item.hint}
                onClick={() => setSection(item.key)}
              >
                <Icon name={item.icon} size={16} />
                <span>{item.title}</span>
              </button>
            )
          })}
        </nav>

        <div className="settings-scroll" key={current.key}>
          {current.key === 'general' && <GeneralSettings />}
          {current.key === 'notify' && <NotifySettings />}
          {current.key === 'vision' && <VisionSettings onOpenAiSettings={onOpenAiSettings} />}
          {current.key === 'ai' && <AiConnectSettings onOpenAiSettings={onOpenAiSettings} />}
          {current.key === 'devices' && <DeviceSyncSettings />}
          {current.key === 'social' && <SocialSettings />}
          {current.key === 'data' && <DataSettings />}
        </div>
      </div>
    </main>
  )
}
