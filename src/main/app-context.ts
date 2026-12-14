import { EventEmitter } from 'node:events'
import { resolve } from 'node:path'
import type {
  AiAccessConfigView,
  AiConfigChangedNotice,
  AiConfigLoadOutcome,
  AiConfigSaveOutcome,
  AiConnectionTestRequest,
  AiConnectionTestResult
} from '@shared/ipc-contracts'
import type { AccessStatus } from '@shared/ai/access-config'
import { getPresetCatalog, CUSTOM_FALLBACK_CATALOG, type PresetCatalog } from '@shared/ai/preset-catalog'
import { validatePresetCatalog } from '@shared/ai/preset-catalog-validator'
import { DataStore } from './storage/data-store'
import { ConversationRepository } from './storage/conversation-repository'
import { GoalRepository } from './storage/goal-repository'
import { MemoryRepository } from './storage/memory-repository'
import { ReminderRepository } from './storage/reminder-repository'
import { ScheduleService } from './services/schedule-service'
import { RecommendationService } from './services/recommendation-service'
import { ConversationOrchestrator } from './services/conversation-orchestrator'
import { ParseOrchestrator } from './services/parse-orchestrator'
import { GoalRunner } from './services/goal-runner'
import { GoalService } from './services/goal-service'
import { MemoryService } from './services/memory-service'
import { MemoryLearner } from './services/memory-learner'
import { ContextAssembler } from './services/context-assembler'
import { ConversationSummaryService } from './services/conversation-summary-service'
import { CareService } from './services/care-service'
import { GoalScheduler } from './goal/goal-scheduler'
import { CareScheduler } from './care/care-scheduler'
import { ReminderScheduler } from './reminder/reminder-scheduler'
import { Logger } from './observability/logger'
import { AiDiagnosticsStore } from './observability/ai-diagnostics'
import { TempFileManager } from './temp-file-manager'
import { AiConfigService } from './ai/config-service'
import { VersionedConfigStore } from './ai/config-store'
import { PlainFileVault, type ICredentialVault } from './ai/credential-vault'
import { ProviderRegistry } from './ai/provider-registry'
import { FailureTracker } from './ai/failure-tracker'
import { LocalTextProvider, resolveAccess, type ResolvedAccess } from './ai/provider-resolver'
import type { WebsiteRuntime } from './connectors/website-monitor'
import { LocalAiManager } from './ai/local-ai-manager'
import type { LocalImageResizeFn } from './ai/local-ai-client'
import type { SyncRuntime } from './sync/types'
import type { DesktopMonitorService } from './monitor/monitor-service'
import type { MonitorScheduler } from './monitor/monitor-scheduler'
import { MindService } from './mind/mind-service'
import { MindScheduler } from './mind/mind-scheduler'
import { ProactiveService } from './proactive/proactive-service'
import { ScreenshotArchiveService } from './services/screenshot-archive'
import { WebAccessService } from './web/web-service'
import { ChatMediaStore } from './services/chat-media-store'
import { ConnectorService, type SecretBox } from './connectors/connector-service'

import { ConciergeService } from './concierge/service'

export interface AppContext {
  readonly concierge: ConciergeService
  readonly store: DataStore
  readonly conversationRepo: ConversationRepository
  readonly reminderRepo: ReminderRepository
  readonly scheduleService: ScheduleService
  readonly recommendations: RecommendationService
  readonly conversation: ConversationOrchestrator
  readonly parser: ParseOrchestrator
  readonly goals: GoalService
  readonly memories: MemoryService
  readonly care: CareService
  readonly goalScheduler: GoalScheduler
  readonly careScheduler: CareScheduler
  readonly scheduler: ReminderScheduler
  readonly logger: Logger
  readonly tempFiles: TempFileManager
  readonly chatMedia: ChatMediaStore
  readonly screenshots: ScreenshotArchiveService
  readonly openFileInFolder?: (filePath: string) => void
  readonly aiConfig: AiConfigService
  readonly aiRegistry: ProviderRegistry
  readonly localAi: LocalAiManager
  readonly aiFailureTracker: FailureTracker
  readonly aiDiagnostics: AiDiagnosticsStore
  readonly aiCatalog: PresetCatalog
  readonly events: EventEmitter
  readonly timeZone: string
  readonly clock: () => number
  readonly sync?: SyncRuntime
  readonly monitor?: DesktopMonitorService
  readonly monitorScheduler?: MonitorScheduler
  readonly mind: MindService
  readonly mindScheduler: MindScheduler
  readonly proactive: ProactiveService
  readonly web: WebAccessService
  readonly connectors: ConnectorService
  loadAiConfig(): AiConfigLoadOutcome
  saveAiConfig(input: unknown): Promise<AiConfigSaveOutcome>
  testAiConnection(request: AiConnectionTestRequest): Promise<AiConnectionTestResult>
  aiView(): AiAccessConfigView
  aiStatus(): AccessStatus
  aiAccess(): ResolvedAccess
}

