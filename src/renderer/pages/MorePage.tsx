import React from 'react'
import { useAppStore } from '../stores/app-store'
import { useNavigationStore, type Page } from '../stores/navigation-store'
import { aiStatusLabel } from '../ui-text'
import Icon, { type IconName } from '../components/Icon'
import { usePreferencesStore } from '../stores/preferences-store'
import { pixelEvents, usePixelStore } from '../pixel/pixel-store'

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
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const isManualTime = usePixelStore((state) => state.isManualTime)
  const resetToRealTime = usePixelStore((state) => state.resetToRealTime)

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

      {uiStyle === 'pixel16' && (
        <section className="pixel-panel px-more-easter" aria-label="16-bit 像素桌面彩蛋">
          <div className="px-more-easter-copy">
            <strong>16-bit 像素世界互动</strong>
            <span>随时召唤桌面像素动物、飞碟，或恢复当前真实昼夜时间。</span>
          </div>
          <div className="px-more-easter-actions">
            <button
              type="button"
              className="pixel-btn px-world-btn is-teal"
              onClick={() => {
                pixelEvents.summonAnimal()
              }}
            >
              🐾 召唤动物
            </button>
            <button
              type="button"
              className="pixel-btn px-world-btn is-accent"
              onClick={() => {
                pixelEvents.summonUfo()
              }}
            >
              🛸 召唤 UFO
            </button>
            {isManualTime && (
              <button
                type="button"
                className="pixel-btn px-world-btn"
                onClick={resetToRealTime}
              >
                🕰 回到真实时间
              </button>
            )}
          </div>
        </section>
      )}
    </main>
  )
}
