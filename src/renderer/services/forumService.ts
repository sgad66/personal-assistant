import { parseConfig, postDraftSchema, type ForumPost, type ForumQuery, type ImportedConfig,
  type CommunityConfig, type PostDraft } from '@shared/forum'
import { LocalForumRepository } from './localForumRepository'

export interface ForumRepository {
  list(): Promise<ForumPost[]>
  savePosts(posts: ForumPost[]): Promise<void>
  listImports(): Promise<ImportedConfig[]>
  saveImports(items: ImportedConfig[]): Promise<void>
  readImage(id: string): Promise<Blob | undefined>
  saveImage(id: string, image: Blob): Promise<void>
  removeImage(id: string): Promise<void>
  reset(): Promise<void>
}

const heat = (p: ForumPost) => p.likes + p.bookmarks * 2 + p.comments.length * 3
export function selectPosts(posts: ForumPost[], query: Partial<ForumQuery> = {}) {
  const { filter = '全部', sort = '最新', keyword = '' } = query
  const key = keyword.trim().toLowerCase()
  return posts.filter(p => {
    if (filter === '我的收藏' ? !p.bookmarked : filter !== '全部' && p.category !== filter) return false
    return !key || [p.title, p.body, p.author, p.category, JSON.stringify(p.configPayload), p.pluginSource?.split('*/', 1)[0]]
      .join(' ').toLowerCase().includes(key)
  }).sort((a, b) => (sort === '最热' ? heat(b) - heat(a) : 0) || b.createdAt - a.createdAt)
}

// Normalize field order and defaults for both bundled examples and persisted attachments.
export const configKey = (config: CommunityConfig) => JSON.stringify(parseConfig(config))

export function createForumService(repo: ForumRepository) {
  // Serialize read-modify-write operations including image writes and resets.
  let queue = Promise.resolve()
  function write<T>(action: () => Promise<T>) {
    const result = queue.then(action)
    queue = result.then(() => {}, () => {})
    return result
  }
  function update(id: string, mutate: (post: ForumPost) => void) {
    return write(async () => {
      const posts = await repo.list()
      const post = posts.find(p => p.id === id)
      if (!post) throw new Error('这篇帖子已经不存在')
      mutate(post)
      await repo.savePosts(posts)
      return post
    })
  }
  return {
    async getPosts(query?: Partial<ForumQuery>) { return selectPosts(await repo.list(), query) },
    async getPost(id: string) { return (await repo.list()).find(p => p.id === id) },
    async getImage(id: string) { return repo.readImage(id) },
    async createPost(draft: PostDraft, image?: Blob) {
      const parsed = postDraftSchema.safeParse(draft)
      if (!parsed.success) throw new Error(parsed.error.issues[0].code === 'custom'
        ? parsed.error.issues[0].message : '请填写有效的标题、正文和配置')
      return write(async () => {
        const id = crypto.randomUUID()
        const posts = await repo.list()
        const post: ForumPost = { ...parsed.data, id, author: '我', createdAt: Date.now(),
          liked: false, likes: 0, bookmarked: false, bookmarks: 0, comments: [],
          ...(image && { imageId: id }) }
        if (image) await repo.saveImage(id, image)
        try { await repo.savePosts([post, ...posts]) }
        catch (err) {
          if (image) await repo.removeImage(id)
          throw err
        }
        return post
      })
    },
    async toggleLike(id: string) {
      return update(id, p => { p.liked = !p.liked; p.likes += p.liked ? 1 : -1 })
    },
    async toggleBookmark(id: string) {
      return update(id, p => { p.bookmarked = !p.bookmarked; p.bookmarks += p.bookmarked ? 1 : -1 })
    },
    async addComment(id: string, body: string) {
      if (!body.trim() || body.trim().length > 1000) throw new Error('评论需填写 1 至 1000 个字')
      return update(id, p => p.comments.push({ id: crypto.randomUUID(), author: '我', body: body.trim(), createdAt: Date.now() }))
    },
    async getImportedConfigs() { return repo.listImports() },
    async importConfig(input: CommunityConfig, apply: (value: CommunityConfig) => Promise<void>) {
      const payload = parseConfig(input)
      return write(async () => {
        const old = await repo.listImports()
        const items = [{ payload, importedAt: Date.now() }, ...old.filter(c => configKey(c.payload) !== configKey(payload))]
        await repo.saveImports(items)
        try { await apply(payload) }
        catch (err) { await repo.saveImports(old); throw err }
        return items
      })
    },
    async resetDemoData() { await write(() => repo.reset()) }
  }
}

export const forumService = createForumService(new LocalForumRepository())
