package com.personalassistant.mobile.ui

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.personalassistant.mobile.capture.CaptureContentClassifier
import com.personalassistant.mobile.capture.FloatingCapsuleManager
import com.personalassistant.mobile.capture.ShareIngestActivity
import com.personalassistant.mobile.context.ContextMonitorService
import com.personalassistant.mobile.context.ContextStateFile
import com.personalassistant.mobile.context.ContextTriggerParser
import com.personalassistant.mobile.context.ContextTriggerStore
import com.personalassistant.mobile.context.PlaceAnchor
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.data.ConnectionStatus
import com.personalassistant.mobile.data.EventChange
import com.personalassistant.mobile.data.MobileAttachmentPayload
import com.personalassistant.mobile.data.PocketNote
import com.personalassistant.mobile.data.Repository
import com.personalassistant.mobile.focus.FlipFocusEngine
import com.personalassistant.mobile.focus.FocusReward
import com.personalassistant.mobile.voice.ParsedVoiceSchedule
import com.personalassistant.mobile.voice.VoiceDumpEntry
import com.personalassistant.mobile.voice.VoiceDumpStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = Repository(application.applicationContext)
    fun shareRow(row: com.personalassistant.mobile.data.LibraryRow) = repository.share(row)
    fun resolveLibrary(id: String, keep: Boolean) = repository.resolveLibrary(id, keep)
    fun editMemory(id: String, content: String) = repository.editMemory(id, content)
    suspend fun tool(command: kotlinx.serialization.json.JsonObject) = repository.tool(command)
    val phoneAi = repository.phoneAi
    fun proposal(accept: Boolean) {
        val draft = repository.state.value.proposal ?: return
        repository.dismissProposal()
        if (accept) createEvent(draft.title, draft.startAt, draft.endAt, draft.location, null) { ok, error ->
            showToast(if (ok) "已添加日程" else error ?: "添加失败")
        }
    }
    val uiState: StateFlow<AppUiState> = repository.state

    private val voiceDumpStore = VoiceDumpStore(application.applicationContext)
    private val contextTriggerStore = ContextTriggerStore(application.applicationContext)

    private val _selectedTab = MutableStateFlow(0)
    val selectedTab: StateFlow<Int> = _selectedTab.asStateFlow()

    private val _showPairingOverlay = MutableStateFlow(false)
    val showPairingOverlay: StateFlow<Boolean> = _showPairingOverlay.asStateFlow()

    private val _voiceDumps = MutableStateFlow(voiceDumpStore.loadAll())
    val voiceDumps: StateFlow<List<VoiceDumpEntry>> = _voiceDumps.asStateFlow()

    private val _contextState = MutableStateFlow(contextTriggerStore.load())
    val contextState: StateFlow<ContextStateFile> = _contextState.asStateFlow()

    private val _toast = MutableStateFlow<String?>(null)
    val toast: StateFlow<String?> = _toast.asStateFlow()

    private val _activeFoxReward = MutableStateFlow<FocusReward?>(null)
    val activeFoxReward: StateFlow<FocusReward?> = _activeFoxReward.asStateFlow()

    val hapticsEnabled: StateFlow<Boolean> = repository.hapticsEnabled.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = true
    )

    val screenshotWatchEnabled: StateFlow<Boolean> = repository.screenshotWatchEnabled.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = false
    )

    val contextMonitorEnabled: StateFlow<Boolean> = repository.contextMonitorEnabled.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = false
    )

    val webSearchEnabled: StateFlow<Boolean> = repository.webSearchEnabled.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = true
    )

    val flipFocusEnabled: StateFlow<Boolean> = repository.flipFocusEnabled.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = true
    )

    val deadlineIntervalHours: StateFlow<Int> = repository.deadlineIntervalHours.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = 24
    )

    val deadlineReminderTime: StateFlow<String> = repository.deadlineReminderTime.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = "09:30"
    )

    val pendingOpenUrl: StateFlow<String?> = repository.pendingOpenUrl

    fun consumeOpenUrl() {
        repository.consumeOpenUrl()
    }

    fun setHapticsEnabled(enabled: Boolean) {
        viewModelScope.launch {
            repository.setHapticsEnabled(enabled)
        }
    }

    fun setScreenshotWatchEnabled(enabled: Boolean) {
        viewModelScope.launch {
            repository.setScreenshotWatchEnabled(enabled)
        }
    }

    fun setContextMonitorEnabled(enabled: Boolean) {
        viewModelScope.launch {
            repository.setContextMonitorEnabled(enabled)
        }
    }

    fun setWebSearchEnabled(enabled: Boolean) {
        viewModelScope.launch {
            repository.setWebSearchEnabled(enabled)
        }
    }

    fun setFlipFocusEnabled(enabled: Boolean) {
        viewModelScope.launch {
            repository.setFlipFocusEnabled(enabled)
        }
    }

    fun updateDeadlineDefaults(intervalHours: Int, dailyTime: String) {
        viewModelScope.launch {
            val res = repository.updateDeadlineReminderDefaults(intervalHours, dailyTime)
            res.onSuccess {
                _toast.value = "已更新截止事项默认提醒配置"
            }
            res.onFailure { err ->
                _toast.value = err.message ?: "已保存到本地，暂未同步至电脑"
            }
        }
    }

    fun onFlipFocusStarted() {
        _toast.value = "已扣桌进入专注计时，翻转手机解锁彩蛋…"
    }

    fun onFlipFocusCompleted(reward: FocusReward) {
        _activeFoxReward.value = reward
        _selectedTab.value = 0
    }

    fun dismissFoxReward() {
        _activeFoxReward.value = null
    }

    fun simulateFlipFocusDemo(minutes: Int = 42) {
        val reward = FlipFocusEngine.buildReward(minutes * 60_000L, System.currentTimeMillis())
        _activeFoxReward.value = reward
        _selectedTab.value = 0
    }

    fun simulateScreenshotRadarDemo() {
        val sample = "小红书 《英雄联盟》贾克斯上单对线攻略：一级学E抢线，六级卡被动三环换血"
        val classified = CaptureContentClassifier.classify(sample, uiState.value.snapshot.events)
        FloatingCapsuleManager.showScreenshotRadar(getApplication(), null, classified)
        if (!android.provider.Settings.canDrawOverlays(getApplication())) {
            _toast.value = "请先开启「悬浮轻胶囊权限」，或已发送通知栏测试提醒"
        }
    }

    fun enterStandalone() {
        viewModelScope.launch {
            repository.enterStandaloneMode()
            _showPairingOverlay.value = false
        }
    }

    fun openPairing() {
        _showPairingOverlay.value = true
    }

    fun closePairing() {
        _showPairingOverlay.value = false
    }

    fun refreshLocalStores() {
        repository.reloadLocalSnapshot()
        _voiceDumps.value = voiceDumpStore.loadAll()
        _contextState.value = contextTriggerStore.load()
    }

    fun ingestVoiceDumpSchedule(dumpId: String, scheduleIdx: Int, item: ParsedVoiceSchedule) {
        viewModelScope.launch {
            val res = repository.createEvent(item.title, item.startAt, item.endAt, item.location, "来自盲操语音倾倒")
            res.onSuccess {
                voiceDumpStore.markScheduleIngested(dumpId, scheduleIdx)
                _voiceDumps.value = voiceDumpStore.loadAll()
                _toast.value = "已入库「${item.title}」"
            }
            res.onFailure { err ->
                _toast.value = err.message ?: "入库失败"
            }
        }
    }

    fun acknowledgeVoiceDump(dumpId: String) {
        voiceDumpStore.acknowledge(dumpId)
        _voiceDumps.value = voiceDumpStore.loadAll()
    }

    fun addContextTriggerFromText(text: String): Boolean {
        val parsed = ContextTriggerParser.parse(text) ?: return false
        contextTriggerStore.addTrigger(parsed)
        _contextState.value = contextTriggerStore.load()
        _toast.value = "已创建情境提醒：${parsed.placeLabel}"
        return true
    }

    fun toggleContextTrigger(triggerId: String, enabled: Boolean) {
        contextTriggerStore.toggleTrigger(triggerId, enabled)
        _contextState.value = contextTriggerStore.load()
    }

    fun deleteContextTrigger(triggerId: String) {
        contextTriggerStore.deleteTrigger(triggerId)
        _contextState.value = contextTriggerStore.load()
    }

    fun savePlaceAnchor(anchor: PlaceAnchor) {
        contextTriggerStore.upsertAnchor(anchor)
        _contextState.value = contextTriggerStore.load()
        _toast.value = "已更新「${anchor.label}」锚点"
    }

    fun testFireContextTrigger(triggerId: String) {
        val cur = contextTriggerStore.load()
        val target = cur.triggers.firstOrNull { it.triggerId == triggerId } ?: return
        ContextMonitorService.fireNotifications(getApplication(), listOf(target))
        _toast.value = "已触发提醒测试"
    }

    fun selectTab(index: Int) {
        _selectedTab.value = index
    }

    fun setForeground(active: Boolean) {
        repository.setForeground(active)
    }

    fun clearToast() {
        _toast.value = null
        repository.clearNotice()
    }

    fun showToast(msg: String) {
        _toast.value = msg
    }

    fun pair(
        hosts: List<String>,
        port: Int,
        code: String,
        desktopName: String,
        onResult: (Result<Unit>) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.pair(hosts, port, code, desktopName)
            onResult(res)
        }
    }

    fun unpair() {
        viewModelScope.launch {
            repository.unpair()
        }
    }

    fun editNote(previous: PocketNote, updated: PocketNote?) = repository.editNote(previous, updated)

    fun resolveNote(key: String, keepCopy: Boolean) = repository.resolveNote(key, keepCopy)

    fun setRecordSync(enabled: Boolean) = repository.setRecordSync(enabled)

    fun sharePhoneEvents() = repository.sharePhoneEvents()

    fun resolveEvent(item: EventChange, keepCopy: Boolean) = repository.resolveChange(item, keepCopy)

    fun syncNow() {
        viewModelScope.launch {
            repository.syncOnce(forceSnapshot = true)
        }
    }

    fun sendText(text: String, navigateToChat: Boolean = true) {
        if (navigateToChat) _selectedTab.value = 1
        viewModelScope.launch {
            val res = repository.sendChat(text)
            res.onSuccess { msg -> if (!msg.isNullOrBlank()) _toast.value = msg }
            res.onFailure { err -> _toast.value = err.message ?: "发送失败" }
        }
    }

    fun sendVoice(payload: MobileAttachmentPayload) {
        _selectedTab.value = 1
        viewModelScope.launch {
            val res = repository.sendChat(null, listOf(payload))
            res.onFailure { err -> _toast.value = err.message ?: "语音发送失败" }
        }
    }

    fun sendImageUri(uri: Uri) {
        _selectedTab.value = 1
        if (!phoneAi.settings.value.enabled && repository.state.value.conn == ConnectionStatus.Standalone) {
            val app = getApplication<Application>()
            app.startActivity(Intent(app, ShareIngestActivity::class.java).apply {
                data = uri
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            })
            return
        }
        viewModelScope.launch {
            val payload = withContext(Dispatchers.IO) {
                ImageHelper.encodeFromUri(getApplication(), uri)
            }
            if (payload == null) {
                _toast.value = "图片读取失败"
                return@launch
            }
            val res = repository.sendChat(null, listOf(payload))
            res.onFailure { err -> _toast.value = err.message ?: "图片发送失败" }
        }
    }

    fun resolveCommand(kind: String, selectedIndexes: List<Int> = emptyList(), choice: String? = null) {
        viewModelScope.launch {
            repository.resolveCommand(kind, selectedIndexes, choice)
        }
    }

    fun deleteMessage(messageId: String) {
        viewModelScope.launch {
            repository.deleteMessage(messageId)
        }
    }

    fun createEvent(
        title: String,
        startAt: Long,
        endAt: Long,
        location: String?,
        note: String?,
        isDeadlineOnly: Boolean = false,
        deadlineAt: Long? = null,
        deadlineReminderIntervalHours: Int? = null,
        onDone: (Boolean, String?) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.createEvent(
                title = title,
                startAt = startAt,
                endAt = endAt,
                location = location,
                note = note,
                isDeadlineOnly = isDeadlineOnly,
                deadlineAt = deadlineAt,
                deadlineReminderIntervalHours = deadlineReminderIntervalHours
            )
            res.onSuccess { outcome ->
                if (outcome.conflicts.isNotEmpty()) {
                    _toast.value = "已创建，与 ${outcome.conflicts.size} 项时间重叠"
                }
                onDone(true, null)
            }
            res.onFailure { err -> onDone(false, err.message ?: "创建失败") }
        }
    }

    fun updateEvent(
        eventId: String,
        title: String,
        startAt: Long,
        endAt: Long,
        location: String,
        note: String,
        isDeadlineOnly: Boolean? = null,
        deadlineAt: Long? = null,
        deadlineReminderIntervalHours: Int? = null,
        includeDeadlineInterval: Boolean = false,
        onDone: (Boolean, String?) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.updateEvent(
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
            res.onSuccess { outcome ->
                if (outcome.conflicts.isNotEmpty()) {
                    _toast.value = "已保存，与 ${outcome.conflicts.size} 项时间重叠"
                }
                onDone(true, null)
            }
            res.onFailure { err -> onDone(false, err.message ?: "保存失败") }
        }
    }

    fun cancelEvent(eventId: String, onDone: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            val res = repository.cancelEvent(eventId)
            res.onSuccess { onDone(true) }
            res.onFailure { err ->
                _toast.value = err.message ?: "删除失败"
                onDone(false)
            }
        }
    }

    fun createGoal(
        title: String,
        instruction: String,
        cadence: String,
        hour: Int,
        minute: Int,
        weekday: Int,
        intervalMinutes: Int,
        onDone: (Boolean) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.createGoal(title, instruction, cadence, hour, minute, weekday, intervalMinutes)
            res.onSuccess { onDone(true) }
            res.onFailure { err ->
                _toast.value = err.message ?: "建立目标失败"
                onDone(false)
            }
        }
    }

    fun setGoalStatus(goalId: String, action: String) {
        viewModelScope.launch { repository.setGoalStatus(goalId, action) }
    }

    fun deleteGoal(goalId: String) {
        viewModelScope.launch { repository.deleteGoal(goalId) }
    }

    fun runGoal(goalId: String) {
        viewModelScope.launch { repository.runGoal(goalId) }
    }

    fun createMemory(content: String, kind: String) {
        viewModelScope.launch { repository.createMemory(content, kind) }
    }

    fun toggleMemoryPin(memoryId: String, pinned: Boolean) {
        viewModelScope.launch { repository.toggleMemoryPin(memoryId, pinned) }
    }

    fun deleteMemory(memoryId: String) {
        viewModelScope.launch { repository.deleteMemory(memoryId) }
    }
}
