// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
const { electronEnv } = require('./child-env.cjs')

/**
 * @typedef {object} ProcessSnapshot
 * @property {number[]} pids
 */

/**
 * @param {string} command
 * @param {string[]} args
 * @param {number} timeoutMs
 * @returns {string}
 */
function runSafe(command, args, timeoutMs, extraEnv) {
  try {
    return execFileSync(command, args, {
      timeout: timeoutMs,
      encoding: 'utf-8',
      windowsHide: true,
      ...(extraEnv ? { env: { ...process.env, ...extraEnv } } : {})
    })
  } catch {
    return ''
  }
}

/**
 * @param {string} csv
 * @param {string} imageName
 * @returns {number[]}
 */
function parseTasklistCsv(csv, imageName) {
  /** @type {number[]} */
  const pids = []
  for (const rawLine of csv.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line.startsWith('"')) continue
    const fields = line.split('","').map((field) => field.replace(/^"|"$/g, ''))
    if (fields.length < 2) continue
    if (fields[0].toLowerCase() !== imageName.toLowerCase()) continue
    const pid = Number(fields[1])
    if (Number.isFinite(pid)) pids.push(pid)
  }
  return pids
}

/**
 * @returns {ProcessSnapshot}
 */
function snapshotElectronPids() {
  const csv = runSafe('tasklist', ['/FI', 'IMAGENAME eq electron.exe', '/FO', 'CSV', '/NH'], 4000)
  return { pids: parseTasklistCsv(csv, 'electron.exe') }
}

/**
 * @param {ProcessSnapshot} before
 * @param {ProcessSnapshot} after
 * @returns {number | null}
 */
function findNewMainPid(before, after) {
  const previous = new Set(before.pids)
  const fresh = after.pids.filter((pid) => !previous.has(pid))
  return fresh.length > 0 ? fresh[0] || null : null
}

/**
 * @param {number} pid
 * @returns {boolean}
 */
function isPidAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false
  const csv = runSafe('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], 3000)
  return csv.includes(`"${pid}"`) || csv.includes(`,${pid},`)
}

/**
 * 校验目标 PID 确实属于正在运行的 electron.exe，避免 Windows PID 复用误判。
 * @param {number} pid
 * @returns {boolean}
 */
function isElectronPidAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false
  const csv = runSafe(
    'tasklist',
    ['/FI', `PID eq ${pid}`, '/FI', 'IMAGENAME eq electron.exe', '/FO', 'CSV', '/NH'],
    3000
  )
  return parseTasklistCsv(csv, 'electron.exe').includes(pid)
}

/**
 * @param {string} title
 * @returns {'hit' | 'miss' | 'unavailable'}
 */
function hasWindowTitle(title) {
  const psScript = [
    '$t = $env:PA_TARGET_TITLE;',
    '$h = Get-Process -Name electron -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like ("*" + $t + "*") };',
    'if ($h) { "HIT" } else { "MISS" }'
  ].join(' ')
  const out = runSafe('powershell.exe', ['-NoProfile', '-Command', psScript], 4000, {
    PA_TARGET_TITLE: title
  }).trim()
  if (out === 'HIT') return 'hit'
  if (out === 'MISS') return 'miss'

  const csv = runSafe('tasklist', ['/FI', `WINDOWTITLE eq ${title}`, '/FO', 'CSV', '/NH'], 4000)
  if (!csv.trim()) return 'unavailable'
  if (/^(?:INFO|信息):/i.test(csv.trim())) return 'unavailable'
  return csv.includes('electron.exe') ? 'hit' : 'miss'
}

/**
 * @param {string} root
 * @param {{ ackFile?: string, progressFile?: string }} [opts]
 * @returns {boolean}
 */
function wakeExisting(root, opts) {
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  const ackFile = opts && opts.ackFile ? opts.ackFile : ''
  const progressFile = opts && opts.progressFile ? opts.progressFile : ''
  const args = [root]
  if (ackFile) args.push(`--wake-ack=${ackFile}`)
  if (progressFile) args.push(`--progress-file=${progressFile}`)
  try {
    const child = spawn(exe, args, {
      cwd: root,
      detached: true,
      windowsHide: false,
      stdio: 'ignore',
      env: {
        ...electronEnv(),
        ...(progressFile ? { PA_PROGRESS_FILE: progressFile } : {})
      }
    })
    child.unref()
    return true
  } catch {
    return false
  }
}

/**
 * @param {string} ackFile
 * @returns {{ ok: boolean, mainPid?: number }}
 */
function readWakeAck(ackFile) {
  if (!ackFile) return { ok: false }
  try {
    if (!fs.existsSync(ackFile)) return { ok: false }
    const raw = JSON.parse(fs.readFileSync(ackFile, 'utf-8'))
    if (raw && raw.ok === true) {
      try {
        fs.unlinkSync(ackFile)
      } catch {
        // 清理临时握手文件失败不影响唤醒判定
      }
      return {
        ok: true,
        ...(typeof raw.mainPid === 'number' && raw.mainPid > 0 ? { mainPid: raw.mainPid } : {})
      }
    }
  } catch {
    // 忽略尚未写完或损坏的握手文件
  }
  return { ok: false }
}

/**
 * @param {string} root
 * @param {string} title
 * @param {number} timeoutMs
 * @param {string} [ackFile]
 * @returns {Promise<{ ok: boolean, mainPid?: number }>}
 */
async function waitForWake(root, title, timeoutMs, ackFile) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ack = readWakeAck(ackFile || '')
    if (ack.ok) return ack
    if (hasWindowTitle(title) === 'hit') return { ok: true }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return { ok: false }
}

/**
 * @param {string} root
 * @param {string} title
 * @param {number} timeoutMs
 * @returns {Promise<boolean>}
 */
async function waitForWindow(root, title, timeoutMs) {
  const res = await waitForWake(root, title, timeoutMs)
  return res.ok
}

module.exports = {
  snapshotElectronPids,
  findNewMainPid,
  isPidAlive,
  isElectronPidAlive,
  hasWindowTitle,
  wakeExisting,
  waitForWake,
  waitForWindow,
  parseTasklistCsv
}