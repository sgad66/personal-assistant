import React, { useEffect, useState } from 'react'
import { useWeatherStore } from '../../stores/weather-store'
import { useAppStore } from '../../stores/app-store'
import { aiStatusLabel } from '../../ui-text'
import LocalAiSection from '../LocalAiSection'
import ConnectorsSection from '../ConnectorsSection'
import Toggle from './Toggle'

interface AiConnectSettingsProps {
  readonly onOpenAiSettings: () => void
}

export default function AiConnectSettings({ onOpenAiSettings }: AiConnectSettingsProps): React.ReactElement {
  const aiStatus = useAppStore((state) => state.home?.aiStatus ?? 'local')
  const [webEnabled, setWebEnabled] = useState(true)

  useEffect(() => {
    let active = true
    void window.pa.web
      ?.getSettings?.()
      .then((settings) => {
        if (active) setWebEnabled(settings.enabled)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const toggleWebEnabled = async (): Promise<void> => {
    const next = !webEnabled
    setWebEnabled(next)
    try {
      const saved = await window.pa.web?.setSettings?.({ enabled: next })
      if (saved) {
        setWebEnabled(saved.enabled)
        useWeatherStore.getState().configure(saved)
      }
    } catch {
      setWebEnabled(!next)
    }
  }

  return (
    <>
      <section className="settings-card">
        <header className="settings-head">
          <h2>模型连接与密钥</h2>
          <p>文字、图片、语音可以分别接入不同的服务商，密钥用系统加密保存在本机。</p>
        </header>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>{aiStatusLabel(aiStatus)}</strong>
            <p>没有配置时，日程解析使用本机规则，不会联网。</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAiSettings}>
            管理连接
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>实时联网搜索与网页读取</strong>
            <p>遇到最新资料、攻略或网页链接时自动联网检索。关闭后也会暂停日程页的天气提醒。</p>
          </div>
          <Toggle on={webEnabled} label="切换实时联网搜索" onClick={() => void toggleWebEnabled()} />
        </div>
      </section>

      <LocalAiSection />

      <ConnectorsSection />
    </>
  )
}
