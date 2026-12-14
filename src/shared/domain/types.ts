// 共享领域模型：与设计文档 2.3.2 一一对应
// 所有时间字段均为 epoch 毫秒（number），存储绝对时刻

export type InputModality = 'text' | 'voice' | 'image' | 'composite'

export type ConversationState =
  | 'idle'
  | 'parsing'
  | 'clarifying'
  | 'candidate_select'
  | 'confirming'
  | 'conflict'
  | 'duplicate'
  | 'writing'
  | 'failed'
  | 'revising'

export type MessageStatus = 'parsed' | 'clarifying' | 'failed'
export type MessageRole = 'user' | 'assistant'

export interface MessageQuote {
  messageId: string
  role: MessageRole
  excerpt: string
}
export type EventStatus = 'active' | 'cancelled'
export type ReminderStatus = 'not_reminded' | 'reminded' | 'ignored'
export type ReminderChannel = 'in_app' | 'system_notification'
export type ReminderResponseKind = 'acknowledge' | 'snooze' | 'ignore' | 'none'
export type IntentKind = 'schedule' | 'modify' | 'cancel' | 'goal' | 'chitchat' | 'unknown'

export type OriginDevice = 'desktop' | 'mobile'
export type SyncStatus = 'synced' | 'pending_upload' | 'conflict'
export type EventVariant = 'authoritative' | 'conflict'

