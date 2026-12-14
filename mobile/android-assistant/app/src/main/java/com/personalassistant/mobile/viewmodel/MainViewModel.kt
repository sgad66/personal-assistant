package com.personalassistant.mobile.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.personalassistant.mobile.data.LocalStore
import com.personalassistant.mobile.domain.AiEngineState
import com.personalassistant.mobile.domain.LocalAiEngine
import com.personalassistant.mobile.domain.NebulaInputEngine
import com.personalassistant.mobile.domain.NebulaIntent
import com.personalassistant.mobile.domain.NebulaOrbitMath
import com.personalassistant.mobile.model.AiFeedback
import com.personalassistant.mobile.model.AsteroidItem
import com.personalassistant.mobile.model.CameraPreset
import com.personalassistant.mobile.model.DemoSandboxState
import com.personalassistant.mobile.model.EventStatus
import com.personalassistant.mobile.model.GoalItem
import com.personalassistant.mobile.model.GoalMilestone
import com.personalassistant.mobile.model.MainTab
import com.personalassistant.mobile.model.NebulaInputPreferKind
import com.personalassistant.mobile.model.NebulaSampleFactory
import com.personalassistant.mobile.model.NebulaSceneSignal
import com.personalassistant.mobile.model.NebulaToast
import com.personalassistant.mobile.model.PersistedScheduleState
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetSource
import com.personalassistant.mobile.model.SampleScheduleData
import com.personalassistant.mobile.model.SatelliteItem
import com.personalassistant.mobile.model.ScheduleItem
import com.personalassistant.mobile.model.TodoItem
import com.personalassistant.mobile.model.WanChatMsg
import com.personalassistant.mobile.model.WanPeer
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.model.WeekViewMode
import com.personalassistant.mobile.net.WanCrypto
import com.personalassistant.mobile.net.WanIncomingEvent
import com.personalassistant.mobile.net.WanRelayClient
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.UUID
import kotlin.math.max
import kotlin.math.min

