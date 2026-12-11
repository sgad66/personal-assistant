// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { spawn } = require('node:child_process')
const { CONTRACT_VERSION, LAUNCHER_VERSION, LOG_DIR, TMP_DIR, describe } = require('./lib/messages.cjs')
const { load } = require('./lib/config.cjs')
const { probeAll, deriveMode } = require('./lib/env-probe.cjs')
const { findFreePort, parsePort } = require('./lib/port-probe.cjs')
const { repairDeps, repairBinary, buildArtifacts, probeMediaEnv, repairMedia } = require('./lib/repair.cjs')
const { read, writeAtomic, clear, evaluate, describeSuppression, idleMark } = require('./lib/state-mark.cjs')
const {
  isPidAlive,
  isElectronPidAlive,
  snapshotElectronPids,
  findNewMainPid,
  hasWindowTitle,
  wakeExisting,
  waitForWake
} = require('./lib/process-observe.cjs')
const { log, logPath, rotate } = require('./lib/logger.cjs')
const { electronEnv, ensureRuntimePath } = require('./lib/child-env.cjs')
const { readProgressFile, writeProgressAtomic } = require('./lib/splash-template.cjs')
const { section, item, line, waitAnyKey, sleep } = require('./lib/ui.cjs')

const ROOT = path.resolve(__dirname, '..', '..')
const WINDOW_TITLE = 'AI 日程助手'

/**
 * @typedef {object} LaunchArgs
 * @property {'auto' | 'dev' | 'prod'} mode
 * @property {boolean} debugWindow
 * @property {boolean} noPause
 * @property {boolean} skipMedia
 * @property {boolean} contractVersion
 * @property {boolean} gui
 * @property {boolean} silent
 * @property {boolean} externalSplash
 * @property {string} progressFile
 */

/**
 * @param {string[]} argv
 * @returns {LaunchArgs}
 */
function parseArgs(argv) {
  /** @type {LaunchArgs} */
  const args = {
    mode: 'auto',
    debugWindow: false,
    noPause: false,
    skipMedia: false,
    contractVersion: false,
    gui: false,
    silent: false,
    externalSplash: false,
    progressFile: ''
  }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--mode') {
      const next = argv[index + 1]
      if (next === 'dev' || next === 'prod' || next === 'auto') {
        args.mode = next
        index += 1
      }
    } else if (value === '--debug-window') {
      args.debugWindow = true
    } else if (value === '--no-pause') {
      args.noPause = true
    } else if (value === '--skip-media') {
      args.skipMedia = true
    } else if (value === '--contract-version') {
      args.contractVersion = true
    } else if (value === '--gui') {
      args.gui = true
    } else if (value === '--silent') {
      args.silent = true
    } else if (value === '--external-splash') {
      args.externalSplash = true
    } else if (value === '--progress-file') {
      const next = argv[index + 1]
      if (next && !next.startsWith('--')) {
        args.progressFile = path.resolve(next)
        index += 1
      }
    }
  }
  return args
}

/**
 * @param {string} result
 * @returns {string}
 */
function resultText(result) {
  const names = { pass: '通过', missing: '缺失', incomplete: '不完整', blocked: '阻断', unknown: '未知', skip: '跳过' }
  return names[result] || '未知'
}

/**
 * 单次 HTTP 探测：只认 2xx~3xx
 * @param {number} port
 * @param {string} host
 * @param {number} timeoutMs
 * @returns {Promise<boolean>}
 */
function httpProbe(port, host, timeoutMs) {
  return new Promise((resolve) => {
    const request = http.get({ host, port, path: '/', timeout: timeoutMs }, (response) => {
      response.resume()
      const status = response.statusCode || 0
      resolve(status >= 200 && status < 400)
    })
    request.on('error', () => resolve(false))
    request.on('timeout', () => {
      request.destroy()
      resolve(false)
    })
  })
}

/**
 * 开发服务器就绪探测：vite 默认监听 localhost，在 Windows 上可能只绑定 IPv6(::1)，
 * 因此 127.0.0.1 与 localhost 都要试
 * @param {number} port
 * @param {number} timeoutMs
 * @returns {Promise<boolean>}
 */
async function httpReady(port, timeoutMs = 2000) {
  if (await httpProbe(port, '127.0.0.1', timeoutMs)) return true
  return httpProbe(port, 'localhost', timeoutMs)
}

/**
 * @param {string} root
 * @param {string} kind
 * @returns {string}
 */
