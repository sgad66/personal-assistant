import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { extname, join } from 'node:path'
import type { MessageMediaAttachment, ScheduleEvent } from '@shared/domain/types'
import {
  canonicalizeScreenshotText,
  classifyDuplicateScreenshot,
  defaultExpiryForSource,
  extractScreenshotTokens,
  resolveScreenshotExpiry,
  toScreenshotDto,
  type ScreenshotArchiveView,
  type ScreenshotDuplicateReason,
  type ScreenshotPruneResult,
  type ScreenshotRecord,
  type ScreenshotSource
} from '@shared/media/screenshot-archive'

const SAFE_SHOT_ID_RE = /^img_shot_[a-z0-9_-]{4,48}\.(png|jpg|jpeg|webp)$/
const MAX_SCREENSHOTS = 120

const EXT_TO_MIME: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

function extFrom(fileName: string, mimeType: string): string {
  const raw = extname(fileName).toLowerCase()
  if (raw && EXT_TO_MIME[raw]) return raw
  const clean = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
  if (clean === 'image/png') return '.png'
  if (clean === 'image/webp') return '.webp'
  return '.jpg'
}

function sha256Bytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function sha256Text(text: string): string | undefined {
  const canon = canonicalizeScreenshotText(text)
  if (canon.length < 4) return undefined
  return createHash('sha256').update(canon, 'utf-8').digest('hex')
}

interface PersistedScreenshotIndex {
  records: ScreenshotRecord[]
  aliases?: Record<string, string>
  lastPrunedAt?: number
}

export interface SaveScreenshotInput {
  readonly bytes: Uint8Array
  readonly mimeType: string
  readonly fileName: string
  readonly source: ScreenshotSource
  readonly contentText?: string
  readonly summary?: string
  readonly eventIds?: readonly string[]
  readonly expiresAt?: number
  readonly now?: number
}

export interface SaveScreenshotResult {
  readonly record: ScreenshotRecord
  readonly attachment: MessageMediaAttachment
  readonly deduplicated: boolean
  readonly duplicateReason?: ScreenshotDuplicateReason
}

export interface EnrichScreenshotPatch {
  readonly contentText?: string
  readonly summary?: string
  readonly eventIds?: readonly string[]
  readonly expiresAt?: number
  readonly now?: number
}

export interface ScreenshotArchiveOptions {
  readonly dir: string
  readonly clock: () => number
  readonly maxFiles?: number
}

export class ScreenshotArchiveService {
  private readonly indexPath: string
  private readonly maxFiles: number
  private records: ScreenshotRecord[]
  private readonly aliases: Map<string, string>
  private lastPrunedAt?: number

  constructor(private readonly options: ScreenshotArchiveOptions) {
    this.indexPath = join(options.dir, 'index.json')
    this.maxFiles = options.maxFiles ?? MAX_SCREENSHOTS
    const loaded = this.load()
    this.records = loaded.records
    this.aliases = new Map(Object.entries(loaded.aliases ?? {}))
    this.lastPrunedAt = loaded.lastPrunedAt
  }

  private load(): PersistedScreenshotIndex {
    if (!existsSync(this.indexPath)) return { records: [] }
    try {
      const raw = JSON.parse(readFileSync(this.indexPath, 'utf-8')) as Partial<PersistedScreenshotIndex>
      const records = Array.isArray(raw.records)
        ? raw.records.filter(
            (item): item is ScreenshotRecord =>
              Boolean(item) &&
              typeof item.screenshotId === 'string' &&
              SAFE_SHOT_ID_RE.test(item.screenshotId) &&
              existsSync(join(this.options.dir, item.screenshotId))
          )
        : []
      const ids = new Set(records.map((record) => record.screenshotId))
      const aliases = Object.fromEntries(Object.entries(raw.aliases ?? {}).filter(([id, target]) =>
        SAFE_SHOT_ID_RE.test(id) && !ids.has(id) && ids.has(target)
      ))
      return {
        records,
        aliases,
        ...(typeof raw.lastPrunedAt === 'number' ? { lastPrunedAt: raw.lastPrunedAt } : {})
      }
    } catch {
      return { records: [] }
    }
  }

