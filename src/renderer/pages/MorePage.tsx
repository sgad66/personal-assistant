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
        key: 'plugins',
        title: '插件市场',
        hint: '发现和管理插件，复制开发文档交给 AI',
        icon: 'panel',
        page: 'plugins'
      },
      {
        key: 'board',
        title: '自定义看板',
        hint: '选择并排列今日节奏、打卡和专注计时等组件',
        icon: 'calendar',
        page: 'board'
      },
      {
        key: 'memory',
        title: '长期记忆',
        hint: '添加、置顶或删除偏好、习惯与承诺',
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
        hint: '了解快速录入、目标、看板和托盘的用法',
        icon: 'play',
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
        </div>
        <button type="button" className="more-service" onClick={() => openSettings('ai')} title="管理模型连接">
          <Icon name={aiStatus === 'local' ? 'panel' : 'globe'} size={16} />
          {aiStatusLabel(aiStatus)}
          <Icon name="chevronRight" size={14} />
        </button>
      </header>

      <div className="more-groups">
        {GROUPS.map((group) => (
          <section key={group.key} className="more-group" data-group={group.key} aria-label={group.title}>
            <h2 className="more-group-title">{group.title}</h2>
            <ul className="more-list">
              {group.entries.map((entry) => (
                <li key={entry.key}>
                  <button type="button" className="more-row" data-entry={entry.key} onClick={() => activate(entry)}>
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
      </div>
    </main>
  )
}