data class MainUiState(
    val activeTab: MainTab = MainTab.TODAY,
    val events: List<ScheduleItem> = SampleScheduleData.initialEvents(),
    val todos: List<TodoItem> = SampleScheduleData.initialTodos(),
    val goals: List<GoalItem> = SampleScheduleData.initialGoals(),
    val satellites: List<SatelliteItem> = NebulaSampleFactory.initialRealSatellites(System.currentTimeMillis()),
    val asteroids: List<AsteroidItem> = NebulaSampleFactory.initialRealAsteroids(System.currentTimeMillis()),
    val categoryOverrides: Map<String, PlanetCategory> = emptyMap(),
    val focusedPlanetKey: String? = null,
    val selectedAsteroidId: String? = null,
    val beltOpen: Boolean = false,
    val cameraPreset: CameraPreset = CameraPreset.DEFAULT,
    val customView: Boolean = false,
    val demoSandbox: DemoSandboxState? = null,
    val nebulaInputText: String = "",
    val preferInputKind: NebulaInputPreferKind? = null,
    val nebulaToast: NebulaToast? = null,
    val sceneSignal: NebulaSceneSignal? = null,
    val dailySummary: String = LocalAiEngine.buildDailySummary(
        SampleScheduleData.initialEvents(),
        SampleScheduleData.initialTodos()
    ),
    val weekViewMode: WeekViewMode = WeekViewMode.CLEAR,
    val selectedDayOffset: Int = 0,
    val fullWeekOpen: Boolean = false,
    val composerExpanded: Boolean = false,
    val aiInputText: String = "",
    val feedback: AiFeedback? = null,
    val highlightedId: String? = null,
    val pcSheetOpen: Boolean = false,
    val wanStatus: WanStatus = WanStatus.DISABLED,
    val wanActiveRelay: String? = null,
    val wanError: String? = null,
    val pairCode: String = "",
    val wanPeers: List<WanPeer> = emptyList(),
    val wanMessages: List<WanChatMsg> = emptyList(),
    val unreadPcCount: Int = 0,
    val pcSyncBusy: Boolean = false,
    val incomingBanner: WanChatMsg? = null
)

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val store = LocalStore(application)
    private val relay = WanRelayClient()
    private val json = Json { ignoreUnknownKeys = true }

    private val _uiState = MutableStateFlow(MainUiState())
    val uiState: StateFlow<MainUiState> = _uiState.asStateFlow()

    private var undoSnapshot: AiEngineState? = null
    private var nebulaUndoBlock: (() -> Unit)? = null
    private var feedbackClearJob: Job? = null
    private var toastClearJob: Job? = null
    private var highlightClearJob: Job? = null
    private var bannerClearJob: Job? = null
    private var wanAutoConnect = false
    private var signalCounter = 0L
    private var toastCounter = 0L

    init {
        viewModelScope.launch {
            val saved = store.load()
            wanAutoConnect = saved.wanAutoConnect && WanCrypto.isValidWanPairCode(saved.pairCode)
            relay.deviceName = saved.deviceName
            _uiState.update {
                it.copy(
                    events = saved.events,
                    todos = saved.todos,
                    goals = saved.goals,
                    satellites = saved.satellites,
                    asteroids = saved.asteroids,
                    categoryOverrides = saved.categoryOverrides,
                    dailySummary = LocalAiEngine.buildDailySummary(saved.events, saved.todos),
                    wanMessages = saved.wanMessages,
                    pairCode = saved.pairCode
                )
            }
            if (wanAutoConnect) {
                relay.connect(saved.pairCode)
            }
        }

        viewModelScope.launch {
            relay.status.collect { status ->
                _uiState.update { it.copy(wanStatus = status) }
            }
        }
        viewModelScope.launch {
            relay.activeRelay.collect { active ->
                _uiState.update { it.copy(wanActiveRelay = active) }
            }
        }
        viewModelScope.launch {
            relay.lastError.collect { err ->
                _uiState.update { it.copy(wanError = err) }
            }
        }
        viewModelScope.launch {
            relay.peers.collect { peers ->
                _uiState.update { it.copy(wanPeers = peers) }
            }
        }
        viewModelScope.launch {
            relay.events.collect { event ->
                when (event) {
                    is WanIncomingEvent.ChatReceived -> onRemoteChatReceived(event.message)
                    is WanIncomingEvent.ChatAcked -> onChatAcked(event.msgId)
                    is WanIncomingEvent.StatePushed -> syncFromDesktop(silent = true)
                }
            }
        }
    }

    private fun nextSignalSeq(): Long {
        signalCounter += 1
        return signalCounter
    }

    private fun showNebulaToast(
        text: String,
        isWarn: Boolean = false,
        actionLabel: String? = null,
        onAction: (() -> Unit)? = null
    ) {
        toastClearJob?.cancel()
        toastCounter += 1
        val id = toastCounter
        nebulaUndoBlock = onAction
        _uiState.update {
            it.copy(
                nebulaToast = NebulaToast(
                    id = id,
                    text = text,
                    isWarn = isWarn,
                    actionLabel = actionLabel
                )
            )
        }
        toastClearJob = viewModelScope.launch {
            delay(3600L)
            if (_uiState.value.nebulaToast?.id == id) {
                nebulaUndoBlock = null
                _uiState.update { it.copy(nebulaToast = null) }
            }
        }
    }

    fun triggerNebulaToastAction() {
        val action = nebulaUndoBlock
        nebulaUndoBlock = null
        toastClearJob?.cancel()
        _uiState.update { it.copy(nebulaToast = null) }
        action?.invoke()
    }

    fun dismissNebulaToast() {
        nebulaUndoBlock = null
        toastClearJob?.cancel()
        _uiState.update { it.copy(nebulaToast = null) }
    }

    fun selectTab(tab: MainTab) {
        _uiState.update { it.copy(activeTab = tab) }
    }

    fun setWeekViewMode(mode: WeekViewMode) {
        _uiState.update { it.copy(weekViewMode = mode) }
    }

    fun selectDayOffset(dayOffset: Int) {
        _uiState.update { state ->
            val dayStart = NebulaOrbitMath.dayStartMillis(dayOffset)
            val nextDemo = state.demoSandbox?.let {
                NebulaSampleFactory.createDemoSandbox(dayStart, System.currentTimeMillis())
            }
            state.copy(
                selectedDayOffset = dayOffset,
                focusedPlanetKey = null,
                selectedAsteroidId = null,
                demoSandbox = nextDemo
            )
        }
    }

    fun prevDay() = selectDayOffset(_uiState.value.selectedDayOffset - 1)

    fun nextDay() = selectDayOffset(_uiState.value.selectedDayOffset + 1)

    fun goToday() = selectDayOffset(0)

    fun openFullWeek() {
        _uiState.update {
            it.copy(
                fullWeekOpen = true,
                composerExpanded = false,
                beltOpen = false,
                selectedAsteroidId = null,
                focusedPlanetKey = null
            )
        }
    }

    fun closeFullWeek() {
        _uiState.update { it.copy(fullWeekOpen = false) }
    }

    fun prefillNebulaFromWeek(prefill: String) {
        _uiState.update {
            it.copy(
                fullWeekOpen = false,
                activeTab = MainTab.TODAY,
                nebulaInputText = prefill,
                beltOpen = false,
                selectedAsteroidId = null,
                focusedPlanetKey = null
            )
        }
    }

    // -------------------------------------------------------------------------
    // Nebula Orbit Scene Focus / Selection / Presets / Sandbox
    // -------------------------------------------------------------------------

    fun focusPlanet(key: String) {
        val seq = nextSignalSeq()
        _uiState.update {
            it.copy(
                focusedPlanetKey = key,
                selectedAsteroidId = null,
                beltOpen = false,
                sceneSignal = NebulaSceneSignal.FocusPlanet(seq, key)
            )
        }
    }

    fun clearFocus() {
        val seq = nextSignalSeq()
        _uiState.update {
            it.copy(
                focusedPlanetKey = null,
                sceneSignal = NebulaSceneSignal.ClearFocus(seq)
            )
        }
    }

    fun selectAsteroid(id: String?) {
        _uiState.update {
            it.copy(
                selectedAsteroidId = id,
                focusedPlanetKey = if (id != null) null else it.focusedPlanetKey,
                beltOpen = if (id != null) false else it.beltOpen
            )
        }
    }

    fun toggleBelt(open: Boolean? = null) {
        _uiState.update { state ->
            val next = open ?: !state.beltOpen
            state.copy(
                beltOpen = next,
                focusedPlanetKey = if (next) null else state.focusedPlanetKey,
                selectedAsteroidId = if (next) null else state.selectedAsteroidId
            )
        }
    }

    fun clearAllOverlays() {
        val hadFocus = _uiState.value.focusedPlanetKey != null
        val seq = if (hadFocus) nextSignalSeq() else _uiState.value.sceneSignal?.seq ?: 0L
        _uiState.update {
            it.copy(
                focusedPlanetKey = null,
                selectedAsteroidId = null,
                beltOpen = false,
                sceneSignal = if (hadFocus) NebulaSceneSignal.ClearFocus(seq) else it.sceneSignal
            )
        }
    }

    fun chooseCameraPreset(preset: CameraPreset) {
        val seq = nextSignalSeq()
        _uiState.update {
            it.copy(
                cameraPreset = preset,
                focusedPlanetKey = null,
                selectedAsteroidId = null,
                customView = false,
                sceneSignal = NebulaSceneSignal.ChoosePreset(seq, preset)
            )
        }
    }

    fun resetCameraView() {
        val seq = nextSignalSeq()
        _uiState.update {
            it.copy(
                focusedPlanetKey = null,
                selectedAsteroidId = null,
                customView = false,
                sceneSignal = NebulaSceneSignal.ResetView(seq)
            )
        }
    }

    fun setCustomView(custom: Boolean) {
        if (_uiState.value.customView != custom) {
            _uiState.update { it.copy(customView = custom) }
        }
    }

    fun toggleDemoSandbox() {
        val state = _uiState.value
        val seq = nextSignalSeq()
        if (state.demoSandbox != null) {
            _uiState.update {
                it.copy(
                    demoSandbox = null,
                    focusedPlanetKey = null,
                    selectedAsteroidId = null,
                    beltOpen = false,
                    sceneSignal = NebulaSceneSignal.ClearFocus(seq)
                )
            }
            showNebulaToast("已回到你的真实轨道")
        } else {
            val dayStart = NebulaOrbitMath.dayStartMillis(state.selectedDayOffset)
            _uiState.update {
                it.copy(
                    demoSandbox = NebulaSampleFactory.createDemoSandbox(dayStart, System.currentTimeMillis()),
                    focusedPlanetKey = null,
                    selectedAsteroidId = null,
                    beltOpen = false,
                    sceneSignal = NebulaSceneSignal.ClearFocus(seq)
                )
            }
            showNebulaToast("已开启演示星系：所有操作不会修改你的真实日程")
        }
    }

    // -------------------------------------------------------------------------
    // Nebula Three-Body Input & Actions
    // -------------------------------------------------------------------------

    fun updateNebulaInput(text: String) {
        _uiState.update {
            it.copy(
                nebulaInputText = text,
                preferInputKind = if (text.isBlank()) null else it.preferInputKind
            )
        }
    }

    fun setPreferInputKind(kind: NebulaInputPreferKind?) {
        _uiState.update { it.copy(preferInputKind = kind) }
    }

    fun cycleQuickHint() {
        val hints = NebulaInputEngine.NEBULA_QUICK_HINTS
        val curr = _uiState.value.nebulaInputText.trim()
        val idx = hints.indexOf(curr)
        val next = hints[(idx + 1) % hints.size]
        _uiState.update { it.copy(nebulaInputText = next, preferInputKind = null) }
    }

    private fun currentAnchorPlanetKeyAndTitle(state: MainUiState): Pair<String?, String?> {
        val nowMs = System.currentTimeMillis()
        val dayStart = NebulaOrbitMath.dayStartMillis(state.selectedDayOffset)
        val sources = activePlanetSources(state, dayStart)
        val models = NebulaOrbitMath.buildPlanets(sources, dayStart, nowMs, state.selectedDayOffset == 0)
        val key = state.focusedPlanetKey ?: NebulaOrbitMath.anchorPlanetKey(models)
        val title = models.firstOrNull { it.key == key }?.title
        return key to title
    }

    private fun activePlanetSources(state: MainUiState, dayStart: Long): List<PlanetSource> {
        val demo = state.demoSandbox
        return if (demo != null) {
            demo.planets.map { src ->
                val over = state.categoryOverrides[src.key]
                if (over != null) src.copy(category = over) else src
            }
        } else {
            NebulaOrbitMath.scheduleItemsToPlanetSources(
                events = state.events,
                selectedDayOffset = state.selectedDayOffset,
                dayStart = dayStart,
                categoryOverrides = state.categoryOverrides,
                goals = state.goals
            )
        }
    }

    fun submitNebulaInput(rawText: String = _uiState.value.nebulaInputText) {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) return

        val state = _uiState.value
        val nowMs = System.currentTimeMillis()
        val today = LocalDate.now()
        val intent = NebulaInputEngine.classifyNebulaInput(
            raw = trimmed,
            nowMs = nowMs,
            today = today,
            focusedPlanetKey = state.focusedPlanetKey,
            preferKind = state.preferInputKind
        )

        when (intent) {
            is NebulaIntent.Empty -> return
            is NebulaIntent.AutoSchedule -> {
                _uiState.update { it.copy(nebulaInputText = "", preferInputKind = null) }
                runAutoSchedule()
            }
            is NebulaIntent.ToPc -> {
                _uiState.update { it.copy(nebulaInputText = "", preferInputKind = null) }
                if (state.wanStatus == WanStatus.CONNECTED || state.wanStatus == WanStatus.RECONNECTING) {
                    val sent = relay.sendChat(intent.message)
                    appendLocalWanMessage(sent)
                    showNebulaToast("已加密发送给电脑：「${intent.message}」")
                } else {
                    showNebulaToast("尚未连接电脑，点击右上角「电脑互联」输入配对码即可发送", isWarn = true)
                }
            }
            is NebulaIntent.RescheduleOrCancel -> {
                val before = AiEngineState(state.events, state.todos, state.goals)
                val result = LocalAiEngine.execute(intent.raw, before, today)
                if (result.feedback.canUndo) {
                    undoSnapshot = before
                }
                _uiState.update {
                    it.copy(
                        events = result.nextState.events,
                        todos = result.nextState.todos,
                        goals = result.nextState.goals,
                        dailySummary = LocalAiEngine.buildDailySummary(result.nextState.events, result.nextState.todos),
                        selectedDayOffset = result.feedback.focusDayOffset ?: it.selectedDayOffset,
                        nebulaInputText = "",
                        preferInputKind = null
                    )
                }
                persistCurrent()
                showNebulaToast(
                    text = result.feedback.message,
                    actionLabel = if (result.feedback.canUndo) "撤销" else null,
                    onAction = if (result.feedback.canUndo) ({ undoLastAiAction() }) else null
                )
            }
            is NebulaIntent.AskAi -> {
                val before = AiEngineState(state.events, state.todos, state.goals)
                val result = LocalAiEngine.execute(intent.query, before, today)
                _uiState.update { it.copy(nebulaInputText = "", preferInputKind = null) }
                showNebulaToast(result.feedback.message)
            }
            is NebulaIntent.Asteroid -> {
                val newAst = AsteroidItem(
                    id = "ast_${UUID.randomUUID().toString().take(8)}",
                    title = intent.title,
                    createdAt = nowMs,
                    estimatedMinutes = intent.estimatedMinutes,
                    category = intent.category,
                    sample = state.demoSandbox != null
                )
                if (state.demoSandbox != null) {
                    _uiState.update {
                        it.copy(
                            demoSandbox = it.demoSandbox?.copy(asteroids = it.demoSandbox.asteroids + newAst),
                            nebulaInputText = "",
                            preferInputKind = null
                        )
                    }
                    showNebulaToast("小行星「${newAst.title}」已飞入演示小行星带")
                } else {
                    _uiState.update {
                        it.copy(
                            asteroids = it.asteroids + newAst,
                            nebulaInputText = "",
                            preferInputKind = null
                        )
                    }
                    persistCurrent()
                    showNebulaToast("小行星「${newAst.title}」已飞入外围待办带")
                }
            }
            is NebulaIntent.Satellite -> {
                val (anchorKey, anchorTitle) = currentAnchorPlanetKeyAndTitle(state)
                val targetKey = anchorKey ?: "pending"
                val newSat = SatelliteItem(
                    id = "sat_${UUID.randomUUID().toString().take(8)}",
                    title = intent.title,
                    planetKey = targetKey,
                    createdAt = nowMs,
                    sample = state.demoSandbox != null
                )
                if (state.demoSandbox != null) {
                    _uiState.update {
                        it.copy(
                            demoSandbox = it.demoSandbox?.copy(satellites = it.demoSandbox.satellites + newSat),
                            nebulaInputText = "",
                            preferInputKind = null
                        )
                    }
                    showNebulaToast(
                        if (!anchorTitle.isNullOrBlank()) "演示卫星「${intent.title}」开始绕「$anchorTitle」转"
                        else "已记下「${intent.title}」"
                    )
                } else {
                    _uiState.update {
                        it.copy(
                            satellites = it.satellites + newSat,
                            nebulaInputText = "",
                            preferInputKind = null
                        )
                    }
                    persistCurrent()
                    showNebulaToast(
                        if (!anchorTitle.isNullOrBlank()) "新卫星「${intent.title}」开始绕「$anchorTitle」转"
                        else "已记下「${intent.title}」"
                    )
                }
            }
            is NebulaIntent.Planet -> {
                if (state.demoSandbox != null) {
                    val key = "demo:input:${UUID.randomUUID().toString().take(8)}"
                    val newPlanet = PlanetSource(
                        key = key,
                        title = intent.title,
                        startAt = intent.startAt,
                        endAt = intent.endAt,
                        category = intent.category,
                        sample = true
                    )
                    val newSats = intent.satellites.mapIndexed { idx, sTitle ->
                        SatelliteItem("demo_sat_${nowMs}_$idx", sTitle, key, nowMs, sample = true)
                    }
                    val newAsts = intent.asteroids.mapIndexed { idx, aTitle ->
                        AsteroidItem(
                            id = "demo_ast_${nowMs}_$idx",
                            title = aTitle,
                            createdAt = nowMs,
                            category = NebulaOrbitMath.classifyCategory(aTitle),
                            sample = true
                        )
                    }
                    _uiState.update {
                        it.copy(
                            demoSandbox = it.demoSandbox?.copy(
                                planets = it.demoSandbox.planets + newPlanet,
                                satellites = it.demoSandbox.satellites + newSats,
                                asteroids = it.demoSandbox.asteroids + newAsts
                            ),
                            nebulaInputText = "",
                            preferInputKind = null
                        )
                    }
                    showNebulaToast("演示行星「${intent.title}」已入轨 · ${NebulaOrbitMath.formatHourMinute(intent.startAt)}")
                } else {
                    val evtId = "evt-${UUID.randomUUID().toString().take(8)}"
                    val newEvt = ScheduleItem(
                        id = evtId,
                        title = intent.title,
                        startMinute = intent.startMinute,
                        endMinute = intent.endMinute,
                        location = "已排程",
                        tag = intent.category.label,
                        status = if (intent.dayOffset < 0) EventStatus.ENDED else EventStatus.UPCOMING,
                        dayOffset = intent.dayOffset
                    )
                    val newSats = intent.satellites.mapIndexed { idx, sTitle ->
                        SatelliteItem("sat_${evtId}_$idx", sTitle, evtId, nowMs)
                    }
                    val newAsts = intent.asteroids.mapIndexed { idx, aTitle ->
                        AsteroidItem(
                            id = "ast_${evtId}_$idx",
                            title = aTitle,
                            createdAt = nowMs,
                            category = NebulaOrbitMath.classifyCategory(aTitle)
                        )
                    }
                    val nextEvents = (state.events + newEvt).sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
                    val nextOverrides = if (intent.category != PlanetCategory.OTHER) {
                        state.categoryOverrides + (evtId to intent.category)
                    } else {
                        state.categoryOverrides
                    }
                    _uiState.update {
                        it.copy(
                            events = nextEvents,
                            satellites = it.satellites + newSats,
                            asteroids = it.asteroids + newAsts,
                            categoryOverrides = nextOverrides,
                            selectedDayOffset = intent.dayOffset,
                            dailySummary = LocalAiEngine.buildDailySummary(nextEvents, it.todos),
                            nebulaInputText = "",
                            preferInputKind = null
                        )
                    }
                    persistCurrent()
                    val extraBits = buildList {
                        if (newSats.isNotEmpty()) add("${newSats.size} 颗卫星")
                        if (newAsts.isNotEmpty()) add("${newAsts.size} 颗小行星")
                    }
                    val extraStr = if (extraBits.isNotEmpty()) " + ${extraBits.joinToString("、")}" else ""
                    val timeStr = NebulaOrbitMath.formatHourMinute(intent.startAt)
                    val msg = if (intent.dayOffset == state.selectedDayOffset) {
                        "大行星「${intent.title}」已入轨 · $timeStr$extraStr"
                    } else {
                        "已排到 ${NebulaOrbitMath.formatDateShort(intent.startAt)} $timeStr$extraStr"
                    }
                    showNebulaToast(msg)
                }
            }
        }
    }

    fun addSatelliteToPlanet(rawTitle: String, planetKey: String) {
        val title = rawTitle.trim().take(40)
        if (title.isEmpty()) return
        val nowMs = System.currentTimeMillis()
        val state = _uiState.value
        val newSat = SatelliteItem(
            id = "sat_${UUID.randomUUID().toString().take(8)}",
            title = title,
            planetKey = planetKey,
            createdAt = nowMs,
            sample = state.demoSandbox != null
        )
        if (state.demoSandbox != null) {
            _uiState.update {
                it.copy(demoSandbox = it.demoSandbox?.copy(satellites = it.demoSandbox.satellites + newSat))
            }
        } else {
            _uiState.update { it.copy(satellites = it.satellites + newSat) }
            persistCurrent()
        }
    }

    fun requestCompleteSatelliteOnCanvas(id: String) {
        val seq = nextSignalSeq()
        _uiState.update { it.copy(sceneSignal = NebulaSceneSignal.CompleteSatellite(seq, id)) }
    }

    fun completeSatellite(id: String) {
        val nowMs = System.currentTimeMillis()
        val state = _uiState.value
        if (state.demoSandbox != null) {
            val target = state.demoSandbox.satellites.firstOrNull { it.id == id && it.doneAt == null } ?: return
            _uiState.update {
                it.copy(
                    demoSandbox = it.demoSandbox?.copy(
                        satellites = it.demoSandbox.satellites.map { s ->
                            if (s.id == id) s.copy(doneAt = nowMs) else s
                        }
                    )
                )
            }
            showNebulaToast("已完成演示卫星「${target.title}」")
            return
        }
        val target = state.satellites.firstOrNull { it.id == id && it.doneAt == null } ?: return
        _uiState.update {
            it.copy(
                satellites = it.satellites.map { s -> if (s.id == id) s.copy(doneAt = nowMs) else s }
            )
        }
        persistCurrent()
        showNebulaToast("卫星「${target.title}」已汇入行星")
    }

    fun addAsteroidToBelt(rawText: String) {
        val item = rawText.trim()
        if (item.isEmpty()) return
        val nowMs = System.currentTimeMillis()
        val parsed = NebulaInputEngine.classifyNebulaInput(item, nowMs)
        val mins = if (parsed is NebulaIntent.Asteroid) parsed.estimatedMinutes else NebulaInputEngine.extractDurationMinutes(item)
        val title = if (parsed is NebulaIntent.Asteroid) parsed.title else item.take(40)
        val cat = NebulaOrbitMath.classifyCategory(title)
        val state = _uiState.value
        val newAst = AsteroidItem(
            id = "ast_${UUID.randomUUID().toString().take(8)}",
            title = title,
            createdAt = nowMs,
            estimatedMinutes = mins,
            category = cat,
            sample = state.demoSandbox != null
        )
        if (state.demoSandbox != null) {
            _uiState.update {
                it.copy(demoSandbox = it.demoSandbox?.copy(asteroids = it.demoSandbox.asteroids + newAst))
            }
        } else {
            _uiState.update { it.copy(asteroids = it.asteroids + newAst) }
            persistCurrent()
        }
    }

    fun updateAsteroid(id: String, category: PlanetCategory? = null, estimatedMinutes: Int? = null) {
        val state = _uiState.value
        val transform: (AsteroidItem) -> AsteroidItem = { ast ->
            if (ast.id != id) ast
            else ast.copy(
                category = category ?: ast.category,
                estimatedMinutes = estimatedMinutes ?: ast.estimatedMinutes
            )
        }
        if (state.demoSandbox != null) {
            _uiState.update {
                it.copy(demoSandbox = it.demoSandbox?.copy(asteroids = it.demoSandbox.asteroids.map(transform)))
            }
        } else {
            _uiState.update { it.copy(asteroids = it.asteroids.map(transform)) }
            persistCurrent()
        }
    }

    fun requestCompleteAsteroidOnCanvas(id: String) {
        val seq = nextSignalSeq()
        _uiState.update {
            it.copy(
                selectedAsteroidId = null,
                sceneSignal = NebulaSceneSignal.CompleteAsteroid(seq, id)
            )
        }
    }

    fun completeAsteroid(id: String) {
        val nowMs = System.currentTimeMillis()
        val state = _uiState.value
        if (state.demoSandbox != null) {
            val ast = state.demoSandbox.asteroids.firstOrNull { it.id == id && it.doneAt == null } ?: return
            _uiState.update {
                it.copy(
                    selectedAsteroidId = if (it.selectedAsteroidId == id) null else it.selectedAsteroidId,
                    demoSandbox = it.demoSandbox?.copy(
                        asteroids = it.demoSandbox.asteroids.map { a -> if (a.id == id) a.copy(doneAt = nowMs) else a }
                    )
                )
            }
            showNebulaToast("已完成演示小行星「${ast.title}」")
            return
        }
        val ast = state.asteroids.firstOrNull { it.id == id && it.doneAt == null } ?: return
        _uiState.update {
            it.copy(
                selectedAsteroidId = if (it.selectedAsteroidId == id) null else it.selectedAsteroidId,
                asteroids = it.asteroids.map { a -> if (a.id == id) a.copy(doneAt = nowMs) else a }
            )
        }
        persistCurrent()
        showNebulaToast(
            text = "小行星「${ast.title}」已打卡消散",
            actionLabel = "撤销",
            onAction = { restoreAsteroid(id) }
        )
    }

    private fun restoreAsteroid(id: String) {
        _uiState.update { state ->
            state.copy(asteroids = state.asteroids.map { a -> if (a.id == id) a.copy(doneAt = null) else a })
        }
        persistCurrent()
    }

    fun removeAsteroid(id: String) {
        val state = _uiState.value
        if (state.demoSandbox != null) {
            val ast = state.demoSandbox.asteroids.firstOrNull { it.id == id }
            _uiState.update {
                it.copy(
                    selectedAsteroidId = if (it.selectedAsteroidId == id) null else it.selectedAsteroidId,
                    demoSandbox = it.demoSandbox?.copy(asteroids = it.demoSandbox.asteroids.filterNot { a -> a.id == id })
                )
            }
            if (ast != null) showNebulaToast("已移除「${ast.title}」")
        } else {
            val ast = state.asteroids.firstOrNull { it.id == id }
            _uiState.update {
                it.copy(
                    selectedAsteroidId = if (it.selectedAsteroidId == id) null else it.selectedAsteroidId,
                    asteroids = it.asteroids.filterNot { a -> a.id == id }
                )
            }
            persistCurrent()
            if (ast != null) showNebulaToast("已从星域移除「${ast.title}」")
        }
    }

    fun dropAsteroidToOrbit(asteroidId: String, startAtMs: Long) {
        val state = _uiState.value
        val dayStart = NebulaOrbitMath.dayStartMillis(state.selectedDayOffset)
        val durationMin = if (state.demoSandbox != null) {
            val ast = state.demoSandbox.asteroids.firstOrNull { it.id == asteroidId && it.doneAt == null } ?: return
            val mins = (ast.estimatedMinutes ?: 30).coerceIn(15, 180)
            val endAt = startAtMs + mins * NebulaOrbitMath.MINUTE_MS
            val key = "demo:drop:${UUID.randomUUID().toString().take(8)}"
            val newPlanet = PlanetSource(
                key = key,
                title = ast.title,
                startAt = startAtMs,
                endAt = endAt,
                category = ast.category,
                sample = true
            )
            _uiState.update {
                it.copy(
                    selectedAsteroidId = null,
                    demoSandbox = it.demoSandbox?.copy(
                        planets = it.demoSandbox.planets + newPlanet,
                        asteroids = it.demoSandbox.asteroids.filterNot { a -> a.id == asteroidId }
                    )
                )
            }
            showNebulaToast("已将「${ast.title}」排入 ${NebulaOrbitMath.formatHourMinute(startAtMs)}")
            return
        } else {
            val ast = state.asteroids.firstOrNull { it.id == asteroidId && it.doneAt == null } ?: return
            (ast.estimatedMinutes ?: 30).coerceIn(15, 180)
        }

        val ast = state.asteroids.firstOrNull { it.id == asteroidId && it.doneAt == null } ?: return
        val startMin = ((startAtMs - dayStart) / NebulaOrbitMath.MINUTE_MS).toInt().coerceIn(0, 23 * 60 + 45)
        val endMin = min(23 * 60 + 55, startMin + durationMin)
        val evtId = "evt-${UUID.randomUUID().toString().take(8)}"
        val newEvt = ScheduleItem(
            id = evtId,
            title = ast.title,
            startMinute = startMin,
            endMinute = max(startMin + 15, endMin),
            location = "星轨入轨",
            tag = ast.category.label,
            status = if (state.selectedDayOffset < 0) EventStatus.ENDED else EventStatus.UPCOMING,
            dayOffset = state.selectedDayOffset
        )
        val nextEvents = (state.events + newEvt).sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
        _uiState.update {
            it.copy(
                selectedAsteroidId = null,
                events = nextEvents,
                asteroids = it.asteroids.filterNot { a -> a.id == asteroidId },
                categoryOverrides = it.categoryOverrides + (evtId to ast.category),
                dailySummary = LocalAiEngine.buildDailySummary(nextEvents, it.todos)
            )
        }
        persistCurrent()
        showNebulaToast("已将「${ast.title}」入轨至 ${ScheduleItem.formatMinute(startMin)}")
    }

    fun dropAsteroidToPlanet(asteroidId: String, planetKey: String) {
        val state = _uiState.value
        val nowMs = System.currentTimeMillis()
        val dayStart = NebulaOrbitMath.dayStartMillis(state.selectedDayOffset)
        val planetTitle = activePlanetSources(state, dayStart).firstOrNull { it.key == planetKey }?.title

        if (state.demoSandbox != null) {
            val ast = state.demoSandbox.asteroids.firstOrNull { it.id == asteroidId && it.doneAt == null } ?: return
            val sat = SatelliteItem("demo_sat_${UUID.randomUUID().toString().take(8)}", ast.title, planetKey, nowMs, sample = true)
            _uiState.update {
                it.copy(
                    selectedAsteroidId = null,
                    demoSandbox = it.demoSandbox?.copy(
                        asteroids = it.demoSandbox.asteroids.filterNot { a -> a.id == asteroidId },
                        satellites = it.demoSandbox.satellites + sat
                    )
                )
            }
            showNebulaToast(
                if (!planetTitle.isNullOrBlank()) "「${ast.title}」已捕获为「$planetTitle」的卫星"
                else "已转为「${ast.title}」卫星"
            )
            return
        }

        val ast = state.asteroids.firstOrNull { it.id == asteroidId && it.doneAt == null } ?: return
        val sat = SatelliteItem("sat_${UUID.randomUUID().toString().take(8)}", ast.title, planetKey, nowMs)
        _uiState.update {
            it.copy(
                selectedAsteroidId = null,
                asteroids = it.asteroids.filterNot { a -> a.id == asteroidId },
                satellites = it.satellites + sat
            )
        }
        persistCurrent()
        showNebulaToast(
            if (!planetTitle.isNullOrBlank()) "「${ast.title}」已捕获为「$planetTitle」的卫星"
            else "已转为「${ast.title}」卫星"
        )
    }

    fun runAutoSchedule(targetIds: List<String>? = null) {
        val state = _uiState.value
        val nowMs = System.currentTimeMillis()
        val dayStart = NebulaOrbitMath.dayStartMillis(state.selectedDayOffset)
        val isToday = state.selectedDayOffset == 0
        val currentAsteroids = if (state.demoSandbox != null) {
            state.demoSandbox.asteroids.filter { it.doneAt == null }
        } else {
            state.asteroids.filter { it.doneAt == null }
        }
        val pool = if (targetIds != null) {
            val wanted = targetIds.toSet()
            currentAsteroids.filter { it.id in wanted }
        } else {
            currentAsteroids
        }
        if (pool.isEmpty()) {
            showNebulaToast("外围小行星带已经清空啦", isWarn = true)
            return
        }

        val sources = activePlanetSources(state, dayStart)
        val plan = NebulaInputEngine.planAsteroidAutoSchedule(pool, sources, dayStart, nowMs, isToday)
        if (plan.scheduled.isEmpty()) {
            showNebulaToast("今日空档不足以安排所选小行星", isWarn = true)
            return
        }

        val scheduledIds = plan.scheduled.map { it.asteroidId }.toSet()
        val seq = nextSignalSeq()
        val firstAngle = NebulaOrbitMath.angleOfRatio(NebulaOrbitMath.dayRatio(plan.scheduled.first().startAt, dayStart))

        if (state.demoSandbox != null) {
            val addedPlanets = plan.scheduled.map { slot ->
                val cat = state.demoSandbox.asteroids.firstOrNull { it.id == slot.asteroidId }?.category ?: PlanetCategory.OTHER
                PlanetSource(
                    key = "demo:auto:${slot.asteroidId}",
                    title = slot.title,
                    startAt = slot.startAt,
                    endAt = slot.endAt,
                    category = cat,
                    sample = true
                )
            }
            _uiState.update {
                it.copy(
                    beltOpen = false,
                    demoSandbox = it.demoSandbox?.copy(
                        planets = it.demoSandbox.planets + addedPlanets,
                        asteroids = it.demoSandbox.asteroids.filterNot { a -> a.id in scheduledIds }
                    ),
                    sceneSignal = NebulaSceneSignal.CaptureAsteroid(seq, plan.scheduled.first().asteroidId, firstAngle)
                )
            }
            showNebulaToast("已将 ${plan.scheduled.size} 颗小行星见缝插针排入演示轨道")
            return
        }

        val addedEvents = plan.scheduled.map { slot ->
            val srcAst = state.asteroids.firstOrNull { it.id == slot.asteroidId }
            val startMin = ((slot.startAt - dayStart) / NebulaOrbitMath.MINUTE_MS).toInt().coerceIn(0, 23 * 60 + 45)
            val endMin = ((slot.endAt - dayStart) / NebulaOrbitMath.MINUTE_MS).toInt().coerceIn(startMin + 15, 23 * 60 + 55)
            ScheduleItem(
                id = "evt-${UUID.randomUUID().toString().take(8)}",
                title = slot.title,
                startMinute = startMin,
                endMinute = endMin,
                location = "见缝插针",
                tag = srcAst?.category?.label ?: "日程",
                status = if (state.selectedDayOffset < 0) EventStatus.ENDED else EventStatus.UPCOMING,
                dayOffset = state.selectedDayOffset
            )
        }
        val nextOverrides = state.categoryOverrides.toMutableMap()
        plan.scheduled.forEachIndexed { idx, slot ->
            val cat = state.asteroids.firstOrNull { it.id == slot.asteroidId }?.category
            if (cat != null && cat != PlanetCategory.OTHER) {
                nextOverrides[addedEvents[idx].id] = cat
            }
        }
        val nextEvents = (state.events + addedEvents).sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
        _uiState.update {
            it.copy(
                beltOpen = false,
                events = nextEvents,
                asteroids = it.asteroids.filterNot { a -> a.id in scheduledIds },
                categoryOverrides = nextOverrides,
                dailySummary = LocalAiEngine.buildDailySummary(nextEvents, it.todos),
                sceneSignal = NebulaSceneSignal.CaptureAsteroid(seq, plan.scheduled.first().asteroidId, firstAngle)
            )
        }
        persistCurrent()
        val remainMsg = if (plan.unscheduled.isNotEmpty()) "，另有 ${plan.unscheduled.size} 项空档不足暂留小行星带" else ""
        showNebulaToast("已将 ${addedEvents.size} 颗小行星见缝插针排入轨道$remainMsg")
    }

    fun setCategoryOverride(planetKey: String, category: PlanetCategory) {
        _uiState.update { state ->
            state.copy(categoryOverrides = state.categoryOverrides + (planetKey to category))
        }
        if (_uiState.value.demoSandbox == null) {
            persistCurrent()
        }
    }

    fun delayFocusedPlanet(minutes: Int = 30) {
        val state = _uiState.value
        val key = state.focusedPlanetKey ?: return
        if (state.demoSandbox != null) return
        val evt = state.events.firstOrNull { it.id == key } ?: return
        val dur = max(15, evt.endMinute - evt.startMinute)
        val nextStart = min(23 * 60 + 40, evt.startMinute + minutes)
        val nextEnd = min(23 * 60 + 55, nextStart + dur)
        val updated = evt.copy(startMinute = nextStart, endMinute = nextEnd, status = EventStatus.UPCOMING)
        val nextEvents = state.events.map { if (it.id == key) updated else it }
            .sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
        _uiState.update {
            it.copy(
                events = nextEvents,
                dailySummary = LocalAiEngine.buildDailySummary(nextEvents, it.todos)
            )
        }
        persistCurrent()
        showNebulaToast("「${evt.title}」已顺延至 ${ScheduleItem.formatMinute(nextStart)}")
    }

    fun cancelFocusedPlanet(key: String) {
        val state = _uiState.value
        if (state.demoSandbox != null) return
        val evt = state.events.firstOrNull { it.id == key } ?: return
        val nextEvents = state.events.filterNot { it.id == key }
        val seq = nextSignalSeq()
        _uiState.update {
            it.copy(
                events = nextEvents,
                focusedPlanetKey = null,
                dailySummary = LocalAiEngine.buildDailySummary(nextEvents, it.todos),
                sceneSignal = NebulaSceneSignal.ClearFocus(seq)
            )
        }
        persistCurrent()
        showNebulaToast("已取消「${evt.title}」")
    }

    // -------------------------------------------------------------------------
    // Legacy / Goals AI Quick Input Bar & Todo / Event helpers
    // -------------------------------------------------------------------------

    fun openComposer(prefill: String? = null) {
        _uiState.update {
            it.copy(
                fullWeekOpen = false,
                composerExpanded = true,
                aiInputText = prefill ?: it.aiInputText
            )
        }
    }

    fun closeComposer() {
        _uiState.update { it.copy(composerExpanded = false) }
    }

    fun updateAiInput(text: String) {
        _uiState.update { it.copy(aiInputText = text) }
    }

    fun submitAiCommand(rawText: String = _uiState.value.aiInputText) {
        val current = _uiState.value
        val before = AiEngineState(current.events, current.todos, current.goals)
        val result = LocalAiEngine.execute(rawText, before)

        if (result.feedback.canUndo) {
            undoSnapshot = before
        }

        val outbound = result.feedback.outboundToPcText
        val finalFeedback = if (outbound != null) {
            if (current.wanStatus == WanStatus.CONNECTED || current.wanStatus == WanStatus.RECONNECTING) {
                val sent = relay.sendChat(outbound)
                appendLocalWanMessage(sent)
                result.feedback.copy(message = "已加密发送给电脑：「$outbound」")
            } else {
                result.feedback.copy(message = "尚未连接电脑，已记录消息。点击右上角「电脑互联」输入配对码即可发送。")
            }
        } else {
            result.feedback
        }

        _uiState.update {
            it.copy(
                events = result.nextState.events,
                todos = result.nextState.todos,
                goals = result.nextState.goals,
                dailySummary = LocalAiEngine.buildDailySummary(result.nextState.events, result.nextState.todos),
                composerExpanded = false,
                aiInputText = "",
                selectedDayOffset = finalFeedback.focusDayOffset ?: it.selectedDayOffset,
                feedback = finalFeedback,
                highlightedId = finalFeedback.highlightId
            )
        }
        persistCurrent()
        scheduleTransientClears(finalFeedback.highlightId)
    }

    fun undoLastAiAction() {
        val prev = undoSnapshot ?: return
        undoSnapshot = null
        _uiState.update {
            it.copy(
                events = prev.events,
                todos = prev.todos,
                goals = prev.goals,
                dailySummary = LocalAiEngine.buildDailySummary(prev.events, prev.todos),
                feedback = AiFeedback("已撤销上一步变更。", canUndo = false),
                highlightedId = null
            )
        }
        persistCurrent()
        scheduleTransientClears(null)
    }

    fun dismissFeedback() {
        feedbackClearJob?.cancel()
        _uiState.update { it.copy(feedback = null) }
    }

    fun toggleTodo(todoId: String) {
        _uiState.update { state ->
            val nextTodos = state.todos.map { item ->
                if (item.id != todoId) item
                else {
                    val nextDone = !item.done
                    item.copy(
                        done = nextDone,
                        priorityLabel = if (nextDone) "已完成" else if (item.isHighPriority) "高优" else "今日"
                    )
                }
            }
            state.copy(
                todos = nextTodos,
                dailySummary = LocalAiEngine.buildDailySummary(state.events, nextTodos)
            )
        }
        persistCurrent()
    }

    fun markEventCompleted(eventId: String) {
        _uiState.update { state ->
            val nextEvents = state.events.map { evt ->
                if (evt.id != eventId) evt
                else evt.copy(
                    status = if (evt.status == EventStatus.ENDED) EventStatus.UPCOMING else EventStatus.ENDED,
                    tag = if (evt.status == EventStatus.ENDED) "待开始" else "已结束"
                )
            }
            state.copy(
                events = nextEvents,
                dailySummary = LocalAiEngine.buildDailySummary(nextEvents, state.todos)
            )
        }
        persistCurrent()
    }

    fun toggleGoalMilestone(goalId: String, milestoneId: String) {
        var toggledIndex = -1
        var toggledDone = false
        var isDesktopGoal = false

        _uiState.update { state ->
            val nextGoals = state.goals.map { goal ->
                if (goal.id != goalId) goal
                else {
                    val idx = goal.milestones.indexOfFirst { it.id == milestoneId }
                    if (idx >= 0) {
                        toggledIndex = idx
                        toggledDone = !goal.milestones[idx].done
                        isDesktopGoal = !goal.id.startsWith("goal-")
                    }
                    goal.copy(
                        milestones = goal.milestones.map { m ->
                            if (m.id == milestoneId) m.copy(done = !m.done) else m
                        }
                    )
                }
            }
            state.copy(goals = nextGoals)
        }
        persistCurrent()

        if (isDesktopGoal && toggledIndex >= 0 && _uiState.value.wanStatus == WanStatus.CONNECTED) {
            viewModelScope.launch {
                try {
                    val body = """{"goalId":"$goalId","stepIndex":$toggledIndex,"done":$toggledDone}"""
                    relay.requestRpc("POST", "/api/v1/goals/step", body)
                } catch (_: Exception) {
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // Cross-Network PC Interconnection
    // -------------------------------------------------------------------------

    fun openPcSheet() {
        _uiState.update { it.copy(pcSheetOpen = true, unreadPcCount = 0, incomingBanner = null) }
    }

    fun closePcSheet() {
        _uiState.update { it.copy(pcSheetOpen = false) }
    }

    fun dismissIncomingBanner() {
        bannerClearJob?.cancel()
        _uiState.update { it.copy(incomingBanner = null) }
    }

    fun connectWan(rawInput: String): String? {
        val code = WanCrypto.parsePairingInput(rawInput)
            ?: return "请输入 6–32 位字母/数字配对码，或粘贴电脑端配对链接"
        wanAutoConnect = true
        _uiState.update { it.copy(pairCode = code, wanError = null) }
        relay.connect(code)
        persistCurrent()
        return null
    }

    fun disconnectWan() {
        wanAutoConnect = false
        relay.disconnect()
        _uiState.update { it.copy(wanStatus = WanStatus.DISABLED, wanError = null) }
        persistCurrent()
    }

    fun sendMessageToPc(text: String) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return
        val sent = relay.sendChat(trimmed)
        appendLocalWanMessage(sent)
    }

    fun syncFromDesktop(silent: Boolean = false) {
        if (_uiState.value.wanStatus != WanStatus.CONNECTED) {
            if (!silent) {
                _uiState.update { it.copy(wanError = "请先连接到电脑配对码再拉取数据") }
            }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(pcSyncBusy = true) }
            try {
                val (status, body) = relay.requestRpc("GET", "/api/v1/snapshot")
                if (status != 200) {
                    if (!silent) _uiState.update { it.copy(wanError = "同步失败 ($status)") }
                    return@launch
                }
                val root = json.parseToJsonElement(body).jsonObject
                val zone = ZoneId.systemDefault()
                val today = LocalDate.now(zone)

                val weekDays = SampleScheduleData.weekDays(today)
                val minWeekOffset = ChronoUnit.DAYS.between(today, weekDays.first()).toInt()
                val maxWeekOffset = ChronoUnit.DAYS.between(today, weekDays.last()).toInt()

                val desktopEvents = root["events"]?.jsonArray?.mapNotNull { el ->
                    val obj = el.jsonObject
                    val eventId = obj["eventId"]?.jsonPrimitive?.content ?: return@mapNotNull null
                    val title = obj["title"]?.jsonPrimitive?.content ?: return@mapNotNull null
                    val startAt = obj["startAt"]?.jsonPrimitive?.longOrNull ?: return@mapNotNull null
                    val endAt = obj["endAt"]?.jsonPrimitive?.longOrNull ?: (startAt + 3600_000L)
                    val startZdt = Instant.ofEpochMilli(startAt).atZone(zone)
                    val endZdt = Instant.ofEpochMilli(endAt).atZone(zone)
                    val dayOffset = ChronoUnit.DAYS.between(today, startZdt.toLocalDate()).toInt()
                    if (dayOffset !in minWeekOffset..maxWeekOffset) return@mapNotNull null
                    val nowMs = System.currentTimeMillis()
                    val evStatus = when {
                        endAt <= nowMs -> EventStatus.ENDED
                        startAt <= nowMs -> EventStatus.ACTIVE
                        else -> EventStatus.UPCOMING
                    }
                    ScheduleItem(
                        id = eventId,
                        title = title,
                        startMinute = startZdt.hour * 60 + startZdt.minute,
                        endMinute = maxOf(startZdt.hour * 60 + startZdt.minute + 15, endZdt.hour * 60 + endZdt.minute),
                        location = obj["location"]?.jsonPrimitive?.content ?: "电脑同步",
                        tag = "电脑端",
                        status = evStatus,
                        dayOffset = dayOffset,
                        fromDesktop = true
                    )
                }.orEmpty()

                val desktopGoals = root["goals"]?.jsonArray?.mapNotNull { el ->
                    val obj = el.jsonObject
                    val goalId = obj["goalId"]?.jsonPrimitive?.content ?: return@mapNotNull null
                    val title = obj["title"]?.jsonPrimitive?.content ?: return@mapNotNull null
                    val stepsArr = obj["steps"]?.jsonArray
                    val milestones = if (stepsArr != null && stepsArr.isNotEmpty()) {
                        stepsArr.mapIndexedNotNull { idx, stepEl ->
                            val sObj = stepEl.jsonObject
                            val sTitle = sObj["title"]?.jsonPrimitive?.content ?: return@mapIndexedNotNull null
                            val sDone = sObj["done"]?.jsonPrimitive?.booleanOrNull ?: false
                            GoalMilestone("$goalId-s$idx", sTitle, sDone)
                        }
                    } else {
                        listOf(GoalMilestone("$goalId-s0", obj["nextStep"]?.jsonPrimitive?.content ?: "按计划推进"))
                    }
                    GoalItem(
                        id = goalId,
                        title = title,
                        categoryLabel = "电脑同步",
                        cycleLabel = obj["cadence"]?.jsonPrimitive?.content ?: "跟进中",
                        milestones = milestones
                    )
                }.orEmpty()

                _uiState.update { state ->
                    val mergedEvents = (state.events.filterNot { it.fromDesktop } + desktopEvents)
                        .sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
                    val mergedGoals = (desktopGoals + state.goals.filter { g -> desktopGoals.none { it.id == g.id } })
                    state.copy(
                        events = mergedEvents,
                        goals = mergedGoals,
                        dailySummary = LocalAiEngine.buildDailySummary(mergedEvents, state.todos),
                        feedback = if (!silent) {
                            AiFeedback("已从电脑同步 ${desktopEvents.size} 条近期日程与 ${desktopGoals.size} 个目标。")
                        } else {
                            state.feedback
                        }
                    )
                }
                if (!silent) {
                    showNebulaToast("已从电脑同步 ${desktopEvents.size} 条日程与 ${desktopGoals.size} 个目标")
                }
                persistCurrent()
            } catch (_: Exception) {
                if (!silent) {
                    _uiState.update { it.copy(wanError = "拉取电脑数据超时，请确认电脑端已开启跨网互联") }
                }
            } finally {
                _uiState.update { it.copy(pcSyncBusy = false) }
            }
        }
    }

    private fun onRemoteChatReceived(msg: WanChatMsg) {
        _uiState.update { state ->
            if (state.wanMessages.any { it.msgId == msg.msgId }) return@update state
            val nextMsgs = (state.wanMessages + msg).takeLast(100)
            state.copy(
                wanMessages = nextMsgs,
                unreadPcCount = if (state.pcSheetOpen) 0 else state.unreadPcCount + 1,
                incomingBanner = if (state.pcSheetOpen) null else msg
            )
        }
        persistCurrent()
        bannerClearJob?.cancel()
        bannerClearJob = viewModelScope.launch {
            delay(5000)
            _uiState.update { it.copy(incomingBanner = null) }
        }
    }

    private fun onChatAcked(msgId: String) {
        _uiState.update { state ->
            state.copy(
                wanMessages = state.wanMessages.map {
                    if (it.msgId == msgId) it.copy(delivered = true) else it
                }
            )
        }
        persistCurrent()
    }

    private fun appendLocalWanMessage(msg: WanChatMsg) {
        _uiState.update { state ->
            state.copy(wanMessages = (state.wanMessages + msg).takeLast(100))
        }
        persistCurrent()
    }

    private fun scheduleTransientClears(highlightId: String?) {
        feedbackClearJob?.cancel()
        feedbackClearJob = viewModelScope.launch {
            delay(6500)
            _uiState.update { it.copy(feedback = null) }
        }
        highlightClearJob?.cancel()
        if (highlightId != null) {
            highlightClearJob = viewModelScope.launch {
                delay(1800)
                _uiState.update { it.copy(highlightedId = null) }
            }
        }
    }

    private fun persistCurrent() {
        val s = _uiState.value
        viewModelScope.launch {
            store.save(
                PersistedScheduleState(
                    events = s.events,
                    todos = s.todos,
                    goals = s.goals,
                    wanMessages = s.wanMessages,
                    pairCode = s.pairCode,
                    deviceName = relay.deviceName,
                    wanAutoConnect = wanAutoConnect,
                    satellites = s.satellites,
                    asteroids = s.asteroids,
                    categoryOverrides = s.categoryOverrides,
                    nebulaSeeded = true
                )
            )
        }
    }

    override fun onCleared() {
        relay.disconnect()
        super.onCleared()
    }
}