  private persist(): void {
    try {
      mkdirSync(this.options.dir, { recursive: true })
      const tmp = `${this.indexPath}.tmp`
      const payload: PersistedScreenshotIndex = {
        records: this.records,
        ...(this.aliases.size ? { aliases: Object.fromEntries(this.aliases) } : {}),
        ...(this.lastPrunedAt !== undefined ? { lastPrunedAt: this.lastPrunedAt } : {})
      }
      writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf-8')
      renameSync(tmp, this.indexPath)
    } catch {
      // Ignore write failures in constrained/temp dirs
    }
  }

  private deleteFile(screenshotId: string): void {
    if (!SAFE_SHOT_ID_RE.test(screenshotId)) return
    try {
      rmSync(join(this.options.dir, screenshotId), { force: true })
    } catch {
      // Ignore delete error
    }
  }

  private removeRecordFile(screenshotId: string): void {
    for (const [alias, target] of this.aliases) {
      if (target === screenshotId) this.aliases.delete(alias)
    }
    this.deleteFile(screenshotId)
  }

  private collapseFile(duplicateId: string, canonicalId: string): void {
    for (const [alias, target] of this.aliases) {
      if (target === duplicateId) this.aliases.set(alias, canonicalId)
    }
    this.aliases.set(duplicateId, canonicalId)
    this.deleteFile(duplicateId)
  }

  private attachmentOf(record: ScreenshotRecord): MessageMediaAttachment {
    return {
      kind: 'image',
      mediaId: record.screenshotId,
      mimeType: record.mimeType,
      fileName: record.fileName
    }
  }

  saveFromFile(
    sourcePath: string,
    input: Omit<SaveScreenshotInput, 'bytes'>
  ): SaveScreenshotResult | undefined {
    if (!sourcePath || !existsSync(sourcePath)) return undefined
    const bytes = new Uint8Array(readFileSync(sourcePath))
    if (bytes.byteLength === 0) return undefined
    return this.save({ ...input, bytes })
  }

