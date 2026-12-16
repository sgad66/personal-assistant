import React, { useEffect, useRef } from 'react'
import { useNavigationStore } from '../stores/navigation-store'
import Icon from '../components/Icon'
import MorePageTitle from '../components/MorePageTitle'
import { SETTINGS_SECTIONS } from '../components/settings/sections'
import GeneralSettings from '../components/settings/GeneralSettings'
import NotifySettings from '../components/settings/NotifySettings'
import VisionSettings from '../components/settings/VisionSettings'
import AiConnectSettings from '../components/settings/AiConnectSettings'
import DeviceSyncSettings from '../components/settings/DeviceSyncSettings'
import SocialSettings from '../components/settings/SocialSettings'
import StorageSettings from '../components/settings/StorageSettings'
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
          <MorePageTitle title="设置" />
        </div>
        <select
          className="settings-section-select"
          value={current.key}
          aria-label="设置分类"
          onChange={(event) => setSection(SETTINGS_SECTIONS[event.target.selectedIndex].key)}
        >
          {SETTINGS_SECTIONS.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
        </select>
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
          {current.key === 'data' && <>
            <StorageSettings />
            <DataSettings onOpenAiSettings={onOpenAiSettings} />
          </>}
        </div>
      </div>
    </main>
  )
}
