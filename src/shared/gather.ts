import { z } from 'zod'

const label = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\u0000-\u001f]+$/)
const money = z.number().int().min(0).max(100_000)
const venueSchema = z.object({
  name: label(80),
  cost: money,
  description: label(80).or(z.literal(''))
})
const draftSchema = z.object({
  title: label(50),
  duration: z.number().int().min(15).max(1440),
  slots: z.array(z.number().int().positive().max(253402214400000).multipleOf(60_000)).min(1).max(8),
  venues: z.array(venueSchema).min(1).max(6)
})
const sessionId = z.string().uuid()
export const gatherActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('view') }),
  z.object({ type: z.literal('start'), address: z.string().ip({ version: 'v4' }), draft: draftSchema }),
  z.object({ type: z.literal('stop'), sessionId }),
  z.object({
    type: z.literal('confirm'), sessionId, revision: z.number().int().nonnegative(),
    slot: z.number().int().nonnegative(), venue: z.number().int().nonnegative()
  })
])

export const gatherVoteSchema = z.object({
  alias: label(20),
  slots: z.array(z.number().int().nonnegative()).min(1).max(8),
  budget: money,
  choices: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('avoid') }),
    z.object({ kind: z.literal('prefer'), minutes: z.number().int().min(0).max(1440) }),
    z.object({ kind: z.literal('accept'), minutes: z.number().int().min(0).max(1440) })
  ])).min(1).max(6)
})

export type GatherDraft = z.infer<typeof draftSchema>
export type GatherAction = z.infer<typeof gatherActionSchema>
export type GatherVote = z.infer<typeof gatherVoteSchema>

export interface GatherPlan {
  slot: number
  venue: number
  likedBy: string[]
  travel: Array<{ alias: string; minutes: number }>
}

export interface GatherSession {
  sessionId: string
  revision: number
  draft: GatherDraft
  url: string
  qr: string
  expiresAt: number
  responses: string[]
  reason: string
  plans: GatherPlan[]
  confirmed?: GatherPlan
}

export interface GatherView {
  addresses: string[]
  session?: GatherSession
}