  save(input: SaveScreenshotInput): SaveScreenshotResult {
    const now = input.now ?? this.options.clock()
    const ext = extFrom(input.fileName, input.mimeType)
    const cleanMime = EXT_TO_MIME[ext] ?? input.mimeType.split(';')[0]?.trim() ?? 'image/jpeg'
    const imageHash = sha256Bytes(input.bytes)
    const contentText = (input.contentText ?? '').trim().slice(0, 1200)
    const contentHash = sha256Text(contentText)
    const contentTokens = extractScreenshotTokens(contentText)
    const eventIds = Array.from(new Set((input.eventIds ?? []).filter(Boolean)))
    const expiresAt = input.expiresAt ?? defaultExpiryForSource(input.source, now)
    const summary =
      (input.summary ?? '').trim() ||
      (contentText ? contentText.replace(/\s+/g, ' ').slice(0, 40) : '原始截图')

    const incomingShape = { imageHash, contentText, contentHash, contentTokens, eventIds }
    let matchedIndex = -1
    let matchedReason: ScreenshotDuplicateReason | false = false
    for (let i = this.records.length - 1; i >= 0; i -= 1) {
      const reason = classifyDuplicateScreenshot(incomingShape, this.records[i]!)
      if (reason) {
        matchedIndex = i
        matchedReason = reason
        break
      }
    }

    if (matchedIndex >= 0 && matchedReason) {
      const existing = this.records[matchedIndex]!
      const mergedEventIds = Array.from(new Set([...existing.eventIds, ...eventIds]))
      const useIncomingText = contentText.length > existing.contentText.length
      const nextContent = useIncomingText ? contentText : existing.contentText
      const nextContentHash = useIncomingText ? contentHash : existing.contentHash
      const nextTokens = useIncomingText ? contentTokens : existing.contentTokens
      const nextSummary =
        (input.summary ?? '').trim().length > existing.summary.length ? summary : existing.summary

      // Keep the clearer/larger original file when content matches but pixels differ
      let nextMime = existing.mimeType
      let nextBytesLen = existing.byteSize
      let nextImageHash = existing.imageHash
      let nextFileName = existing.fileName

      if (matchedReason !== 'exact_image' && input.bytes.byteLength > existing.byteSize) {
        mkdirSync(this.options.dir, { recursive: true })
        const filePath = join(this.options.dir, existing.screenshotId)
        const tmp = `${filePath}.tmp`
        try {
          writeFileSync(tmp, input.bytes)
          renameSync(tmp, filePath)
        } finally {
          rmSync(tmp, { force: true })
        }
        nextMime = cleanMime
        nextBytesLen = input.bytes.byteLength
        nextImageHash = imageHash
        nextFileName = input.fileName || existing.fileName
      }

      const merged: ScreenshotRecord = {
        ...existing,
        fileName: nextFileName,
        mimeType: nextMime,
        byteSize: nextBytesLen,
        imageHash: nextImageHash,
        contentText: nextContent,
        ...(nextContentHash ? { contentHash: nextContentHash } : {}),
        contentTokens: nextTokens,
        summary: nextSummary,
        eventIds: mergedEventIds,
        updatedAt: now,
        expiresAt: Math.max(existing.expiresAt, expiresAt)
      }
      this.records[matchedIndex] = merged
      this.persist()
      return {
        record: merged,
        attachment: this.attachmentOf(merged),
        deduplicated: true,
        duplicateReason: matchedReason
      }
    }

    mkdirSync(this.options.dir, { recursive: true })
    const screenshotId = `img_shot_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}${ext}`
    writeFileSync(join(this.options.dir, screenshotId), input.bytes)

    const record: ScreenshotRecord = {
      screenshotId,
      fileName: input.fileName || screenshotId,
      mimeType: cleanMime,
      byteSize: input.bytes.byteLength,
      imageHash,
      contentText,
      ...(contentHash ? { contentHash } : {}),
      contentTokens,
      source: input.source,
      summary,
      eventIds,
      createdAt: now,
      updatedAt: now,
      expiresAt
    }

    this.records.push(record)
    this.enforceMaxFiles()
    this.persist()
    return {
      record,
      attachment: this.attachmentOf(record),
      deduplicated: false
    }
  }

