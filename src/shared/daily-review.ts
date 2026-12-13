import { z } from 'zod'
import { formatLocalDate } from './time-kit'

export const REVIEW_NOTE_LIMIT = 6000
export const REVIEW_TEXT_LIMIT = 12_000

export const reviewDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const day = Date.parse(value + 'T00:00:00')
  return Number.isFinite(day) && formatLocalDate(day) === value
})

export const dailyReviewRequestSchema = z.object({
  date: reviewDateSchema,
  assignments: z.array(z.object({
    title: z.string().trim().min(1).max(120),
    dueAt: z.number().finite().optional(),
    done: z.boolean(),
    completedAt: z.number().finite().optional()
  })).max(48),
  thoughts: z.array(z.object({
    text: z.string().trim().min(1).max(320),
    updatedAt: z.number().finite()
  })).max(16),
  note: z.string().max(REVIEW_NOTE_LIMIT),
  previousNotes: z.array(z.object({
    date: reviewDateSchema,
    text: z.string().trim().min(1).max(800)
  })).max(6)
})

export type DailyReviewRequest = z.infer<typeof dailyReviewRequestSchema>
