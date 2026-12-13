import type { ImagePart, InputPart } from '@shared/ipc-contracts'
import { LIMITS } from '@shared/schemas'
import { decodeTextBytes } from '@shared/import/decode'
import { extractText } from '@shared/import/extract'
import { IMPORT_EXTENSIONS } from '@shared/import/limits'
import { validateImage } from './input-collector'

export const DOCUMENT_ACCEPT = [...IMPORT_EXTENSIONS, 'pdf', 'docx'].map(ext => '.' + ext).join(',')
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp'

const COMPRESS_THRESHOLD_BYTES = 220_000
const MAX_IMAGE_EDGE_PX = 1600
const JPEG_QUALITY = 0.84

export interface CompressedImageResult {
  readonly bytes: ArrayBuffer
  readonly mimeType: ImagePart['mimeType']
  readonly byteSize: number
  readonly fileName: string
}

async function decodeImageDimensions(
  file: File
): Promise<{ readonly width: number; readonly height: number; readonly draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; readonly dispose: () => void } | undefined> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      dispose: () => bitmap.close()
    }
  }
  if (typeof Image !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file)
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error('image_load_failed'))
        el.src = objectUrl
      })
      return {
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        dispose: () => URL.revokeObjectURL(objectUrl)
      }
    } catch {
      URL.revokeObjectURL(objectUrl)
      return undefined
    }
  }
  return undefined
}

/**
 * Preserve PNG glyphs up to the OCR resolution. Photos use the smaller JPEG budget.
 * Long screenshots are tiled by the local recognizer, so cap their short edge.
 */
export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  const originalMime = (file.type || 'image/png') as ImagePart['mimeType']
  const fallbackName = file.name || 'image.png'

  if (file.size <= COMPRESS_THRESHOLD_BYTES || typeof document === 'undefined') {
    return {
      bytes: await file.arrayBuffer(),
      mimeType: originalMime,
      byteSize: file.size,
      fileName: fallbackName
    }
  }

  let loaded: Awaited<ReturnType<typeof decodeImageDimensions>>
  try {
    loaded = await decodeImageDimensions(file)
    if (!loaded || loaded.width <= 0 || loaded.height <= 0) {
      return {
        bytes: await file.arrayBuffer(),
        mimeType: originalMime,
        byteSize: file.size,
        fileName: fallbackName
      }
    }

    const maxEdge = Math.max(loaded.width, loaded.height)
    const shortEdge = Math.min(loaded.width, loaded.height)
    const scaleEdge = maxEdge / shortEdge > 2.2 ? shortEdge : maxEdge
    const screenshot = originalMime === 'image/png'
    const scale = Math.min(1, (screenshot ? 2200 : MAX_IMAGE_EDGE_PX) / scaleEdge)
    if (screenshot && scale === 1) {
      return { bytes: await file.arrayBuffer(), mimeType: originalMime, byteSize: file.size, fileName: fallbackName }
    }
    const targetW = Math.max(1, Math.round(loaded.width * scale))
    const targetH = Math.max(1, Math.round(loaded.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return {
        bytes: await file.arrayBuffer(),
        mimeType: originalMime,
        byteSize: file.size,
        fileName: fallbackName
      }
    }

    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, targetW, targetH)
    loaded.draw(ctx, targetW, targetH)

    const mimeType = screenshot ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((out) => resolve(out), mimeType, JPEG_QUALITY)
    })

    if (blob && blob.size > 0 && blob.size < file.size) {
      return {
        bytes: await blob.arrayBuffer(),
        mimeType,
        byteSize: blob.size,
        fileName: screenshot ? fallbackName : fallbackName.replace(/\.[^.]+$/, '') + '.jpg'
      }
    }
  } catch {
    // Fall back to original file bytes if canvas compression is unavailable.
  } finally {
    loaded?.dispose()
  }

  return {
    bytes: await file.arrayBuffer(),
    mimeType: originalMime,
    byteSize: file.size,
    fileName: fallbackName
  }
}

export async function readChatAttachment(file: File, kind: 'file' | 'image'): Promise<InputPart> {
  if (!file.size) throw new Error('文件为空，请重新选择。')
  if (file.size > LIMITS.imageBytes) throw new Error('附件最大为 10 MB，请选用较小的文件。')
  if (kind === 'image') {
    const validation = validateImage(file.size, file.type)
    if (!validation.ok) throw new Error(validation.message)
    const compressed = await compressImageFile(file)
    const staged = await window.pa.agent.stageTempFile({
      fileName: compressed.fileName,
      mimeType: compressed.mimeType,
      bytes: compressed.bytes
    })
    return {
      kind: 'image',
      ...staged,
      mimeType: compressed.mimeType,
      byteSize: compressed.byteSize
    }
  }

  const format = file.name.split('.').pop()?.toLowerCase()
  let text: string
  if (format === 'pdf' || format === 'docx') {
    text = await window.pa.agent.extractDocument(format, await file.arrayBuffer())
  } else {
    const supported = IMPORT_EXTENSIONS.find(ext => ext === format)
    if (!supported) throw new Error('支持 PDF、DOCX、TXT、Markdown、CSV、ICS 和 JSON 文件。')
    const decoded = decodeTextBytes(new Uint8Array(await file.arrayBuffer()))
    if (!decoded.ok) throw new Error('无法读取文字，请检查文件格式。')
    // 保留 JSON 数值、表头和 Markdown 链接，便于回答附件里的具体问题。
    text = supported === 'ics'
      ? [extractText('ics', decoded.text).text, decoded.text].join('\n')
      : decoded.text
  }
  if (!text.trim()) throw new Error('没有读到文字。扫描版 PDF 可将页面截图后作为图片上传。')
  if (text.length > LIMITS.attachmentChars) throw new Error('单次可读取 32,000 个字符，请按章节拆分后发送。')
  return { kind: 'text', text: text.trim() }
}
