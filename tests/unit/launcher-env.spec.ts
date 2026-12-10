import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const { electronEnv, prependToPath, ensureRuntimePath } = require(
  path.resolve(__dirname, '../../scripts/launcher/lib/child-env.cjs')
)

describe('启动器子进程环境', () => {
  it('剔除 ELECTRON_RUN_AS_NODE，避免 Electron 退化为纯 Node 模式', () => {
    const env = electronEnv({ ELECTRON_RUN_AS_NODE: '1', PATH: 'C:\\Windows' })
    expect('ELECTRON_RUN_AS_NODE' in env).toBe(false)
    expect(env.PATH).toBe('C:\\Windows')
  })

  it('不修改传入的环境对象', () => {
    const base = { ELECTRON_RUN_AS_NODE: '1', FOO: 'bar' }
    const env = electronEnv(base)
    expect(base.ELECTRON_RUN_AS_NODE).toBe('1')
    expect(env.FOO).toBe('bar')
    expect(env).not.toBe(base)
  })

  it('未传入时基于 process.env 派生', () => {
    const env = electronEnv()
    expect('ELECTRON_RUN_AS_NODE' in env).toBe(false)
  })

  it('prependToPath 前置目录、去重并保留 Windows Path 键名', () => {
    const env: Record<string, string> = {
      Path: ['C:\\Windows\\System32', 'C:\\Tools\\node\\'].join(path.delimiter)
    }
    const updated = prependToPath(env, ['C:\\Runtime\\node', 'C:\\Tools\\node'])
    expect(Object.keys(env).filter((k) => /^path$/i.test(k))).toEqual(['Path'])
    expect(updated.split(path.delimiter)).toEqual([
      'C:\\Runtime\\node',
      'C:\\Tools\\node',
      'C:\\Windows\\System32'
    ])
  })

  it('ensureRuntimePath 自动补齐 execPath 所在目录与便携版 runtime/node', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'launcher-runtime-path-'))
    try {
      const portableDir = path.join(root, '.launcher', 'runtime', 'node')
      mkdirSync(portableDir, { recursive: true })
      writeFileSync(path.join(portableDir, 'npm.cmd'), '@echo off\r\n', 'utf-8')

      const env: Record<string, string> = { Path: 'C:\\Windows\\System32' }
      const execPath = path.join('C:\\CustomNode', 'node.exe')
      const updated = ensureRuntimePath(root, { execPath, env })
      const parts = updated.split(path.delimiter)
      expect(parts[0]).toBe(path.dirname(execPath))
      expect(parts[1]).toBe(portableDir)
      expect(parts[2]).toBe('C:\\Windows\\System32')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})