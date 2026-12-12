import { afterEach, describe, expect, it, vi } from 'vitest'

describe('旧记忆迁移', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('导入失败保留旧数据，重试成功后才写标志并清理', async () => {
    const { useMemoryStore } = await vi.importActual<{
      useMemoryStore: { getState(): { init(): Promise<void> } }
    }>('@renderer/stores/memory-store')
    const legacyKey = 'pa-memories-v1'
    const migratedKey = 'pa-memories-migrated-v1'
    const data = new Map([[legacyKey, JSON.stringify(['茶', '备忘事项'])]])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key)
    })
    const importLegacy = vi.fn().mockRejectedValueOnce(new Error('写入失败')).mockResolvedValueOnce({ imported: 2 })
    vi.stubGlobal('window', { pa: { memory: { importLegacy, list: async () => [] } } })

    await useMemoryStore.getState().init()
    expect(data.has(legacyKey)).toBe(true)
    expect(data.has(migratedKey)).toBe(false)
    await useMemoryStore.getState().init()
    expect(importLegacy).toHaveBeenLastCalledWith({ memories: ['茶', '备忘事项'] })
    expect(data.has(legacyKey)).toBe(false)
    expect(data.get(migratedKey)).toBe('1')
  })
})
