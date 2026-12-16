import type { FocusStart, FocusTimer, FocusTimerAction } from './focus-timer'
import type { FontPreset } from './ui/font-presets'
import type { DailyReviewRequest } from './daily-review'
import type {
  CareKind,
  CareSettings,
  ConversationState,
  CreateOutcome,
  DayColumn,
  EventFeedback,
  GoalCadence,
  GoalCheckpoint,
  GoalCreatedBy,
  GoalPlanSource,
  GoalStep,
  GoalStatus,
  InputModality,
  MemoryItem,
  MemoryKind,
  MessageMediaAttachment,
  MessageQuote,
  ParsePreview,
  ScheduleEventDetail,
  UpdateOutcome,
  WeekView
} from './domain/types'
import type { TrustedDeviceDto } from './sync/protocol'
import type { WanSyncStateView } from './sync/wan-protocol'
import type { FocusGraph } from './focus-graph'
import type {
  DesktopMonitorSettings,
  DesktopMonitorState,
  MonitorActivityItem
} from './monitor/rules'
import type {
  CrystalCard,
  DistressTriggerReason,
  KickoffPack,
  MicroWinCategory,
  MindDropInput,
  MindEventNotice,
  MindFragment,
  MindFragmentKind,
  MindFragmentPolarity,
  MindOrbHue,
  MindSettings,
  MindView,
  RescueNote,
  SerendipitySpark
} from './mind/types'
import type { WebSettings } from './web/rules'
import type { ProactivePace, ProactiveSettings, ProactiveView } from './proactive/pacing'
import type {
  ScreenshotArchiveView,
  ScreenshotPruneResult,
  ScreenshotRecordDto,
  ScreenshotSource
} from './media/screenshot-archive'
import type {
  AiAccessConfigInput,
  AiAccessConfigView,
  AiDiagnosticsView,
  AiFailureClass,
  AiFailureDiagnosticDto,
  AccessStatus,
  CapabilityGapConfirmation,
  ChannelAvailability,
  ChannelBindingInput,
  ChannelBindingView,
  KeyOp,
  ValidationIssue
} from './ai/access-config'
import type { ChannelCapabilityGap } from './ai/capability-gate'
import type { SolutionId } from './ai/solution'
import type { TimeoutPreferences } from './ai/timeout-policy'
import type { AiErrorDto, UiAction } from './ai/failure'
import type { AiChannelKind, PresetId, PresetSummary } from './ai/preset-catalog'
import type { LocalAiSettings, LocalAiStatusView, LocalAiTier, LocalVisionMode } from './ai/local-ai'
import type {
  ConnectorActionResult,
  ConnectorId,
  ConnectorStatusView,
  ConnectorsView,
  EmailConnectInput,
  EmailProviderId,
  EmailProviderPreset,
  FeishuConnectInput,
  FeedAddInput,
  FeedStatusView
} from './connectors'

export type {
  ConnectorActionResult,
  ConnectorId,
  ConnectorStatusView,
  ConnectorsView,
  EmailConnectInput,
  EmailProviderId,
  EmailProviderPreset,
  FeishuConnectInput,
  FeedAddInput,
  FeedStatusView
}

export type {
  DesktopMonitorSettings,
  DesktopMonitorState,
  MonitorActivityItem,
  ProactivePace,
  ProactiveSettings,
  ProactiveView,
  ScreenshotArchiveView,
  ScreenshotPruneResult,
  ScreenshotRecordDto,
  ScreenshotSource,
  WebSettings
}

export type {
  CrystalCard,
  DistressTriggerReason,
  KickoffPack,
  MicroWinCategory,
  MindDropInput,
  MindEventNotice,
  MindFragment,
  MindFragmentKind,
  MindFragmentPolarity,
  MindOrbHue,
  MindSettings,
  MindView,
  RescueNote,
  SerendipitySpark
}

export type {
  AiAccessConfigInput,
  AiAccessConfigView,
  AiDiagnosticsView,
  AiFailureClass,
  AiFailureDiagnosticDto,
  AccessStatus,
  CapabilityGapConfirmation,
  ChannelAvailability,
  ChannelBindingInput,
  ChannelBindingView,
  KeyOp,
  ValidationIssue,
  AiChannelKind,
  PresetId,
  PresetSummary,
  ChannelCapabilityGap,
  SolutionId,
  TimeoutPreferences,
  AiErrorDto,
  UiAction,
  MessageQuote,
  LocalAiTier,
  LocalVisionMode,
  LocalAiSettings,
  LocalAiStatusView
}

export interface ChannelSourceTrace {
  readonly channel: AiChannelKind
  readonly boundPresetId: PresetId
  readonly actualPresetId: PresetId | 'local'
  readonly actualName: string
  readonly result: 'success' | 'failed' | 'capability_gap' | 'not_configured'
}

export interface FailurePresentationDto {
  readonly messageKey: string
  readonly text: string
  readonly sourceLabel: string
  readonly actions: readonly UiAction[]
  readonly retryableByClick: boolean
}

export interface RetryAffordance {
  readonly available: boolean
  readonly kind: 'text' | 'media'
  readonly mediaKind?: 'image' | 'voice'
  readonly expiresAt?: number
  readonly reason?: 'media_expired' | 'no_input'
}

export const CONTRACT_VERSION = 2