function openDevLog(root, kind) {
  const now = new Date()
  const pad = (/** @type {number} */ value) => String(value).padStart(2, '0')
  const name = `${kind}-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.log`
  const dir = path.join(root, LOG_DIR)
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, name)
}

/**
 * @param {string} file
 * @returns {number | null}
 */
function readPortFromLog(file) {
  try {
    const text = fs.readFileSync(file, 'utf-8')
    return parsePort(text).port
  } catch {
    return null
  }
}

/**
 * @param {string} code
 * @param {string} root
 * @param {boolean} noPause
 * @param {string} [progressFile]
 * @param {number} [lastPercent]
 */
async function fail(code, root, noPause, progressFile, lastPercent) {
  const meta = describe(code)
  const resolvedLog = path.resolve(logPath(root, 'launch'))
  console.log('')
  console.log(`错误码：${code}`)
  console.log(`原因：${meta.message}`)
  console.log(`建议：${meta.suggestion}`)
  console.log(`日志：${resolvedLog}`)
  log(root, { phase: '失败', item: '启动', result: '失败', code, detail: meta.message })
  if (progressFile) {
    writeProgressAtomic(progressFile, {
      percent: typeof lastPercent === 'number' ? lastPercent : 20,
      stage: '启动遇到问题',
      detail: meta.message,
      status: 'error',
      errorCode: code,
      errorReason: meta.message,
      errorSuggestion: meta.suggestion,
      logFile: resolvedLog,
      launcherPid: process.pid
    })
  }
  await waitAnyKey({ noPause })
}

/**
 * @param {string} root
 * @param {string} progressFile
 */
function spawnElectronSplash(root, progressFile) {
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  const runner = path.join(root, 'scripts', 'launcher', 'splash-runner.cjs')
  if (!fs.existsSync(exe) || !fs.existsSync(runner)) return false
  try {
    // windowsHide 必须为 false，否则 Electron splash 窗口在 Windows 上不会显现
    const child = spawn(exe, [runner, progressFile, root], {
      cwd: root,
      detached: true,
      windowsHide: false,
      stdio: 'ignore',
      env: electronEnv()
    })
    child.unref()
    return true
  } catch {
    return false
  }
}

/**
 * @param {string} root
 * @param {import('./lib/config.cjs').LauncherConfig} config
 * @param {LaunchArgs} args
 * @returns {boolean}
 */
function canFastProdLaunch(root, config, args) {
  if (args.mode !== 'auto' && args.mode !== 'prod') return false
  const requiredFiles = [
    path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
    path.join(root, 'out', 'main', 'index.js'),
    path.join(root, 'out', 'preload', 'index.js'),
    path.join(root, 'out', 'renderer', 'index.html'),
    path.join(root, 'node_modules', 'electron', 'package.json'),
    path.join(root, 'node_modules', 'electron-vite', 'package.json'),
    path.join(root, 'node_modules', 'vite', 'package.json'),
    path.join(root, 'node_modules', 'react', 'package.json'),
    path.join(root, 'node_modules', 'react-dom', 'package.json')
  ]
  if (!requiredFiles.every((file) => fs.existsSync(file))) return false
  if (config.autoSetupMedia && !args.skipMedia && !probeMediaEnv(root).ready) return false
  return true
}

/**
 * @returns {Promise<number>}
 */
