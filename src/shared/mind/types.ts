export type MindFragmentKind = 'thought' | 'link' | 'error' | 'image' | 'voice'

export type MindFragmentPolarity = 'neutral' | 'win' | 'struggle' | 'idea'

export type MindOrbHue = 'amber' | 'coral' | 'sage' | 'violet' | 'sky'

export interface MindFragment {
  readonly localOnly?: boolean
  readonly fragmentId: string
  readonly kind: MindFragmentKind
  readonly content: string
  readonly imageDataUrl?: string
  readonly url?: string
  readonly tokens: readonly string[]
  readonly polarity: MindFragmentPolarity
  readonly source: 'darkroom' | 'conversation'
  readonly createdAt: number
  readonly x: number
  readonly y: number
  readonly hue: MindOrbHue
  readonly crystalId?: string
}

export interface CrystalCard {
  readonly crystalId: string
  readonly title: string
  readonly synthesis: string
  readonly keywords: readonly string[]
  readonly fragmentIds: readonly string[]
  readonly status: 'emerging' | 'revealed' | 'archived'
  readonly createdAt: number
  readonly updatedAt: number
}

export interface SerendipitySpark {
  readonly sparkId: string
  readonly olderFragmentId: string
  readonly newerFragmentId: string
  readonly olderExcerpt: string
  readonly newerExcerpt: string
  readonly olderAgeLabel: string
  readonly sharedConcepts: readonly string[]
  readonly message: string
  readonly score: number
  readonly createdAt: number
  readonly dismissedAt?: number
}

export interface KickoffPack {
  readonly packId: string
  readonly dateKey: string
  readonly targetDateLabel: string
  readonly solved: readonly string[]
  readonly stuckAt: readonly string[]
  readonly firstStep: string
  readonly sourceCount: number
  readonly generatedAt: number
  readonly acknowledgedAt?: number
}

export type MicroWinCategory = 'breakthrough' | 'praise' | 'moment' | 'milestone'

export interface MicroWinEntry {
  readonly winId: string
  readonly summary: string
  readonly rawExcerpt: string
  readonly category: MicroWinCategory
  readonly imageDataUrl?: string
  readonly source: 'conversation' | 'darkroom' | 'goal' | 'schedule'
  readonly recordedAt: number
  readonly lastRescuedAt?: number
  readonly rescueCount: number
}

export type DistressTriggerReason = 'mood_tone' | 'late_night_strain' | 'rapid_frustration'

export interface RescueNote {
  readonly rescueId: string
  readonly winId: string
  readonly handwrittenNote: string
  readonly evidenceExcerpt: string
  readonly evidenceDateLabel: string
  readonly imageDataUrl?: string
  readonly triggerReason: DistressTriggerReason
  readonly triggeredAt: number
  readonly dismissedAt?: number
}

export interface MindSettings {
  readonly serendipityEnabled: boolean
  readonly crystallizationEnabled: boolean
  readonly kickoffEnabled: boolean
  readonly kickoffTime: string
  readonly microWinsEnabled: boolean
}

export interface MindState {
  readonly settings: MindSettings
  readonly fragments: readonly MindFragment[]
  readonly crystals: readonly CrystalCard[]
  readonly sparks: readonly SerendipitySpark[]
  readonly kickoffPacks: readonly KickoffPack[]
  readonly wins: readonly MicroWinEntry[]
  readonly rescues: readonly RescueNote[]
  readonly lastSweepAt?: number
  readonly lastKickoffDateKey?: string
  readonly lastRescueAt?: number
  readonly recentDistressTimestamps: readonly number[]
}

/** Renderer-safe view: omits raw `wins` archive so Micro-Wins stay completely hidden until rescue. */
export interface MindView {
  readonly settings: MindSettings
  readonly fragments: readonly MindFragment[]
  readonly crystals: readonly CrystalCard[]
  readonly activeSparks: readonly SerendipitySpark[]
  readonly latestKickoff?: KickoffPack
  readonly activeRescue?: RescueNote
  readonly winCount: number
  readonly lastSweepAt?: number
}

export interface MindDropInput {
  readonly text?: string
  readonly tempFilePath?: string
  readonly mimeType?: string
  readonly durationMs?: number
  readonly imageDataUrl?: string
}

export interface MindEventNotice {
  readonly kind: 'serendipity' | 'crystal' | 'kickoff' | 'rescue'
  readonly title: string
  readonly body: string
  readonly at: number
  readonly silent?: boolean
  readonly spark?: SerendipitySpark
  readonly crystal?: CrystalCard
  readonly kickoff?: KickoffPack
  readonly rescue?: RescueNote
}