export interface AppContextOptions {
  readonly githubFetch?: (url: string, init: RequestInit) => Promise<Response>
  readonly website?: Omit<WebsiteRuntime, 'summarize' | 'assistant'>
  readonly userDataDir: string
  readonly modelsDir?: string
  readonly clock?: () => number
  readonly timeZone?: string
  readonly vault?: ICredentialVault
  readonly syncEnabled?: boolean
  readonly webFetcher?: typeof fetch
  readonly openExternalUrl?: (url: string) => Promise<void> | void
  readonly openFileInFolder?: (filePath: string) => void
  readonly resizeImage?: LocalImageResizeFn
  readonly secretBox?: SecretBox
}

export function createAppContext(options: AppContextOptions): AppContext {
  const clock = options.clock ?? (() => Date.now())
  const timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Shanghai'
  const logger = new Logger(`${options.userDataDir}/logs/app.log`)
  const store = new DataStore({ filePath: `${options.userDataDir}/data.json`, clock })
  const proactive = new ProactiveService({
    userDataDir: options.userDataDir,
    clock
  })
  const getDeadlineConfig = () => {
    const s = proactive.settings()
    return {
      intervalHours: s.deadlineReminderIntervalHours,
      anchorTime: s.deadlineReminderTime
    }
  }
  const conversationRepo = new ConversationRepository(store)
  const reminderRepo = new ReminderRepository(store, getDeadlineConfig)
  const tempFiles = new TempFileManager(`${options.userDataDir}/media-temp`, clock)
  const chatMedia = new ChatMediaStore(`${options.userDataDir}/chat-media`)
  const screenshots = new ScreenshotArchiveService({
    dir: `${options.userDataDir}/screenshots`,
    clock
  })
  screenshots.prune(store.snapshot().events, clock())
  const diagnostics = new AiDiagnosticsStore(`${options.userDataDir}/ai-diagnostics.json`, clock)
  diagnostics.load()
  const events = new EventEmitter()
  const vault = options.vault ?? new PlainFileVault(clock)

  const validated = validatePresetCatalog(getPresetCatalog())
  const aiCatalog: PresetCatalog = validated.ok ? validated.data : CUSTOM_FALLBACK_CATALOG
  const catalogState: 'ok' | 'degraded' = validated.ok ? 'ok' : 'degraded'

  const scheduleService = new ScheduleService(
    store,
    logger,
    (notice) => {
      screenshots.prune(store.snapshot().events, clock())
      events.emit('schedule-changed', notice)
      events.emit('reminder-poll')
    },
    getDeadlineConfig
  )

  const modelsDir = options.modelsDir ?? resolve(__dirname, '../../models')
  let aiServiceRef: AiConfigService | undefined
  const localAi = new LocalAiManager({
    userDataDir: options.userDataDir,
    modelsDir,
    logger,
    clock,
    ...(options.openFileInFolder ? { openFolder: options.openFileInFolder } : {}),
    ...(options.resizeImage ? { resizeImage: options.resizeImage } : {}),
    onChanged: (view) => {
      aiServiceRef?.refreshResolvedAccess()
      events.emit('local-ai-changed', view)
    }
  })

  const configStore = new VersionedConfigStore({
    filePath: `${options.userDataDir}/ai-config.json`,
    vault,
    clock,
    catalog: aiCatalog
  })
  const registry = new ProviderRegistry(resolveAccess(configStore.read().config, 1, {
    catalog: aiCatalog,
    vault,
    logger,
    localAi
  }))
  const failureTracker = new FailureTracker(clock)
  const aiService = new AiConfigService({
    store: configStore,
    vault,
    catalog: aiCatalog,
    catalogState,
    clock,
    logger,
    registry,
    localAi,
    diagnostics,
    emit: (notice: AiConfigChangedNotice) => events.emit('ai-config-changed', notice)
  })
  aiServiceRef = aiService
  aiService.initialize()

  const parser = new ParseOrchestrator(() => registry.current(), tempFiles, logger, {
    diagnostics,
    failureTracker
  })

  const goalRepository = new GoalRepository(store)
  const goalRunner = new GoalRunner({
    getAccess: () => registry.current(),
    logger,
    clock,
    timeZone
  })
  const goals = new GoalService({
    store,
    goals: goalRepository,
    runner: goalRunner,
    conversation: conversationRepo,
    logger,
    clock,
    onChanged: (notice) => events.emit('goal-changed', notice)
  })
  const goalScheduler = new GoalScheduler({
    goals,
    logger,
    clock,
    onRun: (result) => events.emit('goal-run-finished', result)
  })

  const memoryRepository = new MemoryRepository(store)
  const memories = new MemoryService({
    repository: memoryRepository,
    logger,
    clock,
    onChanged: () => events.emit('memory-changed', { revision: store.revision })
  })
  const summary = new ConversationSummaryService({
    store,
    getAccess: () => registry.current(),
    logger,
    clock
  })
  const context = new ContextAssembler({
    store,
    conversation: conversationRepo,
    memories,
    clock
  })
  const memoryLearner = new MemoryLearner({
    conversation: conversationRepo,
    memories,
    getAccess: () => registry.current(),
    logger,
    clock
  })

  const mind = new MindService({
    ctx: {
      store,
      tempFiles,
      clock,
      aiAccess: () => registry.current()
    },
    userDataDir: options.userDataDir,
    onEvent: (notice) => events.emit('mind-event', notice)
  })
  const mindScheduler = new MindScheduler(mind, proactive)

  const web = new WebAccessService({
    userDataDir: options.userDataDir,
    fetcher: options.webFetcher,
    openExternal: options.openExternalUrl,
    defaultEnabled: options.webFetcher !== undefined ? true : !process.env.VITEST
  })

  const concierge = new ConciergeService(store, scheduleService, notice => events.emit('concierge-notice', notice))
  // Only opted-in sources use the current text channel, without chat history.
  const stationAssistant = () => {
    const text = registry.current().text
    if (text.kind !== 'ready' || (text.actualPresetId === 'local' && text.model === 'local')) return
    return 'parse' in text.provider ? text.provider : undefined
  }
  const websiteText = new LocalTextProvider(localAi)
  const connectors = new ConnectorService({
    githubFetch: options.githubFetch,
    emailAssistant: stationAssistant,
    website: options.website && {
      ...options.website,
      summarize: text => websiteText.summarizeWebsite(text),
      assistant: stationAssistant
    },
    userDataDir: options.userDataDir,
    ingest: (message, receiptId) => concierge.ingest(message, receiptId),
    onStationUpdate: (channel, message) => events.emit('station-update', channel, message),
    clock,
    ...(options.secretBox ? { secretBox: options.secretBox } : {}),
    onChanged: () => events.emit('connectors-changed', connectors.view())
  })
  const conversation = new ConversationOrchestrator({
    concierge,
    store,
    conversation: conversationRepo,
    schedule: scheduleService,
    parser,
    goals,
    context,
    summary,
    memory: memoryLearner,
    web,
    logger,
    timeZone,
    clock,
    tempFiles,
    chatMedia,
    screenshots,
    onUserTurnObserved: (text, ts) => mind.observeConversationTurn(text, ts)
  })

  const care = new CareService({
    store,
    conversation: conversationRepo,
    memories,
    summary,
    getAccess: () => registry.current(),
    logger,
    clock,
    timeZone,
    proactive,
    onRan: (notice) => events.emit('care-ran', notice)
  })
  const careScheduler = new CareScheduler({ care, logger, clock })

  const scheduler = new ReminderScheduler({
    reminders: reminderRepo,
    schedule: scheduleService,
    logger,
    clock,
    present: (payload) => events.emit('reminder-presented', payload),
    getDeadlineConfig
  })

  return {
    store,
    conversationRepo,
    reminderRepo,
    scheduleService,
    concierge,
    recommendations: new RecommendationService(store, scheduleService, () => registry.current()),
    conversation,
    parser,
    goals,
    memories,
    care,
    goalScheduler,
    careScheduler,
    scheduler,
    mind,
    mindScheduler,
    proactive,
    web,
    connectors,
    logger,
    tempFiles,
    chatMedia,
    screenshots,
    ...(options.openFileInFolder ? { openFileInFolder: options.openFileInFolder } : {}),
    aiConfig: aiService,
    aiRegistry: registry,
    localAi,
    aiFailureTracker: failureTracker,
    aiDiagnostics: diagnostics,
    aiCatalog,
    events,
    timeZone,
    clock,
    loadAiConfig: () => aiService.load(),
    saveAiConfig: (input) => aiService.save(input),
    testAiConnection: (request) => aiService.testConnection(request),
    aiView: () => aiService.currentView(),
    aiStatus: () => aiService.currentStatus(),
    aiAccess: () => registry.current()
  }
}
