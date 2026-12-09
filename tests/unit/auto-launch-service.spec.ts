import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUTO_LAUNCH_REGISTRY_KEY,
  AUTO_LAUNCH_VALUE_NAME,
  AutoLaunchService,
  type LoginItemOptions
} from '../../src/main/services/auto-launch-service'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('AutoLaunchService', () => {
  it('defaults to enabled=false and silent=true when settings file does not exist', () => {
    const userDataDir = makeTempDir('auto-launch-default-')
    const service = new AutoLaunchService({
      platform: 'win32',
      isPackaged: false,
      execPath: 'C:\\app\\electron.exe',
      projectRoot: 'C:\\app',
      userDataDir,
      runReg: () => undefined
    })

    expect(service.getSettings()).toEqual({
      enabled: false,
      silent: true,
      supported: true
    })
  })

  it('registers Windows Run entry with --silent by default, updates when silent changes, and removes when disabled', () => {
    const userDataDir = makeTempDir('auto-launch-win-')
    const projectRoot = 'C:\\workspace\\pa'
    const calls: string[][] = []

    const service = new AutoLaunchService({
      platform: 'win32',
      isPackaged: false,
      execPath: 'C:\\workspace\\pa\\node_modules\\electron\\dist\\electron.exe',
      projectRoot,
      userDataDir,
      systemRoot: 'C:\\Windows',
      existsSync: (target) => target.endsWith('launch-hidden.vbs') || target.endsWith('startup-settings.json'),
      runReg: (args) => {
        calls.push([...args])
      }
    })

    const enabledState = service.updateSettings({ enabled: true })
    expect(enabledState).toEqual({ enabled: true, silent: true, supported: true })
    expect(calls[0]).toContain('add')
    expect(calls[0]).toContain(AUTO_LAUNCH_REGISTRY_KEY)
    expect(calls[0]).toContain(AUTO_LAUNCH_VALUE_NAME)
    const cmdArg1 = calls[0][calls[0].indexOf('/d') + 1]
    expect(cmdArg1).toContain('launch-hidden.vbs')
    expect(cmdArg1).toContain('--silent')

    const loudState = service.updateSettings({ silent: false })
    expect(loudState).toEqual({ enabled: true, silent: false, supported: true })
    const cmdArg2 = calls[1][calls[1].indexOf('/d') + 1]
    expect(cmdArg2).toContain('launch-hidden.vbs')
    expect(cmdArg2).not.toContain('--silent')

    const disabledState = service.updateSettings({ enabled: false })
    expect(disabledState).toEqual({ enabled: false, silent: false, supported: true })
    expect(calls[2]).toEqual(['delete', AUTO_LAUNCH_REGISTRY_KEY, '/v', AUTO_LAUNCH_VALUE_NAME, '/f'])

    const persisted = JSON.parse(readFileSync(path.join(userDataDir, 'startup-settings.json'), 'utf-8'))
    expect(persisted).toEqual({ enabled: false, silent: false })
  })

  it('uses Electron login item settings when packaged and preserves --silent toggle', () => {
    const userDataDir = makeTempDir('auto-launch-pkg-')
    const calls: LoginItemOptions[] = []

    const service = new AutoLaunchService({
      platform: 'win32',
      isPackaged: true,
      execPath: 'C:\\Program Files\\PersonalAssistant\\AI.exe',
      projectRoot: 'C:\\Program Files\\PersonalAssistant',
      userDataDir,
      setLoginItemSettings: (settings) => {
        calls.push(settings)
      }
    })

    service.updateSettings({ enabled: true })
    expect(calls[0]).toEqual({
      openAtLogin: true,
      path: 'C:\\Program Files\\PersonalAssistant\\AI.exe',
      args: ['--silent']
    })

    service.updateSettings({ silent: false })
    expect(calls[1]).toEqual({
      openAtLogin: true,
      path: 'C:\\Program Files\\PersonalAssistant\\AI.exe',
      args: []
    })
  })
})
