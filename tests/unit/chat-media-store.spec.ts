import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ChatMediaStore } from '@main/services/chat-media-store'

const cleanupDirs: string[] = []

afterEach(() => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('ChatMediaStore', () => {
  it('saves and reads persisted image and voice attachments safely', () => {
    const root = mkdtempSync(join(tmpdir(), 'pa-chat-media-'))
    cleanupDirs.push(root)

    const srcImg = join(root, 'sample.png')
    const srcWav = join(root, 'sample.wav')
    writeFileSync(srcImg, Uint8Array.from([137, 80, 78, 71, 1, 2, 3]))
    writeFileSync(srcWav, Uint8Array.from([82, 73, 70, 70, 9, 8, 7]))

    const store = new ChatMediaStore(join(root, 'chat-media'), 5)
    const imgMeta = store.saveFromFile(srcImg, 'image', 'image/png', { fileName: 'sample.png' })
    const wavMeta = store.saveFromFile(srcWav, 'voice', 'audio/wav', { durationMs: 3200 })

    expect(imgMeta?.kind).toBe('image')
    expect(imgMeta?.mimeType).toBe('image/png')
    expect(wavMeta?.kind).toBe('voice')
    expect(wavMeta?.durationMs).toBe(3200)

    const imgData = store.read(imgMeta!.mediaId)
    const wavData = store.read(wavMeta!.mediaId)
    expect(imgData?.mimeType).toBe('image/png')
    expect(Array.from(imgData!.bytes)).toEqual([137, 80, 78, 71, 1, 2, 3])
    expect(wavData?.mimeType).toBe('audio/wav')
    expect(Array.from(wavData!.bytes)).toEqual([82, 73, 70, 70, 9, 8, 7])

    // Reject path traversal IDs
    expect(store.read('../sample.png')).toBeNull()
    expect(store.read('img_../../etc/passwd.png')).toBeNull()
  })

  it('prunes oldest stored files when exceeding maxFiles', async () => {
    const root = mkdtempSync(join(tmpdir(), 'pa-chat-media-prune-'))
    cleanupDirs.push(root)
    const srcImg = join(root, 'a.png')
    writeFileSync(srcImg, Uint8Array.from([1, 2, 3, 4]))

    const store = new ChatMediaStore(join(root, 'chat-media'), 2)
    const first = store.saveFromFile(srcImg, 'image', 'image/png')!
    await new Promise((r) => setTimeout(r, 15))
    const second = store.saveFromFile(srcImg, 'image', 'image/png')!
    await new Promise((r) => setTimeout(r, 15))
    const third = store.saveFromFile(srcImg, 'image', 'image/png')!

    expect(store.read(first.mediaId)).toBeNull()
    expect(store.read(second.mediaId)).not.toBeNull()
    expect(store.read(third.mediaId)).not.toBeNull()
  })
})
