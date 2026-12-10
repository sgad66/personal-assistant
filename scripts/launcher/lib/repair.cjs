// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
const { describe } = require('./messages.cjs')
const { probeDeps, probeBinary, probeArtifacts } = require('./env-probe.cjs')
const { countdown } = require('./ui.cjs')
const { log } = require('./logger.cjs')
const { ensureRuntimePath } = require('./child-env.cjs')

const INSTALL_TIMEOUT_MS = 30 * 60 * 1000
const BINARY_TIMEOUT_MS = 10 * 60 * 1000
const BUILD_TIMEOUT_MS = 10 * 60 * 1000
const FALLBACK_MIRROR = 'https://npmmirror.com/mirrors/electron/'
const NPM_MIRROR_REGISTRY = 'https://registry.npmmirror.com'
const REQUIRED_MEDIA_PACKAGES = ['rapidocr_onnxruntime', 'sherpa_onnx', 'imageio_ffmpeg', 'numpy', 'pypdf']
const MIN_ONNX_BYTES = 100 * 1024 * 1024
const MIN_TOKENS_BYTES = 100 * 1024

// 硬约束自检锚点：修复模块只允许官方安装与既有构建入口
const FORBIDDEN_PATTERNS = ['ci', 'audit fix', 'update -g', 'registry=']

/**
 * @typedef {object} RepairResult
 * @property {boolean} ok
 * @property {string} [code]
 * @property {string} detail
 * @property {boolean} [cancelled]
 */

/**
 * @param {string} root
 * @param {string} key
 * @returns {string | undefined}
 */
function readNpmrcValue(root, key) {
  try {
    const text = fs.readFileSync(path.join(root, '.npmrc'), 'utf-8')
    for (const line of text.split(/\r?\n/)) {
      const index = line.indexOf('=')
      if (index > 0 && line.slice(0, index).trim() === key) {
        return line.slice(index + 1).trim()
      }
    }
  } catch {
    return undefined
  }
  return undefined
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, timeoutMs: number, env?: NodeJS.ProcessEnv, live?: boolean }} options
 * @returns {{ ok: boolean, timedOut: boolean, output: string }}
 */
function runCommand(command, args, options) {
  try {
    const output = execFileSync(command, args, {
      cwd: options.cwd,
      timeout: options.timeoutMs,
      encoding: 'utf-8',
      windowsHide: true,
      env: options.env || process.env,
      stdio: options.live ? 'inherit' : ['ignore', 'pipe', 'pipe']
    })
    return { ok: true, timedOut: false, output: String(output || '').slice(-2000) }
  } catch (error) {
    const timedOut = Boolean(error && typeof error === 'object' && error.killed)
    return {
      ok: false,
      timedOut,
      output: error instanceof Error ? error.message : '命令执行失败'
    }
  }
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, timeoutMs: number, env?: NodeJS.ProcessEnv, live?: boolean, onProgress?: (tick: { elapsedSec: number, message?: string }) => void }} options
 * @returns {Promise<{ ok: boolean, timedOut: boolean, output: string }>}
 */
function runCommandAsync(command, args, options) {
  if (!options.onProgress && options.live) {
    return Promise.resolve(runCommand(command, args, options))
  }
  return new Promise((resolve) => {
    const started = Date.now()
    let timedOut = false
    let settled = false
    let tail = ''
    /** @type {NodeJS.Timeout | null} */
    let heartbeat = null
    /** @type {NodeJS.Timeout | null} */
    let timeoutHandle = null

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    const appendTail = (/** @type {Buffer | string} */ chunk) => {
      const text = String(chunk || '')
      if (!text) return
      tail = (tail + text).slice(-2000)
    }

    if (child.stdout) child.stdout.on('data', appendTail)
    if (child.stderr) child.stderr.on('data', appendTail)

    if (options.onProgress) {
      heartbeat = setInterval(() => {
        const elapsedSec = Math.floor((Date.now() - started) / 1000)
        const lines = tail.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
        const lastLine = lines.length > 0 ? lines[lines.length - 1] : undefined
        options.onProgress && options.onProgress({ elapsedSec, message: lastLine })
      }, 1200)
    }

    const cleanup = () => {
      if (heartbeat) clearInterval(heartbeat)
      if (timeoutHandle) clearTimeout(timeoutHandle)
    }

    timeoutHandle = setTimeout(() => {
      timedOut = true
      try {
        child.kill()
      } catch {
        // 忽略杀进程失败
      }
    }, options.timeoutMs)

    child.on('error', (error) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({
        ok: false,
        timedOut,
        output: error instanceof Error ? error.message : '命令执行失败'
      })
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({
        ok: !timedOut && code === 0,
        timedOut,
        output: tail
      })
    })
  })
}

/**
 * @param {string} root
 * @param {{ autoInstall?: boolean, gui?: boolean, onProgress?: (tick: { elapsedSec: number, message?: string }) => void, onHeartbeat?: (text: string) => void }} [options]
 * @returns {Promise<RepairResult>}
 */
