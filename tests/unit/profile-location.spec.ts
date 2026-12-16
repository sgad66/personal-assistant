import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync,
  rmSync, symlinkSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ProfileLocation, profileBytes } from '@main/storage/profile-location'

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, copyFileSync: vi.fn(fs.copyFileSync) }
})

let root: string, project: string, home: string, legacy: string, parent: string
const create = () => new ProfileLocation(home, project)
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), '时屿 位置-'))
  project = join(root, 'project')
  home = join(root, '本机')
  legacy = join(root, '桌面', '个人助理共享', 'data')
  parent = join(root, '另一块磁盘')
  for (const path of [home, project, parent, legacy]) mkdirSync(path, { recursive: true })
  writeFileSync(join(legacy, 'data.json'), 'old')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('首次跨目录完整校验旧资料，保留原件，缓存与临时文件不复制，后续不重新导入', () => {
  for (const name of ['Local Storage', 'IndexedDB', 'screenshots', 'chat-media', 'Cache', 'media-temp']) {
    mkdirSync(join(legacy, name))
    writeFileSync(join(legacy, name, '内容'), name)
  }
  writeFileSync(join(legacy, 'social.sqlite'), 'social')
  const profile = create()
  profile.start(legacy)
  expect(profile.current.directory).toBe(join(home, 'data'))
  expect(profile.current.previous).toBe(legacy)
  expect(profile.current.identity).toBe(legacy)
  for (const name of ['Local Storage', 'IndexedDB', 'screenshots', 'chat-media']) {
    expect(readFileSync(join(home, 'data', name, '内容'), 'utf8')).toBe(name)
  }
  expect(readFileSync(join(home, 'data', 'social.sqlite'), 'utf8')).toBe('social')
  for (const name of ['Cache', 'media-temp']) expect(existsSync(join(home, 'data', name))).toBe(false)
  writeFileSync(join(home, 'data', 'data.json'), 'current')
  create().start(legacy)
  expect(readFileSync(join(legacy, 'data.json'), 'utf8')).toBe('old')
  expect(readFileSync(join(home, 'data', 'data.json'), 'utf8')).toBe('current')
})

it('校验发现目标字节变化时丢弃临时副本，重启仍使用原资料', async () => {
  const profile = create()
  profile.start(legacy)
  const target = profile.destination(parent)
  await profile.schedule(target)
  vi.mocked(copyFileSync).mockImplementationOnce((_source, dest) => writeFileSync(dest, 'bad'))
  const next = create()
  next.start()
  expect(next.current.failure).toContain('校验未通过')
  expect(readFileSync(join(next.current.directory, 'data.json'), 'utf8')).toBe('old')
  expect(readdirSync(parent)).toEqual([])
  const afterFailure = create()
  afterFailure.start()
  expect(afterFailure.current.directory).toBe(profile.defaultDir)
})

it('预建的空目录不会阻止旧资料迁入', () => {
  const profile = create()
  mkdirSync(profile.defaultDir)
  profile.start(legacy)
  expect(readFileSync(join(profile.defaultDir, 'data.json'), 'utf8')).toBe('old')
  expect(profile.current.previous).toBe(legacy)
})

it('显式隔离资料不读取旧目录、配置文件，也不启用迁移', () => {
  writeFileSync(join(home, 'profile-location.json'), 'bad')
  const isolated = new ProfileLocation(home, project, parent)
  isolated.start(legacy)
  expect(isolated.current.directory).toBe(parent)
  expect(() => isolated.destination(home)).toThrow('指定')
  expect(readdirSync(parent)).toEqual([])
  expect(() => create().start(legacy)).toThrow('配置')
})

it('已有的本机资料优先，允许取消，重启时迁移最后一次写入，跨启动保持同一资料', async () => {
  const profile = create()
  mkdirSync(profile.defaultDir)
  writeFileSync(join(profile.defaultDir, 'data.json'), 'new')
  profile.start(legacy)
  const target = profile.destination(parent)
  expect(await profileBytes(profile.defaultDir)).toBe(3)
  await profile.schedule(target)
  expect(existsSync(target)).toBe(false)
  profile.cancel()
  const reset = create()
  reset.start(legacy)
  expect(reset.current.directory).toBe(profile.defaultDir)
  await reset.schedule(target)
  writeFileSync(join(reset.current.directory, 'data.json'), 'update')
  const next = create()
  next.start(legacy)
  expect(next.current.directory).toBe(target)
  expect(next.current.identity).toBe(profile.defaultDir)
  expect(readFileSync(join(target, 'data.json'), 'utf8')).toBe('update')
  const third = create()
  third.start(legacy)
  expect(third.current).toEqual(next.current)
  renameSync(target, join(parent, 'offline'))
  expect(() => create().start(legacy)).toThrow('原资料目录不可用')
  expect(existsSync(target)).toBe(false)
  mkdirSync(target)
  expect(() => create().start(legacy)).toThrow('原资料目录不可用')
})

it('拒绝嵌套、程序与已占用的目录，在下次启动重新检查目标，冲突时原资料不变', async () => {
  const profile = create()
  profile.start(legacy)
  for (const unsafe of [project, home, profile.current.directory, 'relative']) {
    expect(() => profile.destination(unsafe)).toThrow()
  }
  const target = profile.destination(parent)
  await profile.schedule(target)
  mkdirSync(target)
  writeFileSync(join(target, 'data.json'), 'do not overwrite')
  const next = create()
  next.start()
  expect(next.current.directory).toBe(profile.defaultDir)
  expect(next.current.failure).toContain('迁移失败')
  expect(next.current.pending).toBeUndefined()
  expect(readFileSync(join(target, 'data.json'), 'utf8')).toBe('do not overwrite')
  expect(() => next.destination(parent)).toThrow('已有')
})

it('拒绝复制目录联接，源文件保留且不会切换到未完成的目录', async () => {
  const profile = create()
  profile.start(legacy)
  const target = profile.destination(parent)
  symlinkSync(project, join(profile.current.directory, 'link'), 'junction')
  writeFileSync(join(project, 'private'), 'skip')
  await profile.schedule(target)
  const next = create()
  next.start()
  expect(next.current.failure).toContain('联接')
  expect(next.current.directory).toBe(profile.defaultDir)
  expect(readdirSync(parent)).toEqual([])
  expect(readFileSync(join(project, 'private'), 'utf8')).toBe('skip')
})
