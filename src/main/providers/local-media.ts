import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dirname, resolve, join } from 'node:path'
import { existsSync } from 'node:fs'
import type { Logger } from '../observability/logger'
import { ok, fail } from '@shared/result'
import { messageKeyOf } from '@shared/error-catalog'

const run = promisify(execFile)
function mediaRoot(): string {
  const packaged = process.resourcesPath
  if (__dirname.includes('app.asar') && packaged) return packaged
  let nearestProject: string | undefined
  for (let dir = resolve(__dirname); ; dir = dirname(dir)) {
    const hasScript = existsSync(join(dir, 'scripts', 'media.py'))
    const hasPython = existsSync(join(dir, '.media-env', 'python.exe'))
    if (hasScript && hasPython) return dir
    if (hasScript || hasPython) nearestProject ??= dir
    if (dir === dirname(dir)) break
  }
  return nearestProject ?? resolve(__dirname, '../..')
}

export async function captureLensPatch(bounds: Electron.Rectangle): Promise<Buffer | null> {
  const root = mediaRoot()
  const python = join(root, '.media-env', 'python.exe')
  if (!existsSync(python)) return null
  const { x, y, width, height } = bounds
  const args = [x, y, x + width, y + height].map(String)
  const { stdout } = await run(python, ['-I', join(root, 'scripts', 'media.py'), 'lens', ...args],
    { cwd: root, windowsHide: true, timeout: 700, maxBuffer: 8 * 1024 * 1024, encoding: 'buffer' })
  return stdout
}

export function extractDocument(format: 'pdf' | 'docx', bytes: ArrayBuffer): Promise<string> {
  const root = mediaRoot()
  return new Promise((resolveText, reject) => {
    const child = execFile(join(root, '.media-env', 'python.exe'),
      ['-I', '-X', 'utf8', join(root, 'scripts', 'media.py'), format],
      { cwd: root, windowsHide: true, timeout: 30000, maxBuffer: 256 * 1024 },
      (error, stdout) => {
        if (error) reject(new Error('文档读取失败，请检查文件是否损坏或已加密。'))
        else resolveText(stdout.trim())
      })
    child.stdin?.on('error', () => { /* 进程退出时由回调报告读取失败 */ })
    child.stdin?.end(Buffer.from(bytes))
  })
}

async function recognize(channel: 'vision' | 'asr', path: string, logger?: Logger) {
  const root = mediaRoot()
  const started = Date.now()
  try {
    const result = await run(join(root, '.media-env', 'python.exe'),
      ['-I', '-X', 'utf8', join(root, 'scripts', 'media.py'), channel, path],
      { cwd: root, windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 })
    const text = result.stdout.trim()
    if (text.length === 0) {
      if (channel === 'vision') {
        return fail('E_OCR_NO_TEXT', messageKeyOf('E_OCR_NO_TEXT'), true, {
          failureCategory: 'unparsable',
          failureMeta: { stage: 'result_parse', receivedFirstByte: false, elapsedMs: Date.now() - started }
        })
      }
      return fail('E_ASR_FAIL', messageKeyOf('E_ASR_FAIL'), true)
    }
    return ok({ text })
  } catch (error) {
    const processError = error as { code?: number | string; killed?: boolean; stderr?: string }
    const timeout = processError.killed === true
    const missingRuntime = processError.code === 'ENOENT' || /ModuleNotFoundError|can't open file/.test(processError.stderr ?? '')
    const invalidImage = channel === 'vision' && /UnidentifiedImageError|image file is truncated|DecompressionBombError/.test(processError.stderr ?? '')
    const reason = timeout ? 'timeout' : missingRuntime ? 'missing_runtime' : invalidImage ? 'invalid_image' : 'process_error'
    const code = timeout ? 'E_AI_TIMEOUT' : invalidImage ? 'E_VALIDATION_FAILED' : channel === 'vision' ? 'E_AI_UNAVAILABLE' : 'E_ASR_FAIL'
    const failureCategory = timeout ? 'timeout' : missingRuntime ? 'modelUnavailable' : invalidImage ? 'unparsable' : 'serviceError'
    const elapsedMs = Date.now() - started
    logger?.failure(channel === 'vision' ? 'ocr.failed' : 'asr.failed', code, elapsedMs, failureCategory, {
      channel, sourceName: '本地媒体 · ' + reason
    })
    return fail(code, messageKeyOf(code), timeout, {
      failureCategory,
      details: { reason, exitCode: processError.code ?? 'unknown' },
      failureMeta: { stage: missingRuntime ? 'local_check' : 'result_parse', receivedFirstByte: false, elapsedMs }
    })
  }
}

export const localMedia = {
  extract: (path: string, logger?: Logger) => recognize('vision', path, logger),
  transcribe: (path: string, logger?: Logger) => recognize('asr', path, logger)
}
