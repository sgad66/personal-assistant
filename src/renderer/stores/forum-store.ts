import { create } from 'zustand'
import type { CommunityConfig, ForumPost, ForumQuery, ImportedConfig, PostDraft } from '@shared/forum'
import { forumService } from '../services/forumService'
import { applyCommunityConfig, readAssistantSettings, type ActiveSettings } from '../services/communityConfig'

interface ForumState {
  posts: ForumPost[]
  imports: ImportedConfig[]
  active?: ActiveSettings
  query: ForumQuery
  loading: boolean
  error: string
  notice?: { text: string; error: boolean }
  notify: (text: string, error?: boolean) => void
  load: () => Promise<void>
  search: (patch: Partial<ForumQuery>) => void
  publish: (draft: PostDraft, photo?: Blob) => Promise<void>
  interact: (id: string, action: 'like' | 'bookmark' | 'comment', text?: string) => Promise<boolean>
  apply: (payload: CommunityConfig) => Promise<void>
  applying: boolean
  reset: () => Promise<void>
}
const initialQuery: ForumQuery = { keyword: '', filter: '全部', sort: '最新' }
export const errorMessage = (err: unknown) => err instanceof Error ? err.message.replace(/^Error invoking remote method .*?: Error: /, '') : '操作失败，请重试'

export const useForumStore = create<ForumState>((set, get) => ({
  posts: [], imports: [], query: initialQuery, loading: true, error: '', applying: false,
  notify: (text, error = false) => set({ notice: { text, error } }),
  async load() {
    set({ loading: true, error: '' })
    try {
      const [posts, imports, active] = await Promise.all([
        forumService.getPosts(), forumService.getImportedConfigs(), readAssistantSettings()
      ])
      set({ posts, imports, active })
    } catch (err) { set({ error: errorMessage(err) }) }
    finally { set({ loading: false }) }
  },
  search: patch => set(s => ({ query: { ...s.query, ...patch } })),
  async publish(draft, photo) {
    const post = await forumService.createPost(draft, photo)
    set(s => ({ posts: [post, ...s.posts], query: initialQuery }))
    get().notify('帖子已发布到本地社群')
  },
  async interact(id, action, text) {
    try {
      const post = await (action === 'like' ? forumService.toggleLike(id)
        : action === 'bookmark' ? forumService.toggleBookmark(id) : forumService.addComment(id, text ?? ''))
      set(s => ({ posts: s.posts.map(p => p.id === id ? post : p) }))
      return true
    } catch (err) { get().notify(errorMessage(err), true); return false }
  },
  async apply(payload) {
    if (get().applying) return
    set({ applying: true })
    try {
      const { imports, message } = await applyCommunityConfig(payload)
      set({ imports, active: await readAssistantSettings() })
      get().notify(message)
    } catch (err) { get().notify(errorMessage(err), true) }
    finally { set({ applying: false }) }
  },
  async reset() {
    await forumService.resetDemoData()
    set({ query: initialQuery })
    await get().load()
    if (!get().error) get().notify('已恢复 5 条示例帖子，已导入配置保持不变')
  }
}))
