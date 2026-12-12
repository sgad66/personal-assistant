package com.personalassistant.mobile.data

import android.content.Context
import android.os.Build
import com.personalassistant.mobile.capture.LocalScheduleParser
import com.personalassistant.mobile.context.ContextTriggerParser
import com.personalassistant.mobile.context.ContextTriggerStore
import com.personalassistant.mobile.reminder.ReminderScheduler
import com.personalassistant.mobile.web.OpenWebIntent
import com.personalassistant.mobile.web.WebRules
import com.personalassistant.mobile.web.WebSearchClient
import com.personalassistant.mobile.widget.TimeWaterlineWidget
import kotlinx.coroutines.withContext
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import java.util.UUID

enum class ConnectionStatus { Unpaired, Standalone, Online, Offline }

data class AppUiState(
    val conn: ConnectionStatus = ConnectionStatus.Unpaired,
    val pairing: PairingConfig = PairingConfig(),
    val snapshot: Snapshot = Snapshot(),
    val outbox: List<OutboxItem> = emptyList(),
    val sending: Boolean = false,
    val lastTurn: ConversationTurn? = null,
    val conversationState: String = "idle",
    val lastError: String? = null,
    val statusNotice: String? = null,
    val lastSyncAt: Long = 0L
)

class Repository(private val context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val pairingStore = PairingStore(context)
    private val cacheStore = CacheStore(context)
    private val apiClient = ApiClient()
    private val syncMutex = Mutex()

    private val _state = MutableStateFlow(AppUiState())
    val state: StateFlow<AppUiState> = _state.asStateFlow()

    private val _pendingOpenUrl = MutableStateFlow<String?>(null)
    val pendingOpenUrl: StateFlow<String?> = _pendingOpenUrl.asStateFlow()

    val hapticsEnabled: Flow<Boolean> = pairingStore.hapticsEnabledFlow
    val standaloneMode: Flow<Boolean> = pairingStore.standaloneModeFlow
    val screenshotWatchEnabled: Flow<Boolean> = pairingStore.screenshotWatchEnabledFlow
    val contextMonitorEnabled: Flow<Boolean> = pairingStore.contextMonitorEnabledFlow
    val webSearchEnabled: Flow<Boolean> = pairingStore.webSearchEnabledFlow
    val flipFocusEnabled: Flow<Boolean> = pairingStore.flipFocusEnabledFlow
    val deadlineIntervalHours: Flow<Int> = pairingStore.deadlineIntervalHoursFlow
    val deadlineReminderTime: Flow<String> = pairingStore.deadlineReminderTimeFlow

    fun consumeOpenUrl() {
        _pendingOpenUrl.value = null
    }

    suspend fun setHapticsEnabled(enabled: Boolean) {
        pairingStore.setHapticsEnabled(enabled)
    }

    suspend fun setScreenshotWatchEnabled(enabled: Boolean) {
        pairingStore.setScreenshotWatchEnabled(enabled)
    }

    suspend fun setContextMonitorEnabled(enabled: Boolean) {
        pairingStore.setContextMonitorEnabled(enabled)
    }

    suspend fun setWebSearchEnabled(enabled: Boolean) {
        pairingStore.setWebSearchEnabled(enabled)
    }

    suspend fun setFlipFocusEnabled(enabled: Boolean) {
        pairingStore.setFlipFocusEnabled(enabled)
    }

    suspend fun updateDeadlineReminderDefaults(intervalHours: Int, dailyTime: String): Result<Unit> {
        val clamped = intervalHours.coerceIn(1, 168)
        pairingStore.setDeadlineDefaults(clamped, dailyTime)
        ReminderScheduler.saveDeadlineDefaults(context, clamped, dailyTime)
        val snap = _state.value.snapshot
        val updatedSnap = snap.copy(
            proactiveSettings = ProactiveSettingsDto(
                deadlineReminderIntervalHours = clamped,
                deadlineReminderTime = dailyTime
            )
        )
        cacheStore.saveSnapshot(updatedSnap)
        ReminderScheduler.rescheduleAll(context, updatedSnap.events, clamped, dailyTime)
        _state.update { it.copy(snapshot = updatedSnap) }

        val cfg = _state.value.pairing
        if (!cfg.isPaired || _state.value.conn != ConnectionStatus.Online) {
            return Result.success(Unit)
        }
        return try {
            apiClient.updateProactiveSettings(cfg, clamped, dailyTime)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun enterStandaloneMode() {
        pairingStore.setStandaloneMode(true)
        _state.update { cur ->
            cur.copy(
                conn = if (cur.pairing.isPaired) cur.conn else ConnectionStatus.Standalone,
                lastError = null
            )
        }
    }

    fun reloadLocalSnapshot() {
        val snap = cacheStore.loadSnapshot()
        _state.update { it.copy(snapshot = snap) }
        TimeWaterlineWidget.updateAll(context)
    }

    private var pollJob: Job? = null
    private var foreground = false

    init {
        scope.launch {
            val cachedSnapshot = cacheStore.loadSnapshot()
            val cachedOutbox = cacheStore.loadOutbox()
            val pairing = pairingStore.current()
            val standalone = pairingStore.standaloneModeFlow.first()
            _state.update {
                it.copy(
                    conn = when {
                        pairing.isPaired -> ConnectionStatus.Offline
                        standalone -> ConnectionStatus.Standalone
                        else -> ConnectionStatus.Unpaired
                    },
                    pairing = pairing,
                    snapshot = cachedSnapshot,
                    outbox = cachedOutbox,
                    lastSyncAt = pairing.lastSyncAt
                )
            }
            if (pairing.isPaired) {
                syncOnce(forceSnapshot = true)
            }
            TimeWaterlineWidget.updateAll(context)
        }
    }

    fun setForeground(active: Boolean) {
        foreground = active
        if (active) {
            startPolling()
        } else {
            pollJob?.cancel()
            pollJob = null
        }
    }

    private fun startPolling() {
        pollJob?.cancel()
        pollJob = scope.launch {
            while (isActive && foreground) {
                val cfg = _state.value.pairing
                if (cfg.isPaired) {
                    syncOnce(forceSnapshot = false)
                }
                delay(3_000L)
            }
        }
    }

    suspend fun pair(hosts: List<String>, port: Int, code: String, desktopNameHint: String): Result<Unit> {
        return try {
            val deviceId = pairingStore.ensureDeviceId()
            val (_, health) = apiClient.checkHealth(hosts, port)
            if (!health.pairingAvailable) {
                return Result.failure(ApiErrorException("电脑端未开启配对窗口，请在设置中点击「添加手机」"))
            }
            val deviceName = Build.MODEL.orEmpty().ifBlank { "Android 手机" }
            val resp = apiClient.pairComplete(hosts, port, code, deviceId, deviceName)
            pairingStore.savePaired(
                deviceId = resp.deviceId,
                deviceSecret = resp.deviceSecret,
                hosts = hosts,
                port = port,
                desktopName = desktopNameHint.ifBlank { "电脑" }
            )
            val updated = pairingStore.current()
            _state.update {
                it.copy(
                    conn = ConnectionStatus.Online,
                    pairing = updated,
                    lastError = null,
                    statusNotice = null
                )
            }
            syncOnce(forceSnapshot = true)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun unpair() {
        pairingStore.clearPairing()
        val nextCfg = pairingStore.current()
        cacheStore.saveSnapshot(Snapshot())
        cacheStore.saveOutbox(emptyList())
        ReminderScheduler.rescheduleAll(context, emptyList())
        _state.update {
            AppUiState(
                conn = ConnectionStatus.Unpaired,
                pairing = nextCfg
            )
        }
    }

    suspend fun syncOnce(forceSnapshot: Boolean = false) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) return
        syncMutex.withLock {
            try {
                val rev = apiClient.fetchRevision(cfg)
                val cur = _state.value
                val shouldFetchSnapshot = forceSnapshot || cur.conn != ConnectionStatus.Online || rev.revision != cur.snapshot.revision
                if (cur.outbox.isNotEmpty()) {
                    flushOutbox(cfg)
                }
                val snap = if (shouldFetchSnapshot || cur.outbox.isNotEmpty()) {
                    apiClient.fetchSnapshot(cfg).also {
                        cacheStore.saveSnapshot(it)
                        pairingStore.setDeadlineDefaults(
                            it.proactiveSettings.deadlineReminderIntervalHours,
                            it.proactiveSettings.deadlineReminderTime
                        )
                        ReminderScheduler.rescheduleAll(
                            context,
                            it.events,
                            it.proactiveSettings.deadlineReminderIntervalHours,
                            it.proactiveSettings.deadlineReminderTime
                        )
                        TimeWaterlineWidget.updateAll(context)
                    }
                } else {
                    cur.snapshot
                }
                val now = System.currentTimeMillis()
                pairingStore.updateLastSync(now)
                _state.update {
                    it.copy(
                        conn = ConnectionStatus.Online,
                        snapshot = snap,
                        lastSyncAt = now,
                        lastError = null
                    )
                }
            } catch (_: ApiUnauthorizedException) {
                handleUnauthorized()
            } catch (_: IOException) {
                _state.update {
                    if (it.pairing.isPaired) it.copy(conn = ConnectionStatus.Offline) else it
                }
            } catch (e: Exception) {
                _state.update { it.copy(lastError = e.message) }
            }
        }
    }

    private suspend fun flushOutbox(cfg: PairingConfig) {
        var remaining = _state.value.outbox
        while (remaining.isNotEmpty()) {
            val head = remaining.first()
            val turn = apiClient.submitAgent(cfg, head.clientMessageId, head.text)
            remaining = remaining.drop(1)
            cacheStore.saveOutbox(remaining)
            _state.update {
                it.copy(
                    outbox = remaining,
                    lastTurn = turn,
                    conversationState = turn.state,
                    statusNotice = "离线消息已同步"
                )
            }
        }
    }

    private suspend fun handleUnauthorized() {
        pairingStore.clearPairing()
        val fresh = pairingStore.current()
        _state.update {
            it.copy(
                conn = ConnectionStatus.Unpaired,
                pairing = fresh,
                lastError = "此设备已被电脑端解绑，请重新扫码配对"
            )
        }
    }

    suspend fun sendChat(text: String?, attachments: List<MobileAttachmentPayload> = emptyList()): Result<String?> {
        val trimmed = text?.trim().orEmpty()
        if (trimmed.isEmpty() && attachments.isEmpty()) {
            return Result.success(null)
        }
        val cur = _state.value
        val cfg = cur.pairing
        val openIntent = if (attachments.isEmpty()) WebRules.detectOpenWebIntent(trimmed) else null
        if (openIntent != null) {
            return handleLocalOpenWeb(trimmed, openIntent)
        }
        if (!cfg.isPaired) {
            if (cur.conn != ConnectionStatus.Standalone) {
                return Result.failure(ApiErrorException("请先配对电脑或切换到独立模式"))
            }
            if (attachments.isNotEmpty()) {
                return Result.failure(ApiErrorException("请连接电脑后发送对话附件"))
            }
            return handleStandaloneChat(trimmed)
        }

        if (cur.conn != ConnectionStatus.Online) {
            if (attachments.isNotEmpty()) {
                return Result.failure(ApiErrorException("离线时只能发送文字，图片和语音需要连上电脑"))
            }
            enqueueOutbox(trimmed)
            return Result.success("已存起来，连上电脑后自动发送")
        }

        _state.update { it.copy(sending = true, lastError = null) }
        return try {
            val turn = if (cur.conversationState == "clarifying" && attachments.isEmpty() && trimmed.isNotEmpty()) {
                val cmd = buildJsonObject {
                    put("kind", "supplement")
                    put("text", trimmed)
                }
                apiClient.resolveAgent(cfg, cmd)
            } else {
                val clientId = "mob_${UUID.randomUUID()}"
                apiClient.submitAgent(cfg, clientId, trimmed.ifEmpty { null }, attachments)
            }
            val snap = apiClient.fetchSnapshot(cfg)
            cacheStore.saveSnapshot(snap)
            ReminderScheduler.rescheduleAll(context, snap.events)
            TimeWaterlineWidget.updateAll(context)
            _state.update {
                it.copy(
                    conn = ConnectionStatus.Online,
                    sending = false,
                    snapshot = snap,
                    lastTurn = turn,
                    conversationState = turn.state,
                    lastSyncAt = System.currentTimeMillis()
                )
            }
            Result.success(null)
        } catch (_: ApiUnauthorizedException) {
            _state.update { it.copy(sending = false) }
            handleUnauthorized()
            Result.failure(ApiUnauthorizedException())
        } catch (_: IOException) {
            _state.update { it.copy(sending = false, conn = ConnectionStatus.Offline) }
            if (attachments.isEmpty() && trimmed.isNotEmpty()) {
                enqueueOutbox(trimmed)
                Result.success("已存起来，连上电脑后自动发送")
            } else {
                Result.failure(ApiErrorException("连不上电脑，请稍后再试"))
            }
        } catch (e: Exception) {
            _state.update { it.copy(sending = false, lastError = e.message) }
            Result.failure(e)
        }
    }

    private fun enqueueOutbox(text: String) {
        val item = OutboxItem(
            clientMessageId = "mob_${UUID.randomUUID()}",
            text = text,
            createdAt = System.currentTimeMillis()
        )
        val next = _state.value.outbox + item
        cacheStore.saveOutbox(next)
        _state.update {
            it.copy(
                outbox = next,
                statusNotice = "已存起来，连上电脑后自动发送"
            )
        }
    }

    suspend fun resolveCommand(kind: String, selectedIndexes: List<Int> = emptyList(), choice: String? = null) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) return
        val cmd = buildJsonObject {
            put("kind", kind)
            if (kind == "confirm_candidates") {
                put("selectedIndexes", JsonArray(selectedIndexes.map { JsonPrimitive(it) }))
            }
            if (kind == "conflict_decision" && choice != null) {
                put("choice", choice)
            }
        }
        _state.update { it.copy(sending = true, lastError = null) }
        try {
            val turn = apiClient.resolveAgent(cfg, cmd)
            val snap = apiClient.fetchSnapshot(cfg)
            cacheStore.saveSnapshot(snap)
            ReminderScheduler.rescheduleAll(context, snap.events)
            TimeWaterlineWidget.updateAll(context)
            _state.update {
                it.copy(
                    sending = false,
                    snapshot = snap,
                    lastTurn = turn,
                    conversationState = turn.state,
                    lastSyncAt = System.currentTimeMillis()
                )
            }
        } catch (_: ApiUnauthorizedException) {
            _state.update { it.copy(sending = false) }
            handleUnauthorized()
        } catch (e: Exception) {
            _state.update { it.copy(sending = false, lastError = e.message ?: "操作失败") }
        }
    }

    suspend fun deleteMessage(messageId: String) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val nextMsgs = snap.messages.filterNot { it.messageId == messageId }
            val nextSnap = snap.copy(messages = nextMsgs)
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return
        }
        try {
            apiClient.deleteMessage(cfg, messageId)
            val snap = apiClient.fetchSnapshot(cfg)
            cacheStore.saveSnapshot(snap)
            _state.update {
                it.copy(
                    snapshot = snap,
                    lastTurn = null,
                    conversationState = "idle"
                )
            }
        } catch (e: Exception) {
            _state.update { it.copy(lastError = e.message ?: "删除失败") }
        }
    }

    suspend fun createEvent(
        title: String,
        startAt: Long,
        endAt: Long,
        location: String?,
        note: String?,
        isDeadlineOnly: Boolean = false,
        deadlineAt: Long? = null,
        deadlineReminderIntervalHours: Int? = null
    ): Result<EventMutationOutcome> {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val conflicts = snap.events
                .filter { startAt < it.endAt && endAt > it.startAt }
                .map { ConflictItemDto(it.eventId, it.title, it.startAt, it.endAt) }
            val eventId = "loc_${UUID.randomUUID().toString().take(8)}"
            val created = ScheduleEvent(
                eventId = eventId,
                title = title,
                startAt = startAt,
                endAt = endAt,
                location = location,
                note = note,
                hasConflict = conflicts.isNotEmpty(),
                isDeadlineOnly = isDeadlineOnly,
                deadlineAt = if (isDeadlineOnly) (deadlineAt ?: endAt) else null,
                deadlineReminderIntervalHours = if (isDeadlineOnly) deadlineReminderIntervalHours else null
            )
            val nextEvents = (snap.events + created).sortedBy { it.startAt }
            val nextSnap = snap.copy(events = nextEvents)
            cacheStore.saveSnapshot(nextSnap)
            ReminderScheduler.rescheduleAll(context, nextEvents)
            TimeWaterlineWidget.updateAll(context)
            _state.update { it.copy(snapshot = nextSnap) }
            return Result.success(EventMutationOutcome(eventId = eventId, conflicts = conflicts))
        }
        return try {
            val outcome = apiClient.createEvent(
                config = cfg,
                title = title,
                startAt = startAt,
                endAt = endAt,
                location = location,
                note = note,
                isDeadlineOnly = isDeadlineOnly,
                deadlineAt = deadlineAt,
                deadlineReminderIntervalHours = deadlineReminderIntervalHours
            )
            syncOnce(forceSnapshot = true)
            Result.success(outcome)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun updateEvent(
        eventId: String,
        title: String,
        startAt: Long,
        endAt: Long,
        location: String,
        note: String,
        isDeadlineOnly: Boolean? = null,
        deadlineAt: Long? = null,
        deadlineReminderIntervalHours: Int? = null,
        includeDeadlineInterval: Boolean = false
    ): Result<EventMutationOutcome> {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val conflicts = snap.events
                .filter { it.eventId != eventId && startAt < it.endAt && endAt > it.startAt }
                .map { ConflictItemDto(it.eventId, it.title, it.startAt, it.endAt) }
            val nextEvents = snap.events.map {
                if (it.eventId == eventId) {
                    val nextDl = isDeadlineOnly ?: it.isDeadlineOnly
                    it.copy(
                        title = title,
                        startAt = startAt,
                        endAt = endAt,
                        location = location.ifBlank { null },
                        note = note.ifBlank { null },
                        hasConflict = conflicts.isNotEmpty(),
                        isDeadlineOnly = nextDl,
                        deadlineAt = if (nextDl) (deadlineAt ?: it.deadlineAt ?: endAt) else null,
                        deadlineReminderIntervalHours = when {
                            !nextDl -> null
                            includeDeadlineInterval -> deadlineReminderIntervalHours
                            else -> it.deadlineReminderIntervalHours
                        }
                    )
                } else it
            }.sortedBy { it.startAt }
            val nextSnap = snap.copy(events = nextEvents)
            cacheStore.saveSnapshot(nextSnap)
            ReminderScheduler.rescheduleAll(context, nextEvents)
            TimeWaterlineWidget.updateAll(context)
            _state.update { it.copy(snapshot = nextSnap) }
            return Result.success(EventMutationOutcome(eventId = eventId, conflicts = conflicts))
        }
        return try {
            val outcome = apiClient.updateEvent(
                config = cfg,
                eventId = eventId,
                title = title,
                startAt = startAt,
                endAt = endAt,
                location = location,
                note = note,
                isDeadlineOnly = isDeadlineOnly,
                deadlineAt = deadlineAt,
                deadlineReminderIntervalHours = deadlineReminderIntervalHours,
                includeDeadlineInterval = includeDeadlineInterval
            )
            syncOnce(forceSnapshot = true)
            Result.success(outcome)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun cancelEvent(eventId: String): Result<Unit> {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val nextEvents = snap.events.filterNot { it.eventId == eventId }
            val nextSnap = snap.copy(events = nextEvents)
            cacheStore.saveSnapshot(nextSnap)
            ReminderScheduler.rescheduleAll(context, nextEvents)
            TimeWaterlineWidget.updateAll(context)
            _state.update { it.copy(snapshot = nextSnap) }
            return Result.success(Unit)
        }
        return try {
            apiClient.cancelEvent(cfg, eventId)
            syncOnce(forceSnapshot = true)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun createGoal(
        title: String,
        instruction: String,
        cadence: String,
        hour: Int,
        minute: Int,
        weekday: Int,
        intervalMinutes: Int
    ): Result<Unit> {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val created = GoalView(
                goalId = "g_${UUID.randomUUID().toString().take(8)}",
                title = title,
                instruction = instruction,
                cadence = cadence,
                hour = hour,
                minute = minute,
                weekday = weekday,
                intervalMinutes = intervalMinutes,
                status = "active"
            )
            val nextSnap = snap.copy(goals = listOf(created) + snap.goals)
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return Result.success(Unit)
        }
        return try {
            apiClient.createGoal(cfg, title, instruction, cadence, hour, minute, weekday, intervalMinutes)
            syncOnce(forceSnapshot = true)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun setGoalStatus(goalId: String, action: String) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val nextStatus = when (action) {
                "pause" -> "paused"
                "resume" -> "active"
                "complete" -> "completed"
                else -> "active"
            }
            val nextSnap = snap.copy(
                goals = snap.goals.map {
                    if (it.goalId == goalId) {
                        it.copy(
                            status = nextStatus,
                            progress = if (nextStatus == "completed") 100 else it.progress
                        )
                    } else it
                }
            )
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return
        }
        try {
            apiClient.setGoalStatus(cfg, goalId, action)
            syncOnce(forceSnapshot = true)
        } catch (e: Exception) {
            _state.update { it.copy(lastError = e.message) }
        }
    }

    suspend fun deleteGoal(goalId: String) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val nextSnap = snap.copy(goals = snap.goals.filterNot { it.goalId == goalId })
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return
        }
        try {
            apiClient.deleteGoal(cfg, goalId)
            syncOnce(forceSnapshot = true)
        } catch (e: Exception) {
            _state.update { it.copy(lastError = e.message) }
        }
    }

    suspend fun runGoal(goalId: String) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val nextSnap = snap.copy(
                goals = snap.goals.map {
                    if (it.goalId == goalId) {
                        val nextProg = (it.progress + 10).coerceAtMost(100)
                        it.copy(
                            progress = nextProg,
                            runCount = it.runCount + 1,
                            lastRunAt = System.currentTimeMillis(),
                            status = if (nextProg >= 100) "completed" else it.status
                        )
                    } else it
                }
            )
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return
        }
        _state.update { it.copy(sending = true) }
        try {
            apiClient.runGoal(cfg, goalId)
            syncOnce(forceSnapshot = true)
            _state.update { it.copy(sending = false) }
        } catch (e: Exception) {
            _state.update { it.copy(sending = false, lastError = e.message) }
        }
    }

    suspend fun createMemory(content: String, kind: String) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val now = System.currentTimeMillis()
            val snap = _state.value.snapshot
            val created = MemoryView(
                memoryId = "mem_${UUID.randomUUID().toString().take(8)}",
                content = content,
                kind = kind,
                source = "user",
                confidence = 1.0,
                pinned = false,
                createdAt = now,
                updatedAt = now
            )
            val nextSnap = snap.copy(memories = listOf(created) + snap.memories)
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return
        }
        try {
            apiClient.createMemory(cfg, content, kind)
            syncOnce(forceSnapshot = true)
        } catch (e: Exception) {
            _state.update { it.copy(lastError = e.message) }
        }
    }

    suspend fun toggleMemoryPin(memoryId: String, pinned: Boolean) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val nextSnap = snap.copy(
                memories = snap.memories.map {
                    if (it.memoryId == memoryId) it.copy(pinned = pinned, updatedAt = System.currentTimeMillis()) else it
                }
            )
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return
        }
        try {
            apiClient.updateMemory(cfg, memoryId, pinned)
            syncOnce(forceSnapshot = true)
        } catch (e: Exception) {
            _state.update { it.copy(lastError = e.message) }
        }
    }

    suspend fun deleteMemory(memoryId: String) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired) {
            val snap = _state.value.snapshot
            val nextSnap = snap.copy(memories = snap.memories.filterNot { it.memoryId == memoryId })
            cacheStore.saveSnapshot(nextSnap)
            _state.update { it.copy(snapshot = nextSnap) }
            return
        }
        try {
            apiClient.deleteMemory(cfg, memoryId)
            syncOnce(forceSnapshot = true)
        } catch (e: Exception) {
            _state.update { it.copy(lastError = e.message) }
        }
    }

    private fun handleLocalOpenWeb(text: String, intent: OpenWebIntent): Result<String?> {
        val now = System.currentTimeMillis()
        val cur = _state.value
        val userMsg = ConversationMessageDto(
            messageId = "u_${UUID.randomUUID().toString().take(8)}",
            role = "user",
            content = text,
            modality = "text",
            createdAt = now
        )
        val botMsg = ConversationMessageDto(
            messageId = "a_${UUID.randomUUID().toString().take(8)}",
            role = "assistant",
            content = "已为你调用系统浏览器打开「${intent.label}」：\n${intent.url}",
            modality = "text",
            createdAt = now + 10L
        )
        val nextSnap = cur.snapshot.copy(
            messages = cur.snapshot.messages + userMsg + botMsg
        )
        cacheStore.saveSnapshot(nextSnap)
        _pendingOpenUrl.value = intent.url
        _state.update { it.copy(snapshot = nextSnap, lastError = null) }
        return Result.success(null)
    }

    private suspend fun handleStandaloneChat(text: String): Result<String?> {
        val now = System.currentTimeMillis()
        val cur = _state.value
        val userMsg = ConversationMessageDto(
            messageId = "u_${UUID.randomUUID().toString().take(8)}",
            role = "user",
            content = text,
            modality = "text",
            createdAt = now
        )

        val ctxTrigger = ContextTriggerParser.parse(text, now)
        val parsedSchedule = if (ctxTrigger == null) {
            LocalScheduleParser.parse(text, cur.snapshot.events, now)
        } else null

        var nextEvents = cur.snapshot.events
        val webEnabled = pairingStore.webSearchEnabledFlow.first()
        val urls = WebRules.extractHttpUrls(text)
        val searchTrigger = if (ctxTrigger == null && parsedSchedule == null && urls.isEmpty() && webEnabled) {
            WebRules.shouldTriggerWebSearch(text)
        } else {
            false to ""
        }

        val replyText = when {
            ctxTrigger != null -> {
                ContextTriggerStore(context).addTrigger(ctxTrigger)
                "已为你设好情境提醒：在触发「${ctxTrigger.placeLabel}」条件时提醒你「${ctxTrigger.reminderText}」。"
            }
            parsedSchedule != null -> {
                val created = ScheduleEvent(
                    eventId = "loc_${UUID.randomUUID().toString().take(8)}",
                    title = parsedSchedule.title,
                    startAt = parsedSchedule.startAt,
                    endAt = parsedSchedule.endAt,
                    location = parsedSchedule.location,
                    note = parsedSchedule.note,
                    isDeadlineOnly = parsedSchedule.isDeadlineOnly,
                    deadlineAt = parsedSchedule.deadlineAt
                )
                nextEvents = (cur.snapshot.events + created).sortedBy { it.startAt }
                ReminderScheduler.rescheduleAll(context, nextEvents)
                if (parsedSchedule.isDeadlineOnly) {
                    "已为你记好截止事项「${created.title}」，将按设定频率每天定时提醒直到截止。"
                } else {
                    val conflictDesc = parsedSchedule.conflictHint?.let { "（$it）" } ?: ""
                    "已在本地帮你记好日程「${created.title}」$conflictDesc，开始前 10 分钟会提醒你。"
                }
            }
            urls.isNotEmpty() && webEnabled -> {
                _state.update { it.copy(sending = true, lastError = null) }
                val snap = withContext(Dispatchers.IO) { WebSearchClient.fetchPage(urls.first()) }
                _state.update { it.copy(sending = false) }
                if (snap != null) {
                    "已读取网页「${snap.title}」正文摘要：\n${snap.excerpt.take(420)}\n\n原链接：${snap.url}"
                } else {
                    "该网页暂时无法直接抓取正文，你可以点击下方按钮用浏览器直接打开查看：\n${urls.first()}"
                }
            }
            searchTrigger.first -> {
                val query = searchTrigger.second
                _state.update { it.copy(sending = true, lastError = null) }
                val results = withContext(Dispatchers.IO) { WebSearchClient.search(query, 5) }
                _state.update { it.copy(sending = false) }
                if (results.isNotEmpty()) {
                    val lines = results.mapIndexed { idx, item ->
                        val snip = if (item.snippet.isNotBlank()) "\n${item.snippet}" else ""
                        "${idx + 1}. ${item.title}$snip\n${item.url}"
                    }
                    "已为你实时联网检索「$query」，找到以下最新线索：\n\n${lines.joinToString("\n\n")}\n\n点下方「打开网页」按钮可直接在浏览器查看详情。"
                } else {
                    val encoded = URLEncoder.encode(query, StandardCharsets.UTF_8.name())
                    val fallbackUrl = "https://cn.bing.com/search?q=$encoded"
                    "当前网络环境暂时未能直接抓取检索摘要，我已为你生成必应实时搜索直达链接，点击下方按钮即可在浏览器打开查看：\n$fallbackUrl"
                }
            }
            else -> "收到啦～当前在手机独立模式下已记入对话。随时去「设置 / 空间 → 电脑连接」配对后可同步大模型深度整理；也可以直接说「搜一下 …」或「打开 B 站」。"
        }

        val botMsg = ConversationMessageDto(
            messageId = "a_${UUID.randomUUID().toString().take(8)}",
            role = "assistant",
            content = replyText,
            modality = "text",
            createdAt = now + 10L
        )
        val nextSnap = cur.snapshot.copy(
            events = nextEvents,
            messages = cur.snapshot.messages + userMsg + botMsg
        )
        cacheStore.saveSnapshot(nextSnap)
        TimeWaterlineWidget.updateAll(context)
        _state.update { it.copy(snapshot = nextSnap, statusNotice = null) }
        return Result.success(null)
    }

    fun clearNotice() {
        _state.update { it.copy(lastError = null, statusNotice = null) }
    }
}
