import React, { useEffect, useState } from 'react'
import type { SyncPairingChallengeView, SyncStateView } from '@shared/ipc-contracts'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import Toggle from './Toggle'

export default function DeviceSyncSettings(): React.ReactElement {
  const [syncState, setSyncState] = useState<SyncStateView | undefined>(undefined)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncError, setSyncError] = useState<string | undefined>(undefined)
  const [pairing, setPairing] = useState<SyncPairingChallengeView | undefined>(undefined)
  const [pairNow, setPairNow] = useState(() => Date.now())

  useEffect(() => {
    let active = true
    void window.pa.sync
      .getState()
      .then((state) => {
        if (active) setSyncState(state)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!pairing) return undefined
    const timer = window.setInterval(() => {
      const now = Date.now()
      setPairNow(now)
      if (now >= pairing.expiresAt) {
        setPairing(undefined)
        void window.pa.sync
          .getState()
          .then(setSyncState)
          .catch(() => {})
      }
    }, 1_000)
    return () => window.clearInterval(timer)
  }, [pairing])

  const toggleSync = async (): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError(undefined)
    try {
      const next = await window.pa.sync.setEnabled(!(syncState?.enabled ?? false))
      setSyncState(next)
      if (!next.enabled) setPairing(undefined)
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '切换手机互通失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const startPairing = async (): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError(undefined)
    try {
      const challenge = await window.pa.sync.beginPairing()
      setPairNow(Date.now())
      setPairing(challenge)
      setSyncState(await window.pa.sync.getState())
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '生成配对码失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const revokePairedDevice = async (deviceId: string): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError(undefined)
    try {
      setSyncState(await window.pa.sync.revokeDevice(deviceId))
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '移除设备失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const pairRemainingSec = pairing ? Math.max(0, Math.ceil((pairing.expiresAt - pairNow) / 1000)) : 0
  const pairCountdown = `${Math.floor(pairRemainingSec / 60)}:${String(pairRemainingSec % 60).padStart(2, '0')}`

  return (
    <section className="settings-card">
      <header className="settings-head">
        <h2>手机互通</h2>
        <p>在同一局域网内，让安卓端实时同步日程、对话、目标与记忆。</p>
      </header>
      <div className="settings-row">
        <div className="settings-row-copy">
          <strong>开启局域网互通</strong>
          <p>
            {syncState?.enabled
              ? syncState.addresses.length > 0
                ? `正在监听 ${syncState.addresses[0]}:${syncState.port}（共 ${syncState.addresses.length} 个地址）`
                : `正在监听端口 ${syncState.port}`
              : '关闭时不会开放局域网端口。'}
          </p>
        </div>
        <Toggle on={syncState?.enabled ?? false} label="切换手机互通" onClick={() => void toggleSync()} />
      </div>

      {(syncError ?? syncState?.lastError) && (
        <p className="settings-note is-danger">{syncError ?? syncState?.lastError}</p>
      )}

      {syncState?.enabled && (
        <>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>添加手机</strong>
              <p>在安卓端打开「AI 日程助手」扫描二维码，或输入 6 位配对码。</p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={syncBusy}
              onClick={() => void startPairing()}
            >
              {pairing ? '刷新配对码' : '添加手机'}
            </button>
          </div>

          {pairing && (
            <div className="sync-pair-card">
              <img className="sync-qr-img" src={pairing.qrDataUrl} alt="手机配对二维码" />
              <div className="sync-pair-meta">
                <span className="eyebrow">PAIRING CODE · {pairCountdown}</span>
                <strong className="sync-pair-code">{pairing.code}</strong>
                <p className="settings-note">
                  地址：{syncState.addresses[0] ?? '127.0.0.1'}:{syncState.port}
                </p>
              </div>
            </div>
          )}

          {syncState.devices.length > 0 && (
            <ul className="sync-device-list" aria-label="已配对手机">
              {syncState.devices.map((device) => (
                <li key={device.deviceId} className="sync-device-item">
                  <div className="sync-device-copy">
                    <strong>{device.name}</strong>
                    <span>
                      {device.lastSeenAt
                        ? `最近在线 ${formatDateLabel(device.lastSeenAt)} ${formatTime(device.lastSeenAt)}`
                        : `配对于 ${formatDateLabel(device.pairedAt)} ${formatTime(device.pairedAt)}`}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm is-danger-text"
                    disabled={syncBusy}
                    onClick={() => void revokePairedDevice(device.deviceId)}
                  >
                    移除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <p className="settings-note">需与手机连同一 Wi-Fi；首次开启 Windows 可能弹出防火墙提示，请允许『专用网络』。</p>
    </section>
  )
}
