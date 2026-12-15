import React, { useEffect, useState } from 'react'
import { UI_TEXT } from '@shared/message-catalog'
import type { SyncPairingChallengeView, SyncStateView } from '@shared/ipc-contracts'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import Toggle from './Toggle'

function wanStatusLabel(status?: string): string {
  switch (status) {
    case 'connected':
      return '已跨网连接'
    case 'connecting':
      return '正在连接中继…'
    case 'reconnecting':
      return '正在重连中继…'
    case 'error':
      return '连接异常'
    default:
      return '未开启'
  }
}

export default function DeviceSyncSettings(): React.ReactElement {
  const [syncState, setSyncState] = useState<SyncStateView | undefined>(undefined)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncError, setSyncError] = useState<string | undefined>(undefined)
  const [pairing, setPairing] = useState<SyncPairingChallengeView | undefined>(undefined)
  const [pairNow, setPairNow] = useState(() => Date.now())
  const [customCode, setCustomCode] = useState('')
  const [wanDraft, setWanDraft] = useState('')
  const [wanError, setWanError] = useState<string | undefined>(undefined)

  useEffect(() => {
    let active = true
    void window.pa.sync
      .getState()
      .then((state) => {
        if (active) setSyncState(state)
      })
      .catch(() => {})
    const unsubscribe = window.pa.sync.onChanged?.((next) => {
      if (active) setSyncState(next)
    })
    return () => {
      active = false
      unsubscribe?.()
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

  const toggleWan = async (): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setWanError(undefined)
    try {
      setSyncState(await window.pa.sync.setWanEnabled(!(syncState?.wan?.enabled ?? false)))
    } catch (error) {
      setWanError(error instanceof Error ? error.message : '切换跨网互联失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const rotateWan = async (): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setWanError(undefined)
    try {
      setSyncState(await window.pa.sync.rotateWanCode())
      setCustomCode('')
    } catch (error) {
      setWanError(error instanceof Error ? error.message : '更换配对码失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const applyCustomCode = async (): Promise<void> => {
    const trimmed = customCode.trim()
    if (!trimmed || syncBusy) return
    setSyncBusy(true)
    setWanError(undefined)
    try {
      setSyncState(await window.pa.sync.setWanCode(trimmed))
      setCustomCode('')
    } catch (error) {
      setWanError(error instanceof Error ? error.message : '设置配对码失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const sendWanText = async (): Promise<void> => {
    const trimmed = wanDraft.trim()
    if (!trimmed || syncBusy) return
    setSyncBusy(true)
    setWanError(undefined)
    try {
      setSyncState(await window.pa.sync.sendWanMessage(trimmed))
      setWanDraft('')
    } catch (error) {
      setWanError(error instanceof Error ? error.message : '发送消息失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const pairRemainingSec = pairing ? Math.max(0, Math.ceil((pairing.expiresAt - pairNow) / 1000)) : 0
  const pairCountdown = `${Math.floor(pairRemainingSec / 60)}:${String(pairRemainingSec % 60).padStart(2, '0')}`
  const wan = syncState?.wan

  return (
    <>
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
                <p>在安卓端打开「{UI_TEXT.appName}」扫描二维码，或输入 6 位配对码。</p>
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
                  <span className="pair-countdown">配对码 · {pairCountdown}</span>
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

      <section className="settings-card">
        <header className="settings-head">
          <h2>跨网互联（异网可用 · 端到端加密）</h2>
          <p>手机使用 4G/5G 与电脑不在同一局域网时，通过配对码派生密钥加密互通消息、日程与目标。</p>
        </header>

        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>开启跨网加密互通</strong>
            <p>
              {wan?.enabled
                ? `${wanStatusLabel(wan.status)}${wan.activeRelay ? ` · ${wan.activeRelay}` : ''}${wan.peers.length > 0 ? ` · 在线设备 ${wan.peers.length} 台` : ''}`
                : '关闭时不会连接公网加密中继。'}
            </p>
          </div>
          <Toggle on={wan?.enabled ?? false} label="切换跨网互联" onClick={() => void toggleWan()} />
        </div>

        {(wanError ?? wan?.lastError) && (
          <p className="settings-note is-danger">{wanError ?? wan?.lastError}</p>
        )}

        {wan?.enabled && (
          <>
            <div className="sync-pair-card">
              {wan.qrDataUrl && (
                <img className="sync-qr-img" src={wan.qrDataUrl} alt="跨网配对二维码" />
              )}
              <div className="sync-pair-meta">
                <span className="pair-countdown">跨网配对码（端到端加密）</span>
                <strong className="sync-pair-code">{wan.pairCode}</strong>
                <div className="wan-code-actions">
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    disabled={syncBusy}
                    onClick={() => void rotateWan()}
                  >
                    换一个配对码
                  </button>
                  <input
                    type="text"
                    className="wan-code-input"
                    value={customCode}
                    maxLength={32}
                    placeholder="或输入自定义口令"
                    aria-label="自定义跨网配对码"
                    onChange={(e) => setCustomCode(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void applyCustomCode()
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={syncBusy || !customCode.trim()}
                    onClick={() => void applyCustomCode()}
                  >
                    应用
                  </button>
                </div>
              </div>
            </div>

            {wan.peers.length > 0 && (
              <ul className="sync-device-list" aria-label="跨网在线设备">
                {wan.peers.map((peer) => (
                  <li key={peer.deviceId} className="sync-device-item">
                    <div className="sync-device-copy">
                      <strong>{peer.name}</strong>
                      <span>
                        {peer.role === 'android' ? '安卓端' : '桌面端'} · 最近心跳 {formatTime(peer.lastSeenAt)}
                      </span>
                    </div>
                    <span className="wan-online-pill">在线</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="wan-chat-box">
              <div className="wan-chat-head">
                <strong>与手机互通消息</strong>
                <span>{wan.messages.length} 条记录</span>
              </div>
              <div className="wan-chat-list" aria-label="跨网消息记录">
                {wan.messages.length === 0 ? (
                  <p className="settings-note">手机连接同一配对码后，双方消息与日程变更将在此实时同步。</p>
                ) : (
                  wan.messages.slice(-20).map((msg) => (
                    <div
                      key={msg.msgId}
                      className={`wan-chat-item ${msg.fromRole === 'desktop' ? 'is-self' : 'is-peer'}`}
                    >
                      <div className="wan-chat-meta">
                        <span>{msg.fromRole === 'desktop' ? '电脑端' : msg.fromName}</span>
                        <span>
                          {formatTime(msg.sentAt)}
                          {msg.fromRole === 'desktop' ? (msg.delivered ? ' ✓ 已送达' : ' · 已发送') : ''}
                        </span>
                      </div>
                      <p>{msg.text}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="wan-chat-compose">
                <input
                  type="text"
                  value={wanDraft}
                  placeholder="发消息给异网手机（如：今晚 8 点记得核对实验报告）"
                  aria-label="发送跨网消息给手机"
                  onChange={(e) => setWanDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void sendWanText()
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={syncBusy || !wanDraft.trim()}
                  onClick={() => void sendWanText()}
                >
                  发送
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  )
}