async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.contractVersion) {
    console.log(`LAUNCHER_VERSION=${LAUNCHER_VERSION}`)
    console.log(`CONTRACT=${CONTRACT_VERSION}`)
    return 0
  }

  const root = ROOT
  ensureRuntimePath(root)
  const { config, warnings } = load(root, { defaultMode: args.mode, debugWindow: args.debugWindow })
  rotate(root, { retentionDays: config.logRetentionDays, maxFiles: config.logMaxFiles })

  const useGui = args.gui && !args.silent
  const noPause = args.noPause || useGui || args.silent
  const progressFile = useGui
    ? args.progressFile || path.join(root, TMP_DIR, `progress-${process.pid}.json`)
    : ''
  let currentPercent = 6

  /**
   * @param {number} percent
   * @param {string} stage
   * @param {string} detail
   * @param {number} stepIndex
   * @param {Partial<import('./lib/splash-template.cjs').ProgressPayload>} [extra]
   */
  const emitProgress = (percent, stage, detail, stepIndex, extra) => {
    currentPercent = percent
    if (!progressFile) return
    writeProgressAtomic(progressFile, {
      percent,
      stage,
      detail,
      stepIndex,
      status: 'running',
      launcherPid: process.pid,
      ...(extra || {})
    })
  }

  if (useGui) {
    emitProgress(6, '初始化启动器', '正在读取配置与主题设置…', 0)
    if (!args.externalSplash) {
      spawnElectronSplash(root, progressFile)
    }
  }

  section('AI 日程助手启动器')
  line(`版本 ${LAUNCHER_VERSION} · 契约 ${CONTRACT_VERSION}`)
  for (const warning of warnings) line(`提示：${warning}`)

  emitProgress(12, '检查运行实例', '确认是否已有 AI 日程助手在运行…', 0)
  const now = Date.now()
  const mark = read(root)
  const status = evaluate(mark, now, mark.state === 'running' ? isElectronPidAlive : isPidAlive)

  if (status === 'starting') {
    const suppression = describeSuppression(mark, now)
    line(suppression.text)
    emitProgress(16, '正在启动中', suppression.text, 0)
    await sleep(suppression.waitSeconds)
    if (progressFile) {
      emitProgress(100, '启动任务已在后台进行', '即将进入应用…', 3, { status: 'done' })
    }
    return 1
  }
  let resolvedStatus = status
  if (resolvedStatus === 'running') {
    if (args.silent) {
      line('应用已经在运行，静默启动无需重复打开')
      return 0
    }
    line('应用已经在运行，正在尝试唤起已有窗口…')
    emitProgress(78, '应用已在运行', '正在唤起已有窗口…', 3)
    const ackFile = path.join(root, TMP_DIR, `wake-${process.pid}-${Date.now()}.json`)
    wakeExisting(root, { ackFile, progressFile })
    const wakeRes = await waitForWake(root, WINDOW_TITLE, 6000, ackFile)
    try {
      if (fs.existsSync(ackFile)) fs.unlinkSync(ackFile)
    } catch {
      // 清理临时握手文件失败不阻断流程
    }
    const progAfter = progressFile ? readProgressFile(progressFile) : null
    const woken = wakeRes.ok || Boolean(progAfter && progAfter.status === 'done')
    if (woken) {
      log(root, { phase: '启动', item: '重复双击', result: '通过', code: '' })
      if (wakeRes.mainPid && wakeRes.mainPid !== mark.pid) {
        writeRunning(root, wakeRes.mainPid, wakeRes.mainPid, Date.now(), mark.mode === 'dev' ? 'dev' : 'prod', mark.port || config.portRange, mark.fallbackUsed)
      }
      line('已唤起应用窗口')
      emitProgress(100, '已唤起窗口', 'AI 日程助手已在运行', 3, { status: 'done' })
      return 0
    }
    if (!isElectronPidAlive(mark.pid)) {
      log(root, { phase: '启动', item: '重复双击', result: '已清理', code: '', detail: '原实例已退出，继续启动新实例' })
      resolvedStatus = 'stale'
    } else {
      log(root, { phase: '启动', item: '重复双击', result: '失败', code: 'E_LAUNCH_ALREADY_RUNNING' })
      await fail('E_LAUNCH_ALREADY_RUNNING', root, noPause, progressFile, currentPercent)
      return 1
    }
  }
  if (resolvedStatus === 'stale') {
    clear(root)
  }

  writeAtomic(root, {
    ...idleMark(now),
    state: 'starting',
    pid: process.pid,
    devServerPid: 0,
    startedAt: now,
    mode: args.mode,
    launcherVersion: LAUNCHER_VERSION
  })

  let mode = 'prod'
  let modeLabel = '生产模式'
  let reason = '构建产物完整（快速启动）'
  let port = config.portRange

  if (canFastProdLaunch(root, config, args)) {
    section('启动模式')
    line(`启动模式：${modeLabel}（原因：${reason}）`)
    log(root, { phase: '模式选择', item: '启动模式', result: '通过', detail: `${modeLabel}：${reason}` })
    emitProgress(72, '快速校验完成', '构建与离线组件就绪，正在拉起主程序…', 2)
  } else {
    section('环境检测')
    emitProgress(20, '检测运行环境', '正在检查系统版本、Node.js 与项目完整性…', 0)
    const report = await probeAll({ root, mode: 'launch', startPort: config.portRange, portCount: 5 })
    for (const probe of report.items) {
      item(probe.order, probe.name, resultText(probe.result))
      log(root, {
        phase: '检测',
        item: probe.name,
        result: probe.result === 'pass' ? '通过' : probe.result === 'missing' ? '缺失' : probe.result === 'unknown' ? '未知' : '失败',
        code: probe.code || '',
        durationMs: probe.durationMs || 0,
        detail: probe.detail || ''
      })
    }
    emitProgress(34, '环境检测完成', '正在校验项目依赖与运行文件…', 1)

    let repaired = false
    const depsItem = report.items.find((entry) => entry.order === 4)
    if (depsItem && depsItem.result === 'missing') {
      emitProgress(38, '安装项目依赖', '首次运行将自动安装依赖，请勿关闭窗口…', 1)
      const result = await repairDeps(root, {
        autoInstall: config.autoInstall,
        gui: useGui,
        onProgress: ({ elapsedSec, message }) => {
          const pct = Math.min(52, 38 + Math.floor(elapsedSec / 6))
          emitProgress(pct, '正在安装项目依赖', message ? `${message.slice(0, 48)} (${elapsedSec}s)` : `后台安装进行中 (${elapsedSec}s)…`, 1)
        }
      })
      if (result.cancelled) {
        clear(root)
        await fail('E_LAUNCH_DEPS_MISSING', root, noPause, progressFile, currentPercent)
        return 2
      }
      if (!result.ok) {
        clear(root)
        await fail(result.code || 'E_LAUNCH_DEPS_MISSING', root, noPause, progressFile, currentPercent)
        return 2
      }
      repaired = true
    }
    const binaryItem = report.items.find((entry) => entry.order === 5)
    if (binaryItem && binaryItem.result === 'missing') {
      emitProgress(54, '修复 Electron 运行环境', '正在自动补齐桌面端运行文件…', 1)
      const result = await repairBinary(root, {
        autoRepairBinary: config.autoRepairBinary,
        gui: useGui,
        onProgress: ({ elapsedSec }) => {
          const pct = Math.min(60, 54 + Math.floor(elapsedSec / 6))
          emitProgress(pct, '正在下载 Electron 运行文件', `后台配置中 (${elapsedSec}s)…`, 1)
        }
      })
      if (!result.ok) {
        clear(root)
        await fail(result.code || 'E_LAUNCH_ELECTRON_BINARY_MISSING', root, noPause, progressFile, currentPercent)
        return 2
      }
      repaired = true
    }

    const finalReport = repaired ? await probeAll({ root, mode: 'launch', startPort: config.portRange, portCount: 5 }) : report
    const derived = deriveMode(finalReport)

    mode = args.mode === 'auto' ? derived.mode : args.mode
    if (mode === 'blocked') {
      clear(root)
      const code = derived.reason.includes('端口') ? 'E_LAUNCH_PORT_IN_USE' : 'E_LAUNCH_SELFCHECK_BLOCKED'
      await fail(code, root, noPause, progressFile, currentPercent)
      return 2
    }
    if (mode === 'repair') {
      clear(root)
      await fail('E_LAUNCH_DEPS_MISSING', root, noPause, progressFile, currentPercent)
      return 2
    }

    let autoBuilt = false
    const artifactsItem = finalReport.items.find((entry) => entry.order === 6)
    if (args.mode === 'auto' && artifactsItem && artifactsItem.result === 'incomplete') {
      emitProgress(64, '首次构建应用', '正在生成本地运行产物，完成后启动更快…', 2)
      const built = await buildArtifacts(root, {
        gui: useGui,
        onProgress: ({ elapsedSec }) => {
          const pct = Math.min(73, 64 + Math.floor(elapsedSec / 4))
          emitProgress(pct, '正在构建应用产物', `首次构建中 (${elapsedSec}s)…`, 2)
        }
      })
      if (built.ok) {
        mode = 'prod'
        autoBuilt = true
      } else {
        line('首次构建未成功，将改用开发模式启动')
        log(root, { phase: '修复', item: '首次构建', result: '失败', detail: built.detail || '回退开发模式' })
      }
    } else if (mode === 'prod' && artifactsItem && artifactsItem.result === 'incomplete') {
      emitProgress(64, '构建应用产物', '正在补齐生产模式构建产物…', 2)
      const built = await buildArtifacts(root, {
        gui: useGui,
        onProgress: ({ elapsedSec }) => {
          const pct = Math.min(73, 64 + Math.floor(elapsedSec / 4))
          emitProgress(pct, '正在构建应用产物', `构建中 (${elapsedSec}s)…`, 2)
        }
      })
      if (!built.ok) {
        clear(root)
        await fail('E_LAUNCH_BUILD_INCOMPLETE', root, noPause, progressFile, currentPercent)
        return 2
      }
    } else {
      emitProgress(68, '校验应用构建产物', '构建产物完整，准备检查离线识别能力…', 2)
    }

    if (config.autoSetupMedia && !args.skipMedia) {
      const media = probeMediaEnv(root)
      if (!media.ready) {
        section('离线识别环境配置')
        line('首次运行将自动配置离线图片识别、语音转写与 PDF/DOCX 读取环境（失败不影响打开应用）')
        emitProgress(75, '配置离线识别与语音模型', '首次将自动配置本地 OCR/语音组件…', 2)
        const mediaResult = await repairMedia(root, {
          autoSetupMedia: config.autoSetupMedia,
          gui: useGui,
          onProgress: ({ elapsedSec }) => {
            const pct = Math.min(82, 75 + Math.floor(elapsedSec / 8))
            emitProgress(pct, '配置离线识别组件', `后台配置进行中 (${elapsedSec}s)…`, 2)
          }
        })
        if (!mediaResult.ok) {
          line(`提示：离线识别环境暂未完全配置（${mediaResult.detail}），不影响应用正常启动；可在应用设置中配置云端 AI，或联网后再次双击启动自动补齐`)
        }
      }
    }

    modeLabel = mode === 'prod' ? '生产模式' : '开发模式'
    reason = mode === 'prod' ? (autoBuilt ? '首次启动已完成应用构建' : '构建产物完整') : derived.reason
    section('启动模式')
    line(`启动模式：${modeLabel}（原因：${reason}）`)
    log(root, { phase: '模式选择', item: '启动模式', result: '通过', detail: `${modeLabel}：${reason}` })

    if (mode === 'dev') {
      const portResult = await findFreePort(config.portRange, 5)
      if (portResult.port === null) {
        clear(root)
        await fail('E_LAUNCH_PORT_IN_USE', root, noPause, progressFile, currentPercent)
        return 2
      }
      port = portResult.port || config.portRange
    }
  }

  emitProgress(85, '启动 AI 日程助手', args.silent ? '正在静默启动并驻留系统托盘…' : `正在以${modeLabel}拉起主程序…`, 3)
  const launchNow = Date.now()
  const started = await startApplication(root, mode, port, { progressFile, useGui, silent: args.silent })
  emitProgress(90, '等待主窗口就绪', '正在加载本地日程与 AI 对话模块…', 3)
  const ready = await waitReady(root, mode, port, started, config.launchTimeoutSec * 1000, {
    progressFile,
    silent: args.silent
  })

  if (!ready.ok) {
    if (mode === 'prod') {
      line('生产模式启动失败，已自动改用开发模式')
      log(root, { phase: '启动', item: '模式回退', result: '失败', code: 'E_LAUNCH_START_FAILED', detail: '生产失败，回退开发模式一次' })
      emitProgress(86, '切换开发模式重试', '生产模式启动超时，正在自动改用开发模式…', 3)
      const devPort = await findFreePort(config.portRange, 5)
      if (devPort.port === null) {
        clear(root)
        await fail('E_LAUNCH_PORT_IN_USE', root, noPause, progressFile, currentPercent)
        return 2
      }
      const devStarted = await startApplication(root, 'dev', devPort.port, { progressFile, useGui, silent: args.silent })
      const devReady = await waitReady(root, 'dev', devPort.port, devStarted, 120000, {
        progressFile,
        silent: args.silent
      })
      if (!devReady.ok) {
        clear(root)
        await fail('E_LAUNCH_START_FAILED', root, noPause, progressFile, currentPercent)
        return 2
      }
      writeRunning(root, devStarted.pid, devReady.mainPid, launchNow, 'dev', devPort.port, true)
      section('启动成功')
      line('应用已启动')
      emitProgress(100, '启动完成', '正在打开 AI 日程助手…', 3, { status: 'done', mainPid: devReady.mainPid || devStarted.pid })
      await finish(args.debugWindow, useGui || args.silent)
      return 0
    }
    clear(root)
    await fail(ready.code || 'E_LAUNCH_START_FAILED', root, noPause, progressFile, currentPercent)
    return 2
  }

  writeRunning(root, started.pid, ready.mainPid, launchNow, mode, port, false)
  section('启动成功')
  line('应用已启动')
  log(root, { phase: '成功', item: '启动', result: '通过', detail: `${modeLabel}，端口 ${port}` })
  emitProgress(100, '启动完成', '正在打开 AI 日程助手…', 3, { status: 'done', mainPid: ready.mainPid || started.pid })
  await finish(args.debugWindow, useGui || args.silent)
  return 0
}

