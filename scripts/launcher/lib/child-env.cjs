// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')

/**
 * 派生启动子进程用的环境变量。
 *
 * 部分终端与 IDE 预设 ELECTRON_RUN_AS_NODE=1，继承后 Electron 会以纯 Node 模式
 * 运行并立即退出，主窗口永远不会出现。启动器拉起应用前必须剔除该变量。
 *
 * @param {NodeJS.ProcessEnv} [base]
 * @returns {NodeJS.ProcessEnv}
 */
function electronEnv(base) {
  const env = { ...(base || process.env) }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
function findPathKey(env) {
  for (const key of Object.keys(env)) {
    if (/^path$/i.test(key)) return key
  }
  return 'PATH'
}

/**
 * @param {string} dir
 * @returns {string}
 */
function normalizeDirKey(dir) {
  const trimmed = dir.replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed
}

/**
 * 将目录列表按顺序前置到环境变量 PATH 中（保留 Windows 原有 Path 键名并去重）。
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {string[]} dirs
 * @returns {string}
 */
function prependToPath(env, dirs) {
  const pathKey = findPathKey(env)
  const existingRaw = typeof env[pathKey] === 'string' ? env[pathKey] : ''
  const seen = new Set()
  /** @type {string[]} */
  const next = []

  for (const rawDir of dirs) {
    const dir = typeof rawDir === 'string' ? rawDir.trim() : ''
    if (!dir) continue
    const key = normalizeDirKey(dir)
    if (!key || seen.has(key)) continue
    seen.add(key)
    next.push(dir)
  }

  for (const rawEntry of existingRaw.split(path.delimiter)) {
    const entry = rawEntry.trim()
    if (!entry) continue
    const key = normalizeDirKey(entry)
    if (!key || seen.has(key)) continue
    seen.add(key)
    next.push(entry)
  }

  const joined = next.join(path.delimiter)
  env[pathKey] = joined
  return joined
}

/**
 * 确保当前进程或子进程环境中包含 Node.js 所在目录以及便携版 runtime/node 目录。
 *
 * @param {string} root
 * @param {{ execPath?: string, env?: NodeJS.ProcessEnv, existsSync?: (p: string) => boolean }} [options]
 * @returns {string}
 */
function ensureRuntimePath(root, options) {
  const targetEnv = (options && options.env) || process.env
  const execPath = options && options.execPath !== undefined ? options.execPath : process.execPath
  const exists = (options && options.existsSync) || fs.existsSync
  /** @type {string[]} */
  const dirs = []

  if (execPath) {
    dirs.push(path.dirname(execPath))
  }
  if (root) {
    const portableDir = path.join(targetEnv.PA_SHARED_DIR || path.join(root, '.launcher'), 'runtime', 'node')
    if (exists(path.join(portableDir, 'npm.cmd')) || exists(path.join(portableDir, 'npm.exe'))) {
      dirs.push(portableDir)
    }
  }

  return prependToPath(targetEnv, dirs)
}

module.exports = { electronEnv, prependToPath, ensureRuntimePath }