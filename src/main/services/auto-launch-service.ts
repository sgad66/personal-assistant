import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AutoLaunchPatch, AutoLaunchSettings } from '@shared/ipc-contracts'

export const AUTO_LAUNCH_REGISTRY_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
export const AUTO_LAUNCH_VALUE_NAME = 'PersonalAssistantAI'
const STARTUP_SETTINGS_FILE = 'startup-settings.json'

interface StoredStartupSettings {
  readonly enabled: boolean
  readonly silent: boolean
}

export interface AutoLaunchCommandInput {
  readonly isPackaged: boolean
  readonly execPath: string
  readonly projectRoot: string
  readonly silent: boolean
  readonly systemRoot?: string
  readonly vbsExists: boolean
}

export interface LoginItemOptions {
  readonly openAtLogin: boolean
  readonly path?: string
  readonly args?: string[]
}

export interface AutoLaunchServiceDeps {
  readonly platform?: NodeJS.Platform
  readonly isPackaged: boolean
  readonly execPath: string
  readonly projectRoot: string
  readonly userDataDir: string
  readonly systemRoot?: string
  readonly existsSync?: (targetPath: string) => boolean
  readonly setLoginItemSettings?: (settings: LoginItemOptions) => void
  readonly runReg?: (args: readonly string[]) => void
}

export function buildAutoLaunchCommand(input: AutoLaunchCommandInput): string {
  if (input.isPackaged) {
    return input.silent ? `"${input.execPath}" --silent` : `"${input.execPath}"`
  }
  const hiddenVbs = join(input.projectRoot, 'scripts', 'launcher', 'launch-hidden.vbs')
  if (input.vbsExists) {
    const sysRoot = input.systemRoot || process.env.SystemRoot || 'C:\\Windows'
    const wscript = join(sysRoot, 'System32', 'wscript.exe')
    const base = `"${wscript}" //nologo "${hiddenVbs}" --mode auto`
    return input.silent ? `${base} --silent` : base
  }
  const base = `"${input.execPath}" "${input.projectRoot}"`
  return input.silent ? `${base} --silent` : base
}

function defaultRunReg(args: readonly string[]): void {
  execFileSync('reg.exe', [...args], {
    timeout: 5000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

export class AutoLaunchService {
  private readonly platform: NodeJS.Platform
  private readonly isPackaged: boolean
  private readonly execPath: string
  private readonly projectRoot: string
  private readonly settingsPath: string
  private readonly systemRoot: string
  private readonly checkExists: (targetPath: string) => boolean
  private readonly setLoginItemSettings?: (settings: LoginItemOptions) => void
  private readonly runReg: (args: readonly string[]) => void

  constructor(deps: AutoLaunchServiceDeps) {
    this.platform = deps.platform ?? process.platform
    this.isPackaged = deps.isPackaged
    this.execPath = deps.execPath
    this.projectRoot = deps.projectRoot
    this.settingsPath = join(deps.userDataDir, STARTUP_SETTINGS_FILE)
    this.systemRoot = deps.systemRoot ?? process.env.SystemRoot ?? 'C:\\Windows'
    this.checkExists = deps.existsSync ?? existsSync
    this.setLoginItemSettings = deps.setLoginItemSettings
    this.runReg = deps.runReg ?? defaultRunReg
  }

  getSettings(): AutoLaunchSettings {
    const stored = this.readStored()
    return {
      enabled: stored.enabled,
      silent: stored.silent,
      supported: this.isSupported()
    }
  }

  updateSettings(patch: AutoLaunchPatch): AutoLaunchSettings {
    const current = this.readStored()
    const next: StoredStartupSettings = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
      silent: typeof patch.silent === 'boolean' ? patch.silent : current.silent
    }

    if (!this.isSupported()) {
      this.writeStored(next)
      return { enabled: next.enabled, silent: next.silent, supported: false }
    }

    this.applyOsSetting(next)
    this.writeStored(next)
    return { enabled: next.enabled, silent: next.silent, supported: true }
  }

  private isSupported(): boolean {
    return this.platform === 'win32' || this.platform === 'darwin'
  }

  private readStored(): StoredStartupSettings {
    try {
      if (!this.checkExists(this.settingsPath)) {
        return { enabled: false, silent: true }
      }
      const raw = JSON.parse(readFileSync(this.settingsPath, 'utf-8')) as Partial<StoredStartupSettings>
      return {
        enabled: raw.enabled === true,
        silent: raw.silent !== false
      }
    } catch {
      return { enabled: false, silent: true }
    }
  }

  private writeStored(settings: StoredStartupSettings): void {
    const dir = dirname(this.settingsPath)
    mkdirSync(dir, { recursive: true })
    const tmp = `${this.settingsPath}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf-8')
    renameSync(tmp, this.settingsPath)
  }

  private applyOsSetting(settings: StoredStartupSettings): void {
    if (this.isPackaged || this.platform === 'darwin') {
      if (!this.setLoginItemSettings) {
        throw new Error('当前环境不支持配置开机自启动')
      }
      try {
        this.setLoginItemSettings({
          openAtLogin: settings.enabled,
          path: this.execPath,
          args: settings.enabled && settings.silent ? ['--silent'] : []
        })
      } catch (err) {
        const msg = err instanceof Error && err.message ? err.message : '未知系统错误'
        throw new Error(`配置开机自启动失败：${msg}`)
      }
      return
    }

    if (this.platform === 'win32') {
      if (settings.enabled) {
        const hiddenVbs = join(this.projectRoot, 'scripts', 'launcher', 'launch-hidden.vbs')
        const command = buildAutoLaunchCommand({
          isPackaged: false,
          execPath: this.execPath,
          projectRoot: this.projectRoot,
          silent: settings.silent,
          systemRoot: this.systemRoot,
          vbsExists: this.checkExists(hiddenVbs)
        })
        try {
          this.runReg([
            'add',
            AUTO_LAUNCH_REGISTRY_KEY,
            '/v',
            AUTO_LAUNCH_VALUE_NAME,
            '/t',
            'REG_SZ',
            '/d',
            command,
            '/f'
          ])
        } catch (err) {
          const msg = err instanceof Error && err.message ? err.message : '注册表写入被拦截'
          throw new Error(`写入开机自启动项失败（可能被安全软件拦截）：${msg}`)
        }
      } else {
        try {
          this.runReg(['delete', AUTO_LAUNCH_REGISTRY_KEY, '/v', AUTO_LAUNCH_VALUE_NAME, '/f'])
        } catch (err) {
          const msg = err instanceof Error ? err.message : ''
          // 值本身不存在时视为已关闭成功
          if (/unable to find|找不到|not found/i.test(msg)) {
            return
          }
          // 对 reg delete，如果只是值不存在则先 query 检查一次
          try {
            this.runReg(['query', AUTO_LAUNCH_REGISTRY_KEY, '/v', AUTO_LAUNCH_VALUE_NAME])
          } catch {
            return
          }
          throw new Error(`移除开机自启动项失败：${msg || '请检查系统权限'}`)
        }
      }
    }
  }
}
