// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { configKey, createForumService, forumService as service } from '@renderer/services/forumService'
import { LocalForumRepository } from '@renderer/services/localForumRepository'
import { configSchema } from '@shared/forum'

beforeEach(() => localStorage.clear())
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
