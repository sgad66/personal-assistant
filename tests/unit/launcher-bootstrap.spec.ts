import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const ROOT = path.resolve(__dirname, '../..')
const configMod = require(path.resolve(ROOT, 'scripts/launcher/lib/config.cjs'))
const repairMod = require(path.resolve(ROOT, 'scripts/launcher/lib/repair.cjs'))
const shortcutMod = require(path.resolve(ROOT, 'scripts/launcher/shortcut.cjs'))
const shellLinks = require(path.resolve(ROOT, 'scripts/launcher/lib/shell-link.cjs'))

const REQUIRED_PACKAGES = ['rapidocr_onnxruntime', 'sherpa_onnx', 'imageio_ffmpeg', 'numpy', 'pypdf']

describe('启动器自动配置与批处理脚本', () => {
  it('静默生产启动保留 Electron 的窗口显示能力', async () => {
    const launcher = path.join(ROOT, 'scripts', 'launcher', 'launch.cjs')
    const requireLauncher = createRequire(launcher)
    const spawn = vi.fn().mockReturnValue({ pid: 12, unref: vi.fn() })
    const module = {
      exports: {} as {
        startApplication: (
          root: string,
          mode: string,
          port: number,
          opts?: { readonly silent?: boolean }
        ) => Promise<unknown>
      }
    }
    runInNewContext(readFileSync(launcher, 'utf8'), {
      __dirname: path.dirname(launcher), module,
      require: (name: string) => {
        if (name === 'node:child_process') return { spawn }
        if (name === './lib/process-observe.cjs') return { snapshotElectronPids: () => ({ pids: [] }) }
        if (name === './lib/logger.cjs') return { log: vi.fn() }
        return requireLauncher(name)
      }
    })
    await module.exports.startApplication(ROOT, 'prod', 5173, { silent: true })
    expect(spawn).toHaveBeenCalledWith(expect.stringMatching(/electron\.exe$/), [ROOT, '--silent'],
      expect.objectContaining({ windowsHide: false, env: expect.objectContaining({ PA_START_SILENT: '1' }) }))
  })
  it('快捷方式使用 WScript 并以带 BOM 的 Unicode 生成含中文路径的回退脚本', () => {
    const root = path.join(ROOT, "中文目录 O'Brien")
    expect(configMod.DEFAULTS.shortcutName).toBe('时屿')
    const spec = shellLinks.projectShortcutSpec(root, configMod.DEFAULTS.shortcutName)
    const lnk = path.join(root, '我的桌面快捷方式.lnk')
    const script: Buffer = shellLinks.encodeShortcutScript(spec, lnk, spec.icon + ',0')
    expect(path.basename(spec.target)).toBe('wscript.exe')
    expect(spec.args).toBe('//nologo "' + path.join(root, 'scripts', 'launcher', 'launch-hidden.vbs') + '" --mode auto')
    expect([...script.subarray(0, 2)]).toEqual([0xff, 0xfe])
    expect(script.toString('utf16le')).toContain('Set link = shell.CreateShortcut("' + lnk + '")')
    expect(script.toString('utf16le')).toContain('link.Arguments = "' + spec.args.replace(/"/g, '""') + '"')
    expect(script.toString('utf16le')).toContain('link.Description = "时屿"')
  })
  it('autoSetupMedia 默认为 true，并支持配置文件覆盖与非法值兜底', () => {
    const emptyRoot = mkdtempSync(path.join(tmpdir(), 'launcher-cfg-default-'))
    try {
      const { config, warnings } = configMod.load(emptyRoot)
      expect(config.autoSetupMedia).toBe(true)
      expect(warnings).toHaveLength(0)

      writeFileSync(path.join(emptyRoot, 'launcher.config.json'), JSON.stringify({ autoSetupMedia: false }), 'utf-8')
      const disabled = configMod.load(emptyRoot)
      expect(disabled.config.autoSetupMedia).toBe(false)
      expect(disabled.warnings).toHaveLength(0)

      writeFileSync(path.join(emptyRoot, 'launcher.config.json'), JSON.stringify({ autoSetupMedia: 'yes' }), 'utf-8')
      const invalid = configMod.load(emptyRoot)
      expect(invalid.config.autoSetupMedia).toBe(true)
      expect(invalid.warnings.some((w: string) => w.includes('autoSetupMedia'))).toBe(true)
    } finally {
      rmSync(emptyRoot, { recursive: true, force: true })
    }
  })

  it('probeMediaEnv 拒绝无法运行的 Python、错误词表和伪造的大模型文件', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'launcher-media-probe-'))
    try {
      const emptyProbe = repairMod.probeMediaEnv(root)
      expect(emptyProbe.ready).toBe(false)
      expect(emptyProbe.missing).toContain('嵌入式 Python')
      expect(emptyProbe.missing).toContain('语音模型(model.int8.onnx)')
      expect(emptyProbe.missing).toContain('词表(tokens.txt)')

      mkdirSync(path.join(root, '.media-env', 'Lib', 'site-packages'), { recursive: true })
      writeFileSync(path.join(root, '.media-env', 'python.exe'), 'stub', 'utf-8')
      for (const pkg of REQUIRED_PACKAGES) {
        mkdirSync(path.join(root, '.media-env', 'Lib', 'site-packages', pkg), { recursive: true })
      }
      mkdirSync(path.join(root, 'models'), { recursive: true })
      const onnx = path.join(root, 'models', 'model.int8.onnx')
      const tokens = path.join(root, 'models', 'tokens.txt')
      writeFileSync(onnx, 'too-small', 'utf-8')
      writeFileSync(tokens, 'x'.repeat(120 * 1024), 'utf-8')

      const smallProbe = repairMod.probeMediaEnv(root)
      expect(smallProbe.ready).toBe(false)
      expect(smallProbe.missing).toEqual(emptyProbe.missing)
      truncateSync(onnx, 239233841)
      truncateSync(tokens, 315894)
      const corrupt = repairMod.probeMediaEnv(root)
      expect(corrupt.ready).toBe(false)
      expect(corrupt.missing).toEqual(emptyProbe.missing)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('所有批处理脚本均为无 BOM 纯 ASCII、CRLF 行尾且接入 ensure-node.bat', () => {
    const modes = {
      '启动个人助理.bat': 'auto',
      'scripts/launcher/生产模式启动.bat': 'prod',
      'scripts/launcher/开发模式启动.bat': 'dev'
    }
    const workers = [
      'scripts/launcher/launch.bat',
      'scripts/launcher/检查运行环境.bat'
    ]
    const allBats = ['scripts/launcher/ensure-node.bat', '桌面快捷方式.bat', ...workers, ...Object.keys(modes)]
    for (const rel of allBats) {
      const buf = readFileSync(path.join(ROOT, rel))
      const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      expect(hasBom, `${rel} 不应包含 UTF-8 BOM`).toBe(false)
      const text = buf.toString('utf-8')
      expect(/[^\r]\n/.test(text), `${rel} 应统一使用 CRLF 行尾`).toBe(false)
      expect(/[^\x00-\x7F]/.test(text), `${rel} 应仅包含纯 ASCII 字符，避免 chcp 65001 字节偏移错位`).toBe(false)
      if (rel === '桌面快捷方式.bat') {
        expect(text).toContain('pushd "%~dp0"')
        expect(text).toContain('call "%~dp0scripts\\launcher\\ensure-node.bat"')
        expect(text).toContain('call node "scripts\\launcher\\shortcut.cjs" --menu %*')
      } else if (workers.includes(rel)) {
        expect(text).toContain('pushd "%~dp0..\\.."')
        expect(text).toContain('call "%~dp0ensure-node.bat"')
      }
    }
    for (const [entry, mode] of Object.entries(modes)) {
      const prefix = entry.includes('/') ? '' : 'scripts\\launcher\\'
      expect(readFileSync(path.join(ROOT, entry), 'ascii')).toContain(`"%~dp0${prefix}launch.bat" --mode ${mode} %*`)
    }
  })

  it('shortcut.cjs 菜单与参数解析正确映射选项', () => {
    expect(shortcutMod.resolveMenuChoice('1')).toBe('create')
    expect(shortcutMod.resolveMenuChoice(' 2 ')).toBe('delete')
    expect(shortcutMod.resolveMenuChoice('3')).toBe('status')
    expect(shortcutMod.resolveMenuChoice('9')).toBe('')
    expect(shortcutMod.parseArgs(['--menu'])).toEqual({
      subcommand: 'status',
      hasPositional: false,
      waitIfTty: false,
      menu: true
    })
    expect(shortcutMod.parseArgs(['create', '--menu', '--wait-if-tty'])).toEqual({
      subcommand: 'create',
      hasPositional: true,
      waitIfTty: true,
      menu: true
    })
  })
})
