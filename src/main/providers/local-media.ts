import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dirname, resolve, join } from 'node:path'
import { existsSync } from 'node:fs'
import type { Logger } from '../observability/logger'
import { ok, fail } from '@shared/result'
import { messageKeyOf } from '@shared/error-catalog'
import type { OcrResult } from './types'
import { z } from 'zod'

const coordinate = z.number().min(0).max(1)
const layoutSchema = z.object({
  text: z.string(),
  regions: z.array(z.object({ text: z.string(), left: coordinate, top: coordinate, right: coordinate, bottom: coordinate }))
})

const run = promisify(execFile)
function mediaRoot(): string {
  if (__dirname.includes('app.asar') && process.resourcesPath) return process.resourcesPath
  for (let dir = resolve(__dirname); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'scripts', 'media.py'))) return dir
    if (dir === dirname(dir)) return resolve(__dirname, '../..')
  }
}

function mediaHome(root: string): string {
  const shared = process.env.PA_SHARED_DIR
  if (shared && existsSync(join(shared, '.media-env', 'python.exe'))) return shared
  return root
}

export async function captureLensPatch(bounds: Electron.Rectangle): Promise<Buffer | null> {
  const root = mediaRoot()
  const python = join(mediaHome(root), '.media-env', 'python.exe')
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
    const child = execFile(join(mediaHome(root), '.media-env', 'python.exe'),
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
    const result = await run(join(mediaHome(root), '.media-env', 'python.exe'),
      ['-I', '-X', 'utf8', join(root, 'scripts', 'media.py'), channel, path, ...(channel === 'vision' ? ['--layout'] : [])],
      { cwd: root, windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 })
    const recognized: OcrResult = channel === 'vision'
      ? layoutSchema.parse(JSON.parse(result.stdout))
      : { text: result.stdout.trim() }
    const text = recognized.text.trim()
    if (text.length === 0) {
      if (channel === 'vision') {
        return fail('E_OCR_NO_TEXT', messageKeyOf('E_OCR_NO_TEXT'), true, {
          failureCategory: 'unparsable',
          failureMeta: { stage: 'result_parse', receivedFirstByte: false, elapsedMs: Date.now() - started }
        })
      }
      return fail('E_ASR_FAIL', messageKeyOf('E_ASR_FAIL'), true)
    }
    return ok({ ...recognized, text })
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
