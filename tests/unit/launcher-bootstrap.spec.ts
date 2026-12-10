import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../..')
const configMod = require(path.resolve(ROOT, 'scripts/launcher/lib/config.cjs'))
const repairMod = require(path.resolve(ROOT, 'scripts/launcher/lib/repair.cjs'))
const shortcutMod = require(path.resolve(ROOT, 'scripts/launcher/shortcut.cjs'))

const REQUIRED_PACKAGES = ['rapidocr_onnxruntime', 'sherpa_onnx', 'imageio_ffmpeg', 'numpy', 'pypdf']

describe('启动器自动配置与批处理脚本', () => {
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

  it('probeMediaEnv 准确识别缺失项与文件大小阈值', () => {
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
      expect(smallProbe.missing).toEqual(['语音模型(model.int8.onnx)'])

      truncateSync(onnx, 101 * 1024 * 1024)
      const readyProbe = repairMod.probeMediaEnv(root)
      expect(readyProbe.ready).toBe(true)
      expect(readyProbe.missing).toHaveLength(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('所有批处理脚本均为无 BOM 纯 ASCII、CRLF 行尾且接入 ensure-node.bat', () => {
    const rootBats = [
      '启动个人助理.bat',
      '生产模式启动.bat',
      '开发模式启动.bat',
      '检查运行环境.bat',
      '桌面快捷方式.bat'
    ]
    const allBats = ['scripts/launcher/ensure-node.bat', ...rootBats]
    for (const rel of allBats) {
      const buf = readFileSync(path.join(ROOT, rel))
      const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      expect(hasBom, `${rel} 不应包含 UTF-8 BOM`).toBe(false)
      const text = buf.toString('utf-8')
      expect(/[^\r]\n/.test(text), `${rel} 应统一使用 CRLF 行尾`).toBe(false)
      expect(/[^\x00-\x7F]/.test(text), `${rel} 应仅包含纯 ASCII 字符，避免 chcp 65001 字节偏移错位`).toBe(false)
      if (rootBats.includes(rel)) {
        expect(text).toContain('ensure-node.bat')
      }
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
