// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { applyCommunityConfig, exportCommunityConfig } from '@renderer/services/communityConfig'
import { forumService } from '@renderer/services/forumService'
import { parseConfig } from '@shared/forum'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
it('rejects unsafe attachments and invalid parameters', () => {
  expect(() => parseConfig({ type: 'filter', name: '规则', keywords: ['提醒'], apiKey: 'private' })).toThrow()
  expect(() => parseConfig({ type: 'modelTuning', name: '调优', temperature: 10, topP: 1 })).toThrow()
  expect(() => parseConfig({ type: 'script', name: '脚本' })).toThrow()
})
it('exports only public fields and rolls back unsuccessful imports', async () => {
  const mergeKeywords = vi.fn().mockRejectedValueOnce(new Error('写入失败'))
  vi.stubGlobal('pa', { community: { settings: async () => ({ keywords: ['答辩'], apiKey: 'private' }), mergeKeywords } })
  const payload = await exportCommunityConfig('过滤规则')
  expect(JSON.stringify(payload)).not.toContain('private')
  await expect(applyCommunityConfig(payload)).rejects.toThrow('写入失败')
  expect(await forumService.getImportedConfigs()).toEqual([])
  await applyCommunityConfig(payload)
  await applyCommunityConfig(payload)
  expect(await forumService.getImportedConfigs()).toHaveLength(1)
})
