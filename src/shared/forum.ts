import { z } from 'zod'
import { parsePluginFile } from './plugins'

export const categories = ['过滤规则', '日程 Prompt', '悬浮球皮肤', '模型调优', 'AI 翻车日常', '监控插件', '应用插件'] as const
export type Category = typeof categories[number]
export type Filter = Category | '全部' | '我的收藏'
export type Sort = '最新' | '最热'
export interface ForumQuery { keyword: string; filter: Filter; sort: Sort }

const text = (max: number) => z.string().trim().min(1).max(max)
export const keywordSchema = z.array(text(80)).min(1).max(100)
export const skinSchema = z.enum(['classic', 'pixel16', 'nebula', 'follow'])
export type OrbSkin = z.infer<typeof skinSchema>
const base = { name: text(80), version: z.literal(1).default(1) }
export const configSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('filter'), keywords: keywordSchema }).strict(),
  z.object({ ...base, type: z.literal('prompt'), template: text(8000) }).strict(),
  z.object({ ...base, type: z.literal('orbSkin'), uiStyle: skinSchema }).strict(),
  z.object({ ...base, type: z.literal('modelTuning'), temperature: z.number().min(0).max(2),
    topP: z.number().gt(0).max(1), timeouts: z.object({ relaxed: z.boolean() }).strict().optional() }).strict()
])
export type CommunityConfig = z.infer<typeof configSchema>
export const configCategories: Record<CommunityConfig['type'], Category> = {
  filter: '过滤规则', prompt: '日程 Prompt', orbSkin: '悬浮球皮肤', modelTuning: '模型调优'
}
export function parseConfig(input: unknown): CommunityConfig {
  const parsed = configSchema.safeParse(input)
  if (!parsed.success) {
    const field = parsed.error.issues[0].path.join('.')
    throw new Error(field ? '请检查配置字段 ' + field : '配置包含不支持的字段，请参考当前分类的配置格式')
  }
  return parsed.data
}

const draft = z.object({
  title: text(100), body: text(10000), category: z.enum(categories), configPayload: configSchema.optional(),
  pluginSource: z.string().optional(), bodyHtml: z.string().optional()
}).strict()
export const postDraftSchema = draft.refine(post => {
  if (post.category !== '监控插件' && post.category !== '应用插件') return post.pluginSource === undefined
  if (post.configPayload) return false
  try { return (parsePluginFile(post.pluginSource).manifest.type === 'monitor') === (post.category === '监控插件') }
  catch { return false }
}, '请选择符合分类的插件文件')
export type PostDraft = z.infer<typeof postDraftSchema>
export const commentSchema = z.object({
  id: z.string(), author: text(60), body: text(1000), createdAt: z.number()
})
export type ForumComment = z.infer<typeof commentSchema>
export const postSchema = draft.extend({
  id: z.string(), author: text(60), createdAt: z.number(), imageId: z.string().optional(),
  likes: z.number().int().nonnegative(), liked: z.boolean(),
  bookmarks: z.number().int().nonnegative(), bookmarked: z.boolean(), comments: z.array(commentSchema)
})
export type ForumPost = z.infer<typeof postSchema>
export const importedSchema = z.object({ payload: configSchema, importedAt: z.number() })
export type ImportedConfig = z.infer<typeof importedSchema>