export interface SourceRegion {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export interface SourceEvidence {
  readonly label: string
  readonly excerpt: string
  readonly highlight?: string
  readonly messageId?: string
  readonly region?: SourceRegion
}

export type Mobility = 'fixed' | 'flexible' | 'low'

export interface ScheduleEvent {
  evidence?: SourceEvidence
  mobility?: Mobility
  tripFor?: string
  errandIds?: string[]
  eventId: string
  title: string
  startAt: number
  endAt: number
  location?: string
  note?: string
  sourceModality: InputModality
  hasConflict: boolean
  status: EventStatus
  reminderStatus: ReminderStatus
  snoozeCount: number
  isDeadlineOnly?: boolean
  deadlineAt?: number
  deadlineReminderIntervalHours?: number
  createdAt: number
  updatedAt: number
  importSourceLabel?: string
  sourceMediaId?: string
  contentRevision?: number
  originDevice?: OriginDevice
  syncStatus?: SyncStatus
  baseRevision?: number
  variant?: EventVariant
  variantOrigin?: OriginDevice
  cancelledAt?: number
  conflictId?: string
}

export interface MessageMediaAttachment {
  readonly kind: 'image' | 'voice'
  readonly mediaId: string
  readonly mimeType: string
  readonly durationMs?: number
  readonly fileName?: string
}

export interface ConversationMessage {
  privateContext?: boolean
  messageId: string
  role: MessageRole
  content: string
  modality: InputModality
  createdAt: number
  status: MessageStatus
  relatedEventId?: string
  relatedGoalId?: string
  sourceLabel?: string
  quotes?: MessageQuote[]
  media?: MessageMediaAttachment[]
}

export type GoalCadence = 'once' | 'daily' | 'weekdays' | 'weekly' | 'interval'
export type GoalStatus = 'draft' | 'active' | 'paused' | 'completed'
export type GoalPlanSource = 'ai' | 'local' | 'fallback'

export interface GoalStep {
  title: string
  done: boolean
}
export type GoalCreatedBy = 'user' | 'ai'
export type GoalRunStatus = 'success' | 'failed'

export interface GoalCheckpoint {
  at: number
  progress: number
  status: GoalRunStatus
  summary: string
  nextStep?: string
}

export interface Goal {
  goalId: string
  steps?: GoalStep[]
  planSource?: GoalPlanSource
  title: string
  instruction: string
  cadence: GoalCadence
  hour: number
  minute: number
  weekday: number
  intervalMinutes: number
  onceAt?: number
  progress: number
  progressNote?: string
  status: GoalStatus
  createdBy: GoalCreatedBy
  createdAt: number
  updatedAt: number
  nextRunAt: number
  lastRunAt?: number
  lastSummary?: string
  nextStep?: string
  runCount: number
  checkpoints: GoalCheckpoint[]
}

export type MemoryKind =
  | 'profile'
  | 'preference'
  | 'habit'
  | 'fact'
  | 'relation'
  | 'commitment'

export type MemorySource = 'user' | 'auto' | 'ai' | 'legacy'

export interface MemoryItem {
  memoryId: string
  content: string
  kind: MemoryKind
  source: MemorySource
  confidence: number
  pinned: boolean
  createdAt: number
  updatedAt: number
}

export interface MemoryCandidate {
  content: string
  kind: MemoryKind
  confidence: number
}

export type CareKind = 'morning' | 'evening' | 'weekly'

export interface CareSettings {
  enabled: boolean
  morningEnabled: boolean
  morningTime: string
  eveningEnabled: boolean
  eveningTime: string
  weeklyEnabled: boolean
  weeklyWeekday: number
  weeklyTime: string
  notify: boolean
}

export interface CareState {
  sentDate?: string
  sentToday: number
  lastMorningKey?: string
  lastEveningKey?: string
  lastWeeklyKey?: string
  updatedAt: number
}

export interface ConversationSummary {
  text: string
  coversUntil: string
  messageCount: number
  updatedAt: number
}

export interface ConversationThread {
  conversationId: string
  title: string
  messages: ConversationMessage[]
  summary?: ConversationSummary
  createdAt: number
  updatedAt: number
}

export interface ReminderRecord {
  reminderId: string
  eventId: string
  plannedAt: number
  firedAt?: number
  response?: ReminderResponseKind
  respondedAt?: number
  channel: ReminderChannel
  handled: boolean
  isSnooze?: boolean
}

export interface PendingIntent {
  evidence?: SourceEvidence
  title: string
  startAt?: number
  endAt?: number
  location?: string
  note?: string
  isDeadlineOnly?: boolean
  deadlineAt?: number
  deadlineReminderIntervalHours?: number
  sourceModality: InputModality
  originalText: string
  missingFields: string[]
  confidence: number
  sourceMediaId?: string
}

export interface ConversationSession {
  state: ConversationState
  lastEventId?: string
  pendingInput?: string
  pendingIntent?: PendingIntent
  pendingCandidates?: PendingIntent[]
  pendingConflictIds?: string[]
  pendingConflictCandidates?: PendingIntent[]
  pendingConflictPlan?: {
    readonly token: string
    readonly snapshot: string
    readonly suggestion?: {
      readonly keep: 'existing' | 'proposed'
      readonly slot: TimeInterval
    }
  }
  pendingModification?: {
    readonly token: string
    readonly action: 'modify' | 'cancel'
    readonly snapshot: string
    readonly eventId: string
    readonly patch: Partial<Pick<ScheduleEvent, 'title' | 'startAt' | 'endAt' | 'location' | 'note'>>
  }
  lastClientMessageId?: string
  importContext?: { readonly label: string; readonly keepRemainder: boolean }
  updatedAt: number
}

export interface TimeInterval {
  startAt: number
  endAt: number
}

export interface ConflictItem {
  eventId: string
  title: string
  startAt: number
  endAt: number
}

export interface ParsePreview {
  conflictPlan?: {
    readonly token: string
    readonly keepExisting: boolean
    readonly keepProposed: boolean
    readonly suggestion?: {
      readonly title: string
      readonly before: TimeInterval
      readonly slot: TimeInterval
    }
  }
  change?: { readonly token: string; readonly action: 'modify' | 'cancel'; readonly before: string }
  reminderOnly?: boolean
  evidence?: SourceEvidence
  sourceMediaId?: string
  title?: string
  startAt?: number
  endAt?: number
  location?: string
  note?: string
  isDeadlineOnly?: boolean
  deadlineAt?: number
  missingFields: string[]
}

export interface EventFeedback {
  status: 'done' | 'partial' | 'unfinished'
  note: string
}

export interface WeekItem {
  feedback?: EventFeedback
  mobility?: Mobility
  tripFor?: string
  errandIds?: string[]
  eventId: string
  title: string
  startAt: number
  endAt: number
  location?: string
  hasNote?: boolean
  timeLabel: 'timed' | 'all_day_pending'
  isDeadlineOnly?: boolean
  deadlineAt?: number
  deadlineReminderIntervalHours?: number
  hasConflict: boolean
  continuation: 'none' | 'starts_here' | 'continues_from_prev'
}

export interface DayColumn {
  date: number
  isToday: boolean
  items: WeekItem[]
}

export interface WeekView {
  weekStart: number
  weekEndExclusive: number
  days: DayColumn[]
  totalCount: number
  revision: number
}

export interface ScheduleEventDetail extends WeekItem {
  evidence?: SourceEvidence
  note?: string
  sourceModality: InputModality
  reminderStatus: ReminderStatus
  isDeadlineOnly?: boolean
  deadlineAt?: number
  deadlineReminderIntervalHours?: number
  createdAt: number
  updatedAt: number
  importSourceLabel?: string
  sourceMediaId?: string
}

export interface CreateOutcome {
  eventId: string
  event: ScheduleEvent
  conflicts: ConflictItem[]
}

export interface UpdateOutcome {
  eventId: string
  event: ScheduleEvent
  conflicts: ConflictItem[]
}

export function intervalOf(event: Pick<ScheduleEvent, 'startAt' | 'endAt'>): TimeInterval {
  return { startAt: event.startAt, endAt: event.endAt }
}

export function isActive(event: ScheduleEvent): boolean {
  return event.status === 'active'
}
