import { z } from 'zod'
import { isSafeFetchUrl } from './web/rules'

export const FOCUS_TASK_LIMIT = 160
export const FOCUS_TEXT_LIMIT = 12_000
export const FOCUS_HISTORY_LIMIT = 12

const focusModeSchema = z.enum(['ask', 'research', 'summarize'])
export const focusRequestSchema = z.object({
  task: z.string().trim().min(1).max(FOCUS_TASK_LIMIT),
  mode: focusModeSchema,
  text: z.string().trim().max(FOCUS_TEXT_LIMIT),
  history: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(FOCUS_TEXT_LIMIT)
  })).max(FOCUS_HISTORY_LIMIT)
}).refine(input => input.mode !== 'ask' || input.text.length > 0, { path: ['text'], message: '请输入问题' })

export const focusReplySchema = z.object({
  content: z.string().trim().min(1).max(FOCUS_TEXT_LIMIT),
  sources: z.array(z.object({
    title: z.string().trim().min(1).max(160),
    url: z.string().refine(value => Boolean(isSafeFetchUrl(value)))
  })).max(4).optional()
})

export type FocusMode = z.infer<typeof focusModeSchema>
export type FocusRequest = z.infer<typeof focusRequestSchema>
export type FocusReply = z.infer<typeof focusReplySchema>
