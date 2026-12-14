import { app, safeStorage } from 'electron'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { AmapKeyStatus } from '@shared/context/travel'
import { atomicWrite } from '../temp-file-manager'

const keyFile = () => join(app.getPath('userData'), 'amap-key.enc')

function canEncrypt(): boolean {
  try {
    return safeStorage.isEncryptionAvailable() &&
      (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  } catch { return false }
}

// Only a missing file opts into the environment fallback. Never silently
// switch credentials when the saved one cannot be opened.
function resolveKey(): { source: AmapKeyStatus['source']; key?: string } {
  let sealed: string
  try {
    sealed = readFileSync(keyFile(), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return { source: 'unreadable' }
    const key = process.env.PA_AMAP_KEY?.trim()
    return key ? { source: 'environment', key } : { source: 'none' }
  }
  try {
    if (canEncrypt()) {
      const key = safeStorage.decryptString(Buffer.from(sealed, 'base64')).trim()
      if (key) return { source: 'local', key }
    }
  } catch { /* Do not expose decryption errors over IPC. */ }
  return { source: 'unreadable' }
}

export function amapKeyStatus(): AmapKeyStatus {
  return { source: resolveKey().source, canSave: canEncrypt() }
}

export function readAmapKey(): string | undefined {
  const { source, key } = resolveKey()
  if (source === 'unreadable') throw new Error('无法读取本机保存的高德 Key，请重新保存或移除。')
  return key
}

export function setAmapKey(key: string | null): AmapKeyStatus {
  if (key !== null && !canEncrypt()) throw new Error('系统加密不可用，无法保存高德 Key。')
  try {
    if (key === null) rmSync(keyFile(), { force: true })
    else atomicWrite(keyFile(), safeStorage.encryptString(key).toString('base64'))
  } catch {
    throw new Error(key === null ? '移除高德 Key 失败，请重试。' : '加密保存高德 Key 失败，请重试。')
  }
  return amapKeyStatus()
}
