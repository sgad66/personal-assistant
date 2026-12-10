import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { MessageMediaAttachment } from '@shared/domain/types'

const SAFE_MEDIA_ID_RE = /^(img|aud)_[a-z0-9_-]{4,48}\.[a-z0-9]{2,5}$/

const EXT_TO_MIME: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4'
}

function extFrom(sourcePath: string, mimeType: string, kind: 'image' | 'voice'): string {
  const rawExt = extname(sourcePath).toLowerCase()
  if (rawExt && EXT_TO_MIME[rawExt]) return rawExt
  const cleanMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
  if (cleanMime === 'image/png') return '.png'
  if (cleanMime === 'image/jpeg') return '.jpg'
  if (cleanMime === 'image/webp') return '.webp'
  if (cleanMime === 'audio/wav' || cleanMime === 'audio/wave') return '.wav'
  if (cleanMime === 'audio/webm') return '.webm'
  if (cleanMime === 'audio/mpeg') return '.mp3'
  if (cleanMime === 'audio/ogg') return '.ogg'
  if (cleanMime === 'audio/mp4') return '.m4a'
  return kind === 'image' ? '.png' : '.wav'
}

export class ChatMediaStore {
  constructor(
    private readonly dir: string,
    private readonly maxFiles = 200
  ) {}

  saveFromFile(
    sourcePath: string,
    kind: 'image' | 'voice',
    mimeType: string,
    meta?: { readonly durationMs?: number; readonly fileName?: string }
  ): MessageMediaAttachment | undefined {
    if (!sourcePath || !existsSync(sourcePath)) return undefined
    mkdirSync(this.dir, { recursive: true })
    const ext = extFrom(sourcePath, mimeType, kind)
    const prefix = kind === 'image' ? 'img' : 'aud'
    const mediaId = `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}${ext}`
    const target = join(this.dir, mediaId)
    copyFileSync(sourcePath, target)
    this.pruneOverflow()
    const cleanMime = EXT_TO_MIME[ext] ?? mimeType.split(';')[0]?.trim() ?? (kind === 'image' ? 'image/png' : 'audio/wav')
    return {
      kind,
      mediaId,
      mimeType: cleanMime,
      ...(meta?.durationMs !== undefined ? { durationMs: meta.durationMs } : {}),
      ...(meta?.fileName ? { fileName: meta.fileName } : {})
    }
  }

  read(mediaId: string): { readonly mimeType: string; readonly bytes: Uint8Array } | null {
    if (!SAFE_MEDIA_ID_RE.test(mediaId)) return null
    const filePath = join(this.dir, mediaId)
    if (!existsSync(filePath)) return null
    const ext = extname(mediaId).toLowerCase()
    const mimeType = EXT_TO_MIME[ext] ?? (mediaId.startsWith('img_') ? 'image/png' : 'audio/wav')
    const bytes = new Uint8Array(readFileSync(filePath))
    return { mimeType, bytes }
  }

  private pruneOverflow(): void {
    if (!existsSync(this.dir)) return
    const entries = readdirSync(this.dir)
      .filter((name) => SAFE_MEDIA_ID_RE.test(name))
      .map((name) => {
        const full = join(this.dir, name)
        try {
          return { full, mtimeMs: statSync(full).mtimeMs }
        } catch {
          return null
        }
      })
      .filter((item): item is { full: string; mtimeMs: number } => item !== null)
      .sort((a, b) => a.mtimeMs - b.mtimeMs)

    const excess = entries.length - this.maxFiles
    for (let i = 0; i < excess; i += 1) {
      rmSync(entries[i]!.full, { force: true })
    }
  }

  clearAll(): number {
    if (!existsSync(this.dir)) return 0
    let removed = 0
    try {
      for (const name of readdirSync(this.dir)) {
        if (!SAFE_MEDIA_ID_RE.test(name)) continue
        try {
          rmSync(join(this.dir, name), { force: true })
          removed += 1
        } catch {
          // Ignore individual file removal error
        }
      }
    } catch {
      // Ignore directory read error
    }
    return removed
  }
}
