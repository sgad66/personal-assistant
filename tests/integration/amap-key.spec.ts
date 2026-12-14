import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerTravelHandlers } from '@main/ipc/travel'
import type { AppContext } from '@main/app-context'
import { IPC_CHANNELS as channels } from '@shared/ipc-contracts'

const ipc = new Map<string, (...args: unknown[]) => unknown>()
let dir: string
const available = vi.fn(() => true)
vi.mock('electron', () => ({
  app: { getPath: () => dir },
  ipcMain: { handle: (name: string, fn: (...args: unknown[]) => unknown) => ipc.set(name, fn) },
  safeStorage: {
    isEncryptionAvailable: () => available(),
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from('sealed-' + value),
    decryptString: (sealed: Buffer) => {
      if (!sealed.toString().startsWith('sealed-')) throw new Error('private decryption error')
      return sealed.toString().slice(7)
    }
  }
}))

const status = () => ipc.get(channels.amapKeyStatus)!({})
const save = (value: unknown) => ipc.get(channels.setAmapKey)!({}, value)
const route = () => ipc.get(channels.travelRoute)!({}, { city: '城', origin: '宿舍', destination: '校门', places: [] })
const request = vi.fn(async (_url: URL) => Response.json({ status: '0', infocode: '10009', info: 'private API error' }))
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pa-amap-'))
  vi.stubEnv('PA_AMAP_KEY', '  ')
  vi.stubGlobal('fetch', request.mockClear())
  available.mockReturnValue(true)
  registerTravelHandlers({} as AppContext)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

it('uses only the selected key on explicit queries and never sends the key back to the renderer', async () => {
  expect(status()).toEqual({ source: 'none', canSave: true })
  await expect(route()).rejects.toThrow('未配置')
  vi.stubEnv('PA_AMAP_KEY', ' env-example ')
  expect(status()).toEqual({ source: 'environment', canSave: true })
  expect(save(' first-example ')).toEqual({ source: 'local', canSave: true })
  expect(readFileSync(join(dir, 'amap-key.enc'), 'utf8')).toBe(Buffer.from('sealed-first-example').toString('base64'))
  expect(save('next-example')).toEqual({ source: 'local', canSave: true })
  for (const bad of ['', '  ', 'a b', 'x'.repeat(129), 1, undefined]) expect(() => save(bad)).toThrow('Web 服务')
  expect(request).not.toHaveBeenCalled()
  await expect(route()).rejects.toThrow(/^高德 Key 无效或平台不匹配，请更换为有效的 Web 服务 Key。$/)
  expect(request.mock.calls[0][0].searchParams.get('key')).toBe('next-example')
  expect(save(null)).toEqual({ source: 'environment', canSave: true })
  expect(existsSync(join(dir, 'amap-key.enc'))).toBe(false)
  await expect(route()).rejects.toThrow('Web 服务')
  expect(request.mock.calls[1][0].searchParams.get('key')).toBe('env-example')
})

it('refuses plaintext storage and blocks requests with an unreadable local key', () => {
  available.mockReturnValue(false)
  expect(status()).toEqual({ source: 'none', canSave: false })
  expect(() => save('local-example')).toThrow('系统加密不可用')
  expect(existsSync(join(dir, 'amap-key.enc'))).toBe(false)
  available.mockReturnValue(true)
  vi.stubEnv('PA_AMAP_KEY', 'environment')
  writeFileSync(join(dir, 'amap-key.enc'), 'corrupt')
  expect(status()).toEqual({ source: 'unreadable', canSave: true })
  expect(() => route()).toThrow('无法读取本机保存的高德 Key')
  expect(request).not.toHaveBeenCalled()
  expect(save('fresh-example')).toEqual({ source: 'local', canSave: true })
  available.mockReturnValue(false)
  expect(save(null)).toEqual({ source: 'environment', canSave: false })
})