export const IPC_CHANNELS = {
  bootstrap: 'app:bootstrap',
  completions: 'app:completions',
  resetLocalRecords: 'app:reset-local-records',
  storage: 'app:storage',
  agentSubmit: 'agent:submit',
  agentTaskSources: 'agent:task-sources',
  focusRead: 'focus:read',
  progressVoice: 'focus:progress-voice',
  pickResource: 'input:pick-resource',
  deliveries: 'home:deliveries',
  focusStart: 'focus:start',
  focusAction: 'focus:action',
  focusChanged: 'focus:changed',
  shieldRead: 'shield:read',
  shieldAction: 'shield:action',
  shieldChanged: 'shield:changed',
  agentResolve: 'agent:resolve',
  agentHistory: 'agent:history',
  generateFocusGraph: 'home:generate-focus-graph',
  generateDailyReview: 'home:generate-daily-review',
  agentDeleteMessage: 'agent:delete-message',
  agentListConversations: 'agent:list-conversations',
  agentNewConversation: 'agent:new-conversation',
  agentSwitchConversation: 'agent:switch-conversation',
  agentDeleteConversation: 'agent:delete-conversation',
  agentStream: 'event:agent-stream',
  scheduleWeek: 'schedule:week',
  travelRoute: 'context:route',
  amapKeyStatus: 'context:amap-key-status',
  setAmapKey: 'context:set-amap-key',
  travelPlace: 'context:place',
  travelCreate: 'context:trip',
  bookErrand: 'schedule:book-errand',
  scheduleDetail: 'schedule:detail',
  scheduleCreate: 'schedule:create',
  scheduleUpdate: 'schedule:update',
  scheduleCancel: 'schedule:cancel',
  scheduleFeedback: 'schedule:feedback',
  scheduleRecommendations: 'schedule:recommendations',
  scheduleAddRecommendation: 'schedule:add-recommendation',
  reminderRespond: 'reminder:respond',
  desktopPresence: 'desktop:presence',
  desktopHideToTray: 'desktop:hide-to-tray',
  desktopSetCloseToTray: 'desktop:set-close-to-tray',
  desktopShowMini: 'desktop:show-mini',
  desktopShowOrb: 'desktop:show-orb',
  desktopSetMiniOrbHover: 'desktop:set-mini-orb-hover',
  desktopMiniDrag: 'desktop:mini-drag',
  desktopShowMain: 'desktop:show-main',
  desktopSetUiStyle: 'desktop:set-ui-style',
  desktopSetTheme: 'desktop:set-theme',
  desktopSetFocusMode: 'desktop:set-focus-mode',
  desktopGetAutoLaunch: 'desktop:get-auto-launch',
  desktopSetAutoLaunch: 'desktop:set-auto-launch',
  reminderPresented: 'event:reminder-presented',
  expiredSummary: 'event:expired-summary',
  scheduleChanged: 'event:schedule-changed',
  extractDocument: 'input:extract-document',
  stageTempFile: 'input:stage-temp-file',
  agentReadMedia: 'agent:read-media',
  aiConfigGet: 'ai:config-get',
  aiConfigSet: 'ai:config-set',
  aiTestConnection: 'ai:test-connection',
  aiListModels: 'ai:list-models',
  aiConfigChanged: 'event:ai-config-changed',
  goalList: 'goal:list',
  goalPlan: 'goal:plan',
  goalSetStep: 'goal:set-step',
  goalCreate: 'goal:create',
  goalSetStatus: 'goal:set-status',
  goalDelete: 'goal:delete',
  goalRun: 'goal:run',
  goalChanged: 'event:goal-changed',
  memoryList: 'memory:list',
  memoryCreate: 'memory:create',
  memoryUpdate: 'memory:update',
  memoryDelete: 'memory:delete',
  memoryClear: 'memory:clear',
  memoryImportLegacy: 'memory:import-legacy',
  memoryChanged: 'event:memory-changed',
  careGetSettings: 'care:get-settings',
  careSetSettings: 'care:set-settings',
  careRunNow: 'care:run-now',
  careRan: 'event:care-ran',
  syncGetState: 'sync:get-state',
  syncRecords: 'sync:records',
  socialAction: 'social:action',
  gatherAction: 'gather:action',
  communitySettings: 'community:settings',
  communityKeywords: 'community:keywords',
  communityTimeout: 'community:timeout',
  desktopOrbSkin: 'desktop:orb-skin',
  syncSetEnabled: 'sync:set-enabled',
  syncBeginPairing: 'sync:begin-pairing',
  syncRevokeDevice: 'sync:revoke-device',
  syncSetWanEnabled: 'sync:set-wan-enabled',
  syncRotateWanCode: 'sync:rotate-wan-code',
  syncSetWanCode: 'sync:set-wan-code',
  syncSendWanMessage: 'sync:send-wan-message',
  syncChanged: 'event:sync-changed',
  conversationChanged: 'event:conversation-changed',
  monitorGetState: 'monitor:get-state',
  monitorUpdateSettings: 'monitor:update-settings',
  monitorScanNow: 'monitor:scan-now',
  monitorCheckinNow: 'monitor:checkin-now',
  monitorNotice: 'event:monitor-notice',
  navigatePage: 'event:navigate-page',
  mindGetView: 'mind:get-view',
  mindUpdateSettings: 'mind:update-settings',
  mindDropFragment: 'mind:drop-fragment',
  mindDeleteFragment: 'mind:delete-fragment',
  mindRunSweep: 'mind:run-sweep',
  mindGenerateKickoff: 'mind:generate-kickoff',
  mindAcknowledgeKickoff: 'mind:acknowledge-kickoff',
  mindArchiveCrystal: 'mind:archive-crystal',
  mindDismissSpark: 'mind:dismiss-spark',
  mindDismissRescue: 'mind:dismiss-rescue',
  mindPreviewRescue: 'mind:preview-rescue',
  mindEvent: 'event:mind-event',
  desktopOpenExternal: 'desktop:open-external',
  desktopReadClipboard: 'desktop:read-clipboard',
  desktopClipboardUfo: 'event:desktop-clipboard-ufo',
  desktopOpenAgent: 'desktop:open-agent',
  webGetSettings: 'web:get-settings',
  webCurrentWeather: 'web:current-weather',
  webSetSettings: 'web:set-settings',
  proactiveGetView: 'proactive:get-view',
  proactiveUpdateSettings: 'proactive:update-settings',
  screenshotsList: 'screenshots:list',
  screenshotsPrune: 'screenshots:prune',
  screenshotsDelete: 'screenshots:delete',
  screenshotsOpenFolder: 'screenshots:open-folder',
  screenshotsOpenArchiveFolder: 'screenshots:open-archive-folder',
  connectorsGetView: 'connectors:get-view',
  connectorsExportPlugin: 'connectors:export-plugin',
  connectorsRunPlugin: 'connectors:run-plugin',
  connectorsDismissSuggestion: 'connectors:dismiss-suggestion',
  connectorsValidatePlugin: 'connectors:validate-plugin',
  connectorsInstallPlugin: 'connectors:install-plugin',
  connectorsManagePlugin: 'connectors:manage-plugin',
  connectorsConnectEmail: 'connectors:connect-email',
  connectorsSearchEmail: 'connectors:search-email',
  connectorsConnectFeishu: 'connectors:connect-feishu',
  connectorsAddFeed: 'connectors:add-feed',
  connectorsEditSource: 'connectors:edit-source',
  connectorsWebsite: 'connectors:website',
  connectorsRemoveFeed: 'connectors:remove-feed',
  connectorsReadPull: 'connectors:read-pull',
  connectorsWeRead: 'connectors:weread',
  connectorsLatestWechat: 'connectors:latest-wechat',
  connectorsCheckFeeds: 'connectors:check-feeds',
  connectorsSetStation: 'connectors:set-station',
  connectorsSeen: 'connectors:seen',
  stationPopup: 'event:station-popup',
  connectorsDisconnect: 'connectors:disconnect',
  connectorsChanged: 'event:connectors-changed',
  localAiGetStatus: 'local-ai:get-status',
  localAiUpdateSettings: 'local-ai:update-settings',
  localAiDownloadModel: 'local-ai:download-model',
  localAiCancelDownload: 'local-ai:cancel-download',
  localAiRemoveModel: 'local-ai:remove-model',
  localAiUnload: 'local-ai:unload',
  localAiOpenModelsDir: 'local-ai:open-models-dir',
  localAiChanged: 'event:local-ai-changed'
} as const

