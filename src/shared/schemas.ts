import { z } from 'zod'
import { PRESET_IDS } from './ai/preset-catalog'
import { apiOrigin, keyId } from './ai/endpoint-guard'
import { GOAL_STEP_LENGTH, GOAL_STEP_LIMIT } from './goals/plan'
import { REMINDER_PRESENTATIONS } from './reminder/presentation'

export const LIMITS = {
  inputParts: 6,
  textChars: 500,
  attachmentChars: 32_000,
  voiceMs: 60_000,
  voiceBytes: 10 * 1024 * 1024,
  imageBytes: 10 * 1024 * 1024,
  titleChars: 50,
  locationChars: 100,
  noteChars: 2000,
  contentChars: 1000
} as const

export const textPartSchema = z.object({
  kind: z.literal('text'),
  text: z.string().min(1).max(LIMITS.attachmentChars)
})

export const voicePartSchema = z.object({
  kind: z.literal('voice'),
  tempFilePath: z.string().min(1),
  durationMs: z.number().int().positive().max(LIMITS.voiceMs)
})

export const imagePartSchema = z.object({
  kind: z.literal('image'),
  tempFilePath: z.string().min(1),
  byteSize: z.number().int().positive().max(LIMITS.imageBytes),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp'])
})

export const partSchema = z.discriminatedUnion('kind', [textPartSchema, voicePartSchema, imagePartSchema])

export const messageQuoteSchema = z.object({
  messageId: z.string().min(1).max(128),
  role: z.enum(['user', 'assistant']),
  excerpt: z.string().min(1).max(500)
})

export const submitEnvelopeSchema = z
  .object({
    attachment: z.object({ name: z.string().min(1).max(255), question: z.string().max(LIMITS.textChars).optional() }).optional(),
    clientMessageId: z.string().min(8).max(128),
    modality: z.enum(['text', 'voice', 'image', 'composite']),
    parts: z.array(partSchema).min(1).max(LIMITS.inputParts),
    quotes: z.array(messageQuoteSchema).max(5).optional(),
    memories: z.array(z.string().min(1).max(200)).max(20).optional(),
    quickTask: z.object({
      title: z.string().trim().min(1).max(120),
      step: z.string().trim().min(1).max(240),
      minutes: z.number().int().min(1).max(120)
    }).optional(),
    retryOf: z.string().min(8).max(128).optional()
  })
  .superRefine((value, ctx) => {
    const kinds = new Set(value.parts.map((part) => part.kind))
    if (value.modality === 'composite' && kinds.size < 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'composite 输入至少包含两种模态' })
    }
    const textTotal = value.parts
      .filter((part): part is z.infer<typeof textPartSchema> => part.kind === 'text')
      .reduce((sum, part) => sum + part.text.length, 0)
    if (textTotal > (value.attachment ? LIMITS.attachmentChars : LIMITS.textChars)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '文字总长度超出限制' })
    }
    const voiceTotal = value.parts
      .filter((part): part is z.infer<typeof voicePartSchema> => part.kind === 'voice')
      .reduce((sum, part) => sum + part.durationMs, 0)
    if (voiceTotal > LIMITS.voiceMs) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '语音总时长超出限制' })
    }
  })

export type SubmitEnvelopeInput = z.infer<typeof submitEnvelopeSchema>

export const resolutionCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('supplement'), text: z.string().min(1).max(LIMITS.textChars) }),
  z.object({ kind: z.literal('confirm_candidates'), selectedIndexes: z.array(z.number().int().min(0)).min(1) }),
  z.object({ kind: z.literal('reject_candidates') }),
  z.object({ kind: z.literal('confirm_understanding') }),
  z.object({ kind: z.literal('discard_understanding') }),
  z.object({
    kind: z.literal('review_change'),
    token: z.string().uuid(),
    choice: z.enum(['apply', 'discard', 'reschedule'])
  }),
  z.object({ kind: z.literal('reparse') }),
  z.object({
    kind: z.literal('plan_conflict'),
    token: z.string().uuid(),
    choice: z.enum(['existing', 'proposed', 'apply', 'another', 'back'])
  }),
  z.object({
    kind: z.literal('conflict_decision'),
    choice: z.enum(['reschedule', 'create_anyway', 'abandon'])
  })
])

export const weekQuerySchema = z.object({
  weekStart: z.number().int()
})

export const eventDetailQuerySchema = z.object({
  eventId: z.string().min(1)
})

export const scheduleCreateInputSchema = z
  .object({
    title: z.string().trim().min(1).max(LIMITS.titleChars),
    startAt: z.number().int(),
    endAt: z.number().int(),
    location: z.string().trim().max(LIMITS.locationChars).optional(),
    note: z.string().trim().max(LIMITS.noteChars).optional(),
    isDeadlineOnly: z.boolean().optional(),
    deadlineAt: z.number().int().optional(),
    deadlineReminderIntervalHours: z.number().int().min(0).max(168).optional()
  })
  .refine((value) => value.endAt > value.startAt, {
    message: '结束时间需要晚于开始时间'
  })

