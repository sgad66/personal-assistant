// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { configKey, createForumService, forumService as service } from '@renderer/services/forumService'
import { LocalForumRepository } from '@renderer/services/localForumRepository'
import { configSchema } from '@shared/forum'
import { readFileSync } from 'node:fs'

beforeEach(() => localStorage.clear())
it('插件可独立分享，重读后可按清单搜索，拒绝错误附件和混用配置', async () => {
  const pluginSource = readFileSync('examples/bilibili-laofanqie.monitor.js', 'utf8')
  const draft = { category: '监控插件', title: '视频更新', body: '测试', pluginSource } as const
  const post = await service.createPost(draft)
  const reader = createForumService(new LocalForumRepository())
  expect(await reader.getPosts({ keyword: '老番茄', filter: '监控插件' })).toEqual([post])
  for (const invalid of [
    { pluginSource: undefined }, { pluginSource: 'bad' }, { category: '过滤规则' as const },
    { pluginSource: pluginSource.replace('api.bilibili.com', 'localhost') },
    { configPayload: (await reader.getPosts({ filter: '过滤规则' }))[0].configPayload }
  ]) await expect(service.createPost({ ...draft, ...invalid })).rejects.toThrow()
})
it('seeds five categories, four validated attachments and deterministic ordering', async () => {
  const posts = await service.getPosts()
  expect(new Set(posts.map(p => p.category)).size).toBe(5)
  const restored = await service.getPosts()
  for (const [i, post] of posts.slice(0, 4).entries()) {
    expect(configSchema.safeParse(post.configPayload).success).toBe(true)
    expect(configKey(post.configPayload!)).toBe(configKey(restored[i].configPayload!))
  }
  expect(posts[4].configPayload).toBeUndefined()
  expect((await service.getPosts({ sort: '最热' }))[0].id).toBe(posts[1].id)
  expect(await service.getPosts({ keyword: '银河', filter: '悬浮球皮肤' })).toHaveLength(1)
})
it('serializes interactions and persists across service instances', async () => {
  const { id } = await service.createPost({ title: '我的分享', body: '一次测试', category: 'AI 翻车日常' })
  await Promise.all([service.toggleLike(id), service.toggleBookmark(id), service.addComment(id, '你好')])
  const reader = createForumService(new LocalForumRepository())
  expect(await reader.getPosts({ filter: '我的收藏' })).toMatchObject([{ id, liked: true, comments: [{ body: '你好' }] }])
  await service.toggleBookmark(id)
  expect(await reader.getPosts({ filter: '我的收藏' })).toHaveLength(0)
  await expect(reader.addComment(id, '  ')).rejects.toThrow()
})
