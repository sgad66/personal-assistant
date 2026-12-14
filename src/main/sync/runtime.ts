import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import QRCode from 'qrcode'
import type { SyncPairingChallengeView, SyncStateView } from '@shared/ipc-contracts'
import type { TrustedDeviceDto } from '@shared/sync/protocol'
import type { AppContext } from '../app-context'
import { FileDeviceSecretVault, revokeDevice } from './device-registry'
import { MobileApi } from './mobile-api'
import { PairingService } from './pairing-service'
import { SyncRouter } from './router'
import { SyncServer } from './server'
import { SyncRepository } from './sync-repository'
import type { SyncRuntime } from './types'

const DEFAULT_SYNC_PORT = 38517

interface SyncSettingsFile {
  enabled: boolean
  port: number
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
  if (!existsSync(filePath)) return { enabled: false, port: DEFAULT_SYNC_PORT }
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as Partial<SyncSettingsFile>
    const port =
      typeof raw.port === 'number' && Number.isInteger(raw.port) && raw.port > 0 && raw.port <= 65535
        ? raw.port
        : DEFAULT_SYNC_PORT
    return {
      enabled: raw.enabled === true,
      port
    }
  } catch {
    return { enabled: false, port: DEFAULT_SYNC_PORT }
  }
}

function writeSyncSettings(filePath: string, settings: SyncSettingsFile): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp`
  writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf-8')
  renameSync(tmp, filePath)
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

export function createSyncRuntime(ctx: AppContext, userDataDir: string, records?: import('@shared/record-sync').RecordExchange): SyncRuntime {
  const settingsPath = join(userDataDir, 'sync-settings.json')
  let settings = readSyncSettings(settingsPath)
  let lastError: string | undefined

  const repo = new SyncRepository(ctx.store, ctx.clock)
  const vault = new FileDeviceSecretVault(join(userDataDir, 'sync-secrets.json'), ctx.clock)
  const pairing = new PairingService({
    repo,
    vault,
    clock: ctx.clock,
    addresses: listLanAddresses
  })
  const mobileApi = new MobileApi(ctx, records)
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

  const currentState = (): SyncStateView => ({
    enabled: settings.enabled,
    port: server.address()?.port ?? (settings.enabled ? settings.port : 0),
    addresses: listLanAddresses(),
    devices: toDeviceDtos(repo),
    ...(lastError ? { lastError } : {})
  })

  return {
    init: async () => {
      if (!settings.enabled) return
      try {
        await startListening()
      } catch {
        // lastError already captures the failure reason for UI state()
      }
    },

    state: () => currentState(),

    setEnabled: async (enabled: boolean) => {
      settings = { ...settings, enabled }
      writeSyncSettings(settingsPath, settings)
      if (enabled) {
        try {
          await startListening()
        } catch {
          settings = { ...settings, enabled: false }
          writeSyncSettings(settingsPath, settings)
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
        throw new Error('请先开启「手机互通」')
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

    close: async () => {
      pairing.cancelPairing()
      await server.stop()
    }
  }
}