export interface ClipboardSnapshotDto {
  readonly kind: 'text' | 'image' | 'empty'
  readonly text?: string
  readonly imageDataUrl?: string
  readonly imageBase64?: string
  readonly imageMimeType?: 'image/png' | 'image/jpeg' | 'image/webp'
  readonly fileName?: string
}

export interface AutoLaunchSettings {
  readonly enabled: boolean
  readonly silent: boolean
  readonly supported: boolean
}

export interface AutoLaunchPatch {
  readonly enabled?: boolean
  readonly silent?: boolean
}

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

export interface BootstrapRequest {
  readonly contractVersion: number
}

export interface HomeState {
  readonly privacySandbox?: boolean
  readonly contractVersion: number
  readonly currentWeekStart: number
  readonly timeZone: string
  readonly activeEventCount: number
  readonly notificationPermission: 'granted' | 'denied' | 'default'
  readonly aiConfigured: boolean
  readonly aiStatus?: AccessStatus
  readonly aiChannelStates?: Readonly<Record<AiChannelKind, ChannelAvailability>>
  readonly aiBindings?: Readonly<Record<AiChannelKind, { readonly presetId: PresetId; readonly endpoint: string }>>
}

export interface TextPart {
  readonly kind: 'text'
  readonly text: string
}
export interface VoicePart {
  readonly kind: 'voice'
  readonly tempFilePath: string
  readonly durationMs: number
}
export interface ImagePart {
  readonly kind: 'image'
  readonly tempFilePath: string
  readonly byteSize: number
  readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
}

export type InputPart = TextPart | VoicePart | ImagePart

export interface ChatAttachment {
  readonly name: string
  readonly question?: string
}

export interface SubmitEnvelope {
  readonly attachment?: ChatAttachment
  readonly clientMessageId: string
  readonly modality: InputModality
  readonly parts: readonly InputPart[]
  readonly quotes?: readonly MessageQuote[]
  readonly memories?: readonly string[]
  readonly retryOf?: string
  readonly quickTask?: import('./context/quick-task').QuickTask
}