/**
 * @param {boolean} debugWindow
 * @param {boolean} [fastExit]
 * @returns {Promise<void>}
 */
async function finish(debugWindow, fastExit) {
  if (debugWindow) {
    await waitAnyKey({})
    return
  }
  if (fastExit) return
  await sleep(3)
}

/**
 * @param {string} root
 * @param {'dev' | 'prod'} mode
 * @param {number} port
 * @param {{ progressFile?: string, useGui?: boolean, silent?: boolean }} [opts]
 * @returns {Promise<{ pid: number, logFile?: string, beforePids: number[] }>}
 */
async function startApplication(root, mode, port, opts) {
  const before = snapshotElectronPids()
  const extraEnv = {
    ...electronEnv(),
    ...(opts && opts.progressFile ? { PA_PROGRESS_FILE: opts.progressFile } : {}),
    ...(opts && opts.useGui ? { PA_LAUNCHER_SPLASH: '1' } : {}),
    ...(opts && opts.silent ? { PA_START_SILENT: '1' } : {})
  }
  if (mode === 'dev') {
    const entry = path.join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
    const logFile = openDevLog(root, 'dev')
    const out = fs.openSync(logFile, 'a')
    const child = spawn(process.execPath, [entry, 'dev'], {
      cwd: root,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', out, out],
      env: extraEnv
    })
    child.unref()
    log(root, { phase: '启动', item: '开发服务', result: '通过', detail: `端口 ${port}` })
    return { pid: child.pid || 0, logFile, beforePids: before.pids }
  }
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  // windowsHide 必须为 false：带 CREATE_NO_WINDOW 拉起 Electron 时，主窗口会被创建但始终不显示
  const electronArgs = [root]
  if (opts && opts.silent) electronArgs.push('--silent')
  if (opts && opts.progressFile) electronArgs.push(`--progress-file=${opts.progressFile}`)
  const child = spawn(exe, electronArgs, {
    cwd: root,
    detached: true,
    windowsHide: Boolean(opts && opts.silent),
    stdio: 'ignore',
    env: extraEnv
  })
  let exited = false
  child.on('exit', () => {
    exited = true
  })
  child.unref()
  log(root, { phase: '启动', item: '生产进程', result: '通过', detail: `端口 ${port}` })
  return { pid: child.pid || 0, beforePids: before.pids, hasExited: () => exited }
}