async function repairDeps(root, options) {
  const started = Date.now()
  if (options && options.autoInstall === false) {
    return { ok: false, code: 'E_LAUNCH_DEPS_MISSING', detail: '已关闭自动安装，请手动执行依赖安装' }
  }
  const gui = Boolean(options && options.gui)
  if (!gui) {
    console.log('首次运行需要安装依赖，预计 3-10 分钟，请勿关闭窗口')
    const proceed = await countdown(3, true)
    if (!proceed) {
      return { ok: false, cancelled: true, detail: '已取消依赖安装' }
    }
    console.log('正在安装依赖，请稍候…')
  }
  const projectMirror = readNpmrcValue(root, 'electron_mirror')
  const mirror = projectMirror || FALLBACK_MIRROR
  const baseEnv = { ...process.env, ELECTRON_MIRROR: mirror, npm_config_electron_mirror: mirror }
  ensureRuntimePath(root, { env: baseEnv })
  let result = await runCommandAsync('cmd.exe', ['/d', '/c', 'npm.cmd install --no-audit --no-fund'], {
    cwd: root,
    timeoutMs: INSTALL_TIMEOUT_MS,
    env: baseEnv,
    live: !gui,
    onProgress: options && options.onProgress
  })
  if (!result.ok && !result.timedOut && !process.env.npm_config_registry) {
    if (!gui) console.log('默认源安装失败，正在自动切换国内镜像重试…')
    result = await runCommandAsync('cmd.exe', ['/d', '/c', 'npm.cmd install --no-audit --no-fund'], {
      cwd: root,
      timeoutMs: INSTALL_TIMEOUT_MS,
      env: { ...baseEnv, npm_config_registry: NPM_MIRROR_REGISTRY },
      live: !gui,
      onProgress: options && options.onProgress
    })
  }
  const durationMs = Date.now() - started
  log(root, { phase: '修复', item: '依赖安装', result: result.ok ? '已修复' : '失败', durationMs, detail: result.timedOut ? '安装超时' : '' })
  if (result.timedOut) {
    return { ok: false, code: 'E_LAUNCH_INSTALL_TIMEOUT', detail: '依赖安装超时' }
  }
  if (!result.ok) {
    return { ok: false, code: 'E_LAUNCH_DEPS_MISSING', detail: '依赖安装失败' }
  }
  const check = probeDeps(root)
  if (check.result !== 'pass') {
    return { ok: false, code: 'E_LAUNCH_DEPS_MISSING', detail: check.detail || '依赖仍不完整' }
  }
  return { ok: true, detail: '依赖安装完成' }
}

/**
 * @param {string} root
 * @param {{ autoRepairBinary?: boolean, gui?: boolean, onProgress?: (tick: { elapsedSec: number, message?: string }) => void }} [options]
 * @returns {Promise<RepairResult>}
 */
async function repairBinary(root, options) {
  const started = Date.now()
  if (options && options.autoRepairBinary === false) {
    return {
      ok: false,
      code: 'E_LAUNCH_ELECTRON_BINARY_MISSING',
      detail: '已关闭自动修复，请手动补齐 Electron 运行文件'
    }
  }
  const installer = path.join(root, 'node_modules', 'electron', 'install.js')
  if (!fs.existsSync(installer)) {
    return { ok: false, code: 'E_LAUNCH_ELECTRON_BINARY_MISSING', detail: '未找到依赖自带安装脚本' }
  }
  const gui = Boolean(options && options.gui)
  if (!gui) console.log('正在修复 Electron 运行文件，约 1-5 分钟…')
  const projectMirror = readNpmrcValue(root, 'electron_mirror')
  const mirror = projectMirror || FALLBACK_MIRROR
  const source = projectMirror ? 'project' : 'convention'
  const env = { ...process.env, ELECTRON_MIRROR: mirror, npm_config_electron_mirror: mirror }
  const result = await runCommandAsync(process.execPath, [installer], {
    cwd: root,
    timeoutMs: BINARY_TIMEOUT_MS,
    env,
    live: !gui,
    onProgress: options && options.onProgress
  })
  const durationMs = Date.now() - started
  log(root, {
    phase: '修复',
    item: '运行文件修复',
    result: result.ok ? '已修复' : '失败',
    durationMs,
    detail: `mirror_source=${source}`
  })
  if (!result.ok) {
    return {
      ok: false,
      code: 'E_LAUNCH_ELECTRON_BINARY_MISSING',
      detail: result.timedOut ? '运行文件下载超时' : '运行文件修复失败'
    }
  }
  const check = probeBinary(root)
  if (check.result !== 'pass') {
    return { ok: false, code: 'E_LAUNCH_ELECTRON_BINARY_MISSING', detail: check.detail || '运行文件仍缺失' }
  }
  return { ok: true, detail: '运行文件修复完成' }
}

