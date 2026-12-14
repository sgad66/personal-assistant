package com.personalassistant.konbini.ui

import android.app.Application
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.personalassistant.konbini.data.ApiErrorException
import com.personalassistant.konbini.data.ApiUnauthorizedException
import com.personalassistant.konbini.data.KonbiniApiClient
import com.personalassistant.konbini.data.KonbiniPreferences
import com.personalassistant.konbini.data.KonbiniStore
import com.personalassistant.konbini.data.MobileAttachmentPayload
import com.personalassistant.konbini.data.NightWeatherMood
import com.personalassistant.konbini.data.OutboxEntry
import com.personalassistant.konbini.data.PairingConfig
import com.personalassistant.konbini.data.QrPayload
import com.personalassistant.konbini.data.ReceiptCategory
import com.personalassistant.konbini.data.ReceiptFormatter
import com.personalassistant.konbini.data.ReceiptLineItem
import com.personalassistant.konbini.data.ScheduleEventDto
import com.personalassistant.konbini.data.SnapshotDto
import com.personalassistant.konbini.data.ThermalReceipt
import com.personalassistant.konbini.tactile.KonbiniFeedback
import com.personalassistant.konbini.tactile.KonbiniHaptic
import com.personalassistant.konbini.tactile.NoOpKonbiniFeedback
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.UUID

enum class KonbiniTab(val label: String, val code: String) {
    COUNTER("收银台", "POS"),
    ARCHIVE("票据箱", "BOX"),
    SYNC("联机", "LAN")
}

enum class ArchiveSubTab(val label: String) {
    RECEIPTS("票据箱"),
    SCHEDULE("日程卷")
}

data class KonbiniUiState(
    val tab: KonbiniTab = KonbiniTab.COUNTER,
    val archiveSubTab: ArchiveSubTab = ArchiveSubTab.RECEIPTS,
    val receipts: List<ThermalReceipt> = emptyList(),
    val animatingReceiptId: String? = null,
    val draft: String = "",
    val selectedCategory: ReceiptCategory = ReceiptCategory.IDEA,
    val busy: Boolean = false,
    val scanFlashSignal: Int = 0,
    val pendingImage: MobileAttachmentPayload? = null,
    val pairing: PairingConfig = PairingConfig(),
    val isOnline: Boolean = false,
    val pcSnapshot: SnapshotDto = SnapshotDto(),
    val localEvents: List<ScheduleEventDto> = emptyList(),
    val prefs: KonbiniPreferences = KonbiniPreferences(),
    val archiveQuery: String = "",
    val lastTornReceiptId: String? = null,
    val statusBanner: String? = null,
    val outboxCount: Int = 0,
    val lastSyncAt: Long = 0L
) {
    val activeReceipts: List<ThermalReceipt>
        get() = receipts.filter { !it.archived }

    val archivedReceipts: List<ThermalReceipt>
        get() = receipts.filter { it.archived }

    val allEvents: List<ScheduleEventDto>
        get() {
            val map = LinkedHashMap<String, ScheduleEventDto>()
            pcSnapshot.events.forEach { map[it.eventId] = it }
            localEvents.forEach { if (!map.containsKey(it.eventId)) map[it.eventId] = it }
            return map.values.sortedBy { it.startAt }
        }

    val weatherStamp: String
        get() {
            val live = prefs.liveWeatherText.trim()
            return if (live.isNotEmpty()) {
                "${prefs.weatherMood.label} · $live"
            } else {
                "${prefs.weatherMood.label} ${prefs.weatherMood.defaultTemp}"
            }
        }
}

class KonbiniViewModel(application: Application) : AndroidViewModel(application) {
    private val store = KonbiniStore(application.applicationContext)
    private val api = KonbiniApiClient()

    private val _uiState = MutableStateFlow(KonbiniUiState())
    val uiState: StateFlow<KonbiniUiState> = _uiState.asStateFlow()

    @Volatile
    private var feedback: KonbiniFeedback = NoOpKonbiniFeedback

    private var outbox: List<OutboxEntry> = emptyList()
    private var pollJob: Job? = null
    private var bannerJob: Job? = null
    private var undoJob: Job? = null
    private var lastKnownRevision: Long = -1L