export const scheduleUpdateInputSchema = z
  .object({
    mobility: z.enum(['fixed', 'flexible', 'low']).optional(),
    eventId: z.string().min(1).max(128),
    title: z.string().trim().min(1).max(LIMITS.titleChars).optional(),
    startAt: z.number().int().optional(),
    endAt: z.number().int().optional(),
    location: z.string().trim().max(LIMITS.locationChars).optional(),
    note: z.string().trim().max(LIMITS.noteChars).optional(),
    isDeadlineOnly: z.boolean().optional(),
    deadlineAt: z.number().int().optional(),
    deadlineReminderIntervalHours: z.number().int().min(0).max(168).nullable().optional()
  })
  .refine(
    (value) => value.startAt === undefined || value.endAt === undefined || value.endAt > value.startAt,
    { message: '结束时间需要晚于开始时间' }
  )

export const scheduleCancelInputSchema = z.object({
  eventId: z.string().min(1).max(128)
})

export const scheduleFeedbackSchema = scheduleCancelInputSchema.extend({
  feedback: z.object({
    status: z.enum(['done', 'partial', 'unfinished']),
    note: z.string().max(LIMITS.textChars).trim()
  }).nullable()
})

export const reminderResponseSchema = z.object({
  eventId: z.string().min(1),
  plannedAt: z.number().int(),
  action: z.enum(['acknowledge', 'snooze', 'ignore'])
})

export const stageTempFileSchema = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(100),
  bytes: z.instanceof(ArrayBuffer)
})

export const aiConfigSchema = z.object({
  baseUrl: z.string().url(),
  apiKey: z.string().max(400),
  model: z.string().min(1).max(100),
  visionModel: z.string().min(1).max(100),
  asrModel: z.string().min(1).max(100)
})

export const parsedCandidateSchema = z.object({
  title: z.string().optional(),
  startExpression: z.string().optional(),
  endExpression: z.string().optional(),
  location: z.string().optional(),
  note: z.string().optional()
})

export const parsedGoalSchema = z.object({
  title: z.string().max(50).optional(),
  instruction: z.string().max(300).optional(),
  cadence: z.enum(['once', 'daily', 'weekdays', 'weekly', 'interval']).optional(),
  hour: z.number().int().min(0).max(23).optional(),
  minute: z.number().int().min(0).max(59).optional(),
  weekday: z.number().int().min(0).max(6).optional(),
  intervalMinutes: z.number().int().min(15).max(1440).optional(),
  atExpression: z.string().max(100).optional()
})

export const parseResultSchema = z.object({
  intentKind: z.enum(['schedule', 'modify', 'cancel', 'goal', 'chitchat', 'unknown']),
  candidates: z.array(parsedCandidateSchema).max(10),
  goals: z.array(parsedGoalSchema).max(2).optional(),
  replyText: z.string().max(2000),
  confidence: z.number().min(0).max(1)
})

export const goalStepsSchema = z.array(z.string().trim().min(1).max(GOAL_STEP_LENGTH)).min(1).max(GOAL_STEP_LIMIT)

export const goalPlanInputSchema = z.object({
  title: z.string().trim().min(1).max(50),
  instruction: z.string().trim().min(1).max(300)
})

export const goalCreateInputSchema = goalPlanInputSchema.extend({
  steps: goalStepsSchema.optional(),
  draftId: z.string().min(1).max(128).optional(),
  cadence: z.enum(['once', 'daily', 'weekdays', 'weekly', 'interval']),
  hour: z.number().int().min(0).max(23).optional(),
  minute: z.number().int().min(0).max(59).optional(),
  weekday: z.number().int().min(0).max(6).optional(),
  intervalMinutes: z.number().int().min(15).max(1440).optional(),
  onceAt: z.number().int().optional()
})

export const goalStatusActionSchema = z.object({
  goalId: z.string().min(1).max(128),
  action: z.enum(['pause', 'resume', 'complete'])
})

export const goalIdSchema = z.object({
  goalId: z.string().min(1).max(128)
})

export const goalStepRequestSchema = goalIdSchema.extend({
  stepIndex: z.number().int().min(0).lt(GOAL_STEP_LIMIT),
  done: z.boolean()
})

export const memoryKindSchema = z.enum([
  'profile',
  'preference',
  'habit',
  'fact',
  'relation',
  'commitment'
])

export const memoryCreateInputSchema = z.object({
  content: z.string().trim().min(1).max(200),
  kind: memoryKindSchema.optional(),
  pinned: z.boolean().optional()
})

export const memoryUpdateInputSchema = z.object({
  memoryId: z.string().min(1).max(128),
  content: z.string().trim().min(1).max(200).optional(),
  kind: memoryKindSchema.optional(),
  pinned: z.boolean().optional()
})

export const memoryIdSchema = z.object({
  memoryId: z.string().min(1).max(128)
})

export const memoryImportLegacySchema = z.object({
  memories: z.array(z.string().trim().min(1).max(200)).max(50)
})

const careClockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const careKindSchema = z.enum(['morning', 'evening', 'weekly'])