  /** Updates OCR text / linked event IDs / expiry after parsing, and collapses content duplicates automatically. */
  enrich(
    screenshotId: string,
    patch: EnrichScreenshotPatch
  ): { readonly canonicalId: string; readonly removedDuplicateId?: string } {
    const idx = this.records.findIndex((r) => r.screenshotId === screenshotId)
    if (idx < 0) return { canonicalId: screenshotId }

    const now = patch.now ?? this.options.clock()
    const current = this.records[idx]!
    const nextContent =
      patch.contentText && patch.contentText.trim().length > current.contentText.length
        ? patch.contentText.trim().slice(0, 1200)
        : current.contentText
    const nextContentHash = sha256Text(nextContent) ?? current.contentHash
    const nextTokens = nextContent !== current.contentText ? extractScreenshotTokens(nextContent) : current.contentTokens
    const nextEventIds = Array.from(new Set([...current.eventIds, ...(patch.eventIds ?? [])]))
    const nextSummary = patch.summary?.trim() || current.summary
    const nextExpiresAt =
      patch.expiresAt !== undefined
        ? current.eventIds.length === 0 && (patch.eventIds?.length ?? 0) > 0
          ? patch.expiresAt
          : Math.max(current.expiresAt, patch.expiresAt)
        : current.expiresAt

    const updated: ScreenshotRecord = {
      ...current,
      contentText: nextContent,
      ...(nextContentHash ? { contentHash: nextContentHash } : {}),
      contentTokens: nextTokens,
      summary: nextSummary,
      eventIds: nextEventIds,
      updatedAt: now,
      expiresAt: nextExpiresAt
    }
    this.records[idx] = updated

    // Check if enriching revealed a same-content duplicate against an earlier saved screenshot
    for (let i = 0; i < this.records.length; i += 1) {
      if (i === idx) continue
      const other = this.records[i]!
      const dupReason = classifyDuplicateScreenshot(updated, other)
      if (!dupReason) continue

      // Keep whichever file is larger/clearer (preferring existing on tie), delete the duplicate
      const keepUpdated = updated.byteSize > other.byteSize
      const survivor = keepUpdated ? updated : other
      const dropped = keepUpdated ? other : updated
      const merged: ScreenshotRecord = {
        ...survivor,
        contentText:
          updated.contentText.length >= other.contentText.length ? updated.contentText : other.contentText,
        ...(updated.contentText.length >= other.contentText.length
          ? updated.contentHash
            ? { contentHash: updated.contentHash }
            : {}
          : other.contentHash
            ? { contentHash: other.contentHash }
            : {}),
        contentTokens:
          updated.contentTokens.length >= other.contentTokens.length ? updated.contentTokens : other.contentTokens,
        summary: updated.summary.length >= other.summary.length ? updated.summary : other.summary,
        eventIds: Array.from(new Set([...other.eventIds, ...updated.eventIds])),
        updatedAt: now,
        expiresAt: Math.max(other.expiresAt, updated.expiresAt)
      }

      const survivorIdx = keepUpdated ? idx : i
      const droppedIdx = keepUpdated ? i : idx
      this.records[survivorIdx] = merged
      this.records.splice(droppedIdx, 1)
      this.collapseFile(dropped.screenshotId, survivor.screenshotId)
      this.persist()
      return { canonicalId: merged.screenshotId, removedDuplicateId: dropped.screenshotId }
    }

    this.persist()
    return { canonicalId: updated.screenshotId }
  }

  prune(events: readonly ScheduleEvent[], now = this.options.clock()): ScreenshotPruneResult {
    let removedExpired = 0
    let removedDuplicate = 0
    let removedOrphanFiles = 0

    // 1. Sync expiry against live schedule events and remove expired or missing files
    const live: ScreenshotRecord[] = []
    for (const record of this.records) {
      const fileExists = existsSync(join(this.options.dir, record.screenshotId))
      const expiry = resolveScreenshotExpiry(record, events, now)
      if (!fileExists || expiry.expired) {
        this.removeRecordFile(record.screenshotId)
        removedExpired += 1
        continue
      }
      live.push(
        expiry.nextExpiresAt !== record.expiresAt
          ? { ...record, expiresAt: expiry.nextExpiresAt }
          : record
      )
    }

    // 2. Collapse any exact or same-content duplicates (keep clearer/newer canonical copy)
    const deduped: ScreenshotRecord[] = []
    for (const candidate of live) {
      const existingIdx = deduped.findIndex((kept) => classifyDuplicateScreenshot(candidate, kept) !== false)
      if (existingIdx < 0) {
        deduped.push(candidate)
        continue
      }
      const kept = deduped[existingIdx]!
      const preferCandidate = candidate.byteSize > kept.byteSize
      const survivor = preferCandidate ? candidate : kept
      const dropped = preferCandidate ? kept : candidate
      deduped[existingIdx] = {
        ...survivor,
        contentText:
          candidate.contentText.length >= kept.contentText.length ? candidate.contentText : kept.contentText,
        ...(candidate.contentText.length >= kept.contentText.length
          ? candidate.contentHash
            ? { contentHash: candidate.contentHash }
            : {}
          : kept.contentHash
            ? { contentHash: kept.contentHash }
            : {}),
        contentTokens:
          candidate.contentTokens.length >= kept.contentTokens.length
            ? candidate.contentTokens
            : kept.contentTokens,
        summary: candidate.summary.length >= kept.summary.length ? candidate.summary : kept.summary,
        eventIds: Array.from(new Set([...kept.eventIds, ...candidate.eventIds])),
        updatedAt: Math.max(kept.updatedAt, candidate.updatedAt),
        expiresAt: Math.max(kept.expiresAt, candidate.expiresAt)
      }
      this.collapseFile(dropped.screenshotId, survivor.screenshotId)
      removedDuplicate += 1
    }

    this.records = deduped
    this.enforceMaxFiles()

    // 3. Remove orphan image files on disk that are no longer tracked
    if (existsSync(this.options.dir)) {
      const tracked = new Set(this.records.map((r) => r.screenshotId))
      for (const name of readdirSync(this.options.dir)) {
        if (!SAFE_SHOT_ID_RE.test(name)) continue
        if (!tracked.has(name)) {
          this.deleteFile(name)
          removedOrphanFiles += 1
        }
      }
    }

    this.lastPrunedAt = now
    this.persist()
    return {
      removedExpired,
      removedDuplicate,
      removedOrphanFiles,
      remaining: this.records.length
    }
  }