    init {
        viewModelScope.launch {
            val pairing = store.loadPairing()
            var prefs = store.loadPrefs()
            var receipts = store.loadReceipts()
            val snapshot = store.loadSnapshot()
            val localEvents = store.loadLocalEvents()
            outbox = store.loadOutbox()
            lastKnownRevision = snapshot.revision

            if (receipts.isEmpty()) {
                val welcome = buildWelcomeReceipt(prefs)
                receipts = listOf(welcome)
                prefs = prefs.copy(nextSerial = maxOf(prefs.nextSerial, 2))
                store.saveReceipts(receipts)
                store.savePrefs(prefs)
            }

            _uiState.update {
                it.copy(
                    pairing = pairing,
                    prefs = prefs,
                    receipts = receipts,
                    pcSnapshot = snapshot,
                    localEvents = localEvents,
                    outboxCount = outbox.size
                )
            }

            // Optional ambient weather lookup in background
            launch {
                val live = api.fetchLiveWeatherStamp()
                if (!live.isNullOrBlank()) {
                    val updated = _uiState.value.prefs.copy(liveWeatherText = live)
                    _uiState.update { it.copy(prefs = updated) }
                    store.savePrefs(updated)
                }
            }

            if (pairing.isPaired) {
                startPolling()
            }
        }
    }

    fun attachFeedback(instance: KonbiniFeedback) {
        feedback = instance
    }

    fun isHapticsEnabled(): Boolean = _uiState.value.prefs.hapticsEnabled
    fun isSoundEnabled(): Boolean = _uiState.value.prefs.soundEnabled

    fun selectTab(tab: KonbiniTab) {
        _uiState.update { it.copy(tab = tab) }
    }

    fun selectArchiveSubTab(sub: ArchiveSubTab) {
        _uiState.update { it.copy(archiveSubTab = sub) }
    }

    fun updateDraft(text: String) {
        _uiState.update { it.copy(draft = text) }
    }

    fun selectCategory(category: ReceiptCategory) {
        _uiState.update { it.copy(selectedCategory = category) }
    }

    fun setPendingImage(payload: MobileAttachmentPayload?) {
        _uiState.update { it.copy(pendingImage = payload) }
    }

    fun appendVoiceText(spoken: String) {
        val clean = spoken.trim()
        if (clean.isEmpty()) return
        _uiState.update {
            val next = if (it.draft.isBlank()) clean else "${it.draft.trim()} $clean"
            it.copy(draft = next, tab = KonbiniTab.COUNTER)
        }
    }

    fun ingestSharedText(shared: String) {
        val clean = shared.trim()
        if (clean.isEmpty()) return
        _uiState.update {
            it.copy(
                tab = KonbiniTab.COUNTER,
                draft = clean
            )
        }
        showBanner("已载入外部分享内容，点「嘀 · 扫码入账」打印小票")
    }

    fun updateArchiveQuery(query: String) {
        _uiState.update { it.copy(archiveQuery = query) }
    }

    fun openTagFilter(tag: String) {
        _uiState.update {
            it.copy(
                tab = KonbiniTab.ARCHIVE,
                archiveSubTab = ArchiveSubTab.RECEIPTS,
                archiveQuery = tag.removePrefix("#")
            )
        }
    }

    fun toggleHaptics() {
        val next = _uiState.value.prefs.copy(hapticsEnabled = !_uiState.value.prefs.hapticsEnabled)
        _uiState.update { it.copy(prefs = next) }
        viewModelScope.launch { store.savePrefs(next) }
        if (next.hapticsEnabled) feedback.keyClick()
    }

    fun toggleSound() {
        val next = _uiState.value.prefs.copy(soundEnabled = !_uiState.value.prefs.soundEnabled)
        _uiState.update { it.copy(prefs = next) }
        viewModelScope.launch { store.savePrefs(next) }
        if (next.soundEnabled) feedback.keyClick()
    }

    fun setWeatherMood(mood: NightWeatherMood) {
        val next = _uiState.value.prefs.copy(weatherMood = mood)
        _uiState.update { it.copy(prefs = next) }
        viewModelScope.launch { store.savePrefs(next) }
    }