/**
 * @param {string} root
 * @param {'dev' | 'prod'} mode
 * @param {number} port
 * @param {{ pid: number, logFile?: string, beforePids: number[], hasExited?: () => boolean }} started
 * @param {number} timeoutMs
 * @param {{ progressFile?: string, silent?: boolean }} [opts]
 * @returns {Promise<{ ok: boolean, code?: string, mainPid?: number }>}
 */
async function waitReady(root, mode, port, started, timeoutMs, opts) {
  const deadline = Date.now() + timeoutMs
  const spawnedAt = Date.now()
  const progressFile = opts && opts.progressFile ? opts.progressFile : ''
  const silent = Boolean(opts && opts.silent)
  let lastTitleCheckAt = 0
  let cachedTitle = 'miss'
  let lastSnapshotAt = 0
  let cachedNewPid = null

  while (Date.now() < deadline) {
    const now = Date.now()
    if (progressFile) {
      const prog = readProgressFile(progressFile)
      if (prog && prog.status === 'done') {
        log(root, { phase: '等待', item: '就绪判据', result: '通过', detail: `进度文件就绪通知（${mode}）` })
        return { ok: true, mainPid: prog.mainPid || cachedNewPid || started.pid }
      }
    }

    if (now - lastSnapshotAt >= 600) {
      lastSnapshotAt = now
      const after = snapshotElectronPids()
      cachedNewPid = findNewMainPid({ pids: started.beforePids }, after)
    }
    const newPid = cachedNewPid
    const alive = newPid !== null && isPidAlive(newPid)

    if (silent && alive && now - spawnedAt >= 2000) {
      log(root, { phase: '等待', item: '就绪判据', result: '通过', detail: `静默托盘模式进程存活（${mode}）` })
      return { ok: true, mainPid: newPid || started.pid }
    }

    if (now - lastTitleCheckAt >= 1500) {
      lastTitleCheckAt = now
      cachedTitle = hasWindowTitle(WINDOW_TITLE)
    }
    const title = cachedTitle

    // 判据一：窗口标题命中，最可靠，开发与生产模式通用
    if (title === 'hit') {
      log(root, { phase: '等待', item: '就绪判据', result: '通过', detail: `窗口标题命中（${mode}，端口 ${port}）` })
      return { ok: true, mainPid: newPid || started.pid }
    }
    // 判据二：标题探测不可用（tasklist 过滤失效）时，退回进程存活判定
    if (title === 'unavailable' && alive) {
      await new Promise((resolve) => setTimeout(resolve, 400))
      if (isPidAlive(newPid)) {
        log(root, { phase: '等待', item: '就绪判据', result: '通过', detail: `标题探测不可用，进程存活（${mode}）` })
        return { ok: true, mainPid: newPid }
      }
      continue
    }
    // 判据三：开发模式下开发服务器确实可访问，且 Electron 进程存活
    const actualPort = started.logFile ? readPortFromLog(started.logFile) : null
    const targetPort = actualPort || port
    if (mode === 'dev' && alive && (await httpReady(targetPort))) {
      log(root, { phase: '等待', item: '就绪判据', result: '通过', detail: `开发服务可访问且进程存活 port=${targetPort}` })
      return { ok: true, mainPid: newPid }
    }
    // 判据四：生产进程已提前退出（例如单实例转交失败或崩溃），快速检查一次并退出，避免傻等 180 秒
    if (mode === 'prod' && started.hasExited && started.hasExited() && now - spawnedAt >= 2200) {
      if (progressFile) {
        const prog = readProgressFile(progressFile)
        if (prog && prog.status === 'done') {
          return { ok: true, mainPid: prog.mainPid || started.pid }
        }
      }
      if (hasWindowTitle(WINDOW_TITLE) === 'hit') {
        return { ok: true, mainPid: newPid || started.pid }
      }
      log(root, { phase: '等待', item: '就绪判据', result: '失败', code: 'E_LAUNCH_START_FAILED', detail: '生产进程提前退出' })
      return { ok: false, code: 'E_LAUNCH_START_FAILED' }
    }
    // 判据五：生产模式下进程存活超过 10 秒仍未命中标题，按降级判定放行
    if (mode === 'prod' && alive && now - spawnedAt >= 10000) {
      log(root, { phase: '等待', item: '就绪判据', result: '通过', detail: '生产进程存活，标题未命中（降级判定）' })
      return { ok: true, mainPid: newPid }
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  log(root, { phase: '等待', item: '就绪判据', result: '超时', code: 'E_LAUNCH_TIMEOUT' })
  return { ok: false, code: 'E_LAUNCH_TIMEOUT' }
}

/**
 * @param {string} root
 * @param {number} pid
 * @param {number} mainPid
 * @param {number} startedAt
 * @param {'dev' | 'prod'} mode
 * @param {number} port
 * @param {boolean} fallbackUsed
 */
function writeRunning(root, pid, mainPid, startedAt, mode, port, fallbackUsed) {
  writeAtomic(root, {
    ...idleMark(Date.now()),
    state: 'running',
    pid: mainPid || pid,
    devServerPid: mode === 'dev' ? pid : 0,
    startedAt,
    mode,
    port,
    fallbackUsed,
    launcherVersion: LAUNCHER_VERSION
  })
}

module.exports = { parseArgs }

if (require.main === module) {
  main()
    .then((code) => {
      process.exitCode = code
    })
    .catch(() => {
      clear(ROOT)
      console.log('错误码：E_LAUNCH_START_FAILED')
      console.log('原因：启动器内部异常')
      console.log('建议：查看日志后重试')
      console.log(`日志：${path.resolve(logPath(ROOT, 'launch'))}`)
      log(ROOT, { phase: '失败', item: '启动器', result: '失败', code: 'E_LAUNCH_START_FAILED', detail: '内部异常' })
      process.exitCode = 3
    })
    .finally(() => {
      setTimeout(() => process.exit(process.exitCode || 0), 10)
    })
}