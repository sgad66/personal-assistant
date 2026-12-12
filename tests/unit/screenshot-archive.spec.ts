import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ScheduleEvent } from '@shared/domain/types'
import { DAY_MS, HOUR_MS } from '@shared/time-kit'
import { ScreenshotArchiveService } from '@main/services/screenshot-archive'
import { at } from '../helpers/harness'

function makeEvent(
  eventId: string,
  title: string,
  startAt: number,
  endAt: number,
  status: 'active' | 'cancelled' = 'active'
): ScheduleEvent {
  return {
    eventId,
    title,
    startAt,
    endAt,
    sourceModality: 'image',
    hasConflict: false,
    status,
    reminderStatus: 'not_reminded',
    snoozeCount: 0,
    createdAt: startAt - DAY_MS,
    updatedAt: startAt - DAY_MS
  }
}

describe('ScreenshotArchiveService', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('preserves lossless original bytes and deduplicates exact and same-content screenshots', () => {
    const root = mkdtempSync(join(tmpdir(), 'pa-shots-dedup-'))
    dirs.push(root)
    const dir = join(root, 'screenshots')

    let now = at(2026, 12, 9, 10, 0)
    const archive = new ScreenshotArchiveService({ dir, clock: () => now })

    const rawA = Uint8Array.from([255, 216, 255, 224, 1, 2, 3, 4, 5, 6])
    const saved1 = archive.save({
      bytes: rawA,
      mimeType: 'image/jpeg',
      fileName: 'wechat-1.jpg',
      source: 'monitor',
      contentText: '14:05 AI基础与应用教学评价问卷已在QMPlus平台开放，请同学们于12月18日前完成问卷填写',
      summary: '填写AI基础与应用教学评价问卷',
      expiresAt: at(2026, 12, 18, 18, 0),
      now
    })
    expect(saved1.deduplicated).toBe(false)
    const loaded = archive.read(saved1.record.screenshotId)
    expect(loaded).not.toBeNull()
    expect(Array.from(loaded!.bytes)).toEqual(Array.from(rawA))

    // 1. Exact same binary image -> deduplicated, still only 1 image file on disk
    now += 15 * 60_000
    const savedExact = archive.save({
      bytes: rawA,
      mimeType: 'image/jpeg',
      fileName: 'wechat-dup.jpg',
      source: 'monitor',
      contentText: '14:05 AI基础与应用教学评价问卷已在QMPlus平台开放，请同学们于12月18日前完成问卷填写',
      now
    })
    expect(savedExact.deduplicated).toBe(true)
    expect(savedExact.duplicateReason).toBe('exact_image')
    expect(savedExact.record.screenshotId).toBe(saved1.record.screenshotId)

    // 2. A clearer copy replaces the bytes under the existing chat attachment ID.
    const rawClearer = Uint8Array.from([255, 216, 255, 224, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 99, 88])
    now += 20 * 60_000
    const savedSameContent = archive.save({
      bytes: rawClearer,
      mimeType: 'image/png',
      fileName: 'wechat-2.png',
      source: 'scan',
      contentText: '14:25 AI基础与应用教学评价问卷已在QMPlus平台开放，请同学们于12月18日前完成问卷填写',
      now
    })
    expect(savedSameContent.deduplicated).toBe(true)
    expect(savedSameContent.duplicateReason).toBe('same_content')
    expect(savedSameContent.record.screenshotId).toBe(saved1.attachment.mediaId)
    const reloaded = new ScreenshotArchiveService({ dir, clock: () => now })
    expect(reloaded.read(saved1.attachment.mediaId)).toEqual({ mimeType: 'image/png', bytes: rawClearer })

    // 3. Different date content must NOT be falsely merged as duplicate
    const rawOtherDate = Uint8Array.from([255, 216, 255, 224, 42, 43, 44, 45])
    const savedDistinct = archive.save({
      bytes: rawOtherDate,
      mimeType: 'image/jpeg',
      fileName: 'wechat-other-date.jpg',
      source: 'monitor',
      contentText: '14:30 AI基础与应用教学评价问卷已在QMPlus平台开放，请同学们于12月25日前完成问卷填写',
      expiresAt: at(2026, 12, 25, 18, 0),
      now
    })
    expect(savedDistinct.deduplicated).toBe(false)

    const diskImages = readdirSync(dir).filter((name) => name.startsWith('img_shot_'))
    expect(diskImages).toHaveLength(2)
  })

  it('auto-deletes screenshots when linked events expire or are cancelled, and cleans orphan files', () => {
    const root = mkdtempSync(join(tmpdir(), 'pa-shots-expire-'))
    dirs.push(root)
    const dir = join(root, 'screenshots')

    let now = at(2026, 12, 9, 10, 0)
    const archive = new ScreenshotArchiveService({ dir, clock: () => now })

    const evt1Start = at(2026, 12, 10, 9, 0)
    const evt1End = at(2026, 12, 10, 10, 0)
    const evt2Start = at(2026, 12, 12, 14, 0)
    const evt2End = at(2026, 12, 12, 15, 0)

    const s1 = archive.save({
      bytes: Uint8Array.from([1, 2, 3, 4]),
      mimeType: 'image/png',
      fileName: 'shot-1.png',
      source: 'monitor',
      contentText: '明天上午九点提交数据结构作业',
      eventIds: ['evt-1'],
      expiresAt: evt1End,
      now
    })
    const s2 = archive.save({
      bytes: Uint8Array.from([5, 6, 7, 8]),
      mimeType: 'image/png',
      fileName: 'shot-2.png',
      source: 'chat',
      contentText: '周五下午两点项目答辩',
      eventIds: ['evt-2'],
      expiresAt: evt2End,
      now
    })
    // Unlinked screenshot (3-day TTL for monitor)
    const s3 = archive.save({
      bytes: Uint8Array.from([9, 10, 11, 12]),
      mimeType: 'image/jpeg',
      fileName: 'shot-unlinked.jpg',
      source: 'scan',
      contentText: '无具体时间的参考笔记页面',
      now
    })

    // Seed an orphan file on disk not tracked in index
    const orphanFile = join(dir, 'img_shot_orphan_12345.png')
    writeFileSync(orphanFile, Uint8Array.from([7, 7, 7]))
    expect(existsSync(orphanFile)).toBe(true)

    const evt1 = makeEvent('evt-1', '提交数据结构作业', evt1Start, evt1End, 'active')
    const evt2 = makeEvent('evt-2', '项目答辩', evt2Start, evt2End, 'active')

    // Before expiry -> all 3 remain, orphan cleaned
    const p1 = archive.prune([evt1, evt2], at(2026, 12, 10, 9, 30))
    expect(p1.removedExpired).toBe(0)
    expect(p1.removedOrphanFiles).toBe(1)
    expect(p1.remaining).toBe(3)
    expect(existsSync(orphanFile)).toBe(false)

    // After evt-1 ends (10:05) -> s1 auto-deleted!
    const p2 = archive.prune([evt1, evt2], evt1End + 5 * 60_000)
    expect(p2.removedExpired).toBe(1)
    expect(p2.remaining).toBe(2)
    expect(archive.read(s1.record.screenshotId)).toBeNull()
    expect(archive.read(s2.record.screenshotId)).not.toBeNull()

    // Cancel evt-2 -> s2 immediately auto-deleted!
    const evt2Cancelled = makeEvent('evt-2', '项目答辩', evt2Start, evt2End, 'cancelled')
    const p3 = archive.prune([evt1, evt2Cancelled], evt1End + HOUR_MS)
    expect(p3.removedExpired).toBe(1)
    expect(archive.read(s2.record.screenshotId)).toBeNull()

    // After 4 days -> unlinked s3 (3-day TTL) auto-deleted!
    const p4 = archive.prune([evt1, evt2Cancelled], now + 4 * DAY_MS)
    expect(p4.removedExpired).toBe(1)
    expect(p4.remaining).toBe(0)
    expect(archive.read(s3.record.screenshotId)).toBeNull()
  })

  it('enriches chat screenshot after OCR and collapses duplicate content cleanly', () => {
    const root = mkdtempSync(join(tmpdir(), 'pa-shots-enrich-'))
    dirs.push(root)
    const dir = join(root, 'screenshots')

    const now = at(2026, 12, 9, 15, 0)
    const archive = new ScreenshotArchiveService({ dir, clock: () => now })

    const first = archive.save({
      bytes: Uint8Array.from([10, 20, 30, 40, 50, 60]),
      mimeType: 'image/png',
      fileName: 'a.png',
      source: 'chat',
      now
    })
    archive.enrich(first.record.screenshotId, {
      contentText: '下周三下午三点在教学楼302开软件工程评审会',
      summary: '软件工程评审会',
      eventIds: ['evt-a'],
      expiresAt: at(2026, 12, 16, 16, 0),
      now
    })

    // Second different-bytes image uploaded later turns out to have identical OCR content
    const second = archive.save({
      bytes: Uint8Array.from([11, 22, 33, 44]),
      mimeType: 'image/png',
      fileName: 'b.png',
      source: 'ufo',
      now: now + 60_000
    })
    const collapse = archive.enrich(second.record.screenshotId, {
      contentText: '下周三下午三点在教学楼302开软件工程评审会',
      now: now + 60_000
    })

    expect(collapse.canonicalId).toBe(first.record.screenshotId)
    expect(collapse.removedDuplicateId).toBe(second.record.screenshotId)
    expect(existsSync(join(dir, second.record.screenshotId))).toBe(false)
    const reloaded = new ScreenshotArchiveService({ dir, clock: () => now })
    expect(reloaded.read(second.attachment.mediaId)).toEqual(reloaded.read(first.attachment.mediaId))
    expect(reloaded.read(second.attachment.mediaId)).not.toBeNull()
    reloaded.delete(first.record.screenshotId)
    expect(reloaded.read(second.attachment.mediaId)).toBeNull()
  })

  it('keeps historical attachment IDs resolvable when pruning duplicates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-shots-prune-'))
    dirs.push(dir)
    const now = at(2026, 12, 9, 15, 0)
    const archive = new ScreenshotArchiveService({ dir, clock: () => now })
    const first = archive.save({ bytes: Uint8Array.of(1), mimeType: 'image/png', fileName: 'a.png', source: 'chat' })
    const clearer = Uint8Array.of(2, 3)
    const second = archive.save({ bytes: clearer, mimeType: 'image/png', fileName: 'b.png', source: 'chat' })
    const contentText = '软件工程评审会通知'
    writeFileSync(join(dir, 'index.json'), JSON.stringify({
      records: [first.record, second.record].map((record) => ({ ...record, contentText, contentHash: 'same-content' }))
    }))
    const loaded = new ScreenshotArchiveService({ dir, clock: () => now })
    expect(loaded.prune([])).toMatchObject({ removedDuplicate: 1, remaining: 1 })
    const reloaded = new ScreenshotArchiveService({ dir, clock: () => now })
    expect(reloaded.read(first.attachment.mediaId)?.bytes).toEqual(clearer)
    expect(reloaded.read(second.attachment.mediaId)?.bytes).toEqual(clearer)
  })
})