    fun cycleWeatherMood() {
        val entries = NightWeatherMood.entries
        val currentIdx = entries.indexOf(_uiState.value.prefs.weatherMood).coerceAtLeast(0)
        setWeatherMood(entries[(currentIdx + 1) % entries.size])
    }

    fun submitInput() {
        val state = _uiState.value
        if (state.busy) return
        val rawInput = state.draft.trim()
        val image = state.pendingImage
        if (rawInput.isEmpty() && image == null) return

        val effectiveInput = rawInput.ifEmpty { "[图片扫码] ${image?.fileName ?: "附件"}" }
        val category = ReceiptFormatter.inferCategory(effectiveInput, state.selectedCategory)
        val now = System.currentTimeMillis()
        val serialNo = state.prefs.nextSerial.coerceAtLeast(1)
        val receiptId = "rcpt_${UUID.randomUUID().toString().take(10)}"
        val clientMessageId = "kbn_${UUID.randomUUID().toString().take(12)}"

        // Immediate tactile "嘀!" scan beep + red laser flash
        feedback.scanBeep()
        val nextPrefs = state.prefs.copy(nextSerial = serialNo + 1)
        _uiState.update {
            it.copy(
                busy = true,
                draft = "",
                pendingImage = null,
                selectedCategory = category,
                scanFlashSignal = it.scanFlashSignal + 1,
                prefs = nextPrefs
            )
        }

        viewModelScope.launch {
            store.savePrefs(nextPrefs)
            val pairing = _uiState.value.pairing
            val weatherStamp = _uiState.value.weatherStamp
            var receipt: ThermalReceipt

            if (pairing.isPaired) {
                val remoteResult = runCatching {
                    api.submitAgent(
                        config = pairing,
                        clientMessageId = clientMessageId,
                        text = rawInput.ifBlank { null },
                        attachments = listOfNotNull(image)
                    )
                }

                if (remoteResult.isSuccess) {
                    val turn = remoteResult.getOrThrow()
                    val replyText = turn.assistantMessage.content.ifBlank {
                        turn.errorText ?: "电脑端已收录此条目。"
                    }
                    val lines = ReceiptFormatter.parseReplyToReceiptLines(replyText, effectiveInput)
                    val tags = ReceiptFormatter.extractReceiptTags(effectiveInput, replyText, category)
                    val barcode = ReceiptFormatter.generateBarcodeCode(serialNo, now, category)
                    receipt = ThermalReceipt(
                        receiptId = receiptId,
                        serialNo = serialNo,
                        inputText = effectiveInput,
                        category = category,
                        lines = lines,
                        tags = tags,
                        barcodeCode = barcode,
                        weatherStamp = weatherStamp,
                        createdAt = now,
                        syncedToPc = true,
                        archived = false,
                        relatedEventId = turn.createdEventId ?: turn.assistantMessage.relatedEventId,
                        sourceLabel = turn.assistantMessage.sourceLabel?.takeIf { it.isNotBlank() }
                            ?: "电脑端 · ${pairing.desktopName.ifBlank { "AI" }}",
                        pendingSync = false
                    )
                    _uiState.update { it.copy(isOnline = true) }
                    // Refresh snapshot silently to pull newly created events/goals
                    launch { syncNow(silent = true) }
                } else {
                    val err = remoteResult.exceptionOrNull()
                    if (err is ApiUnauthorizedException) {
                        handleUnauthorized()
                    } else {
                        _uiState.update { it.copy(isOnline = false) }
                    }
                    receipt = buildOfflineReceiptAndQueue(
                        receiptId = receiptId,
                        clientMessageId = clientMessageId,
                        serialNo = serialNo,
                        inputText = effectiveInput,
                        category = category,
                        weatherStamp = weatherStamp,
                        now = now,
                        queueForSync = err !is ApiUnauthorizedException,
                        offlineReason = if (err is ApiErrorException) err.message else null
                    )
                }
            } else {
                receipt = buildOfflineReceiptAndQueue(
                    receiptId = receiptId,
                    clientMessageId = clientMessageId,
                    serialNo = serialNo,
                    inputText = effectiveInput,
                    category = category,
                    weatherStamp = weatherStamp,
                    now = now,
                    queueForSync = true,
                    offlineReason = null
                )
            }

            val updatedReceipts = listOf(receipt) + _uiState.value.receipts
            _uiState.update {
                it.copy(
                    busy = false,
                    receipts = updatedReceipts,
                    animatingReceiptId = receipt.receiptId,
                    outboxCount = outbox.size
                )
            }
            store.saveReceipts(updatedReceipts)
        }
    }