export interface ConversationMessageDto {
  readonly messageId: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly modality: InputModality
  readonly createdAt: number
  readonly status: 'parsed' | 'clarifying' | 'failed'
  readonly relatedEventId?: string
  readonly relatedGoalId?: string
  readonly sourceLabel?: string
  readonly quotes?: readonly MessageQuote[]
  readonly media?: readonly MessageMediaAttachment[]
}

export interface ConversationSummaryItemDto {
  readonly conversationId: string
  readonly title: string
  readonly preview: string
  readonly messageCount: number
  readonly createdAt: number
  readonly updatedAt: number
  readonly isActive: boolean
}

export interface ConversationListResponse {
  readonly pendingConflict?: Pick<ConversationTurn, 'parsePreview' | 'conflicts'>
  readonly activeConversationId: string
  readonly items: readonly ConversationSummaryItemDto[]
}

export interface NewConversationOutcome {
  readonly activeConversationId: string
  readonly archivedConversationId?: string
  readonly conversations: readonly ConversationSummaryItemDto[]
}

export interface SwitchConversationRequest {
  readonly conversationId: string
}

export interface SwitchConversationOutcome {
  readonly activeConversationId: string
  readonly messages: readonly ConversationMessageDto[]
  readonly conversations: readonly ConversationSummaryItemDto[]
}

export interface DeleteConversationRequest {
  readonly conversationId: string
}

export interface DeleteConversationOutcome {
  readonly conversationId: string
  readonly activeConversationId: string
  readonly messages: readonly ConversationMessageDto[]
  readonly conversations: readonly ConversationSummaryItemDto[]
}

export interface ReadMediaResponse {
  readonly mimeType: string
  readonly bytes: ArrayBuffer
}

export type { MessageMediaAttachment }

export interface GoalCheckpointDto {
  readonly at: number
  readonly progress: number
  readonly status: GoalCheckpoint['status']
  readonly summary: string
  readonly nextStep?: string
}

export interface OpenGoal {
  readonly id: string
  readonly title: string
  readonly progress: number
}

export interface Completion {
  readonly id: string
  readonly title: string
  readonly source: '日程' | '管家待办' | '目标' | '待办' | '卫星' | '小行星' | '专注步骤' | '习惯打卡'
  readonly at?: number
  readonly minutes?: number
  readonly steps?: number
  readonly errandIds?: readonly string[]
}

export interface GoalView {
  readonly goalId: string
  readonly steps?: readonly GoalStep[]
  readonly planSource?: GoalPlanSource
  readonly title: string
  readonly instruction: string
  readonly cadence: GoalCadence
  readonly hour: number
  readonly minute: number
  readonly weekday: number
  readonly intervalMinutes: number
  readonly onceAt?: number
  readonly progress: number
  readonly progressNote?: string
  readonly status: GoalStatus
  readonly createdBy: GoalCreatedBy
  readonly createdAt: number
  readonly updatedAt: number
  readonly nextRunAt: number
  readonly lastRunAt?: number
  readonly lastSummary?: string
  readonly nextStep?: string
  readonly runCount: number
  readonly running: boolean
  readonly checkpoints: readonly GoalCheckpointDto[]
}

export interface GoalPlanInput {
  readonly title: string
  readonly instruction: string
}

export interface GoalPlan {
  readonly steps: readonly string[]
  readonly source: GoalPlanSource
}

export interface GoalStepRequest {
  readonly goalId: string
  readonly stepIndex: number
  readonly done: boolean
}

export interface GoalCreateInput extends GoalPlanInput {
  readonly steps?: readonly string[]
  readonly draftId?: string
  readonly cadence: GoalCadence
  readonly hour?: number
  readonly minute?: number
  readonly weekday?: number
  readonly intervalMinutes?: number
  readonly onceAt?: number
}

export interface GoalStatusRequest {
  readonly goalId: string
  readonly action: 'pause' | 'resume' | 'complete'
}

export type GoalChangeReason = 'created' | 'updated' | 'run'

export interface GoalChangeNotice {
  readonly silent?: boolean
  readonly revision: number
  readonly reason: GoalChangeReason
  readonly goal?: GoalView
  readonly message?: ConversationMessageDto
}

export interface GoalRunResult {
  readonly goal: GoalView
  readonly status: 'success' | 'failed'
  readonly source: 'ai' | 'local' | 'failed'
  readonly summary: string
}

export interface MemoryView {
  readonly memoryId: string
  readonly content: string
  readonly kind: MemoryKind
  readonly source: MemoryItem['source']
  readonly confidence: number
  readonly pinned: boolean
  readonly createdAt: number
  readonly updatedAt: number
}

export interface MemoryCreateInput {
  readonly content: string
  readonly kind?: MemoryKind
  readonly pinned?: boolean
}

export interface MemoryUpdateInput {
  readonly memoryId: string
  readonly content?: string
  readonly kind?: MemoryKind
  readonly pinned?: boolean
}

export interface MemoryChangeNotice {
  readonly revision: number
  readonly memories?: readonly MemoryView[]
}

export interface CareNotice {
  readonly silent?: boolean
  readonly kind: CareKind
  readonly at: number
  readonly message: ConversationMessageDto
}

export type CareSettingsView = CareSettings

export interface AgentAcceptedEvent {
  readonly kind: 'accepted'
  readonly clientMessageId: string
  readonly userMessage: ConversationMessageDto
}