/**
 * @param {string} root
 * @param {{ gui?: boolean, onProgress?: (tick: { elapsedSec: number, message?: string }) => void }} [options]
 * @returns {Promise<RepairResult>}
 */
async function buildArtifacts(root, options) {
  const started = Date.now()
  const entry = path.join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
  if (!fs.existsSync(entry)) {
    return { ok: false, code: 'E_LAUNCH_BUILD_INCOMPLETE', detail: '未找到构建入口' }
  }
  const gui = Boolean(options && options.gui)
  if (!gui) console.log('正在构建应用，预计 1-10 分钟…')
  const result = await runCommandAsync(process.execPath, [entry, 'build'], {
    cwd: root,
    timeoutMs: BUILD_TIMEOUT_MS,
    live: !gui,
    onProgress: options && options.onProgress
  })
  const durationMs = Date.now() - started
  log(root, {
    phase: '修复',
    item: '构建产物补齐',
    result: result.ok ? '已修复' : '失败',
    durationMs,
    detail: result.ok ? '' : '构建未完成'
  })
  if (!result.ok) {
    return { ok: false, code: 'E_LAUNCH_BUILD_INCOMPLETE', detail: '构建失败或超时' }
  }
  const check = probeArtifacts(root)
  if (check.result !== 'pass') {
    return { ok: false, code: 'E_LAUNCH_BUILD_INCOMPLETE', detail: check.detail || '构建产物仍不完整' }
  }
  return { ok: true, detail: '构建完成' }
}

/**
 * 快速检查本地离线识别环境（.media-env 与 models/），仅做文件存在与大小校验，不拉起 Python 子进程。
 * @param {string} root
 * @returns {{ ready: boolean, missing: string[], detail: string }}
 */
function probeMediaEnv(root) {
  /** @type {string[]} */
  const missing = []
  const pythonExe = path.join(root, '.media-env', 'python.exe')
  if (!fs.existsSync(pythonExe)) {
    missing.push('嵌入式 Python')
  } else {
    const sitePackages = path.join(root, '.media-env', 'Lib', 'site-packages')
    for (const pkg of REQUIRED_MEDIA_PACKAGES) {
      if (!fs.existsSync(path.join(sitePackages, pkg))) {
        missing.push(`Python包:${pkg}`)
      }
    }
  }

  const onnxFile = path.join(root, 'models', 'model.int8.onnx')
  let onnxOk = false
  try {
    onnxOk = fs.statSync(onnxFile).size >= MIN_ONNX_BYTES
  } catch {
    onnxOk = false
  }
  if (!onnxOk) missing.push('语音模型(model.int8.onnx)')

  const tokensFile = path.join(root, 'models', 'tokens.txt')
  let tokensOk = false
  try {
    tokensOk = fs.statSync(tokensFile).size >= MIN_TOKENS_BYTES
  } catch {
    tokensOk = false
  }
  if (!tokensOk) missing.push('词表(tokens.txt)')

  if (missing.length === 0) {
    return { ready: true, missing, detail: '本地离线识别环境与语音模型已就绪' }
  }
  return { ready: false, missing, detail: `缺少：${missing.join('、')}` }
}

/**
 * @param {string} root
 * @param {{ autoSetupMedia?: boolean, gui?: boolean, onProgress?: (tick: { elapsedSec: number, message?: string }) => void }} [options]
 * @returns {Promise<RepairResult>}
 */
async function repairMedia(root, options) {
  const started = Date.now()
  if (options && options.autoSetupMedia === false) {
    return { ok: false, detail: '已关闭自动配置离线媒体环境' }
  }
  const scriptPath = path.join(__dirname, '..', 'bootstrap-media.ps1')
  if (!fs.existsSync(scriptPath)) {
    return { ok: false, detail: '未找到离线媒体安装脚本' }
  }
  const gui = Boolean(options && options.gui)
  if (!gui) console.log('正在配置本地离线识别环境与语音模型（首次约需 2-10 分钟，下载失败也不影响打开应用）…')
  const result = await runCommandAsync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Root', root],
    { cwd: root, timeoutMs: INSTALL_TIMEOUT_MS, live: !gui, onProgress: options && options.onProgress }
  )
  const durationMs = Date.now() - started
  const check = probeMediaEnv(root)
  const ok = result.ok && check.ready
  log(root, {
    phase: '修复',
    item: '离线媒体环境',
    result: ok ? '已修复' : '失败',
    durationMs,
    detail: ok ? '已就绪' : result.timedOut ? '下载超时' : check.detail
  })
  if (!ok) {
    return {
      ok: false,
      detail: result.timedOut ? '下载超时' : check.detail || '配置未完成'
    }
  }
  return { ok: true, detail: '离线媒体环境配置完成' }
}

module.exports = {
  repairDeps,
  repairBinary,
  buildArtifacts,
  probeMediaEnv,
  repairMedia,
  FORBIDDEN_PATTERNS,
  readNpmrcValue,
  describe
}