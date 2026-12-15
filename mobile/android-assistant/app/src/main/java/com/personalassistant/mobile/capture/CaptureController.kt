package com.personalassistant.mobile.capture

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import com.personalassistant.mobile.data.LocalStore
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.net.WanRelayClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

@Serializable
enum class ShareMode(val label: String) { LOCAL("仅手机"), OCR("传文字"), IMAGE("传图片") }

data class ScreenshotState(
    val preview: Bitmap? = null,
    val previewText: String? = null,
    val reading: Boolean = false,
    val mode: ShareMode = ShareMode.LOCAL,
    val running: Boolean = false,
    val result: List<CaptureEntry>? = null,
    val engine: String = "",
    val text: String = "",
    val error: String? = null
) {
    val isText: Boolean get() = preview == null && !previewText.isNullOrBlank()
}

class CaptureController(
    private val context: Context,
    private val store: LocalStore,
    private val relay: WanRelayClient,
    private val scope: CoroutineScope
) {
    private val assistant = CaptureAssistant(context, relay)
    private var job: Job? = null
    private var preferredMode: ShareMode = ShareMode.OCR
    private val _screen = MutableStateFlow<ScreenshotState?>(null)
    val screen = _screen.asStateFlow()
    private val _pickRequests = MutableStateFlow(0)
    val pickRequests = _pickRequests.asStateFlow()

    fun requestPickImage() {
        _pickRequests.value += 1
    }

    init {
        scope.launch {
            store.captures.collect { book -> preferredMode = book.shareMode }
        }
    }

    private fun resolveMode(forText: Boolean, requested: ShareMode? = null): ShareMode {
        val online = relay.status.value == WanStatus.CONNECTED
        if (!online) return ShareMode.LOCAL
        val base = requested ?: preferredMode
        return if (forText && base == ShareMode.IMAGE) ShareMode.OCR else base
    }

    fun close() {
        job?.cancel()
        _screen.value = null
    }

    fun open(uri: Uri) {
        job?.cancel()
        val mode = resolveMode(forText = false)
        _screen.value = ScreenshotState(reading = true, mode = mode)
        job = scope.launch {
            try {
                val image = withContext(Dispatchers.IO) { ScreenshotReader.load(context.contentResolver, uri) }
                _screen.value = ScreenshotState(preview = image, mode = mode)
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (_: Exception) {
                _screen.value = ScreenshotState(error = "无法打开图片，请重新选择一张截图")
            }
        }
    }

    fun openText(raw: String) {
        val cleaned = raw.trim().take(8000)
        if (cleaned.isBlank()) return
        job?.cancel()
        _screen.value = ScreenshotState(previewText = cleaned, mode = resolveMode(forText = true))
    }

    fun accept(bitmap: Bitmap, mode: ShareMode) {
        job?.cancel()
        _screen.value = ScreenshotState(preview = bitmap, mode = resolveMode(forText = false, requested = mode))
        feed()
    }

    fun acceptText(raw: String, mode: ShareMode) {
        val cleaned = raw.trim().take(8000)
        if (cleaned.isBlank()) return
        job?.cancel()
        _screen.value = ScreenshotState(previewText = cleaned, mode = resolveMode(forText = true, requested = mode))
        feed()
    }

    fun reanalyze(mode: ShareMode) {
        val current = _screen.value ?: return
        if (current.running) return
        val nextMode = resolveMode(forText = current.isText, requested = mode)
        _screen.value = current.copy(mode = nextMode, result = null, error = null)
        feed()
    }

    fun feed() {
        val before = _screen.value ?: return
        if (before.running) return
        val isText = before.isText
        val bitmap = before.preview
        val rawText = before.previewText?.trim().orEmpty()
        if (!isText && bitmap == null) return
        if (isText && rawText.isBlank()) return
        val at = System.currentTimeMillis()
        _screen.value = before.copy(running = true, result = null, error = null)
        job = scope.launch {
            try {
                if (isText) {
                    val analysis = assistant.analyze(rawText, false, at, before.mode != ShareMode.LOCAL, null)
                    val entries = analysis.drafts.map { draft ->
                        CaptureEntry(
                            source = "文字",
                            engine = analysis.engine,
                            received = at,
                            draft = draft,
                            reason = if (draft.deadline) "仅有截止时间，请核对时段" else "请核对时间和地点"
                        )
                    }
                    _screen.value = before.copy(running = false, result = entries, text = rawText, engine = analysis.engine)
                    return@launch
                }
                val photo = checkNotNull(bitmap)
                val read = withContext(Dispatchers.IO) { runCatching { ScreenshotReader.text(photo) } }
                val text = read.getOrNull().orEmpty()
                val jpeg = if (before.mode == ShareMode.IMAGE) withContext(Dispatchers.IO) { ScreenshotReader.jpeg(photo) } else null
                if (text.isBlank() && jpeg == null) {
                    val reason = when (read.exceptionOrNull()) {
                        is java.util.concurrent.TimeoutException -> "识图超时，请稍后重试"
                        null -> "没读到清晰文字，请裁剪到正文后再试"
                        else -> "手机识图暂时不可用，请稍后重试"
                    }
                    _screen.value = before.copy(running = false, result = emptyList(), error = reason)
                    return@launch
                }
                val analysis = assistant.analyze(text, true, at, before.mode != ShareMode.LOCAL, jpeg)
                val entries = analysis.drafts.map { draft ->
                    CaptureEntry(
                        source = "截图",
                        engine = analysis.engine,
                        received = at,
                        draft = draft,
                        reason = if (draft.deadline) "仅有截止时间，请核对时段" else "请核对时间和地点"
                    )
                }
                _screen.value = before.copy(running = false, result = entries, text = text, engine = analysis.engine)
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (_: Exception) {
                _screen.value = before.copy(running = false, result = emptyList(), error = "识别未完成，请重新尝试")
            }
        }
    }

    fun replaceResult(id: String, updated: CaptureEntry?) {
        _screen.update { state -> state?.copy(result = state.result?.mapNotNull { if (it.id == id) updated else it }) }
    }

    fun savePreferences(shareMode: ShareMode? = null, persistentOrb: Boolean? = null) {
        scope.launch {
            store.changeCaptures { book, _ ->
                book.copy(
                    shareMode = shareMode ?: book.shareMode,
                    persistentOrb = persistentOrb ?: book.persistentOrb
                )
            }
        }
    }

    fun saveRules(rules: MessageRules) {
        scope.launch {
            store.changeCaptures { book, _ ->
                book.copy(rules = rules.copy(changedAt = System.currentTimeMillis()), notice = "")
            }
        }
    }

    fun markRead() {
        scope.launch { store.changeCaptures { book, _ -> book.copy(unread = false) } }
    }

    fun dismiss(id: String) {
        scope.launch { store.changeCaptures { book, _ -> book.remove(id) } }
    }

    suspend fun confirm(entry: CaptureEntry): CaptureEntry {
        var outcome: CaptureEntry? = null
        store.changeCaptures { book, events ->
            val existing = book.entries.firstOrNull { it.id == entry.id && it.state == CaptureState.ADDED }
            val next = if (existing != null) book else book.place(entry, events, System.currentTimeMillis(), automatic = false)
            outcome = next.entries.first { it.id == entry.id }
            // Leave rejected edits and unconfirmed captures out of storage.
            if (outcome?.state == CaptureState.ADDED) next else book
        }
        return checkNotNull(outcome)
    }
}