export const careSettingsSchema = z.object({
  enabled: z.boolean(),
  morningEnabled: z.boolean(),
  morningTime: careClockSchema,
  eveningEnabled: z.boolean(),
  eveningTime: careClockSchema,
  weeklyEnabled: z.boolean(),
  weeklyWeekday: z.number().int().min(0).max(6),
  weeklyTime: careClockSchema,
  notify: z.boolean()
})

export const careSettingsPatchSchema = careSettingsSchema.partial()

export const monitorSettingsPatchSchema = z
  .object({
    screenWatchEnabled: z.boolean(),
    intervalMinutes: z.number().int().min(1).max(60),
    autoSchedule: z.boolean(),
    assistantReview: z.boolean(),
    checkinEnabled: z.boolean(),
    checkinTimes: z.array(careClockSchema).min(1).max(6)
  })
  .partial()

const presetIdSchema = z.enum(PRESET_IDS)
const confirmationChannelSchema = z.object({ presetId: presetIdSchema, enabled: z.boolean() })

export const channelBindingInputSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['ai', 'local']),
  presetId: presetIdSchema,
  endpoint: z.string().min(1).max(300),
  model: z.string().min(1).max(150),
  source: z.enum(['preset_default', 'custom_override'])
})

const keyOrigin = z.string().max(300).refine(value => Boolean(value) && apiOrigin(value) === value).optional()
export const keyOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('set'),
    presetId: presetIdSchema,
    origin: keyOrigin,
    secret: z.string().min(1).max(400)
  }),
  z.object({
    op: z.literal('clear'),
    origin: keyOrigin,
    presetId: presetIdSchema
  }),
  z.object({
    op: z.literal('keep'),
    origin: keyOrigin,
    presetId: presetIdSchema
  })
])

export const aiAccessConfigInputSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    channels: z.object({
      text: channelBindingInputSchema,
      vision: channelBindingInputSchema,
      asr: channelBindingInputSchema
    }),
    keyOps: z.array(keyOpSchema).max(128),
    solution: z.enum(['deepseek_default', 'deepseek_strict', 'groq_free', 'user_custom']).optional(),
    confirmations: z.array(z.object({
      kind: z.enum(['strict_mode', 'keep_fallback', 'drop_image']),
      at: z.number().finite(),
      result: z.enum(['confirmed', 'cancelled']),
      channelStates: z.object({
        text: confirmationChannelSchema,
        vision: confirmationChannelSchema,
        asr: confirmationChannelSchema
      })
    })).optional(),
    privacySandbox: z.boolean().optional(),
    timeouts: z.object({ relaxed: z.boolean() }).optional()
  })
  .superRefine((value, ctx) => {
    const ops = new Map<string, number>()
    for (const op of value.keyOps) {
      if (op.op === 'keep') continue
      const id = keyId(op.presetId, op.origin)
      const count = (ops.get(id) ?? 0) + 1
      ops.set(id, count)
      if (count > 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: '同一服务商和域名最多一条 set 或 clear 操作' })
      }
    }
  })

export const aiConnectionTestRequestSchema = z.object({
  channel: z.enum(['text', 'vision', 'asr']),
  binding: channelBindingInputSchema,
  secret: z.string().max(400).optional()
})

export const aiListModelsRequestSchema = aiConnectionTestRequestSchema.extend({
  binding: channelBindingInputSchema.extend({ model: z.string().max(150) })
})

export const mindSettingsPatchSchema = z.object({
  serendipityEnabled: z.boolean().optional(),
  crystallizationEnabled: z.boolean().optional(),
  kickoffEnabled: z.boolean().optional(),
  kickoffTime: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
  microWinsEnabled: z.boolean().optional()
})

export const mindDropSchema = z.object({
  text: z.string().max(8000).optional(),
  tempFilePath: z.string().max(500).optional(),
  mimeType: z.string().max(80).optional(),
  durationMs: z.number().int().nonnegative().max(LIMITS.voiceMs).optional(),
  imageDataUrl: z.string().max(160_000).optional()
})

export const weatherCitySchema = z.string().trim().regex(/^(?:[\u3400-\u9fff]{2,24})?$/)
export const webSettingsPatchSchema = z.object({
  enabled: z.boolean().optional(),
  weatherCity: weatherCitySchema.optional()
})

export const proactiveSettingsPatchSchema = z
  .object({
    pace: z.enum(['minimal', 'gentle', 'normal']),
    minIntervalMinutes: z.number().int().min(10).max(360),
    maxDailyMessages: z.number().int().min(1).max(20),
    quietStart: careClockSchema,
    quietEnd: careClockSchema,
    silentBackgroundNotify: z.boolean(),
    scheduleReminderPresentation: z.enum(REMINDER_PRESENTATIONS),
    deadlineReminderIntervalHours: z.number().int().min(1).max(168),
    deadlineReminderTime: careClockSchema
  })
  .partial()

export const openExternalSchema = z.object({
  url: z.string().min(4).max(2048)
})

export const conversationIdSchema = z.object({
  conversationId: z.string().trim().min(1).max(80)
})

export function clampText(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value
}
