import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, readdirSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, statfsSync, writeFileSync
} from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { hasProfile, transient } from '../shared-storage'

const marker = '.shiyu-profile-id'
const occupied = '目标位置已有同名文件或资料，请选择其他文件夹。'
const unavailable = '原资料目录不可用，请连接原磁盘并检查目录权限后重新启动。'
const invalid = '资料位置配置无法读取，请检查 profile-location.json，避免误用其他资料。'

interface Location {
  directory: string
  // The website vault stays outside the profile. Keep its original per-profile identity.
  identity: string
  id?: string
  pending?: string
  previous?: string
  failure?: string
}

function contains(root: string, file: string): boolean {
  const rel = relative(root, file)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

function local(path: unknown): path is string {
  return typeof path === 'string' && isAbsolute(path) && !path.startsWith('\\\\') && !path.startsWith('//')
}

function realDirectory(path: string): string {
  const stat = lstatSync(path)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('请选择本机的普通文件夹。')
  return realpathSync.native(path)
}

function digest(file: string): string {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(256 * 1024)
  const fd = openSync(file, 'r')
  try {
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null)
      if (!n) return hash.digest('hex')
      hash.update(buffer.subarray(0, n))
    }
  } finally { closeSync(fd) }
}

// Only run before Electron opens the profile. Copy application data, including IndexedDB,
// localStorage, Local State and SQLite journals. Never follow junctions into another directory.
function copyVerified(source: string, stage: string): void {
  function copy(from: string, to: string): void {
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      const name = entry.name
      if ((from === source && (transient.has(name) || name === marker || name.startsWith('Singleton'))) ||
          name === 'LOCK' || name.endsWith('.tmp')) continue
      const src = join(from, name)
      const dest = join(to, name)
      if (entry.isSymbolicLink()) throw new Error('资料中含有目录联接或符号链接，已停止迁移。')
      if (entry.isDirectory()) {
        mkdirSync(dest)
        copy(src, dest)
      } else if (entry.isFile()) {
        copyFileSync(src, dest, constants.COPYFILE_EXCL)
        if (digest(src) !== digest(dest)) throw new Error('文件校验未通过。')
      } else throw new Error('资料中存在无法复制的特殊文件。')
    }
  }
  copy(source, stage)
}

export async function profileBytes(root: string): Promise<number> {
  let bytes = 0
  async function scan(dir: string): Promise<void> {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, item.name)
      try {
        if (item.isDirectory()) await scan(path)
        else if (item.isFile()) bytes += (await lstat(path)).size
      } catch (error) {
        // Temporary Chromium files can disappear during a scan.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }
  await scan(root)
  return bytes
}

export class ProfileLocation {
  private readonly config: string
  private location: Location
  readonly defaultDir: string
  readonly fixed: boolean

  constructor(private readonly home: string, private readonly project: string, override?: string) {
    this.config = join(home, 'profile-location.json')
    this.defaultDir = join(home, 'data')
    this.fixed = !!override
    const directory = override || this.defaultDir
    this.location = { directory, identity: directory }
  }

  get current(): Readonly<Location> { return this.location }

  private save(next: Location): void {
    const tmp = this.config + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(tmp, JSON.stringify(next), { flag: 'wx', mode: 0o600, flush: true })
      renameSync(tmp, this.config)
      this.location = next
    } finally { rmSync(tmp, { force: true }) }
  }

  // The launcher keeps using the same home and lock even after a change of data volume.
  start(legacy?: string): void {
    if (this.fixed) return
    if (existsSync(this.config)) {
      try {
        const data: Location = JSON.parse(readFileSync(this.config, 'utf8'))
        if (!local(data.directory) || !local(data.identity) || (data.pending && !local(data.pending)) ||
            (data.id && typeof data.id !== 'string')) throw new Error()
        this.location = data
      } catch { throw new Error(invalid) }
      try {
        realDirectory(this.location.directory)
        if (this.location.id
          ? readFileSync(join(this.location.directory, marker), 'utf8') !== this.location.id
          : !hasProfile(this.location.directory)) throw new Error()
      } catch { throw new Error(unavailable) }
    } else if (legacy && hasProfile(legacy) && !hasProfile(this.defaultDir)) {
      // A launcher can pre-create an empty data directory. Never merge two accounts.
      if (existsSync(this.defaultDir)) {
        realDirectory(this.defaultDir)
        if (readdirSync(this.defaultDir).length) return
        rmdirSync(this.defaultDir)
      }
      this.location = { directory: legacy, identity: legacy, pending: this.defaultDir }
    }
    if (!this.location.pending) return
    const { directory, identity, pending, previous, id } = this.location
    try {
      this.migrate(pending)
    } catch (err) {
      const failure = (err as NodeJS.ErrnoException).code === 'ENOSPC' ? '目标磁盘空间不足。'
        : err instanceof Error && !('code' in err) ? err.message : '请检查磁盘、可用空间和文件权限。'
      const fallback = { directory, identity, previous, id, failure: '迁移失败，仍使用原位置。' + failure }
      this.location = fallback
      // A full disk may also prevent cancelling the pending request. Never switch on failure.
      try { this.save(fallback) } catch { /* The original profile is still authoritative. */ }
    }
  }

  destination(parent: string): string {
    if (!local(parent)) throw new Error('请选择本机磁盘上的文件夹。')
    const target = join(realDirectory(parent), '时屿资料')
    this.checkTarget(target)
    return target
  }

  private checkTarget(target: string): void {
    if (this.fixed) throw new Error('启动时已指定资料目录，无法从设置更改。')
    if (!local(target)) throw new Error('请选择本机磁盘上的文件夹。')
    const parent = realDirectory(dirname(target))
    if (!local(parent) || relative(parent, dirname(target)) ||
        (target !== this.defaultDir && target !== join(parent, '时屿资料'))) {
      throw new Error('目标位置已变化，请重新选择。')
    }
    if (contains(realDirectory(this.current.directory), target) ||
        contains(realpathSync.native(this.project), target) ||
        (target !== this.defaultDir && contains(realDirectory(this.home), target))) {
      throw new Error('请在当前资料、程序和运行环境目录之外选择文件夹。')
    }
    if (lstatSync(target, { throwIfNoEntry: false })) throw new Error(occupied)
  }

  async schedule(target: string): Promise<void> {
    this.checkTarget(target)
    const bytes = await profileBytes(this.current.directory)
    const disk = statfsSync(dirname(target))
    if (disk.bavail * disk.bsize < bytes) throw new Error('目标磁盘空间不足，请选择其他磁盘。')
    this.save({ ...this.location, pending: target, failure: undefined })
  }

  cancel(): void {
    if (!this.fixed && this.location.pending) this.save({ ...this.location, pending: undefined })
  }

  private migrate(target: string): void {
    this.checkTarget(target)
    const { directory, identity } = this.current
    const stage = mkdtempSync(join(dirname(target), '.shiyu-move-'))
    let published = false
    try {
      copyVerified(directory, stage)
      const id = randomUUID()
      writeFileSync(join(stage, marker), id, { flag: 'wx' })
      this.checkTarget(target)
      renameSync(stage, target)
      published = true
      // Switch only after every file has been checked and the complete folder is visible.
      try {
        this.save({ directory: target, identity, previous: directory, id })
      } catch (error) {
        // A configuration write can fail even when the destination volume has space.
        // Withdraw only our own newly published copy, never someone else's directory.
        if (readFileSync(join(target, marker), 'utf8') === id) {
          renameSync(target, stage)
          published = false
        }
        throw error
      }
    } finally {
      if (!published) rmSync(stage, { recursive: true, force: true })
    }
  }
}
