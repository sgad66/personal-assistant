import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const transient = new Set([
  'Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'blob_storage',
  'Session Storage', 'Shared Dictionary', 'lockfile', 'DevToolsActivePort', 'logs', 'media-temp', 'models'
])

// Preserve an existing profile without copying it. A fresh installation doesn't add a data folder to the desktop.
export function sharedHome(desktop: string, installedLocalAppData?: string): string {
  const existing = join(desktop, '个人助理共享')
  if (!installedLocalAppData) return existing
  const installed = join(installedLocalAppData, '时屿数据')
  if (existsSync(join(installed, 'data'))) return installed
  return existsSync(join(existing, 'data')) ? existing : installed
}

// Import one whole profile. Never mix a second identity into a SQLite database,
// replay deleted records on the next launch, or follow links outside the profile.
export function importProfile(target: string, candidates: readonly string[]): void {
  const marker = join(target, '.profile-imported')
  if (existsSync(marker)) return
  const source = candidates.find(dir => resolve(dir) !== resolve(target) &&
    ['data.json', 'social.sqlite', 'ai-config.json', 'Local Storage'].some(name => existsSync(join(dir, name))))
  mkdirSync(target, { recursive: true })
  if (source) copyMissing(source, target, true)
  writeFileSync(marker, '1')
}

export function copyMissing(source: string, target: string, profile = false): void {
  if (lstatSync(source).isSymbolicLink()) return
  mkdirSync(target, { recursive: true })
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const name = entry.name
    if (entry.isSymbolicLink() || (profile && transient.has(name)) || name.endsWith('.tmp') || name === 'LOCK') continue
    const from = join(source, name)
    const to = join(target, name)
    if (entry.isDirectory()) {
      if (!existsSync(to) || (lstatSync(to).isDirectory() && !lstatSync(to).isSymbolicLink())) copyMissing(from, to)
    } else if (entry.isFile() && !existsSync(to)) {
      const temp = to + '.' + process.pid + '.tmp'
      copyFileSync(from, temp)
      renameSync(temp, to)
    }
  }
}
