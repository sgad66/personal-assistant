import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { SafeStorage } from 'electron'

type Cipher = Pick<SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString' | 'getSelectedStorageBackend'>

function inside(base: string, file: string): boolean {
  const path = relative(base, file)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

// userData defaults to a shared Desktop folder, which may be backed up or in OneDrive.
// Use it only as a profile identifier, never as the location of a browser profile.
export function websiteDirectory(profile: string, project: string): string | undefined {
  try {
    const home = realpathSync(homedir())
    const root = process.platform === 'win32'
      ? realpathSync(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'))
      : join(home, '.local', 'state')
    const profileId = createHash('sha256').update(resolve(profile)).digest('hex').slice(0, 24)
    const dir = join(root, 'PersonalAssistant', 'website-sessions', profileId)
    const excluded = [project, process.env.OneDrive, process.env.OneDriveCommercial, process.env.OneDriveConsumer]
    if (!inside(home, dir) || dir.startsWith('\\\\') || excluded.some(path => path && inside(path, dir))) return
    return dir
  } catch {
    return undefined
  }
}

export class WebsiteVault {
  constructor(private readonly directory: string | undefined, private readonly cipher: Cipher) {}

  private path(key: string): string {
    if (!this.directory || !/^(?:sites|[a-f0-9-]{36})$/.test(key)) throw new Error('无效的本机存储位置')
    mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    if (relative(realpathSync(this.directory), this.directory)) throw new Error('本机存储目录被重定向')
    return join(this.directory, 'website-session-' + key + '.enc')
  }

  private available(): boolean {
    return this.cipher.isEncryptionAvailable() &&
      (process.platform !== 'linux' || !['basic_text', 'unknown'].includes(this.cipher.getSelectedStorageBackend()))
  }

  // A locked vault is distinct from an empty one. Never overwrite unreadable state.
  read(key: string): unknown {
    if (!this.directory || !existsSync(this.directory)) return undefined
    const path = this.path(key)
    if (!existsSync(path)) return undefined
    if (!this.available()) throw new Error('系统加密不可用')
    const record = JSON.parse(this.cipher.decryptString(readFileSync(path)))
    if (record.key !== key) throw new Error('本机记录不匹配')
    return record.data
  }

  write(key: string, data: unknown): boolean {
    let temp: string | undefined
    try {
      if (!this.available()) return false
      const bytes = this.cipher.encryptString(JSON.stringify({ key, data }))
      const path = this.path(key)
      temp = path + '.' + randomUUID() + '.tmp'
      writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 })
      renameSync(temp, path)
      return true
    } catch {
      if (temp) try { rmSync(temp, { force: true }) } catch { /* Already encrypted. */ }
      return false
    }
  }

  remove(key: string): void {
    if (this.directory && existsSync(this.directory)) rmSync(this.path(key), { force: true })
  }
}
