import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SecretBox } from './connector-service'

export interface WeReadSession {
  vid: string
  accessToken: string
  skey: string
  deviceId: string
}

// Only accept the system-encrypted format. Other connectors also support a base64 fallback.
export class WeReadSessionStore {
  private readonly path: string

  constructor(private readonly dir: string, private readonly box: SecretBox) {
    this.path = join(dir, 'weread-session.enc')
  }

  load(): WeReadSession | undefined {
    try {
      const sealed = readFileSync(this.path, 'utf8')
      if (!sealed.startsWith('sys:')) return
      const plain = this.box.open(sealed)
      if (!plain) return
      const { vid, accessToken, skey, deviceId } = JSON.parse(plain)
      if (![vid, accessToken, skey, deviceId].every(value => typeof value === 'string' && value.length > 0)) return
      return { vid, accessToken, skey, deviceId }
    } catch {
      // A transient decryption failure must not erase a previously saved session.
      return
    }
  }

  save(session: WeReadSession): boolean {
    const temp = this.path + '.tmp'
    try {
      const sealed = this.box.seal(JSON.stringify(session))
      if (!sealed.startsWith('sys:')) return false
      mkdirSync(this.dir, { recursive: true })
      writeFileSync(temp, sealed, { mode: 0o600 })
      renameSync(temp, this.path)
      return true
    } catch {
      try { rmSync(temp, { force: true }) } catch { /* Keep the live session usable. */ }
      return false
    }
  }

  clear(): void {
    rmSync(this.path, { force: true })
  }
}
