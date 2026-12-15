import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importProfile, sharedHome } from '../../src/main/shared-storage'

const { prepareSharedHome, useSharedHome } = require(resolve(__dirname, '../../scripts/launcher/lib/shared-home.cjs'))
const { inspectPackages, REQUIRED_DEPS } = require(resolve(__dirname, '../../scripts/launcher/lib/env-probe.cjs'))
let dir: string
let first: string
let second: string
let home: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), '助手 迁移-'))
  first = join(dir, 'first')
  second = join(dir, 'second')
  home = join(dir, 'home')
  for (const root of [first, second]) mkdirSync(root)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('安装版将全新资料放到本机目录，旧版资料继续沿用，不因桌面上只有依赖而误判', () => {
  const legacy = join(first, '个人助理共享')
  const installed = join(second, '时屿数据')
  expect(sharedHome(first)).toBe(legacy)
  expect(sharedHome(first, second)).toBe(installed)
  mkdirSync(join(legacy, 'models'), { recursive: true })
  expect(sharedHome(first, second)).toBe(installed)
  mkdirSync(join(legacy, 'data'))
  expect(sharedHome(first, second)).toBe(legacy)
  mkdirSync(join(installed, 'data'), { recursive: true })
  expect(sharedHome(first, second)).toBe(installed)
})

it('两次解压复用同一套依赖，删除源码目录不影响共享内容', () => {
  expect(() => useSharedHome(first, join(first, 'unsafe'))).toThrow()
  for (const name of ['.media-env', 'models', 'node_modules']) {
    mkdirSync(join(first, name))
    writeFileSync(join(first, name, 'test'), name)
  }
  prepareSharedHome(first, home)
  prepareSharedHome(second, home)
  prepareSharedHome(second, home)
  expect(realpathSync(join(first, 'node_modules'))).toBe(realpathSync(join(second, 'node_modules')))
  rmSync(first, { recursive: true })
  for (const name of ['.media-env', 'models', 'node_modules']) {
    expect(readFileSync(join(name === 'node_modules' ? second : home, name, 'test'), 'utf8')).toBe(name)
  }
})

it('按锁定版本检查传递依赖和实际入口，忽略其他平台的包', () => {
  const packages: Record<string, object> = {}
  for (const name of [...REQUIRED_DEPS, 'transitive', 'wrong-version']) {
    const key = 'node_modules/' + name
    packages[key] = { version: '1.0.0' }
    mkdirSync(join(first, key), { recursive: true })
    writeFileSync(join(first, key, 'package.json'), JSON.stringify({
      version: name === 'wrong-version' ? '2.0.0' : '1.0.0',
      ...(name === 'transitive' ? { main: 'missing.js' } : {})
    }))
  }
  for (const file of ['electron-vite/bin/electron-vite.js', 'electron/install.js']) {
    const filePath = join(first, 'node_modules', file)
    mkdirSync(resolve(filePath, '..'), { recursive: true })
    writeFileSync(filePath, 'ok')
  }
  packages['node_modules/foreign'] = { os: ['other'] }
  writeFileSync(join(first, 'package.json'), '{}')
  writeFileSync(join(first, 'package-lock.json'), JSON.stringify({ packages }))
  expect(inspectPackages(first)).toEqual(['node_modules/transitive', 'node_modules/wrong-version'])
})

it('完整迁移当前资料、好友库、附件和浏览器存储，之后不覆盖新记录或恢复已删除内容', () => {
  for (const name of ['data.json', 'social.sqlite', 'Local State', 'ai-config.json']) writeFileSync(join(first, name), name)
  for (const folder of ['chat-media', 'screenshots', 'Local Storage', 'Cache']) {
    mkdirSync(join(first, folder))
    writeFileSync(join(first, folder, 'file'), 'test')
  }
  writeFileSync(join(second, 'data.json'), 'older')
  importProfile(home, [first, second])
  for (const name of ['data.json', 'social.sqlite', 'Local State', 'ai-config.json', 'chat-media/file', 'screenshots/file', 'Local Storage/file']) {
    expect(readFileSync(join(home, name))).toEqual(readFileSync(join(first, name)))
  }
  expect(existsSync(join(home, 'Cache'))).toBe(false)
  writeFileSync(join(home, 'data.json'), 'new')
  rmSync(join(home, 'social.sqlite'))
  importProfile(home, [second, first])
  expect(readFileSync(join(home, 'data.json'), 'utf8')).toBe('new')
  expect(existsSync(join(home, 'social.sqlite'))).toBe(false)
  expect(existsSync(join(first, 'social.sqlite'))).toBe(true)
})
