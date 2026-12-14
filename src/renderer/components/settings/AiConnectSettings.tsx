import React, { useEffect, useState } from 'react'
import { useWeatherStore } from '../../stores/weather-store'
import { useAppStore } from '../../stores/app-store'
import { aiStatusLabel } from '../../ui-text'
import { sourceDisplayNameOf } from '@shared/ai/failure-text'
import { AI_CHANNELS } from '@shared/ai/preset-catalog'
import LocalAiSection from '../LocalAiSection'
import ConnectorsSection from '../ConnectorsSection'
import Toggle from './Toggle'

interface AiConnectSettingsProps {
  readonly onOpenAiSettings: () => void
}

export default function AiConnectSettings({ onOpenAiSettings }: AiConnectSettingsProps): React.ReactElement {
  const aiStatus = useAppStore((state) => state.home?.aiStatus ?? 'local')
  const bindings = useAppStore(state => state.home?.aiBindings)
  const sandbox = useAppStore(state => state.home?.privacySandbox)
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
          <p>三个通道可分别选择服务商，修改密钥、查看模型和测试连接。</p>
        </header>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>{bindings ? AI_CHANNELS.map((channel, index) => {
              const binding = bindings[channel]
              const local = aiStatus === 'local' || binding.endpoint === 'local' || (sandbox && channel !== 'text')
              return ['文字', '图片', '语音'][index] + ' · ' + (local ? '本机' : sourceDisplayNameOf(binding.presetId))
            }).join('　') : aiStatusLabel(aiStatus)}</strong>
            <p>{sandbox ? '隐私沙盒已开启，日常图片和录音在本机处理。' : '隐私沙盒已关闭，云端服务可收到原始内容。'}</p>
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