export interface AgentProgressEvent {
  readonly kind: 'progress'
  readonly clientMessageId: string
  readonly stage: string
}

export interface AgentDeltaEvent {
  readonly kind: 'delta'
  readonly clientMessageId: string
  readonly text: string
}

export interface AgentTurnEvent {
  readonly kind: 'turn'
  readonly clientMessageId: string
  readonly turn: ConversationTurn
}

export interface AgentFailedEvent {
  readonly kind: 'failed'
  readonly clientMessageId: string
  readonly errorText: string
}

export type AgentStreamEvent =
  | AgentAcceptedEvent
  | AgentProgressEvent
  | AgentDeltaEvent
  | AgentTurnEvent
  | AgentFailedEvent

export interface ConflictItemDto {
  readonly eventId: string
  readonly title: string
  readonly startAt: number
  readonly endAt: number
}

export interface ConversationTurn {
  readonly userMessage: ConversationMessageDto
  readonly assistantMessage: ConversationMessageDto
  readonly state: ConversationState
  readonly parsePreview?: ParsePreview
  readonly candidates?: readonly ParsePreview[]
  readonly conflicts?: readonly ConflictItemDto[]
  readonly createdEventId?: string
  readonly errorCode?: string
  readonly errorText?: string
  readonly sourceTrace?: readonly ChannelSourceTrace[]
  readonly failure?: FailurePresentationDto
  readonly retry?: RetryAffordance
  readonly retryState?: 'idle' | 'auto_retrying' | 'auto_retry_failed' | 'manual_retrying'
}

export type ResolutionCommand =
  | { readonly kind: 'supplement'; readonly text: string }
  | { readonly kind: 'confirm_candidates'; readonly selectedIndexes: readonly number[] }
  | { readonly kind: 'reject_candidates' }
  | { readonly kind: 'confirm_understanding' }
  | { readonly kind: 'discard_understanding' }
  | { readonly kind: 'review_change'; readonly token: string; readonly choice: 'apply' | 'discard' | 'reschedule' }
  | { readonly kind: 'plan_conflict'; readonly token: string; readonly choice: 'existing' | 'proposed' | 'apply' | 'another' | 'back' }
  | { readonly kind: 'reparse' }
  | {
      readonly kind: 'conflict_decision'
      readonly choice: 'reschedule' | 'create_anyway' | 'abandon'
    }

export interface HistoryQuery {
  readonly limit?: number
}

export interface DeleteMessageRequest {
  readonly messageId: string
}

export interface DeleteMessageOutcome {
  readonly messageId: string
}

export interface WeekQuery {
  readonly weekStart: number
}

export interface EventDetailQuery {
  readonly eventId: string
}

export interface ScheduleCreateInput {
  readonly title: string
  readonly startAt: number
  readonly endAt: number
  readonly location?: string
  readonly note?: string
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly deadlineReminderIntervalHours?: number
}

export interface ScheduleUpdateInput {
  readonly mobility?: import('./domain/types').Mobility
  readonly eventId: string
  readonly title?: string
  readonly startAt?: number
  readonly endAt?: number
  readonly location?: string
  readonly note?: string
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly deadlineReminderIntervalHours?: number | null
}

export interface ScheduleCancelInput {
  readonly eventId: string
}

export interface SyncStateView {
  readonly enabled: boolean
  readonly port: number
  readonly addresses: readonly string[]
  readonly devices: readonly TrustedDeviceDto[]
  readonly lastError?: string
  readonly wan?: WanSyncStateView
}

export interface SyncPairingChallengeView {
  readonly code: string
  readonly expiresAt: number
  readonly qrDataUrl: string
  readonly payload: string
}

export interface ConversationChangeNotice {
  readonly revision: number
}

export interface MonitorViewDto {
  readonly settings: DesktopMonitorSettings
  readonly state: DesktopMonitorState
  readonly fileListEvents: readonly Pick<ScheduleEventDetail, 'eventId' | 'title' | 'startAt'>[]
  readonly reviewModel?: string
  readonly isBackground: boolean
  readonly visionReady: boolean
  readonly nextCheckinLabel?: string
}

export interface MonitorScanResultDto {
  readonly status: 'scheduled' | 'detected' | 'unchanged' | 'no_schedule' | 'need_vision' | 'skipped' | 'error'
  readonly summary: string
  readonly createdCount: number
}

export interface MonitorNoticeDto {
  readonly silent?: boolean
  readonly kind: 'auto_scheduled' | 'detected' | 'checkin'
  readonly title: string
  readonly body: string
  readonly at: number
  readonly message: ConversationMessageDto
  readonly eventIds?: readonly string[]
}

export interface ScheduleRecommendation {
  readonly id: string
  readonly title: string
  readonly reason: string
  readonly startAt: number
  readonly endAt: number
}

export interface ScheduleRecommendations {
  readonly source: 'local' | 'deepseek'
  readonly items: readonly ScheduleRecommendation[]
}

export type ReminderAction = 'acknowledge' | 'snooze' | 'ignore'

export interface ReminderResponse {
  readonly eventId: string
  readonly plannedAt: number
  readonly action: ReminderAction
}

export interface ReminderOutcome {
  readonly eventId: string
  readonly reminderStatus: 'not_reminded' | 'reminded' | 'ignored'
  readonly snoozeCount: number
  readonly nextPlannedAt?: number
}

