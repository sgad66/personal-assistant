import React, { useEffect, useState } from 'react'
import type { AutoLaunchPatch, AutoLaunchSettings } from '@shared/ipc-contracts'
import { usePreferencesStore, type UiStyle } from '../../stores/preferences-store'
import Toggle from './Toggle'
import type { OrbSkin } from '@shared/forum'

const THEME_OPTIONS: readonly { readonly style: UiStyle; readonly name: string; readonly hint: string }[] = [
  { style: 'classic', name: '简约暖纸', hint: '留白纸感 · 浅色/深色' },
  { style: 'pixel16', name: '16-Bit 像素 RPG', hint: '昼夜天空 · 像素小动物' },
  { style: 'nebula', name: '星云轨道', hint: '今天是一条行星轨道 · 可旋转的 3D 星云' }
]

export default function GeneralSettings(): React.ReactElement {
  const theme = usePreferencesStore((state) => state.theme)
  const toggleTheme = usePreferencesStore((state) => state.toggleTheme)
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const setUiStyle = usePreferencesStore((state) => state.setUiStyle)
  const navPosition = usePreferencesStore((state) => state.navPosition)
  const setNavPosition = usePreferencesStore((state) => state.setNavPosition)
  const sendKeyMode = usePreferencesStore((state) => state.sendKeyMode)
  const setSendKeyMode = usePreferencesStore((state) => state.setSendKeyMode)
  const closeToTray = usePreferencesStore((state) => state.closeToTray)
  const setCloseToTray = usePreferencesStore((state) => state.setCloseToTray)
  const [autoLaunch, setAutoLaunch] = useState<AutoLaunchSettings>({ enabled: false, silent: true, supported: true })
  const [autoLaunchBusy, setAutoLaunchBusy] = useState(false)
  const [autoLaunchTip, setAutoLaunchTip] = useState<string | undefined>(undefined)
  const [skin, setSkin] = useState<OrbSkin>('follow')
  const [skinError, setSkinError] = useState(false)
  useEffect(() => {
    void window.pa.community?.orbSkin().then(setSkin).catch(() => setSkinError(true))
  }, [])

  useEffect(() => {
    let active = true
    void window.pa.desktop
      ?.getAutoLaunch?.()
      .then((settings) => {
        if (active && settings) setAutoLaunch(settings)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const updateAutoLaunch = async (patch: AutoLaunchPatch): Promise<void> => {
    if (autoLaunchBusy) return
    setAutoLaunchBusy(true)
    setAutoLaunchTip(undefined)
    try {
      const next = await window.pa.desktop?.setAutoLaunch?.(patch)
      if (next) setAutoLaunch(next)
    } catch (error) {
      setAutoLaunchTip(error instanceof Error ? error.message : '更新开机自启动设置失败')
    } finally {
      setAutoLaunchBusy(false)
    }
  }

  return (
    <>
      <section className="settings-card">
        <header className="settings-head">
          <h2>外观</h2>
          <p>三套主题全部功能均已适配，切换后立即生效。</p>
        </header>
        <div className="settings-row settings-row-theme">
          <div className="settings-row-copy">
            <strong>界面主题</strong>
            <p>可在简约暖纸、16-Bit 像素 RPG 与星云轨道之间随时切换。</p>
          </div>
          <div className="theme-style-grid" role="radiogroup" aria-label="界面主题">
            {THEME_OPTIONS.map((option) => {
              const active = uiStyle === option.style
              return (
                <button
                  key={option.style}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`theme-style-card ${active ? 'is-active' : ''}`}
                  onClick={() => setUiStyle(option.style)}
                >
                  <span className={`theme-style-swatch is-${option.style}`} aria-hidden="true">
                    <i className="swatch-dot is-a" />
                    <i className="swatch-dot is-b" />
                    <i className="swatch-bar" />
                  </span>
                  <span className="theme-style-meta">
                    <strong>
                      {option.name}
                      {active && <span className="theme-style-tag">当前</span>}
                    </strong>
                    <span>{option.hint}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>导航栏位置</strong>
            <p>
              {navPosition === 'center'
                ? '主导航居中显示在顶栏，包含好友、社群和更多。'
                : '主导航在窗口左侧从上到下排列，包含好友、社群和更多。'}
            </p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="导航栏位置">
            <button
              type="button"
              role="radio"
              aria-checked={navPosition === 'center'}
              className={navPosition === 'center' ? 'is-active' : ''}
              onClick={() => setNavPosition('center')}
            >
              顶部居中
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={navPosition === 'left'}
              className={navPosition === 'left' ? 'is-active' : ''}
              onClick={() => setNavPosition('left')}
            >
              左侧竖排
            </button>
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>悬浮球皮肤</strong>
            <p>单独设置侧边悬浮球的外观，主窗口和日程小窗保持原主题。</p>
            {skinError && <p role="alert">无法读写悬浮球皮肤</p>}
          </div>
          <select className="orb-skin-select" aria-label="悬浮球皮肤" value={skin} onChange={async e => {
            try { setSkin(await window.pa.community.orbSkin(e.target.value as OrbSkin)); setSkinError(false) }
            catch { setSkinError(true) }
          }}>
            <option value="follow">跟随主界面</option>
            {THEME_OPTIONS.map(o => <option key={o.style} value={o.style}>{o.name}</option>)}
          </select>
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>深色模式</strong>
            <p>
              {uiStyle === 'pixel16'
                ? '像素主题默认跟随昼夜天空自动切换，也可在顶栏手动切换日夜。'
                : uiStyle === 'nebula'
                  ? '星云主题始终是夜空，切回其它主题后此开关生效。'
                  : '夜间使用更柔和，配色与浅色模式一一对应。'}
            </p>
          </div>
          <Toggle on={uiStyle === 'nebula' || theme === 'dark'} label="切换深色模式" onClick={toggleTheme} />
        </div>
      </section>

      <section className="settings-card">
        <header className="settings-head">
          <h2>输入</h2>
          <p>对话与快速录入时的键盘习惯。</p>
        </header>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>发送消息快捷键</strong>
            <p>
              {sendKeyMode === 'enter'
                ? '按 Enter 直接发送，Shift + Enter 换行。'
                : '按 Shift + Enter 发送，Enter 换行。'}
            </p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="发送消息快捷键">
            <button
              type="button"
              role="radio"
              aria-checked={sendKeyMode === 'enter'}
              className={sendKeyMode === 'enter' ? 'is-active' : ''}
              onClick={() => setSendKeyMode('enter')}
            >
              Enter 发送
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={sendKeyMode === 'shift_enter'}
              className={sendKeyMode === 'shift_enter' ? 'is-active' : ''}
              onClick={() => setSendKeyMode('shift_enter')}
            >
              Shift+Enter 发送
            </button>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <header className="settings-head">
          <h2>启动与窗口</h2>
          <p>让助理在后台常驻，提醒与跟进才不会错过。</p>
        </header>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>关闭窗口时最小化到托盘</strong>
            <p>关闭后仍可按时收到提醒，从托盘随时唤回。</p>
          </div>
          <Toggle on={closeToTray} label="切换关闭到托盘" onClick={() => setCloseToTray(!closeToTray)} />
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>开机自启动</strong>
            <p>
              {autoLaunch.supported
                ? '开机登录系统后自动启动 AI 日程助手，避免错过日程提醒与桌面跟进。'
                : '当前运行环境不支持配置系统开机自启动。'}
            </p>
          </div>
          <Toggle
            on={autoLaunch.enabled}
            label="切换开机自启动"
            disabled={!autoLaunch.supported || autoLaunchBusy}
            onClick={() => void updateAutoLaunch({ enabled: !autoLaunch.enabled })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>开机静默启动</strong>
            <p>
              {autoLaunch.silent
                ? '开机自启动时静默驻留系统托盘，不弹出加载页和主窗口，点击托盘图标即可随时打开。'
                : '开机自启动时将显示加载进度界面并直接打开主窗口。'}
            </p>
          </div>
          <Toggle
            on={autoLaunch.silent}
            label="切换开机静默启动"
            disabled={!autoLaunch.supported || autoLaunchBusy}
            onClick={() => void updateAutoLaunch({ silent: !autoLaunch.silent })}
          />
        </div>
        {autoLaunchTip && <p className="settings-note">{autoLaunchTip}</p>}
      </section>
    </>
  )
}
