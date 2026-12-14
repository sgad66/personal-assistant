package com.personalassistant.mobile.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.personalassistant.mobile.data.LocalStore
import com.personalassistant.mobile.domain.AiEngineState
import com.personalassistant.mobile.domain.LocalAiEngine
import com.personalassistant.mobile.model.AiFeedback
import com.personalassistant.mobile.model.EventStatus
import com.personalassistant.mobile.model.GoalItem
import com.personalassistant.mobile.model.GoalMilestone
import com.personalassistant.mobile.model.MainTab
import com.personalassistant.mobile.model.PersistedScheduleState
import com.personalassistant.mobile.model.SampleScheduleData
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

data class MainUiState(
    val activeTab: MainTab = MainTab.TODAY,
    val events: List<ScheduleItem> = SampleScheduleData.initialEvents(),
    val todos: List<TodoItem> = SampleScheduleData.initialTodos(),
    val goals: List<GoalItem> = SampleScheduleData.initialGoals(),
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
    private var feedbackClearJob: Job? = null
    private var highlightClearJob: Job? = null
    private var bannerClearJob: Job? = null
    private var wanAutoConnect = false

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

    fun selectTab(tab: MainTab) {
        _uiState.update { it.copy(activeTab = tab) }
    }

    fun setWeekViewMode(mode: WeekViewMode) {
        _uiState.update { it.copy(weekViewMode = mode) }
    }

    fun selectDayOffset(dayOffset: Int) {
        _uiState.update { it.copy(selectedDayOffset = dayOffset) }
    }

    fun openFullWeek() {
        _uiState.update { it.copy(fullWeekOpen = true, composerExpanded = false) }
    }

    fun closeFullWeek() {
        _uiState.update { it.copy(fullWeekOpen = false) }
    }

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
                persistCurrent()
            } catch (e: Exception) {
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
                    wanAutoConnect = wanAutoConnect
                )
            )
        }
    }

    override fun onCleared() {
        relay.disconnect()
        super.onCleared()
    }
}