export type PresenceState = 'foreground' | 'background'

export interface ReminderPayload {
  readonly eventId: string
  readonly plannedAt: number
  readonly title: string
  readonly startAt: number
  readonly remainingMinutes: number
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly deadlineReminderIntervalHours?: number
}

export interface ExpiredSummary {
  readonly startedEventCount: number
}

export interface ScheduleChangeNotice {
  readonly revision: number
  readonly affectedWeekStarts: readonly number[]
}

export interface StageTempFileRequest {
  readonly fileName: string
  readonly mimeType: string
  readonly bytes: ArrayBuffer
}

export interface DeliveryExcerpt {
  readonly quote: string
  readonly text?: string
}

export interface DeliveryReview {
  readonly source: string
  readonly draft: string
}

export interface DeliveryNote extends DeliveryExcerpt {
  readonly status?: 'missing' | 'manual' | 'found'
  readonly evidence?: string
}

export interface DeliveryExtraction {
  readonly materials: DeliveryExcerpt[]
  readonly notes: DeliveryNote[]
}

export interface StageTempFileResponse {
  readonly tempFilePath: string
}

export interface AiConfig {
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
  readonly visionModel: string
  readonly asrModel: string
}

export interface AiConfigInput {
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
  readonly visionModel: string
  readonly asrModel: string
}

export interface AiConfigLoadOutcome {
  readonly ok: boolean
  readonly view?: AiAccessConfigView
  readonly error?: AiErrorDto
}

export interface AiConfigSaveOutcome {
  readonly ok: boolean
  readonly view?: AiAccessConfigView
  readonly error?: AiErrorDto
  readonly issues?: readonly ValidationIssue[]
}

export interface AiConnectionTestRequest {
  readonly channel: AiChannelKind
  readonly binding: ChannelBindingInput
  readonly secret?: string
}

export interface AiConnectionTestResult {
  readonly channel: AiChannelKind
  readonly resultStatus: 'success' | 'failure'
  readonly error?: AiErrorDto
  readonly durationMs: number
}

export type AiModelListResult =
  | { readonly ok: true; readonly models: readonly string[] }
  | { readonly ok: false; readonly error: AiErrorDto }

export interface AiConfigChangedNotice {
  readonly privacySandbox?: boolean
  readonly revision: number
  readonly status: AccessStatus
  readonly channelStates?: Readonly<Record<AiChannelKind, ChannelAvailability>>
}

export interface ResetLocalRecordsResult {
  readonly clearedEvents: number
  readonly clearedMessages: number
  readonly clearedReminders: number
  readonly clearedGoals: number
  readonly clearedMemories: number
  readonly clearedMindFragments: number
  readonly clearedScreenshots: number
  readonly clearedChatMedia: number
  readonly clearedMonitorLogs: number
}

export type StorageAction =
  | { type: 'info' | 'open' | 'choose' | 'cancel' | 'clearCache' | 'restart' }
  | { type: 'schedule'; token: string }

export interface StorageInfo {
  directory: string
  bytes: number | null
  cacheBytes: number | null
  fixed: boolean
  canRestart: boolean
  pending?: string
  previous?: string
  failure?: string
}

export type StorageResult =
  | { ok: true; info: StorageInfo; proposal?: { directory: string; token: string } }
  | { ok: false; message: string }

