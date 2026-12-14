import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import QRCode from 'qrcode'
import type { SyncPairingChallengeView, SyncStateView } from '@shared/ipc-contracts'
import type { TrustedDeviceDto } from '@shared/sync/protocol'
import {
  buildWanPairingUri,
  generateWanPairCode,
  isValidWanPairCode,
  normalizeWanPairCode,
  type WanChatMessage
} from '@shared/sync/wan-protocol'
import type { AppContext } from '../app-context'
import { FileDeviceSecretVault, revokeDevice } from './device-registry'
import { MobileApi } from './mobile-api'
import { PairingService } from './pairing-service'
import { SyncRouter } from './router'
import { SyncServer } from './server'
import { SyncRepository } from './sync-repository'
import type { SyncRuntime } from './types'
import { WanRelayClient, type WanSocketLike } from './wan-relay'

const DEFAULT_SYNC_PORT = 38517

interface SyncSettingsFile {
  enabled: boolean
  port: number
  wanEnabled: boolean
  wanPairCode: string
  wanDeviceId: string
}

export interface SyncRuntimeOptions {
  readonly webSocketFactory?: (url: string, protocols?: string | string[]) => WanSocketLike
  readonly fetchImpl?: typeof fetch
  readonly reconnectDelayMs?: number
  readonly connectTimeoutMs?: number
}

function addressPriority(ip: string): number {
  if (ip.startsWith('192.168.')) return 0
  if (ip.startsWith('10.')) return 1
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2
  return 3
}

export function listLanAddresses(): string[] {
  const interfaces = networkInterfaces()
  const found: string[] = []
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address) {
        found.push(entry.address)
      }
    }
  }
  return Array.from(new Set(found)).sort((a, b) => addressPriority(a) - addressPriority(b) || a.localeCompare(b))
}

function readSyncSettings(filePath: string): SyncSettingsFile {
  const fallback = (): SyncSettingsFile => ({
    enabled: false,
    port: DEFAULT_SYNC_PORT,
    wanEnabled: false,
    wanPairCode: generateWanPairCode(),
    wanDeviceId: `pc_${randomUUID().slice(0, 12)}`
  })
  if (!existsSync(filePath)) return fallback()
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as Partial<SyncSettingsFile>
    const port =
      typeof raw.port === 'number' && Number.isInteger(raw.port) && raw.port > 0 && raw.port <= 65535
        ? raw.port
        : DEFAULT_SYNC_PORT
    const wanPairCode =
      typeof raw.wanPairCode === 'string' && isValidWanPairCode(raw.wanPairCode)
        ? normalizeWanPairCode(raw.wanPairCode)
        : generateWanPairCode()
    const wanDeviceId =
      typeof raw.wanDeviceId === 'string' && raw.wanDeviceId.trim().length > 0
        ? raw.wanDeviceId.trim()
        : `pc_${randomUUID().slice(0, 12)}`
    return {
      enabled: raw.enabled === true,
      port,
      wanEnabled: raw.wanEnabled === true,
      wanPairCode,
      wanDeviceId
    }
  } catch {
    return fallback()
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8')
  renameSync(tmp, filePath)
}

function readWanMessages(filePath: string): WanChatMessage[] {
  if (!existsSync(filePath)) return []
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is WanChatMessage =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as WanChatMessage).msgId === 'string' &&
        typeof (item as WanChatMessage).text === 'string'
    )
  } catch {
    return []
  }
}

function toDeviceDtos(repo: SyncRepository): TrustedDeviceDto[] {
  return repo
    .devicesOf()
    .filter((device) => device.status === 'trusted')
    .map((device) => ({
      deviceId: device.deviceId,
      name: device.name,
      platform: device.platform,
      pairedAt: device.pairedAt,
      ...(device.lastSeenAt !== undefined ? { lastSeenAt: device.lastSeenAt } : {}),
      ...(device.lastSyncAt !== undefined ? { lastSyncAt: device.lastSyncAt } : {}),
      status: device.status
    }))
}

