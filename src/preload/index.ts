import { contextBridge, ipcRenderer } from 'electron'
import type { FontPreset } from '@shared/ui/font-presets'
import {
  CONTRACT_VERSION,
  IPC_CHANNELS,
  type AiAccessConfigInput,
  type AutoLaunchPatch,
  type AutoLaunchSettings,

  type AiConfigChangedNotice,
  type AiConfigInput,
  type AiConfigLoadOutcome,
  type AiConfigSaveOutcome,
  type AiConnectionTestRequest,
  type AiConnectionTestResult,
  type AiModelListResult,
  type AgentStreamEvent,
  type BootstrapRequest,
  type CareNotice,
  type CareSettingsView,
  type ClipboardSnapshotDto,
  type ConversationChangeNotice,
  type ConversationListResponse,
  type ConversationMessageDto,
  type ConversationTurn,
  type DeleteConversationOutcome,
  type DeleteConversationRequest,
  type DeleteMessageOutcome,
  type DeleteMessageRequest,
  type DesktopMonitorSettings,
  type EventDetailQuery,
  type ExpiredSummary,
  type GoalChangeNotice,
  type GoalCreateInput,
  type GoalPlan,
  type GoalPlanInput,
  type GoalStepRequest,
  type GoalRunResult,
  type GoalStatusRequest,
  type GoalView,
  type HistoryQuery,
  type HomeState,
  type MemoryChangeNotice,
  type MemoryCreateInput,
  type MemoryUpdateInput,
  type MemoryView,
  type NewConversationOutcome,
  type KickoffPack,
  type LocalAiSettings,
  type LocalAiStatusView,
  type LocalAiTier,
  type MindDropInput,
  type MindEventNotice,
  type MindFragment,
  type MindSettings,
  type MindView,
  type MonitorNoticeDto,
  type MonitorScanResultDto,
  type MonitorViewDto,
  type PaBridge,
  type PresenceState,
  type ProactiveSettings,
  type ProactiveView,
  type ReadMediaResponse,
  type RescueNote,
  type ReminderOutcome,
  type ReminderPayload,
  type ReminderResponse,
  type ResetLocalRecordsResult,
  type ResolutionCommand,
  type ScheduleCancelInput,
  type ScheduleChangeNotice,
  type ScreenshotArchiveView,
  type ScreenshotPruneResult,
  type ScheduleCreateInput,
  type ScheduleUpdateInput,
  type StageTempFileRequest,
  type StageTempFileResponse,
  type SubmitEnvelope,
  type SwitchConversationOutcome,
  type SwitchConversationRequest,
  type SyncPairingChallengeView,
  type SyncStateView,
  type ConnectorActionResult,
  type ConnectorId,
  type ConnectorsView,
  type EmailConnectInput,
  type FeishuConnectInput,
  type FeedAddInput,
  type WebSettings,
  type WeekQuery
} from '@shared/ipc-contracts'
import type { CreateOutcome, ScheduleEventDetail, UpdateOutcome, WeekView } from '@shared/domain/types'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: unknown, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: PaBridge = {
  community: {
    settings: () => ipcRenderer.invoke(IPC_CHANNELS.communitySettings),
    mergeKeywords: words => ipcRenderer.invoke(IPC_CHANNELS.communityKeywords, words),
    setRelaxed: value => ipcRenderer.invoke(IPC_CHANNELS.communityTimeout, value),
    orbSkin: style => ipcRenderer.invoke(IPC_CHANNELS.desktopOrbSkin, style)
  },
  social: action => ipcRenderer.invoke(IPC_CHANNELS.socialAction, action),
  gather: action => ipcRenderer.invoke(IPC_CHANNELS.gatherAction, action),
  app: {
    completions: () => ipcRenderer.invoke(IPC_CHANNELS.completions),
    bootstrap: (request: BootstrapRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.bootstrap, request) as Promise<HomeState>,
    storage: action => ipcRenderer.invoke(IPC_CHANNELS.storage, action),
    resetLocalRecords: () =>
      ipcRenderer.invoke(IPC_CHANNELS.resetLocalRecords) as Promise<ResetLocalRecordsResult>,
    onExpiredSummary: (callback: (payload: ExpiredSummary) => void) =>
      subscribe<ExpiredSummary>(IPC_CHANNELS.expiredSummary, callback),
    getAiConfig: () =>
      ipcRenderer.invoke(IPC_CHANNELS.aiConfigGet) as Promise<AiConfigLoadOutcome>,
    setAiConfig: (input: AiAccessConfigInput | AiConfigInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.aiConfigSet, input) as Promise<AiConfigSaveOutcome>,
    testConnection: (request: AiConnectionTestRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.aiTestConnection, request) as Promise<AiConnectionTestResult>,
    listAiModels: (request: AiConnectionTestRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.aiListModels, request) as Promise<AiModelListResult>,
    onAiConfigChanged: (callback: (notice: AiConfigChangedNotice) => void) =>
      subscribe<AiConfigChangedNotice>(IPC_CHANNELS.aiConfigChanged, callback)
  },
  focus: {
    transcribe: (bytes, duration) => ipcRenderer.invoke(IPC_CHANNELS.progressVoice, bytes, duration),
    read: () => ipcRenderer.invoke(IPC_CHANNELS.focusRead),
    start: (request) => ipcRenderer.invoke(IPC_CHANNELS.focusStart, request),
    act: (action) => ipcRenderer.invoke(IPC_CHANNELS.focusAction, action),
    onChanged: (callback) => subscribe(IPC_CHANNELS.focusChanged, callback)
  },
  shield: {
    read: () => ipcRenderer.invoke(IPC_CHANNELS.shieldRead),
    act: (action) => ipcRenderer.invoke(IPC_CHANNELS.shieldAction, action),
    onChanged: (callback) => subscribe(IPC_CHANNELS.shieldChanged, callback)
  },
  agent: {
    taskSources: () => ipcRenderer.invoke(IPC_CHANNELS.agentTaskSources),
    submit: (envelope: SubmitEnvelope) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentSubmit, envelope) as Promise<ConversationTurn>,
    resolve: (command: ResolutionCommand) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentResolve, command) as Promise<ConversationTurn>,
    history: (query: HistoryQuery) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentHistory, query) as Promise<ConversationMessageDto[]>,
    generateFocusGraph: (thoughts) => ipcRenderer.invoke(IPC_CHANNELS.generateFocusGraph, thoughts),
    deliveries: (input) => ipcRenderer.invoke(IPC_CHANNELS.deliveries, input),
    pickResource: () => ipcRenderer.invoke(IPC_CHANNELS.pickResource),
    generateDailyReview: (request) => ipcRenderer.invoke(IPC_CHANNELS.generateDailyReview, request),
    deleteMessage: (request: DeleteMessageRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentDeleteMessage, request) as Promise<DeleteMessageOutcome>,
    listConversations: () =>
      ipcRenderer.invoke(IPC_CHANNELS.agentListConversations) as Promise<ConversationListResponse>,
    newConversation: () =>
      ipcRenderer.invoke(IPC_CHANNELS.agentNewConversation) as Promise<NewConversationOutcome>,
    switchConversation: (request: SwitchConversationRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentSwitchConversation, request) as Promise<SwitchConversationOutcome>,
    deleteConversation: (request: DeleteConversationRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentDeleteConversation, request) as Promise<DeleteConversationOutcome>,
    onStream: (callback: (event: AgentStreamEvent) => void) =>
      subscribe<AgentStreamEvent>(IPC_CHANNELS.agentStream, callback),
    onChanged: (callback: (notice: ConversationChangeNotice) => void) =>
      subscribe<ConversationChangeNotice>(IPC_CHANNELS.conversationChanged, callback),
    extractDocument: (format, bytes) => ipcRenderer.invoke(IPC_CHANNELS.extractDocument, format, bytes),
    stageTempFile: (request: StageTempFileRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.stageTempFile, request) as Promise<StageTempFileResponse>,
    readMedia: (mediaId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentReadMedia, mediaId) as Promise<ReadMediaResponse | null>
  },
  schedule: {
    amapKeyStatus: () => ipcRenderer.invoke(IPC_CHANNELS.amapKeyStatus),
    setAmapKey: key => ipcRenderer.invoke(IPC_CHANNELS.setAmapKey, key),
    route: input => ipcRenderer.invoke(IPC_CHANNELS.travelRoute, input),
    suggestPlace: title => ipcRenderer.invoke(IPC_CHANNELS.travelPlace, title),
    bookErrand: input => ipcRenderer.invoke(IPC_CHANNELS.bookErrand, input),
    bookTrip: input => ipcRenderer.invoke(IPC_CHANNELS.travelCreate, input),
    week: (query: WeekQuery) => ipcRenderer.invoke(IPC_CHANNELS.scheduleWeek, query) as Promise<WeekView>,
    detail: (query: EventDetailQuery) =>
      ipcRenderer.invoke(IPC_CHANNELS.scheduleDetail, query) as Promise<ScheduleEventDetail>,
    create: (input: ScheduleCreateInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.scheduleCreate, input) as Promise<CreateOutcome>,
    update: (input: ScheduleUpdateInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.scheduleUpdate, input) as Promise<UpdateOutcome>,
    cancel: (query: ScheduleCancelInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.scheduleCancel, query) as Promise<{ readonly eventId: string }>,
    feedback: (input) => ipcRenderer.invoke(IPC_CHANNELS.scheduleFeedback, input),
    recommendations: () => ipcRenderer.invoke(IPC_CHANNELS.scheduleRecommendations),
    addRecommendation: (query) => ipcRenderer.invoke(IPC_CHANNELS.scheduleAddRecommendation, query),
    onChanged: (callback: (notice: ScheduleChangeNotice) => void) =>
      subscribe<ScheduleChangeNotice>(IPC_CHANNELS.scheduleChanged, callback)
  },
  reminder: {
    respond: (response: ReminderResponse) =>
      ipcRenderer.invoke(IPC_CHANNELS.reminderRespond, response) as Promise<ReminderOutcome>,
    onPresented: (callback: (payload: ReminderPayload) => void) =>
      subscribe<ReminderPayload>(IPC_CHANNELS.reminderPresented, callback)
  },
  goal: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.goalList) as Promise<GoalView[]>,
    plan: (input: GoalPlanInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.goalPlan, input) as Promise<GoalPlan>,
    setStep: (request: GoalStepRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.goalSetStep, request) as Promise<GoalView>,
    create: (input: GoalCreateInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.goalCreate, input) as Promise<GoalView>,
    setStatus: (request: GoalStatusRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.goalSetStatus, request) as Promise<GoalView>,
    remove: (query: { readonly goalId: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.goalDelete, query) as Promise<{ readonly goalId: string }>,
    run: (query: { readonly goalId: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.goalRun, query) as Promise<GoalRunResult>,
    onChanged: (callback: (notice: GoalChangeNotice) => void) =>
      subscribe<GoalChangeNotice>(IPC_CHANNELS.goalChanged, callback)
  },
  memory: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.memoryList) as Promise<MemoryView[]>,
    create: (input: MemoryCreateInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.memoryCreate, input) as Promise<MemoryView>,
    update: (input: MemoryUpdateInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.memoryUpdate, input) as Promise<MemoryView>,
    remove: (query: { readonly memoryId: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.memoryDelete, query) as Promise<{ readonly memoryId: string }>,
    clear: () =>
      ipcRenderer.invoke(IPC_CHANNELS.memoryClear) as Promise<{ readonly cleared: number }>,
    importLegacy: (input: { readonly memories: readonly string[] }) =>
      ipcRenderer.invoke(IPC_CHANNELS.memoryImportLegacy, input) as Promise<{ readonly imported: number }>,
    onChanged: (callback: (notice: MemoryChangeNotice) => void) =>
      subscribe<MemoryChangeNotice>(IPC_CHANNELS.memoryChanged, callback)
  },
  care: {
    getSettings: () =>
      ipcRenderer.invoke(IPC_CHANNELS.careGetSettings) as Promise<CareSettingsView>,
    setSettings: (patch: Partial<CareSettingsView>) =>
      ipcRenderer.invoke(IPC_CHANNELS.careSetSettings, patch) as Promise<CareSettingsView>,
    runNow: (kind: CareNotice['kind']) =>
      ipcRenderer.invoke(IPC_CHANNELS.careRunNow, kind) as Promise<{ readonly ran: boolean }>,
    onRan: (callback: (notice: CareNotice) => void) =>
      subscribe<CareNotice>(IPC_CHANNELS.careRan, callback)
  },
  desktop: {
    setPresence: (state: PresenceState) =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopPresence, state) as Promise<void>,
    setFocusMode: (enabled) =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopSetFocusMode, enabled) as Promise<void>,
    hideToTray: () => ipcRenderer.invoke(IPC_CHANNELS.desktopHideToTray) as Promise<void>,
    setCloseToTray: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopSetCloseToTray, enabled) as Promise<void>,
    showMini: () => ipcRenderer.invoke(IPC_CHANNELS.desktopShowMini) as Promise<void>,
    showOrb: () => ipcRenderer.invoke(IPC_CHANNELS.desktopShowOrb) as Promise<void>,
    setMiniOrbHover: (hovered: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopSetMiniOrbHover, hovered) as Promise<void>,
    miniDrag: (phase: 'start' | 'end' | 'cancel') =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopMiniDrag, phase) as Promise<void>,
    showMain: () => ipcRenderer.invoke(IPC_CHANNELS.desktopShowMain) as Promise<void>,
    setUiStyle: (style: 'pixel16' | 'classic' | 'nebula', fontPreset?: FontPreset) =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopSetUiStyle, style, fontPreset) as Promise<void>,
    setTheme: (theme: 'light' | 'dark') =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopSetTheme, theme) as Promise<void>,
    getAutoLaunch: () =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopGetAutoLaunch) as Promise<AutoLaunchSettings>,
    setAutoLaunch: (patch: AutoLaunchPatch) =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopSetAutoLaunch, patch) as Promise<AutoLaunchSettings>,
    openExternal: (url: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopOpenExternal, { url }) as Promise<{
        readonly opened: boolean
        readonly url?: string
        readonly error?: string
      }>,
    readClipboard: () =>
      ipcRenderer.invoke(IPC_CHANNELS.desktopReadClipboard) as Promise<ClipboardSnapshotDto>,
    onClipboardUfo: (callback: (payload: ClipboardSnapshotDto) => void) =>
      subscribe<ClipboardSnapshotDto>(IPC_CHANNELS.desktopClipboardUfo, callback),
    openAgent: () => ipcRenderer.invoke(IPC_CHANNELS.desktopOpenAgent) as Promise<void>,
    onNavigate: (callback) => subscribe(IPC_CHANNELS.navigatePage, callback)
  },
  monitor: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.monitorGetState) as Promise<MonitorViewDto>,
    updateSettings: (patch: Partial<DesktopMonitorSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.monitorUpdateSettings, patch) as Promise<MonitorViewDto>,
    scanNow: () => ipcRenderer.invoke(IPC_CHANNELS.monitorScanNow) as Promise<MonitorScanResultDto>,
    checkinNow: () => ipcRenderer.invoke(IPC_CHANNELS.monitorCheckinNow) as Promise<MonitorNoticeDto>,
    onNotice: (callback: (notice: MonitorNoticeDto) => void) =>
      subscribe<MonitorNoticeDto>(IPC_CHANNELS.monitorNotice, callback)
  },
  mind: {
    getView: () => ipcRenderer.invoke(IPC_CHANNELS.mindGetView) as Promise<MindView>,
    updateSettings: (patch: Partial<MindSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.mindUpdateSettings, patch) as Promise<MindView>,
    dropFragment: (input: MindDropInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.mindDropFragment, input) as Promise<{
        readonly view: MindView
        readonly fragment: MindFragment
        readonly emitted: readonly MindEventNotice[]
      }>,
    deleteFragment: (fragmentId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.mindDeleteFragment, fragmentId) as Promise<MindView>,
    runSweep: () =>
      ipcRenderer.invoke(IPC_CHANNELS.mindRunSweep) as Promise<{
        readonly view: MindView
        readonly sparksAdded: number
        readonly crystalsAdded: number
      }>,
    generateKickoff: () =>
      ipcRenderer.invoke(IPC_CHANNELS.mindGenerateKickoff) as Promise<{
        readonly view: MindView
        readonly pack: KickoffPack
      }>,
    acknowledgeKickoff: (packId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.mindAcknowledgeKickoff, packId) as Promise<MindView>,
    archiveCrystal: (crystalId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.mindArchiveCrystal, crystalId) as Promise<MindView>,
    dismissSpark: (sparkId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.mindDismissSpark, sparkId) as Promise<MindView>,
    dismissRescue: (rescueId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.mindDismissRescue, rescueId) as Promise<MindView>,
    previewRescue: () =>
      ipcRenderer.invoke(IPC_CHANNELS.mindPreviewRescue) as Promise<{
        readonly view: MindView
        readonly rescue?: RescueNote
        readonly reason?: string
      }>,
    onEvent: (callback: (notice: MindEventNotice) => void) =>
      subscribe<MindEventNotice>(IPC_CHANNELS.mindEvent, callback)
  },
  sync: {
    onRecords: callback => {
      const receive = async (event: Electron.IpcRendererEvent, request: Parameters<typeof callback>[0]): Promise<void> => {
        const port = event.ports[0]
        if (!port) return
        try {
          port.postMessage(await callback(request))
        } catch {
          port.postMessage(null)
        } finally {
          port.close()
        }
      }
      ipcRenderer.on(IPC_CHANNELS.syncRecords, receive)
      return () => { ipcRenderer.off(IPC_CHANNELS.syncRecords, receive) }
    },
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.syncGetState) as Promise<SyncStateView>,
    setEnabled: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.syncSetEnabled, enabled) as Promise<SyncStateView>,
    beginPairing: () => ipcRenderer.invoke(IPC_CHANNELS.syncBeginPairing) as Promise<SyncPairingChallengeView>,
    revokeDevice: (deviceId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.syncRevokeDevice, { deviceId }) as Promise<SyncStateView>,
    setWanEnabled: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.syncSetWanEnabled, enabled) as Promise<SyncStateView>,
    rotateWanCode: () => ipcRenderer.invoke(IPC_CHANNELS.syncRotateWanCode) as Promise<SyncStateView>,
    setWanCode: (code: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.syncSetWanCode, { code }) as Promise<SyncStateView>,
    sendWanMessage: (text: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.syncSendWanMessage, { text }) as Promise<SyncStateView>,
    onChanged: (callback: (state: SyncStateView) => void) =>
      subscribe<SyncStateView>(IPC_CHANNELS.syncChanged, callback)
  },
  web: {
    currentWeather: () => ipcRenderer.invoke(IPC_CHANNELS.webCurrentWeather),
    getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.webGetSettings) as Promise<WebSettings>,
    setSettings: (patch: Partial<WebSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.webSetSettings, patch) as Promise<WebSettings>
  },
  proactive: {
    getView: () => ipcRenderer.invoke(IPC_CHANNELS.proactiveGetView) as Promise<ProactiveView>,
    updateSettings: (patch: Partial<ProactiveSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.proactiveUpdateSettings, patch) as Promise<ProactiveView>
  },
  screenshots: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.screenshotsList) as Promise<ScreenshotArchiveView>,
    pruneNow: () =>
      ipcRenderer.invoke(IPC_CHANNELS.screenshotsPrune) as Promise<{
        readonly view: ScreenshotArchiveView
        readonly result: ScreenshotPruneResult
      }>,
    remove: (screenshotId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.screenshotsDelete, screenshotId) as Promise<ScreenshotArchiveView>,
    openInFolder: (screenshotId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.screenshotsOpenFolder, screenshotId) as Promise<{ readonly opened: boolean }>,
    openArchiveFolder: () =>
      ipcRenderer.invoke(IPC_CHANNELS.screenshotsOpenArchiveFolder) as Promise<{ readonly opened: boolean }>
  },
  connectors: {
    exportPlugin: id => ipcRenderer.invoke(IPC_CHANNELS.connectorsExportPlugin, id),
    runPlugin: (id, input) => ipcRenderer.invoke(IPC_CHANNELS.connectorsRunPlugin, id, input),
    dismissSuggestion: (id, suggestionId) => ipcRenderer.invoke(IPC_CHANNELS.connectorsDismissSuggestion, id, suggestionId),
    validatePlugin: source => ipcRenderer.invoke(IPC_CHANNELS.connectorsValidatePlugin, source),
    installPlugin: (source, replace) => ipcRenderer.invoke(IPC_CHANNELS.connectorsInstallPlugin, source, replace),
    managePlugin: (id, action) => ipcRenderer.invoke(IPC_CHANNELS.connectorsManagePlugin, id, action),
    getView: () => ipcRenderer.invoke(IPC_CHANNELS.connectorsGetView) as Promise<ConnectorsView>,
    connectEmail: (input: EmailConnectInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.connectorsConnectEmail, input) as Promise<ConnectorActionResult>,
    searchEmail: input => ipcRenderer.invoke(IPC_CHANNELS.connectorsSearchEmail, input),
    connectFeishu: (input: FeishuConnectInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.connectorsConnectFeishu, input) as Promise<ConnectorActionResult>,
    addFeed: (input: FeedAddInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.connectorsAddFeed, input) as Promise<ConnectorActionResult>,
    editSource: input => ipcRenderer.invoke(IPC_CHANNELS.connectorsEditSource, input),
    removeFeed: (feedId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.connectorsRemoveFeed, feedId) as Promise<ConnectorActionResult>,
    readPull: (id, link, time) => ipcRenderer.invoke(IPC_CHANNELS.connectorsReadPull, id, link, time),
    website: input => ipcRenderer.invoke(IPC_CHANNELS.connectorsWebsite, input),
    weRead: action => ipcRenderer.invoke(IPC_CHANNELS.connectorsWeRead, action),
    latestWechat: target => ipcRenderer.invoke(IPC_CHANNELS.connectorsLatestWechat, target),
    checkFeeds: (id?: string) => ipcRenderer.invoke(IPC_CHANNELS.connectorsCheckFeeds, id) as Promise<ConnectorActionResult>,
    setStation: (settings) => ipcRenderer.invoke(IPC_CHANNELS.connectorsSetStation, settings),
    markStationSeen: (id) => ipcRenderer.invoke(IPC_CHANNELS.connectorsSeen, id),
    onStationPopup: (callback) => subscribe(IPC_CHANNELS.stationPopup, callback),
    disconnect: (id: ConnectorId) =>
      ipcRenderer.invoke(IPC_CHANNELS.connectorsDisconnect, id) as Promise<ConnectorActionResult>,
    onChanged: (callback: (view: ConnectorsView) => void) =>
      subscribe<ConnectorsView>(IPC_CHANNELS.connectorsChanged, callback)
  },
  localAi: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.localAiGetStatus) as Promise<LocalAiStatusView>,
    updateSettings: (patch: Partial<LocalAiSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.localAiUpdateSettings, patch) as Promise<LocalAiStatusView>,
    downloadModel: (tier: LocalAiTier) =>
      ipcRenderer.invoke(IPC_CHANNELS.localAiDownloadModel, tier) as Promise<LocalAiStatusView>,
    cancelDownload: (tier: LocalAiTier) =>
      ipcRenderer.invoke(IPC_CHANNELS.localAiCancelDownload, tier) as Promise<LocalAiStatusView>,
    removeModel: (tier: LocalAiTier) =>
      ipcRenderer.invoke(IPC_CHANNELS.localAiRemoveModel, tier) as Promise<LocalAiStatusView>,
    unload: () => ipcRenderer.invoke(IPC_CHANNELS.localAiUnload) as Promise<LocalAiStatusView>,
    openModelsDir: () =>
      ipcRenderer.invoke(IPC_CHANNELS.localAiOpenModelsDir) as Promise<{ readonly opened: boolean }>,
    onChanged: (callback: (view: LocalAiStatusView) => void) =>
      subscribe<LocalAiStatusView>(IPC_CHANNELS.localAiChanged, callback)
  }
}

contextBridge.exposeInMainWorld('pa', api)
contextBridge.exposeInMainWorld('paContractVersion', CONTRACT_VERSION)