export interface PaBridge {
  community: {
    settings(): Promise<{ keywords: string[]; relaxed: boolean }>
    mergeKeywords(keywords: string[]): Promise<void>
    setRelaxed(relaxed: boolean): Promise<void>
    orbSkin(style?: import('./forum').OrbSkin): Promise<import('./forum').OrbSkin>
  }
  social(action: import('./social').SocialAction): Promise<import('./social').SocialView>
  gather(action: import('./gather').GatherAction): Promise<import('./gather').GatherView>
  app: {
    bootstrap(request: BootstrapRequest): Promise<HomeState>
    completions(): Promise<{ rows: Completion[]; openGoals: OpenGoal[] }>
    resetLocalRecords(): Promise<ResetLocalRecordsResult>
    storage(action: StorageAction): Promise<StorageResult>
    onExpiredSummary(callback: (payload: ExpiredSummary) => void): () => void
    getAiConfig(): Promise<AiConfigLoadOutcome>
    setAiConfig(input: AiAccessConfigInput | AiConfigInput): Promise<AiConfigSaveOutcome>
    testConnection(request: AiConnectionTestRequest): Promise<AiConnectionTestResult>
    listAiModels(request: AiConnectionTestRequest): Promise<AiModelListResult>
    onAiConfigChanged(callback: (notice: AiConfigChangedNotice) => void): () => void
  }
  focus: {
    transcribe(bytes: ArrayBuffer, duration: number): Promise<string>
    read(): Promise<FocusTimer | null>
    start(request: FocusStart): Promise<void>
    act(action: FocusTimerAction): Promise<void>
    onChanged(callback: (timer: FocusTimer | null) => void): () => void
  }
  shield: import('./shield').ShieldBridge
  agent: {
    submit(envelope: SubmitEnvelope): Promise<ConversationTurn>
    taskSources(): Promise<import('./task-merge').TaskSource[]>
    resolve(command: ResolutionCommand): Promise<ConversationTurn>
    history(query: HistoryQuery): Promise<ConversationMessageDto[]>
    generateFocusGraph(thoughts: readonly { readonly text: string; readonly updatedAt: number }[]): Promise<FocusGraph>
    deliveries(input: string | DeliveryReview): Promise<DeliveryExtraction>
    pickResource(): Promise<string | undefined>
    generateDailyReview(request: DailyReviewRequest): Promise<string>
    deleteMessage(request: DeleteMessageRequest): Promise<DeleteMessageOutcome>
    listConversations(): Promise<ConversationListResponse>
    newConversation(): Promise<NewConversationOutcome>
    switchConversation(request: SwitchConversationRequest): Promise<SwitchConversationOutcome>
    deleteConversation(request: DeleteConversationRequest): Promise<DeleteConversationOutcome>
    onStream(callback: (event: AgentStreamEvent) => void): () => void
    onChanged(callback: (notice: ConversationChangeNotice) => void): () => void
    extractDocument(format: 'pdf' | 'docx', bytes: ArrayBuffer): Promise<string>
    stageTempFile(request: StageTempFileRequest): Promise<StageTempFileResponse>
    readMedia(mediaId: string): Promise<ReadMediaResponse | null>
  }
  schedule: {
    amapKeyStatus(): Promise<import('./context/travel').AmapKeyStatus>
    setAmapKey(key: string | null): Promise<import('./context/travel').AmapKeyStatus>
    route(input: import('./context/travel').MapQuery): Promise<import('./context/travel').Route>
    suggestPlace(title: string): Promise<string>
    bookErrand(input: import('./context/errand-slots').ErrandBooking): Promise<CreateOutcome>
    bookTrip(input: import('./context/travel').Booking): Promise<CreateOutcome>
    week(query: WeekQuery): Promise<WeekView>
    detail(query: EventDetailQuery): Promise<ScheduleEventDetail>
    create(input: ScheduleCreateInput): Promise<CreateOutcome>
    update(input: ScheduleUpdateInput): Promise<UpdateOutcome>
    cancel(query: ScheduleCancelInput): Promise<{ readonly eventId: string }>
    feedback(input: { eventId: string; feedback: EventFeedback | null }): Promise<void>
    recommendations(): Promise<ScheduleRecommendations>
    addRecommendation(query: { readonly id: string }): Promise<{ eventId: string }>
    onChanged(callback: (notice: ScheduleChangeNotice) => void): () => void
  }
  reminder: {
    respond(response: ReminderResponse): Promise<ReminderOutcome>
    onPresented(callback: (payload: ReminderPayload) => void): () => void
  }
  goal: {
    list(): Promise<GoalView[]>
    plan(input: GoalPlanInput): Promise<GoalPlan>
    setStep(request: GoalStepRequest): Promise<GoalView>
    create(input: GoalCreateInput): Promise<GoalView>
    setStatus(request: GoalStatusRequest): Promise<GoalView>
    remove(query: { readonly goalId: string }): Promise<{ readonly goalId: string }>
    run(query: { readonly goalId: string }): Promise<GoalRunResult>
    onChanged(callback: (notice: GoalChangeNotice) => void): () => void
  }
  memory: {
    list(): Promise<MemoryView[]>
    create(input: MemoryCreateInput): Promise<MemoryView>
    update(input: MemoryUpdateInput): Promise<MemoryView>
    remove(query: { readonly memoryId: string }): Promise<{ readonly memoryId: string }>
    clear(): Promise<{ readonly cleared: number }>
    importLegacy(input: { readonly memories: readonly string[] }): Promise<{ readonly imported: number }>
    onChanged(callback: (notice: MemoryChangeNotice) => void): () => void
  }
  care: {
    getSettings(): Promise<CareSettingsView>
    setSettings(patch: Partial<CareSettingsView>): Promise<CareSettingsView>
    runNow(kind: CareKind): Promise<{ readonly ran: boolean }>
    onRan(callback: (notice: CareNotice) => void): () => void
  }
  desktop: {
    setPresence(state: PresenceState): Promise<void>
    hideToTray(): Promise<void>
    setCloseToTray(enabled: boolean): Promise<void>
    showMini(): Promise<void>
    showOrb(): Promise<void>
    setMiniOrbHover(hovered: boolean): Promise<void>
    miniDrag(phase: 'start' | 'end' | 'cancel'): Promise<void>
    showMain(): Promise<void>
    setUiStyle(style: 'pixel16' | 'classic' | 'nebula', fontPreset?: FontPreset): Promise<void>
    setTheme(theme: 'light' | 'dark'): Promise<void>
    setFocusMode(enabled: boolean): Promise<void>
    getAutoLaunch(): Promise<AutoLaunchSettings>
    setAutoLaunch(patch: AutoLaunchPatch): Promise<AutoLaunchSettings>
    openExternal(url: string): Promise<{ readonly opened: boolean; readonly url?: string; readonly error?: string }>
    readClipboard(): Promise<ClipboardSnapshotDto>
    onClipboardUfo(callback: (payload: ClipboardSnapshotDto) => void): () => void
    openAgent(): Promise<void>
    onNavigate(callback: (page: 'home' | 'agent' | 'darkroom' | 'week' | 'board' | 'goals' | 'settings' | 'friends' | 'station') => void): () => void
  }
  web: {
    currentWeather(): Promise<import('./web/rules').CurrentWeather>
    getSettings(): Promise<WebSettings>
    setSettings(patch: Partial<WebSettings>): Promise<WebSettings>
  }
  proactive: {
    getView(): Promise<ProactiveView>
    updateSettings(patch: Partial<ProactiveSettings>): Promise<ProactiveView>
  }
  screenshots: {
    list(): Promise<ScreenshotArchiveView>
    pruneNow(): Promise<{ readonly view: ScreenshotArchiveView; readonly result: ScreenshotPruneResult }>
    remove(screenshotId: string): Promise<ScreenshotArchiveView>
    openInFolder(screenshotId: string): Promise<{ readonly opened: boolean }>
    openArchiveFolder(): Promise<{ readonly opened: boolean }>
  }
  connectors: {
    exportPlugin(id: string): Promise<string>
    runPlugin(id: string, input: import('./plugins').PluginInput): Promise<import('./plugins').PluginResult>
    dismissSuggestion(id: string, suggestionId: string): Promise<void>
    validatePlugin(source: string): Promise<void>
    installPlugin(source: string, replace: boolean): Promise<ConnectorActionResult>
    managePlugin(id: string, action: 'pause' | 'resume' | 'remove'): Promise<ConnectorActionResult>
    getView(): Promise<ConnectorsView>
    connectEmail(input: EmailConnectInput): Promise<ConnectorActionResult>
    searchEmail(input: import('./connectors').EmailSearchInput): Promise<import('./connectors').EmailSearchResult>
    connectFeishu(input: FeishuConnectInput): Promise<ConnectorActionResult>
    addFeed(input: FeedAddInput): Promise<ConnectorActionResult>
    editSource(input: import('./connectors').StationSourceEdit): Promise<ConnectorActionResult>
    website(input: import('./website').WebsiteAction): Promise<ConnectorActionResult>
    removeFeed(feedId: string): Promise<ConnectorActionResult>
    weRead(action: 'confirm' | 'cancel' | 'disconnect' | 'status' | 'saved'): Promise<import('./connectors').WechatLatest | boolean>
    latestWechat(target?: string | { name: string }): Promise<import('./connectors').WechatLatest>
    readPull(id: string, link: string, time: number): Promise<ConnectorActionResult>
    checkFeeds(feedId?: string): Promise<ConnectorActionResult>
    setStation(settings: import('./connectors').StationSettings): Promise<ConnectorActionResult>
    markStationSeen(id: string): Promise<void>
    onStationPopup(callback: (message: string) => void): () => void
    disconnect(id: ConnectorId): Promise<ConnectorActionResult>
    onChanged(callback: (view: ConnectorsView) => void): () => void
  }
  monitor: {
    getState(): Promise<MonitorViewDto>
    updateSettings(patch: Partial<DesktopMonitorSettings>): Promise<MonitorViewDto>
    scanNow(): Promise<MonitorScanResultDto>
    checkinNow(): Promise<MonitorNoticeDto>
    onNotice(callback: (notice: MonitorNoticeDto) => void): () => void
  }
  mind: {
    getView(): Promise<MindView>
    updateSettings(patch: Partial<MindSettings>): Promise<MindView>
    dropFragment(input: MindDropInput): Promise<{
      readonly view: MindView
      readonly fragment: MindFragment
      readonly emitted: readonly MindEventNotice[]
    }>
    deleteFragment(fragmentId: string): Promise<MindView>
    runSweep(): Promise<{
      readonly view: MindView
      readonly sparksAdded: number
      readonly crystalsAdded: number
    }>
    generateKickoff(): Promise<{ readonly view: MindView; readonly pack: KickoffPack }>
    acknowledgeKickoff(packId: string): Promise<MindView>
    archiveCrystal(crystalId: string): Promise<MindView>
    dismissSpark(sparkId: string): Promise<MindView>
    dismissRescue(rescueId: string): Promise<MindView>
    previewRescue(): Promise<{ readonly view: MindView; readonly rescue?: RescueNote; readonly reason?: string }>
    onEvent(callback: (notice: MindEventNotice) => void): () => void
  }
  sync: {
    onRecords(callback: import('./record-sync').WindowExchange): () => void
    getState(): Promise<SyncStateView>
    setEnabled(enabled: boolean): Promise<SyncStateView>
    beginPairing(): Promise<SyncPairingChallengeView>
    revokeDevice(deviceId: string): Promise<SyncStateView>
    setWanEnabled(enabled: boolean): Promise<SyncStateView>
    rotateWanCode(): Promise<SyncStateView>
    setWanCode(code: string): Promise<SyncStateView>
    sendWanMessage(text: string): Promise<SyncStateView>
    onChanged(callback: (state: SyncStateView) => void): () => void
  }
  localAi: {
    getStatus(): Promise<LocalAiStatusView>
    updateSettings(patch: Partial<LocalAiSettings>): Promise<LocalAiStatusView>
    downloadModel(tier: LocalAiTier): Promise<LocalAiStatusView>
    cancelDownload(tier: LocalAiTier): Promise<LocalAiStatusView>
    removeModel(tier: LocalAiTier): Promise<LocalAiStatusView>
    unload(): Promise<LocalAiStatusView>
    openModelsDir(): Promise<{ readonly opened: boolean }>
    onChanged(callback: (view: LocalAiStatusView) => void): () => void
  }
}

export type DayColumnDto = DayColumn