export function createSyncRuntime(ctx: AppContext, userDataDir: string, options?: SyncRuntimeOptions): SyncRuntime {
  const settingsPath = join(userDataDir, 'sync-settings.json')
  const wanMessagesPath = join(userDataDir, 'wan-messages.json')
  let settings = readSyncSettings(settingsPath)
  writeJsonAtomic(settingsPath, settings)
  let lastError: string | undefined
  const listeners = new Set<(state: SyncStateView) => void>()
  let cachedQrCode: string | undefined
  let cachedQrDataUrl: string | undefined

  const repo = new SyncRepository(ctx.store, ctx.clock)
  const vault = new FileDeviceSecretVault(join(userDataDir, 'sync-secrets.json'), ctx.clock)
  const pairing = new PairingService({
    repo,
    vault,
    clock: ctx.clock,
    addresses: listLanAddresses
  })
  const mobileApi = new MobileApi(ctx)
  const router = new SyncRouter({
    enabled: () => settings.enabled,
    pairing,
    repo,
    vault,
    clock: ctx.clock,
    addresses: listLanAddresses,
    mobileApi
  })
  const server = new SyncServer({
    dispatcher: (request) => router.dispatch(request),
    authenticatedDeviceId: (headers) => {
      const result = router.authenticate(headers)
      return result.ok ? result.data.deviceId : undefined
    },
    clock: ctx.clock,
    ratePerMinute: 300,
    requestBytes: 16 * 1024 * 1024
  })

  const notifyListeners = (): void => {
    const view = currentState()
    for (const listener of listeners) {
      try {
        listener(view)
      } catch {
        // 忽略界面订阅者异常
      }
    }
  }

  const wanRelay = new WanRelayClient({
    deviceId: settings.wanDeviceId,
    deviceName: hostname() || 'Windows 电脑端',
    getRevision: () => ctx.store.revision,
    initialMessages: readWanMessages(wanMessagesPath),
    onMessagesChanged: (messages) => {
      try {
        writeJsonAtomic(wanMessagesPath, messages)
      } catch {
        // 忽略消息缓存写入失败
      }
    },
    onStateChanged: () => notifyListeners(),
    clock: ctx.clock,
    handleRpc: async (req) => {
      const response = await mobileApi.dispatch(
        {
          method: req.method,
          path: req.path,
          headers: {},
          body: req.body !== undefined ? Buffer.from(req.body, 'utf-8') : Buffer.alloc(0),
          remoteAddress: 'wan-relay'
        },
        `wan:${req.fromId}`
      )
      return { status: response.status, body: response.body }
    },
    ...(options?.webSocketFactory ? { webSocketFactory: options.webSocketFactory } : {}),
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options?.reconnectDelayMs !== undefined ? { reconnectDelayMs: options.reconnectDelayMs } : {}),
    ...(options?.connectTimeoutMs !== undefined ? { connectTimeoutMs: options.connectTimeoutMs } : {})
  })

  const ensureWanQr = async (): Promise<void> => {
    const code = settings.wanPairCode
    if (cachedQrCode === code && cachedQrDataUrl) return
    const uri = buildWanPairingUri(code, hostname() || '电脑端')
    try {
      cachedQrDataUrl = await QRCode.toDataURL(uri, { margin: 2, width: 220 })
      cachedQrCode = code
    } catch {
      cachedQrDataUrl = undefined
    }
  }

  const pushState = (reason: string): void => {
    void wanRelay.broadcastStatePush(ctx.store.revision, reason)
  }
  const onScheduleChanged = (): void => pushState('schedule')
  const onGoalChanged = (): void => pushState('goal')
  const onConversationChanged = (): void => pushState('conversation')
  const onMemoryChanged = (): void => pushState('memory')

  ctx.events.on('schedule-changed', onScheduleChanged)
  ctx.events.on('goal-changed', onGoalChanged)
  ctx.events.on('conversation-changed', onConversationChanged)
  ctx.events.on('memory-changed', onMemoryChanged)

  const startListening = async (): Promise<void> => {
    if (server.isListening) return
    lastError = undefined
    const preferred = settings.port || DEFAULT_SYNC_PORT
    try {
      await server.start({ port: preferred, host: '0.0.0.0' })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code === 'EADDRINUSE') {
        try {
          await server.start({ port: 0, host: '0.0.0.0' })
          return
        } catch (fallbackError) {
          lastError = fallbackError instanceof Error ? fallbackError.message : '局域网服务启动失败'
          throw fallbackError
        }
      }
      lastError = error instanceof Error ? error.message : '局域网服务启动失败'
      throw error
    }
  }

  function currentState(): SyncStateView {
    const pairingUri = buildWanPairingUri(settings.wanPairCode, hostname() || '电脑端')
    return {
      enabled: settings.enabled,
      port: server.address()?.port ?? (settings.enabled ? settings.port : 0),
      addresses: listLanAddresses(),
      devices: toDeviceDtos(repo),
      ...(lastError ? { lastError } : {}),
      wan: {
        enabled: settings.wanEnabled,
        pairCode: settings.wanPairCode,
        pairingUri,
        ...(cachedQrCode === settings.wanPairCode && cachedQrDataUrl ? { qrDataUrl: cachedQrDataUrl } : {}),
        status: settings.wanEnabled ? wanRelay.connectionStatus : 'disabled',
        ...(wanRelay.activeRelay ? { activeRelay: wanRelay.activeRelay } : {}),
        ...(wanRelay.error ? { lastError: wanRelay.error } : {}),
        peers: wanRelay.getPeers(),
        messages: wanRelay.getMessages()
      }
    }
  }

  return {
    init: async () => {
      if (settings.enabled) {
        try {
          await startListening()
        } catch {
          // lastError already captures the failure reason for UI state()
        }
      }
      if (settings.wanEnabled) {
        await ensureWanQr()
        wanRelay.start(settings.wanPairCode)
      }
    },

    state: () => currentState(),

    setEnabled: async (enabled: boolean) => {
      settings = { ...settings, enabled }
      writeJsonAtomic(settingsPath, settings)
      if (enabled) {
        try {
          await startListening()
        } catch {
          settings = { ...settings, enabled: false }
          writeJsonAtomic(settingsPath, settings)
        }
      } else {
        pairing.cancelPairing()
        lastError = undefined
        await server.stop()
      }
      return currentState()
    },

    beginPairing: async (): Promise<SyncPairingChallengeView> => {
      if (!settings.enabled || !server.isListening) {
        throw new Error('请先开启「局域网互通」')
      }
      const challenge = pairing.beginPairing()
      if (!challenge.ok) {
        if (challenge.error.code === 'E_M_DEVICE_LIMIT') {
          throw new Error('已达到最多 3 台设备上限，请先移除旧设备')
        }
        throw new Error('暂时无法生成配对码，请稍后重试')
      }
      const port = server.address()?.port ?? settings.port
      const addrs = listLanAddresses()
      const payload = `pa-sync://pair?h=${encodeURIComponent(addrs.join(','))}&p=${port}&c=${challenge.data.code}&n=${encodeURIComponent(hostname())}`
      const qrDataUrl = await QRCode.toDataURL(payload, { margin: 2, width: 260 })
      return {
        code: challenge.data.code,
        expiresAt: challenge.data.expiresAt,
        qrDataUrl,
        payload
      }
    },

    revoke: (deviceId: string) => {
      const state = repo.stateOf()
      const result = revokeDevice(state, deviceId)
      if (!result.ok) {
        throw new Error('未找到该设备')
      }
      const written = repo.updateSync((draft) => {
        draft.devices = result.data.devices
      })
      if (!written.ok) throw new Error('无法保存设备撤销状态')
      vault.remove(deviceId)
      return currentState()
    },

    setWanEnabled: async (enabled: boolean) => {
      settings = { ...settings, wanEnabled: enabled }
      writeJsonAtomic(settingsPath, settings)
      if (enabled) {
        await ensureWanQr()
        wanRelay.start(settings.wanPairCode)
      } else {
        wanRelay.stop()
      }
      return currentState()
    },

    rotateWanCode: async () => {
      const nextCode = generateWanPairCode()
      settings = { ...settings, wanPairCode: nextCode }
      writeJsonAtomic(settingsPath, settings)
      await ensureWanQr()
      wanRelay.updateCode(nextCode)
      return currentState()
    },

    setWanCode: async (rawCode: string) => {
      if (!isValidWanPairCode(rawCode)) {
        throw new Error('配对码需为 6 到 32 位字母或数字')
      }
      const nextCode = normalizeWanPairCode(rawCode)
      settings = { ...settings, wanPairCode: nextCode }
      writeJsonAtomic(settingsPath, settings)
      await ensureWanQr()
      wanRelay.updateCode(nextCode)
      return currentState()
    },

    sendWanMessage: async (text: string) => {
      await wanRelay.sendChat(text)
      return currentState()
    },

    onStateChanged: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    close: async () => {
      ctx.events.off('schedule-changed', onScheduleChanged)
      ctx.events.off('goal-changed', onGoalChanged)
      ctx.events.off('conversation-changed', onConversationChanged)
      ctx.events.off('memory-changed', onMemoryChanged)
      listeners.clear()
      wanRelay.stop()
      pairing.cancelPairing()
      await server.stop()
    }
  }
}
