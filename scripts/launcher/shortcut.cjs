// @ts-check
'use strict'

const path = require('node:path')
const readline = require('node:readline')
const { load } = require('./lib/config.cjs')
const { create, remove, status, lnkPathOf, cleanupTemp } = require('./lib/shell-link.cjs')
const { log } = require('./lib/logger.cjs')
const { ensureRuntimePath } = require('./lib/child-env.cjs')
const { waitAnyKey } = require('./lib/ui.cjs')

const ROOT = path.resolve(__dirname, '..', '..')
const LEGACY_BAT = path.join(ROOT, '启动个人助理.bat')
const HIDDEN_VBS = path.join(ROOT, 'scripts', 'launcher', 'launch-hidden.vbs')
const WSCRIPT = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe')
const ICON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')

/**
 * @param {string[]} argv
 * @returns {{ subcommand: string, hasPositional: boolean, name?: string, waitIfTty: boolean, menu: boolean }}
 */
function parseArgs(argv) {
  /** @type {{ subcommand: string, hasPositional: boolean, name?: string, waitIfTty: boolean, menu: boolean }} */
  const args = { subcommand: 'status', hasPositional: false, waitIfTty: false, menu: false }
  const positional = argv.filter((value) => !value.startsWith('--'))
  if (positional.length > 0) {
    args.subcommand = positional[0]
    args.hasPositional = true
  }
  const nameIndex = argv.indexOf('--name')
  if (nameIndex >= 0 && argv[nameIndex + 1]) args.name = argv[nameIndex + 1]
  args.waitIfTty = argv.includes('--wait-if-tty')
  args.menu = argv.includes('--menu')
  return args
}

/**
 * @param {string} choice
 * @returns {'create' | 'delete' | 'status' | ''}
 */
function resolveMenuChoice(choice) {
  const trimmed = String(choice || '').trim()
  if (trimmed === '1') return 'create'
  if (trimmed === '2') return 'delete'
  if (trimmed === '3') return 'status'
  return ''
}

/**
 * @returns {Promise<'create' | 'delete' | 'status' | ''>}
 */
function promptMenu() {
  console.log('1. 创建桌面快捷方式')
  console.log('2. 删除桌面快捷方式')
  console.log('3. 查看快捷方式状态')
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => {
    let settled = false
    rl.question('请输入 1、2 或 3 后回车：', (answer) => {
      settled = true
      rl.close()
      resolve(resolveMenuChoice(answer))
    })
    rl.on('close', () => {
      if (!settled) {
        settled = true
        resolve('')
      }
    })
  })
}

/**
 * @returns {Promise<number>}
 */
async function main() {
  ensureRuntimePath(ROOT)
  const args = parseArgs(process.argv.slice(2))
  if (args.menu && !args.hasPositional) {
    const chosen = await promptMenu()
    if (!chosen) {
      console.log('输入无效，已取消操作。')
      return 2
    }
    args.subcommand = chosen
  }
  const { config } = load(ROOT)
  const spec = {
    root: ROOT,
    name: args.name || config.shortcutName,
    target: WSCRIPT,
    args: `//nologo "${HIDDEN_VBS}" --mode auto`,
    legacyTargets: [LEGACY_BAT],
    icon: ICON,
    description: 'AI 日程助手'
  }
  cleanupTemp(ROOT)

  if (args.subcommand === 'status') {
    const current = status(spec)
    const labels = {
      absent: '未创建',
      pointsToProject: '已创建，指向本项目',
      pointsElsewhere: '已存在同名快捷方式但指向其他程序',
      unknown: '无法确认'
    }
    console.log(`桌面快捷方式状态：${labels[current] || '无法确认'}`)
    log(ROOT, { phase: '自检', item: '快捷方式状态', result: '通过', detail: current })
    if (args.waitIfTty) await waitAnyKey({})
    return current === 'absent' ? 0 : current === 'pointsToProject' ? 0 : 1
  }

  if (args.subcommand === 'create') {
    const result = create(spec)
    if (result.ok) {
      console.log(`${result.detail}：${result.lnkPath || lnkPathOf(spec)}`)
      log(ROOT, { phase: '修复', item: '创建快捷方式', result: '已修复', detail: result.detail })
      if (args.waitIfTty) await waitAnyKey({})
      return 0
    }
    console.log(`创建失败：${result.detail}`)
    log(ROOT, { phase: '失败', item: '创建快捷方式', result: '失败', code: result.code || 'E_LAUNCH_SHORTCUT_FAILED', detail: result.detail })
    if (args.waitIfTty) await waitAnyKey({})
    return result.code === 'E_LAUNCH_SHORTCUT_CONFLICT' ? 1 : 2
  }

  if (args.subcommand === 'delete') {
    const result = remove(spec)
    if (result.ok) {
      console.log(result.detail)
      log(ROOT, { phase: '修复', item: '删除快捷方式', result: '已修复', detail: result.detail })
      if (args.waitIfTty) await waitAnyKey({})
      return 0
    }
    console.log(result.detail)
    log(ROOT, { phase: '失败', item: '删除快捷方式', result: '失败', code: result.code || '', detail: result.detail })
    if (args.waitIfTty) await waitAnyKey({})
    return result.code ? 2 : 1
  }

  console.log('用法：node scripts/launcher/shortcut.cjs create|delete|status [--name 名称]')
  if (args.waitIfTty) await waitAnyKey({})
  return 2
}

module.exports = { parseArgs, resolveMenuChoice }

if (require.main === module) {
  main()
    .then((code) => {
      process.exitCode = code
    })
    .catch(() => {
      console.log('快捷方式操作失败，可手动右键启动入口发送到桌面')
      process.exitCode = 2
    })
}