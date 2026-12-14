import type { FailureCategory, Result } from '@shared/result'
import type { CareKind, GoalStep, MemoryCandidate } from '@shared/domain/types'
import type { DeliveryReview, GoalPlanInput } from '@shared/ipc-contracts'
import type { PresetId } from '@shared/ai/preset-catalog'
import type { ParseRequest, ParseResult } from '@shared/parse/types'
import type { FocusGraph } from '@shared/focus-graph'
import type { DeliveryOutput } from './delivery-model'
import type { DesktopReviewItem } from './monitor-model'

export type {
  ConversationContext,
  ParsedCandidate,
  ParseRequest,
  ParseResult
} from '@shared/parse/types'

export type IntentKind = 'schedule' | 'modify' | 'cancel' | 'chitchat' | 'unknown'

export interface Transcript {
  readonly text: string
}

export interface OcrResult {
  readonly regions?: readonly OcrRegion[]
  readonly text: string
  readonly layoutHints?: readonly string[]
}

export type OcrRegion = import('@shared/domain/types').SourceRegion & { readonly text: string }

export interface SerendipityStitchInput {
  readonly older: string
  readonly newer: string
  readonly olderAgeLabel: string
  readonly sharedConcepts: readonly string[]
}

export interface CrystalSynthesisInput {
  readonly fragments: readonly string[]
  readonly keywords: readonly string[]
}

export interface KickoffPackLlmInput {
  readonly dateKey: string
  readonly conversationLines: readonly string[]
  readonly fragmentLines: readonly string[]
  readonly scheduleLines: readonly string[]
  readonly goalLines: readonly string[]
}

export interface ParseCallOptions {
  readonly onReplyDelta?: (partialReplyText: string) => void
}

export interface ITextUnderstandingProvider {
  reviewDesktop?(items: readonly DesktopReviewItem[]): Promise<number[] | undefined>
  matchWebsite?(keywords: string[], titles: string[]): Promise<number[] | undefined>
  summarizeWebsite?(text: string): Promise<{ summary: string; important: boolean } | undefined>
  summarizeEmail?(text: string): Promise<import('@shared/connectors').EmailDigest | undefined>
  generateFocusGraph?(input: string): Promise<Result<FocusGraph>>
  generateReview?(system: string, input: string): Promise<Result<string>>
  extractDeliveries?(input: string | DeliveryReview): Promise<Result<DeliveryOutput>>
  parse(request: ParseRequest, options?: ParseCallOptions): Promise<Result<ParseResult>>
  recommend?(request: RecommendationRequest): Promise<Result<readonly RecommendationIdea[]>>
  planGoal?(request: GoalPlanInput): Promise<Result<{ readonly steps: readonly string[] }>>
  checkGoal?(request: GoalCheckRequest): Promise<Result<GoalCheckResult>>
  summarizeConversation?(request: SummaryRequest): Promise<Result<string>>
  extractMemories?(request: MemoryExtractionRequest): Promise<Result<readonly MemoryCandidate[]>>
  generateCare?(request: CareRequest): Promise<Result<CareResult>>
  stitchSerendipity?(input: SerendipityStitchInput): Promise<Result<{ readonly message: string }>>
  synthesizeCrystal?(input: CrystalSynthesisInput): Promise<Result<{ readonly title: string; readonly synthesis: string }>>
  buildKickoffPack?(input: KickoffPackLlmInput): Promise<Result<{
    readonly solved: readonly string[]
    readonly stuckAt: readonly string[]
    readonly firstStep: string
  }>>
}

export interface SummaryRequest {
  readonly previous?: string
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly content: string }[]
}

export interface MemoryExtractionRequest {
  readonly recent: readonly { readonly role: 'user' | 'assistant'; readonly content: string }[]
  readonly existing: readonly string[]
}

export interface CareScheduleItem {
  readonly title: string
  readonly startAt: number
  readonly endAt: number
  readonly location?: string
}

export interface CareGoal {
  readonly title: string
  readonly progress: number
  readonly instruction: string
  readonly nextStep?: string
  readonly lastRunAt?: number
  readonly stalled?: boolean
}

export interface CareWeekSummary {
  readonly count: number
  readonly busyMinutes: number
  readonly busiestDay?: string
}

export interface CareRequest {
  readonly kind: CareKind
  readonly referenceTime: number
  readonly timeZone: string
  readonly today: readonly CareScheduleItem[]
  readonly tomorrow: readonly CareScheduleItem[]
  readonly week: CareWeekSummary
  readonly goals: readonly CareGoal[]
  readonly memories: readonly string[]
  readonly summary?: string
  readonly recent: readonly { readonly role: 'user' | 'assistant'; readonly content: string }[]
}

export interface CareResult {
  readonly message: string
  readonly memoryCandidates: readonly MemoryCandidate[]
}

export interface GoalCheckRequest {
  readonly goal: {
    readonly title: string
    readonly instruction: string
    readonly cadence: string
    readonly progress: number
    readonly steps?: readonly GoalStep[]
    readonly progressNote?: string
    readonly nextStep?: string
    readonly checkpoints: readonly {
      readonly at: number
      readonly progress: number
      readonly status: string
      readonly summary: string
    }[]
  }
  readonly referenceTime: number
  readonly timeZone: string
}

export interface GoalCheckResult {
  readonly summary: string
  readonly progress: number
  readonly nextStep?: string
}

export interface RecommendationRequest {
  readonly recentActivities: readonly { title: string; date: string }[]
  readonly alreadyScheduled: readonly string[]
  readonly availableSlots: readonly { index: number; date: string; time: string; minutes: number }[]
}

export interface RecommendationIdea {
  readonly slot: number
  readonly title: string
  readonly reason: string
  readonly minutes: number
}

export interface ISpeechToTextProvider {
  transcribe(tempFilePath: string, durationMs: number): Promise<Result<Transcript>>
  understandAudio?(
    tempFilePath: string,
    durationMs: number,
    request: ParseRequest,
    options?: ParseCallOptions
  ): Promise<Result<ParseResult & { readonly transcript: string }>>
}

export interface IImageToTextProvider {
  extract(tempFilePath: string, mimeType: string): Promise<Result<OcrResult>>
  understandImage?(
    tempFilePath: string,
    mimeType: string,
    request: ParseRequest,
    options?: ParseCallOptions
  ): Promise<Result<ParseResult & { readonly extractedText?: string; readonly regions?: readonly OcrRegion[] }>>
}

export interface ProviderConfig {
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
  readonly visionModel: string
  readonly asrModel: string
  readonly presetId?: PresetId
}

/** 仅兼容旧引用；新代码只用 `ChannelBudget`（shared/ai/timeout-policy）。 */
export interface TimeoutBudget {
  readonly textMs: number
  readonly voiceMs: number
  readonly imageMs: number
}

/** 仅兼容旧引用；新代码只用 `ChannelBudget`（shared/ai/timeout-policy）。 */
export const DEFAULT_TIMEOUT_BUDGET: TimeoutBudget = {
  textMs: 5_000,
  voiceMs: 8_000,
  imageMs: 10_000
}

export interface ProviderErrorDetail {
  readonly failureCategory: FailureCategory
  readonly status?: number
}
