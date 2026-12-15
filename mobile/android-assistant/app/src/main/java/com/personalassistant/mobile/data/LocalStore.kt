package com.personalassistant.mobile.data

import android.content.Context
import com.personalassistant.mobile.capture.CaptureBook
import com.personalassistant.mobile.model.ScheduleItem
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.serialization.encodeToString
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.personalassistant.mobile.model.AppFontPreset
import com.personalassistant.mobile.model.AppFontScale
import com.personalassistant.mobile.model.MonitorSource
import com.personalassistant.mobile.model.PersistedScheduleState
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

private val Context.scheduleDataStore by preferencesDataStore(name = "pa_android_schedule")

data class LoadedAppData(
    val scheduleState: PersistedScheduleState,
    val fontPreset: AppFontPreset,
    val fontScale: AppFontScale,
    val monitorSources: List<MonitorSource>
)

class LocalStore(private val context: Context) {
    private val stateKey = stringPreferencesKey("persisted_state_v1")
    private val fontPresetKey = stringPreferencesKey("app_font_preset_v1")
    private val fontScaleKey = stringPreferencesKey("app_font_scale_v1")
    private val monitorSourcesKey = stringPreferencesKey("monitor_sources_v1")
    private val captureKey = stringPreferencesKey("capture_book_v1")
    private val writeMutex = Mutex()

    private fun decodeBook(encoded: String?): CaptureBook = encoded?.let {
        runCatching { LocalStoreCodec.json.decodeFromString<CaptureBook>(it) }.getOrNull()
    } ?: CaptureBook()

    val captures = context.scheduleDataStore.data.map { decodeBook(it[captureKey]) }.distinctUntilChanged()

    suspend fun changeCaptures(change: (CaptureBook, List<ScheduleItem>) -> CaptureBook): CaptureBook {
        val prefs = context.scheduleDataStore.edit {
            val book = decodeBook(it[captureKey])
            val events = LocalStoreCodec.decodeOrSeedState(it[stateKey], System.currentTimeMillis()).events
            val next = change(book, events)
            if (next != book) it[captureKey] = LocalStoreCodec.json.encodeToString(next)
        }
        return decodeBook(prefs[captureKey])
    }

    suspend fun loadAll(): LoadedAppData {
        val now = System.currentTimeMillis()
        val prefs = context.scheduleDataStore.data.first()
        return LoadedAppData(
            scheduleState = LocalStoreCodec.decodeOrSeedState(prefs[stateKey], now),
            fontPreset = AppFontPreset.fromStorageKey(prefs[fontPresetKey]),
            fontScale = AppFontScale.fromStorageKey(prefs[fontScaleKey]),
            monitorSources = LocalStoreCodec.decodeMonitorSources(prefs[monitorSourcesKey])
        )
    }

    suspend fun load(): PersistedScheduleState = loadAll().scheduleState

    suspend fun save(state: PersistedScheduleState, previous: CaptureBook = CaptureBook()) {
        // Captures use absolute timestamps and a separate atomic ledger, including while
        // the activity is closed. A stale activity snapshot must never overwrite them.
        val encoded = LocalStoreCodec.encodeState(state.copy(events = state.events.filterNot { it.id.startsWith("capture-") }))
        writeMutex.withLock {
            context.scheduleDataStore.edit { prefs ->
                prefs[stateKey] = encoded
                if (previous.entries.isNotEmpty()) {
                    val book = decodeBook(prefs[captureKey])
                    val next = book.reconcile(previous, state.events, System.currentTimeMillis())
                    if (next != book) prefs[captureKey] = LocalStoreCodec.json.encodeToString(next)
                }
            }
        }
    }

    suspend fun saveAppearance(fontPreset: AppFontPreset, fontScale: AppFontScale) {
        writeMutex.withLock {
            context.scheduleDataStore.edit { prefs ->
                prefs[fontPresetKey] = fontPreset.storageKey
                prefs[fontScaleKey] = fontScale.storageKey
            }
        }
    }

    suspend fun saveMonitorSources(sources: List<MonitorSource>) {
        val encoded = LocalStoreCodec.encodeMonitorSources(sources)
        writeMutex.withLock {
            context.scheduleDataStore.edit { prefs ->
                prefs[monitorSourcesKey] = encoded
            }
        }
    }

    suspend fun clearAllData(resetAppearance: Boolean) {
        val clearedState = LocalStoreCodec.encodeState(LocalStoreCodec.emptyClearedState())
        val clearedMonitor = LocalStoreCodec.encodeMonitorSources(emptyList())
        writeMutex.withLock {
            context.scheduleDataStore.edit { prefs ->
                prefs[stateKey] = clearedState
                prefs[monitorSourcesKey] = clearedMonitor
                prefs.remove(captureKey)
                if (resetAppearance) {
                    prefs.remove(fontPresetKey)
                    prefs.remove(fontScaleKey)
                }
            }
            runCatching {
                context.cacheDir?.listFiles()?.forEach { it.deleteRecursively() }
            }
        }
    }
}