    private suspend fun buildOfflineReceiptAndQueue(
        receiptId: String,
        clientMessageId: String,
        serialNo: Int,
        inputText: String,
        category: ReceiptCategory,
        weatherStamp: String,
        now: Long,
        queueForSync: Boolean,
        offlineReason: String?
    ): ThermalReceipt {
        val parsedEvent = ReceiptFormatter.tryParseLocalSchedule(inputText, now)
        var relatedEventId: String? = null
        if (parsedEvent != null) {
            val localId = "local_${UUID.randomUUID().toString().take(8)}"
            relatedEventId = localId
            val dto = ScheduleEventDto(
                eventId = localId,
                title = parsedEvent.title,
                startAt = parsedEvent.startAt,
                endAt = parsedEvent.endAt,
                note = "由深夜小票机离线入账"
            )
            val nextEvents = (_uiState.value.localEvents + dto).sortedBy { it.startAt }
            _uiState.update { it.copy(localEvents = nextEvents) }
            store.saveLocalEvents(nextEvents)
        }

        val replyBody = buildString {
            if (!offlineReason.isNullOrBlank()) {
                appendLine("电脑端暂不可用（$offlineReason），已转本机出纸。")
            }
            append(ReceiptFormatter.buildOfflineReply(inputText, category, parsedEvent))
        }
        val lines = ReceiptFormatter.parseReplyToReceiptLines(replyBody, inputText)
        val tags = ReceiptFormatter.extractReceiptTags(inputText, replyBody, category)
        val barcode = ReceiptFormatter.generateBarcodeCode(serialNo, now, category)

        if (queueForSync) {
            outbox = (outbox + OutboxEntry(
                receiptId = receiptId,
                clientMessageId = clientMessageId,
                text = inputText,
                createdAt = now
            )).takeLast(40)
            store.saveOutbox(outbox)
        }

        return ThermalReceipt(
            receiptId = receiptId,
            serialNo = serialNo,
            inputText = inputText,
            category = category,
            lines = lines,
            tags = tags,
            barcodeCode = barcode,
            weatherStamp = weatherStamp,
            createdAt = now,
            syncedToPc = false,
            archived = false,
            relatedEventId = relatedEventId,
            sourceLabel = "本机离线收银",
            pendingSync = queueForSync
        )
    }

    fun tearArchiveReceipt(receiptId: String) {
        val target = _uiState.value.receipts.find { it.receiptId == receiptId } ?: return
        val now = System.currentTimeMillis()
        val updated = _uiState.value.receipts.map { r ->
            if (r.receiptId == receiptId) r.copy(archived = true, archivedAt = now) else r
        }
        _uiState.update {
            it.copy(
                receipts = updated,
                animatingReceiptId = if (it.animatingReceiptId == receiptId) null else it.animatingReceiptId,
                lastTornReceiptId = receiptId
            )
        }
        viewModelScope.launch { store.saveReceipts(updated) }

        undoJob?.cancel()
        undoJob = viewModelScope.launch {
            delay(5200L)
            _uiState.update {
                if (it.lastTornReceiptId == receiptId) it.copy(lastTornReceiptId = null) else it
            }
        }
    }

    fun undoLastTear() {
        val targetId = _uiState.value.lastTornReceiptId ?: return
        undoJob?.cancel()
        val updated = _uiState.value.receipts.map { r ->
            if (r.receiptId == targetId) r.copy(archived = false, archivedAt = null) else r
        }
        _uiState.update {
            it.copy(
                receipts = updated,
                lastTornReceiptId = null,
                animatingReceiptId = null
            )
        }
        feedback.keyClick()
        viewModelScope.launch { store.saveReceipts(updated) }
    }

