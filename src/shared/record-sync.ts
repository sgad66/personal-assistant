import { z } from 'zod'
import { reviewDateSchema, REVIEW_TEXT_LIMIT } from './daily-review'

const file = z.object({
  name: z.string().min(1).max(180).regex(/^[^/\\\x00-\x1f]+$/),
  data: z.string().max(350_000).regex(/^[A-Za-z0-9+/]*={0,2}$/)
})
const extra = z.object({
  deadline: z.string().max(32).refine(v => !v || Number.isFinite(Date.parse(v))).optional(),
  place: z.string().max(120).optional(), minutes: z.number().int().min(1).max(120).optional(),
  parent: z.string().max(256).optional(), html: z.string().max(300_000).optional(),
  summary: z.string().max(REVIEW_TEXT_LIMIT).optional(), source: z.string().max(32_000).optional(),
  file: file.optional(), report: z.string().max(12_000).optional()
})
export type RecordExtra = z.infer<typeof extra>
const key = z.string().max(280).refine(s =>
  /^(todo|thought):[^\u0000-\u001f]{1,256}$/.test(s) ||
  (s.startsWith('review:review-') && reviewDateSchema.safeParse(s.slice('review:review-'.length)).success)
)
const content = z.object({ extra: extra.optional(), text: z.string().max(100_000), done: z.boolean().optional() })
const change = z.object({ key, before: content.optional(), after: content.optional() })
  .refine(item => item.before || item.after)
export const recordRequest = z.object({
  details: z.boolean().optional(),
  cursor: z.string().max(100).optional(),
  changes: z.array(change).max(40).default([])
}).refine(req => new Set(req.changes.map(item => item.key)).size === req.changes.length)
const entry = z.object({
  key,
  value: content.extend({
    text: z.string(),
    day: z.string().optional(), due: z.string().optional(), ai: z.string().optional()
  }).optional(),
  issue: z.string().optional()
})
export const recordReply = z.object({
  cursor: z.string(),
  full: z.boolean(),
  entries: z.array(entry)
})
export type RecordRequest = z.infer<typeof recordRequest>
export type RecordReply = z.infer<typeof recordReply>
export type RecordEntry = z.infer<typeof entry>
export const communityCommand = z.object({
  op: z.enum(['friends', 'friendAdd', 'chat', 'forum', 'publish', 'comment', 'like', 'bookmark']),
  id: z.string().max(256), text: z.string().max(10000), option: z.string().max(100), confirmed: z.boolean()
}).refine(cmd => ['friends', 'forum'].includes(cmd.op) || cmd.confirmed)
export type CommunityCommand = z.infer<typeof communityCommand>
export type WindowExchange = (request: RecordRequest | { community: CommunityCommand }) =>
  RecordReply | Promise<Record<string, unknown>>
export type RecordExchange = ((request: RecordRequest) => Promise<RecordReply>) & {
  community?: (request: CommunityCommand) => Promise<Record<string, unknown>>
}