  private enforceMaxFiles(): void {
    if (this.records.length <= this.maxFiles) return
    const sorted = [...this.records].sort((a, b) => a.expiresAt - b.expiresAt || a.createdAt - b.createdAt)
    const excess = sorted.length - this.maxFiles
    const dropIds = new Set(sorted.slice(0, excess).map((r) => r.screenshotId))
    for (const id of dropIds) {
      this.removeRecordFile(id)
    }
    this.records = this.records.filter((r) => !dropIds.has(r.screenshotId))
  }

  read(screenshotId: string): { readonly mimeType: string; readonly bytes: Uint8Array } | null {
    const canonicalId = this.aliases.get(screenshotId) ?? screenshotId
    const filePath = this.filePathOf(canonicalId)
    if (!filePath) return null
    const record = this.records.find((item) => item.screenshotId === canonicalId)
    const ext = extname(canonicalId).toLowerCase()
    const mimeType = record?.mimeType ?? EXT_TO_MIME[ext] ?? 'image/jpeg'
    return { mimeType, bytes: new Uint8Array(readFileSync(filePath)) }
  }

  filePathOf(screenshotId: string): string | null {
    const canonicalId = this.aliases.get(screenshotId) ?? screenshotId
    if (!SAFE_SHOT_ID_RE.test(canonicalId)) return null
    const filePath = join(this.options.dir, canonicalId)
    return existsSync(filePath) ? filePath : null
  }

  /** 存档目录本身：给「查看已保存截图」按钮打开资源管理器用。 */
  dirPath(): string {
    if (!existsSync(this.options.dir)) mkdirSync(this.options.dir, { recursive: true })
    return this.options.dir
  }

  delete(screenshotId: string): boolean {
    const idx = this.records.findIndex((r) => r.screenshotId === screenshotId)
    if (idx < 0) return false
    this.records.splice(idx, 1)
    this.removeRecordFile(screenshotId)
    this.persist()
    return true
  }

  clearAll(): number {
    const removed = new Set<string>()
    for (const record of this.records) {
      this.deleteFile(record.screenshotId)
      removed.add(record.screenshotId)
    }
    if (existsSync(this.options.dir)) {
      try {
        for (const name of readdirSync(this.options.dir)) {
          if (!SAFE_SHOT_ID_RE.test(name)) continue
          this.deleteFile(name)
          removed.add(name)
        }
      } catch {
        // Ignore scan failures during clear
      }
    }
    this.records = []
    this.aliases.clear()
    this.lastPrunedAt = undefined
    this.persist()
    return removed.size
  }

  list(events: readonly ScheduleEvent[], now = this.options.clock()): ScreenshotArchiveView {
    this.prune(events, now)
    const sorted = [...this.records].sort((a, b) => b.updatedAt - a.updatedAt)
    const totalBytes = sorted.reduce((sum, item) => sum + item.byteSize, 0)
    return {
      items: sorted.map(toScreenshotDto),
      totalBytes,
      ...(this.lastPrunedAt !== undefined ? { lastPrunedAt: this.lastPrunedAt } : {})
    }
  }
}