    fun reprintReceipt(receiptId: String) {
        val updated = _uiState.value.receipts.map { r ->
            if (r.receiptId == receiptId) r.copy(archived = false, archivedAt = null) else r
        }
        _uiState.update {
            it.copy(
                receipts = updated,
                tab = KonbiniTab.COUNTER,
                animatingReceiptId = receiptId
            )
        }
        viewModelScope.launch { store.saveReceipts(updated) }
    }

    fun deleteReceipt(receiptId: String) {
        val updated = _uiState.value.receipts.filterNot { it.receiptId == receiptId }
        outbox = outbox.filterNot { it.receiptId == receiptId }
        _uiState.update { it.copy(receipts = updated, outboxCount = outbox.size) }
        viewModelScope.launch {
            store.saveReceipts(updated)
            store.saveOutbox(outbox)
        }
    }

    fun pairWithQr(raw: String) {
        val parsed = QrPayload.parse(raw)
        if (parsed == null) {
            feedback.haptic(KonbiniHaptic.WARNING)
            showBanner("二维码格式不匹配，请扫描电脑端「手机互通」二维码")
            return
        }
        pairInternal(parsed.hosts, parsed.port, parsed.code, parsed.desktopName)
    }

    fun pairManual(hostText: String, portText: String, codeText: String) {
        val hosts = hostText.split(',', ' ', '\n').map { it.trim() }.filter { it.isNotEmpty() }
        val port = portText.trim().toIntOrNull()
        val code = codeText.trim()
        if (hosts.isEmpty() || port == null || port !in 1..65535 || code.length != 6 || code.any { !it.isDigit() }) {
            feedback.haptic(KonbiniHaptic.WARNING)
            showBanner("请填好电脑局域网 IP、端口和 6 位数字配对码")
            return
        }
        pairInternal(hosts, port, code, "电脑端")
    }

