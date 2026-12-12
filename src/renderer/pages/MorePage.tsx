import React from 'react'
import { useAppStore } from '../stores/app-store'
import { useNavigationStore, type Page, type SettingsSection } from '../stores/navigation-store'
import { useOnboardingStore } from '../stores/onboarding-store'
import { aiStatusLabel } from '../ui-text'
import Icon, { type IconName } from '../components/Icon'
import { SETTINGS_SECTIONS } from '../components/settings/sections'

interface Entry {
  readonly key: string
  readonly title: string
  readonly hint: string
  readonly icon: IconName
  readonly page?: Page
  readonly section?: SettingsSection
  readonly action?: 'tour'
}

interface Group {
  readonly key: string
  readonly title: string
  readonly entries: readonly Entry[]
}

const GROUPS: readonly Group[] = [
  {
    key: 'tools',
    title: '工具',
    entries: [
      {
        key: 'board',
        title: '自定义看板',
        hint: '今日节奏、打卡、专注计时等组件，可增删与排序',
        icon: 'calendar',
        page: 'board'
      },
      {
        key: 'memory',
        title: '长期记忆',
        hint: '助理记住的偏好、习惯与承诺，可手动增删、置顶',
        icon: 'pin',
        page: 'memory'
      }
    ]
  },
  {
    key: 'settings',
    title: '设置',
    entries: SETTINGS_SECTIONS.map((section) => ({
      key: `settings-${section.key}`,
      title: section.title,
      hint: section.hint,
      icon: section.icon,
      section: section.key
    }))
  },
  {
    key: 'help',
    title: '帮助',
    entries: [
      {
        key: 'tour',
        title: '新手教程',
        hint: '再看一遍：录入、目标、看板、托盘分别怎么用',
        icon: 'spark',
        action: 'tour'
      }
    ]
  }
]

export default function MorePage(): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const openSettings = useNavigationStore((state) => state.openSettings)
  const openTour = useOnboardingStore((state) => state.openTour)
  const aiStatus = useAppStore((state) => state.home?.aiStatus ?? 'local')

  const activate = (entry: Entry): void => {
    if (entry.action === 'tour') {
      openTour()
      return
    }
    if (entry.section) {
      openSettings(entry.section)
      return
    }
    if (entry.page) navigate(entry.page)
  }

  return (
    <main className="page more-page">
      <header className="page-top">
        <div className="page-top-copy">
          <h1>更多</h1>
          <p>AI 状态：{aiStatusLabel(aiStatus)}</p>
        </div>
      </header>

      {GROUPS.map((group) => (
        <section key={group.key} className="more-group" aria-label={group.title}>
          <h2 className="more-group-title">{group.title}</h2>
          <ul className="more-list">
            {group.entries.map((entry) => (
              <li key={entry.key}>
                <button type="button" className="more-row" onClick={() => activate(entry)}>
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
        </section>
      ))}
    </main>
  )
}
