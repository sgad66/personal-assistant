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
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import java.util.UUID

enum class ConnectionStatus { Unpaired, Standalone, Online, Offline }

data class AppUiState(
    val proposal: ScheduleEvent? = null,
    val book: PocketBook = PocketBook(),
    val bookError: String? = null,
    val unreadableBook: Boolean = false,
    val libraryUpgrade: Boolean = false,
    val needsDesktopUpdate: Boolean = false,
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
    val phoneAi = PhoneAi(context)
    private val apiClient = ApiClient()
    private val syncMutex = Mutex()

    private val notes = context.getSharedPreferences("pocket_notes", Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(
        runCatching { AppUiState(book = PocketBook.load(notes.all)) }
            .getOrElse { AppUiState(unreadableBook = true) }
    )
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

    suspend fun tool(command: kotlinx.serialization.json.JsonObject) = apiClient.tool(_state.value.pairing, command)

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
        val snap = cacheStore.loadSnapshot()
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
            val cachedOutbox = cacheStore.loadOutbox()
            val pairing = pairingStore.current()
            if (!pairing.isPaired || _state.value.book.owner != pairing.deviceId) saveBook(_state.value.book.detach())
            val standalone = pairingStore.standaloneModeFlow.first()
            val cachedSnapshot = cacheStore.updateSnapshot { saved ->
                when {
                    pairing.isPaired && !saved.paired -> saved.copy(
                        paired = true,
                        phoneOnly = saved.phoneOnly + saved.events.filter { it.eventId.startsWith("loc_") }.map { it.eventId }
                    )
                    !pairing.isPaired && saved.paired -> saved.disconnectPhone(cachedOutbox)
                    else -> saved
                }
            }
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
            val local = cacheStore.updateSnapshot { it.connectPhone() }
            pairingStore.savePaired(
                deviceId = resp.deviceId,
                deviceSecret = resp.deviceSecret,
                hosts = hosts,
                port = port,
                desktopName = desktopNameHint.ifBlank { "电脑" }
            )
            val updated = pairingStore.current()
            saveBook(_state.value.book.detach())
            _state.update {
                it.copy(
                    conn = ConnectionStatus.Online,
                    pairing = updated,
                    snapshot = local,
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

    suspend fun unpair() = syncMutex.withLock { detach() }

    private suspend fun detach(error: String? = null) {
        val local = cacheStore.updateSnapshot { it.disconnectPhone(cacheStore.loadOutbox()) }
        cacheStore.saveOutbox(emptyList())
        pairingStore.clearPairing()
        ReminderScheduler.rescheduleAll(context, local.events)
        TimeWaterlineWidget.updateAll(context)
        val unpaired = pairingStore.current()
        saveBook(_state.value.book.detach())
        _state.value = AppUiState(
            pairing = unpaired,
            book = _state.value.book, unreadableBook = _state.value.unreadableBook,
            snapshot = local,
            lastError = error
        )
    }

    suspend fun syncOnce(forceSnapshot: Boolean = false) {
        syncMutex.withLock {
            val cfg = _state.value.pairing
            if (!cfg.isPaired) return
            try {
                val rev = apiClient.fetchRevision(cfg)
                val cur = _state.value
                val pending = cacheStore.loadSnapshot().pendingEvents.distinctBy { it.eventId }.any { it.issue == null }
                if (pending && rev.eventSync) flushEvents(cfg)
                if (cur.outbox.isNotEmpty()) flushOutbox(cfg)
                val libraryPending = cur.snapshot.changes.any { it.issue == null }
                if (libraryPending && rev.librarySync) flushLibrary(cfg)
                val refresh = (libraryPending && rev.librarySync) || forceSnapshot || cur.conn != ConnectionStatus.Online || rev.revision != cur.snapshot.revision ||
                    cur.outbox.isNotEmpty() || (pending && rev.eventSync)
                if (refresh) {
                    val remote = apiClient.fetchSnapshot(cfg, rev.eventSync, rev.librarySync)
                    pairingStore.setDeadlineDefaults(
                        remote.proactiveSettings.deadlineReminderIntervalHours, remote.proactiveSettings.deadlineReminderTime
                    )
                    // Re-read after the network request so edits made while waiting survive.
                    val merged = cacheStore.updateSnapshot { it.mergeDesktop(remote) }
                    publishEvents(merged)
                }
                syncRecords(cfg, rev.recordSync && rev.recordDetails)
                val now = System.currentTimeMillis()
                pairingStore.updateLastSync(now)
                _state.update {
                    it.copy(
                        conn = ConnectionStatus.Online,
                        lastSyncAt = now,
                        needsDesktopUpdate = !rev.eventSync,
                        libraryUpgrade = !rev.librarySync,
                        lastError = null
                    )
                }
            } catch (_: ApiUnauthorizedException) {
                detach("此设备已被电脑端解绑，请重新扫码配对")
            } catch (_: IOException) {
                _state.update {
                    if (it.pairing.isPaired) it.copy(conn = ConnectionStatus.Offline) else it
                }
            } catch (e: Exception) {
                _state.update { it.copy(lastError = e.message) }
            }
        }
    }

    private fun saveBook(book: PocketBook) {
        if (_state.value.unreadableBook || book == _state.value.book) return
        // Replace the legacy keys and the saved cursor together. Never clear them on a read error.
        notes.edit().clear().putString("book", AppJson.encodeToString(book)).apply()
        _state.update { it.copy(book = book) }
    }

    fun editNote(previous: PocketNote, updated: PocketNote?) = saveBook(_state.value.book.edit(previous, updated))

    fun resolveNote(key: String, keepCopy: Boolean) = saveBook(_state.value.book.resolve(key, keepCopy))

    fun setRecordSync(enabled: Boolean) {
        val current = _state.value
        if (!current.pairing.isPaired || current.unreadableBook) return
        saveBook(current.book.copy(owner = current.pairing.deviceId, paused = !enabled))
        _state.update { it.copy(bookError = null) }
        if (enabled) scope.launch { syncOnce() }
    }

    private suspend fun syncRecords(cfg: PairingConfig, supported: Boolean) {
        val book = _state.value.book
        if (!book.enabled || book.owner != cfg.deviceId) return
        if (!supported) {
            _state.update { it.copy(bookError = "请更新电脑端以同步记录") }
            return
        }
        try {
            val request = book.request().copy(details = true)
            if (request.changes.isNotEmpty()) saveBook(book.copy(inFlight = request))
            val reply = apiClient.syncRecords(cfg, request)
            val latest = _state.value.book
            if (latest.owner == cfg.deviceId) {
                saveBook(latest.accept(request, reply))
                _state.update { it.copy(bookError = null) }
            }
        } catch (e: ApiUnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            _state.update { it.copy(bookError = "记录同步失败，已保留本机修改") }
        }
    }

    private fun updateLibrary(edit: (Snapshot) -> Snapshot) {
        val snapshot = cacheStore.updateSnapshot(edit)
        _state.update { it.copy(snapshot = snapshot) }
    }

    fun share(row: LibraryRow) = updateLibrary { current ->
        if (row.id !in current.phoneOnly) current else current.changeLibrary(row.id,
            if (row.type == "goal" && row.status == "active") row.copy(status = "paused") else row, true)
    }

    fun resolveLibrary(id: String, keep: Boolean) = updateLibrary { it.resolveLibrary(id, keep) }

    private suspend fun flushLibrary(cfg: PairingConfig) {
        for (row in _state.value.snapshot.changes.distinctBy { it.id }.take(20)) {
            if (row.issue != null) continue
            val marked = row.copy(attempted = true)
            updateLibrary { snap -> snap.copy(changes = snap.changes.map { if (it == row) marked else it }) }
            if (marked !in _state.value.snapshot.changes) continue
            val issue = try { apiClient.library(cfg, marked).issue } catch (_: ApiErrorException) { "电脑未接受记录" }
            updateLibrary { snap -> snap.copy(revision = -1, changes = snap.changes.mapNotNull {
                if (it != marked) it else issue?.let { message -> marked.copy(issue = message) }
            }) }
        }
    }

    private suspend fun flushEvents(cfg: PairingConfig) {
        // Mark before sending, including across a process restart. Do not block other events on a conflict.
        val blocked = mutableSetOf<String>()
        for (item in cacheStore.loadSnapshot().pendingEvents) {
            if (item.issue != null) blocked.add(item.eventId)
            if (item.eventId in blocked) continue
            val claimed = item.copy(attempted = true)
            val marked = cacheStore.updateSnapshot { it.replaceChange(item, claimed) }
            if (claimed !in marked.pendingEvents) continue
            val failed = try {
                val reply = apiClient.syncEvent(cfg, claimed)
                if (reply.conflict) claimed.copy(issue = "电脑上的日程也改过", desktop = reply.current) else null
            } catch (e: ApiErrorException) {
                claimed.copy(issue = e.message ?: "请检查日程内容")
            }
            if (failed != null) blocked.add(item.eventId)
            val saved = cacheStore.updateSnapshot { it.replaceChange(claimed, failed) }
            _state.update { it.copy(snapshot = saved) }
        }
    }

    private suspend fun flushOutbox(cfg: PairingConfig) {
        var remaining = _state.value.outbox
        while (remaining.isNotEmpty()) {
            val head = remaining.first()
            val turn = apiClient.submitAgent(cfg, head.clientMessageId, head.text)
            remaining = _state.value.outbox.filterNot { it.clientMessageId == head.clientMessageId }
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

    private suspend fun handleUnauthorized() = syncMutex.withLock {
        if (_state.value.pairing.isPaired) detach("此设备已被电脑端解绑，请重新扫码配对")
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
        if (phoneAi.settings.value.enabled) return phoneChat(trimmed, attachments.firstOrNull())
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
        val clientId = "mob_${UUID.randomUUID()}"
        return try {
            val turn = if (cur.conversationState == "clarifying" && attachments.isEmpty() && trimmed.isNotEmpty()) {
                val cmd = buildJsonObject {
                    put("kind", "supplement")
                    put("text", trimmed)
                }
                apiClient.resolveAgent(cfg, cmd)
            } else {
                apiClient.submitAgent(cfg, clientId, trimmed.ifEmpty { null }, attachments)
            }
            syncOnce(forceSnapshot = true)
            _state.update {
                it.copy(
                    sending = false,
                    lastTurn = turn,
                    conversationState = turn.state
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
                enqueueOutbox(trimmed, clientId)
                Result.success("已存起来，连上电脑后自动发送")
            } else {
                Result.failure(ApiErrorException("连不上电脑，请稍后再试"))
            }
        } catch (e: Exception) {
            _state.update { it.copy(sending = false, lastError = e.message) }
            Result.failure(e)
        }
    }

    fun dismissProposal() = _state.update { it.copy(proposal = null) }

    private suspend fun phoneChat(text: String, file: MobileAttachmentPayload?): Result<String?> {
        if (_state.value.sending) return Result.failure(ApiErrorException("正在等待回复"))
        _state.update { it.copy(sending = true) }
        try {
            val history = _state.value.snapshot.messages.filter { it.messageId.startsWith("phone-ai-") }
            val prompt = """你是手机日程助手。当前本地时间 ${java.time.LocalDateTime.now()}。用中文回答。
                如用户明确要求新建日程或附件明确给出时间，仅在回答末尾追加一行
                【日程】{"title":"标题","start":"yyyy-MM-ddTHH:mm","end":"yyyy-MM-ddTHH:mm","location":"地点"}
                只给出建议，不能声称已写入。时间不明时先询问。""".trimIndent()
            val (reply, event) = parseAiReply(phoneAi.ask(text, prompt, file, history))
            val now = System.currentTimeMillis()
            val user = ConversationMessageDto("phone-ai-${UUID.randomUUID()}", "user",
                text.ifEmpty { if (file?.kind == "voice") "[语音]" else "[图片]" }, createdAt = now)
            val bot = ConversationMessageDto("phone-ai-${UUID.randomUUID()}", "assistant", reply, createdAt = now + 1)
            val next = cacheStore.updateSnapshot { it.copy(messages = it.messages + user + bot,
                phoneOnly = it.phoneOnly + user.messageId + bot.messageId) }
            _state.update { it.copy(snapshot = next, proposal = event) }
            return Result.success(null)
        } catch (e: Exception) {
            return Result.failure(ApiErrorException(if (e is IllegalStateException) e.message ?: "请求失败" else "手机 AI 请求失败，请检查网络和模型配置"))
        } finally {
            _state.update { it.copy(sending = false) }
        }
    }

    private fun enqueueOutbox(text: String, clientId: String = "mob_${UUID.randomUUID()}") {
        val item = OutboxItem(
            clientMessageId = clientId,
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
            syncOnce(forceSnapshot = true)
            _state.update {
                it.copy(
                    sending = false,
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
        updateLibrary { it.changeLibrary(messageId, null) }
        _state.update { it.copy(lastTurn = null, conversationState = "idle") }
    }

    private fun publishEvents(snap: Snapshot) {
        _state.update { it.copy(snapshot = snap) }
        ReminderScheduler.rescheduleAll(
            context, snap.events, snap.proactiveSettings.deadlineReminderIntervalHours, snap.proactiveSettings.deadlineReminderTime
        )
        TimeWaterlineWidget.updateAll(context)
    }

    private fun saveEvents(edit: (Snapshot) -> Snapshot): Snapshot {
        val saved = cacheStore.updateSnapshot(edit)
        publishEvents(saved)
        if (saved.paired && _state.value.conn == ConnectionStatus.Online && saved.pendingEvents.isNotEmpty()) {
            scope.launch { syncOnce() }
        }
        return saved
    }

    fun sharePhoneEvents() {
        saveEvents { it.sharePhoneEvents() }
    }

    fun resolveChange(item: EventChange, keepCopy: Boolean) {
        saveEvents { it.resolveChange(item, keepCopy) }
    }

    private fun saveEvent(id: String, build: (ScheduleEvent?) -> ScheduleEvent): Result<EventMutationOutcome> = runCatching {
        var conflicts = emptyList<ConflictItemDto>()
        saveEvents { snap ->
            val next = build(snap.events.find { it.eventId == id })
            conflicts = snap.events.filter {
                it.eventId != id && !it.isDeadlineOnly && !next.isDeadlineOnly &&
                    next.startAt < it.endAt && next.endAt > it.startAt
            }.map { ConflictItemDto(it.eventId, it.title, it.startAt, it.endAt) }
            snap.changeEvent(id, next.copy(hasConflict = conflicts.isNotEmpty()))
        }
        EventMutationOutcome(id, conflicts)
    }

    suspend fun createEvent(
        title: String, startAt: Long, endAt: Long, location: String?, note: String?,
        isDeadlineOnly: Boolean = false, deadlineAt: Long? = null, deadlineReminderIntervalHours: Int? = null
    ): Result<EventMutationOutcome> {
        val id = newMobileEventId()
        return saveEvent(id) {
            ScheduleEvent(
                eventId = id, title = title.trim(), startAt = startAt, endAt = endAt, location = location, note = note,
                isDeadlineOnly = isDeadlineOnly, deadlineAt = if (isDeadlineOnly) deadlineAt ?: endAt else null,
                deadlineReminderIntervalHours = if (isDeadlineOnly) deadlineReminderIntervalHours else null
            )
        }
    }

    suspend fun updateEvent(
        eventId: String, title: String, startAt: Long, endAt: Long, location: String, note: String,
        isDeadlineOnly: Boolean? = null, deadlineAt: Long? = null, deadlineReminderIntervalHours: Int? = null,
        includeDeadlineInterval: Boolean = false
    ): Result<EventMutationOutcome> = saveEvent(eventId) { previous ->
        val old = requireNotNull(previous) { "日程已被移除" }
        val deadline = isDeadlineOnly ?: old.isDeadlineOnly
        old.copy(
            title = title.trim(), startAt = startAt, endAt = endAt,
            location = location.ifBlank { null }, note = note.ifBlank { null },
            isDeadlineOnly = deadline, deadlineAt = if (deadline) deadlineAt ?: old.deadlineAt ?: endAt else null,
            deadlineReminderIntervalHours = when {
                !deadline -> null
                includeDeadlineInterval -> deadlineReminderIntervalHours
                else -> old.deadlineReminderIntervalHours
            }
        )
    }

    suspend fun cancelEvent(eventId: String): Result<Unit> = runCatching {
        saveEvents { it.changeEvent(eventId, null) }
        Unit
    }

    suspend fun createGoal(
        title: String,
        instruction: String,
        cadence: String,
        hour: Int,
        minute: Int,
        weekday: Int,
        intervalMinutes: Int
    ): Result<Unit> = runCatching {
        require(title.trim().length in 1..50 && instruction.trim().length in 1..300) { "请填写目标（最多50字）和说明（最多300字）" }
        val row = LibraryRow("goal_m_${UUID.randomUUID()}", "goal", title.trim(), details = instruction.trim(),
            cadence = cadence, hour = hour, minute = minute, weekday = weekday, intervalMinutes = intervalMinutes)
        updateLibrary { it.changeLibrary(row.id, row) }
    }

    suspend fun setGoalStatus(goalId: String, action: String) {
        val row = _state.value.snapshot.library().find { it.id == goalId } ?: return
        val status = when (action) { "pause" -> "paused"; "complete" -> "completed"; else -> "active" }
        updateLibrary { it.changeLibrary(goalId, row.copy(status = status, progress = if (status == "completed") 100 else row.progress)) }
    }

    suspend fun deleteGoal(goalId: String) = updateLibrary { it.changeLibrary(goalId, null) }

    suspend fun runGoal(goalId: String) {
        val cfg = _state.value.pairing
        if (!cfg.isPaired || goalId in _state.value.snapshot.phoneOnly) {
            val snap = cacheStore.loadSnapshot()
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
        if (_state.value.conn != ConnectionStatus.Online || _state.value.snapshot.changes.any { it.id == goalId }) {
            _state.update { it.copy(lastError = "请等待目标同步完成后再运行") }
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
        val now = System.currentTimeMillis()
        val row = LibraryRow("mem_m_${UUID.randomUUID()}", "memory", content.trim(), now, kind = kind, created = now)
        updateLibrary { it.changeLibrary(row.id, row) }
    }

    fun editMemory(id: String, content: String) {
        val row = _state.value.snapshot.library().find { it.type == "memory" && it.id == id } ?: return
        updateLibrary { it.changeLibrary(id, row.copy(text = content.trim())) }
    }

    suspend fun toggleMemoryPin(memoryId: String, pinned: Boolean) {
        val row = _state.value.snapshot.library().find { it.id == memoryId } ?: return
        updateLibrary { it.changeLibrary(memoryId, row.copy(pinned = pinned)) }
    }

    suspend fun deleteMemory(memoryId: String) = updateLibrary { it.changeLibrary(memoryId, null) }

    private fun handleLocalOpenWeb(text: String, intent: OpenWebIntent): Result<String?> {
        val now = System.currentTimeMillis()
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
        val nextSnap = cacheStore.updateSnapshot {
            it.copy(messages = it.messages + userMsg + botMsg, phoneOnly = it.phoneOnly + userMsg.messageId + botMsg.messageId)
        }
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

        var captured: ScheduleEvent? = null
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
                captured = created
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
        val nextSnap = cacheStore.updateSnapshot { latest ->
            val withEvent = captured?.let { latest.changeEvent(it.eventId, it) } ?: latest
            withEvent.copy(messages = latest.messages + userMsg + botMsg, phoneOnly = latest.phoneOnly + userMsg.messageId + botMsg.messageId)
        }
        if (captured != null) ReminderScheduler.rescheduleAll(context, nextSnap.events)
        TimeWaterlineWidget.updateAll(context)
        _state.update { it.copy(snapshot = nextSnap, statusNotice = null) }
        return Result.success(null)
    }

    fun clearNotice() {
        _state.update { it.copy(lastError = null, statusNotice = null) }
    }
}