    private fun pairInternal(hosts: List<String>, port: Int, code: String, desktopName: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(busy = true) }
            val result = runCatching {
                api.checkHealth(hosts, port)
                val deviceId = _uiState.value.pairing.deviceId.ifBlank {
                    "kbn_${UUID.randomUUID().toString().replace("-", "").take(12)}"
                }
                val deviceName = "深夜小票机 (${Build.MODEL ?: "Android"})"
                val resp = api.pairComplete(
                    hosts = hosts,
                    port = port,
                    code = code,
                    deviceId = deviceId,
                    deviceName = deviceName
                )
                PairingConfig(
                    hosts = hosts,
                    port = port,
                    deviceId = resp.deviceId.ifBlank { deviceId },
                    deviceSecret = resp.deviceSecret,
                    desktopName = desktopName
                )
            }
            if (result.isSuccess) {
                val cfg = result.getOrThrow()
                store.savePairing(cfg)
                _uiState.update {
                    it.copy(
                        busy = false,
                        pairing = cfg,
                        isOnline = true
                    )
                }
                feedback.haptic(KonbiniHaptic.SYNC_OK)
                showBanner("已联机电脑端「${cfg.desktopName}」，开始双向同步")
                startPolling()
                syncNow(silent = true)
            } else {
                _uiState.update { it.copy(busy = false) }
                feedback.haptic(KonbiniHaptic.WARNING)
                showBanner(result.exceptionOrNull()?.message ?: "连接电脑端失败，请确认同一 Wi-Fi")
            }
        }
    }

    fun unpair() {
        pollJob?.cancel()
        pollJob = null
        lastKnownRevision = -1L
        viewModelScope.launch {
            store.clearPairing()
            _uiState.update {
                it.copy(
                    pairing = PairingConfig(),
                    isOnline = false
                )
            }
            feedback.keyClick()
            showBanner("已断开电脑联机，切换为离线收银模式")
        }
    }

    fun syncNow(silent: Boolean = false) {
        val cfg = _uiState.value.pairing
        if (!cfg.isPaired) {
            if (!silent) showBanner("尚未配对电脑端，请先扫码或输入配对码")
            return
        }
        viewModelScope.launch {
            val result = runCatching {
                flushOutboxIfNeeded(cfg)
                api.fetchSnapshot(cfg)
            }
            if (result.isSuccess) {
                val snap = result.getOrThrow()
                lastKnownRevision = snap.revision
                val updatedPairing = if (snap.desktopName.isNotBlank() && snap.desktopName != cfg.desktopName) {
                    cfg.copy(desktopName = snap.desktopName).also { store.savePairing(it) }
                } else {
                    cfg
                }
                store.saveSnapshot(snap)
                _uiState.update {
                    it.copy(
                        pairing = updatedPairing,
                        pcSnapshot = snap,
                        isOnline = true,
                        lastSyncAt = System.currentTimeMillis(),
                        outboxCount = outbox.size
                    )
                }
                if (!silent) {
                    feedback.haptic(KonbiniHaptic.SYNC_OK)
                    showBanner("同步完成 · 已更新 ${snap.events.size} 条日程")
                }
            } else {
                val err = result.exceptionOrNull()
                if (err is ApiUnauthorizedException) {
                    handleUnauthorized()
                } else {
                    _uiState.update { it.copy(isOnline = false) }
                    if (!silent) {
                        feedback.haptic(KonbiniHaptic.WARNING)
                        showBanner(err?.message ?: "暂未连上电脑端")
                    }
                }
            }
        }
    }

    private suspend fun flushOutboxIfNeeded(cfg: PairingConfig) {
        if (outbox.isEmpty()) return
        val remaining = mutableListOf<OutboxEntry>()
        var currentReceipts = _uiState.value.receipts
        var flushedAny = false

        for (entry in outbox) {
            val sent = runCatching {
                api.submitAgent(
                    config = cfg,
                    clientMessageId = entry.clientMessageId,
                    text = entry.text,
                    attachments = emptyList()
                )
            }
            if (sent.isSuccess) {
                flushedAny = true
                val turn = sent.getOrThrow()
                currentReceipts = currentReceipts.map { r ->
                    if (r.receiptId == entry.receiptId) {
                        val replyText = turn.assistantMessage.content
                        val nextLines = if (replyText.isNotBlank()) {
                            ReceiptFormatter.parseReplyToReceiptLines(replyText, r.inputText)
                        } else {
                            r.lines
                        }
                        r.copy(
                            lines = nextLines,
                            syncedToPc = true,
                            pendingSync = false,
                            relatedEventId = turn.createdEventId ?: r.relatedEventId,
                            sourceLabel = turn.assistantMessage.sourceLabel?.takeIf { it.isNotBlank() }
                                ?: "电脑端已补同步"
                        )
                    } else {
                        r
                    }
                }
            } else {
                if (sent.exceptionOrNull() is ApiUnauthorizedException) {
                    throw sent.exceptionOrNull()!!
                }
                remaining.add(entry)
            }
        }

        outbox = remaining
        store.saveOutbox(outbox)
        if (flushedAny) {
            // Clear local duplicate events once synced to PC
            _uiState.update { it.copy(receipts = currentReceipts, outboxCount = outbox.size) }
            store.saveReceipts(currentReceipts)
        }
    }

    fun createQuickSchedule(title: String, startAt: Long, endAt: Long, location: String?) {
        val cleanTitle = title.trim()
        if (cleanTitle.isEmpty()) return
        val cfg = _uiState.value.pairing
        viewModelScope.launch {
            var synced = false
            var eventId = "local_${UUID.randomUUID().toString().take(8)}"
            if (cfg.isPaired) {
                val res = runCatching {
                    api.createEvent(cfg, cleanTitle, startAt, endAt, location?.trim()?.ifEmpty { null })
                }
                if (res.isSuccess) {
                    synced = true
                    eventId = res.getOrThrow().eventId.ifBlank { eventId }
                    syncNow(silent = true)
                }
            }
            if (!synced) {
                val dto = ScheduleEventDto(
                    eventId = eventId,
                    title = cleanTitle,
                    startAt = startAt,
                    endAt = endAt,
                    location = location?.trim()?.ifEmpty { null }
                )
                val nextLocal = (_uiState.value.localEvents + dto).sortedBy { it.startAt }
                _uiState.update { it.copy(localEvents = nextLocal) }
                store.saveLocalEvents(nextLocal)
            }
            feedback.scanBeep()
            showBanner(if (synced) "日程已同步写入电脑端：$cleanTitle" else "日程已写入本机日程卷：$cleanTitle")
        }
    }

    fun cancelScheduleEvent(event: ScheduleEventDto) {
        val cfg = _uiState.value.pairing
        viewModelScope.launch {
            val isLocal = _uiState.value.localEvents.any { it.eventId == event.eventId }
            if (isLocal) {
                val nextLocal = _uiState.value.localEvents.filterNot { it.eventId == event.eventId }
                _uiState.update { it.copy(localEvents = nextLocal) }
                store.saveLocalEvents(nextLocal)
                feedback.tearSnap()
                showBanner("已取消本机日程：${event.title}")
                return@launch
            }
            if (cfg.isPaired) {
                val res = runCatching { api.cancelEvent(cfg, event.eventId) }
                if (res.isSuccess) {
                    feedback.tearSnap()
                    showBanner("已同步取消电脑端日程：${event.title}")
                    syncNow(silent = true)
                } else {
                    feedback.haptic(KonbiniHaptic.WARNING)
                    showBanner(res.exceptionOrNull()?.message ?: "取消日程失败，请检查电脑联机")
                }
            }
        }
    }

    private fun startPolling() {
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            while (isActive) {
                val cfg = _uiState.value.pairing
                if (!cfg.isPaired) break
                val revRes = runCatching { api.fetchRevision(cfg) }
                if (revRes.isSuccess) {
                    val rev = revRes.getOrThrow().revision
                    if (!_uiState.value.isOnline) {
                        _uiState.update { it.copy(isOnline = true) }
                    }
                    if (rev != lastKnownRevision || outbox.isNotEmpty()) {
                        syncNow(silent = true)
                    }
                } else {
                    val err = revRes.exceptionOrNull()
                    if (err is ApiUnauthorizedException) {
                        handleUnauthorized()
                        break
                    } else {
                        _uiState.update { it.copy(isOnline = false) }
                    }
                }
                delay(6000L)
            }
        }
    }

    private suspend fun handleUnauthorized() {
        pollJob?.cancel()
        pollJob = null
        store.clearPairing()
        _uiState.update { it.copy(pairing = PairingConfig(), isOnline = false) }
        feedback.haptic(KonbiniHaptic.WARNING)
        showBanner("电脑端授权已失效，请在「联机」页重新扫码配对")
    }

    private fun showBanner(message: String) {
        _uiState.update { it.copy(statusBanner = message) }
        bannerJob?.cancel()
        bannerJob = viewModelScope.launch {
            delay(3600L)
            _uiState.update { if (it.statusBanner == message) it.copy(statusBanner = null) else it }
        }
    }

    private fun buildWelcomeReceipt(prefs: KonbiniPreferences): ThermalReceipt {
        val now = System.currentTimeMillis()
        val barcode = ReceiptFormatter.generateBarcodeCode(1, now, ReceiptCategory.IDEA)
        return ThermalReceipt(
            receiptId = "rcpt_welcome_0001",
            serialNo = 1,
            inputText = "深夜便利店热敏小票机 · 开机自检",
            category = ReceiptCategory.IDEA,
            lines = listOf(
                ReceiptLineItem(1, "欢迎光临 24H 深夜便利店！雨夜货架已点亮。", "营业"),
                ReceiptLineItem(2, "在下方输入灵感、待办或日程，点「嘀 · 扫码入账」即实时出纸。", "指南"),
                ReceiptLineItem(3, "左右滑动本张小票，感受逐齿撕纸震动并归档到「票据箱」。", "手势"),
                ReceiptLineItem(4, "在「联机」页扫码连接电脑端，即可调用 PC 端 AI 并同步日程。", "联机")
            ),
            tags = listOf("灵感", "欢迎", "深夜小票机"),
            barcodeCode = barcode,
            weatherStamp = "${prefs.weatherMood.label} ${prefs.weatherMood.defaultTemp}",
            createdAt = now,
            syncedToPc = false,
            archived = false,
            sourceLabel = "深夜收银台 · 24H"
        )
    }
}
