package com.personalassistant.mobile.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.util.UUID

private val Context.pairingDataStore: DataStore<Preferences> by preferencesDataStore(name = "pa_pairing")

data class PairingConfig(
    val deviceId: String = "",
    val deviceSecret: String = "",
    val hosts: List<String> = emptyList(),
    val port: Int = 38517,
    val desktopName: String = "",
    val lastSyncAt: Long = 0L
) {
    val isPaired: Boolean
        get() = deviceId.isNotBlank() && deviceSecret.isNotBlank() && hosts.isNotEmpty()
}

class PairingStore(private val context: Context) {
    private object Keys {
        val DEVICE_ID = stringPreferencesKey("device_id")
        val DEVICE_SECRET = stringPreferencesKey("device_secret")
        val HOSTS = stringPreferencesKey("hosts")
        val PORT = intPreferencesKey("port")
        val DESKTOP_NAME = stringPreferencesKey("desktop_name")
        val LAST_SYNC_AT = longPreferencesKey("last_sync_at")
        val HAPTICS_ENABLED = booleanPreferencesKey("haptics_enabled")
        val STANDALONE_MODE = booleanPreferencesKey("standalone_mode")
        val SCREENSHOT_WATCH_ENABLED = booleanPreferencesKey("screenshot_watch_enabled")
        val CONTEXT_MONITOR_ENABLED = booleanPreferencesKey("context_monitor_enabled")
        val WEB_SEARCH_ENABLED = booleanPreferencesKey("web_search_enabled")
        val FLIP_FOCUS_ENABLED = booleanPreferencesKey("flip_focus_enabled")
        val DEADLINE_INTERVAL_HOURS = intPreferencesKey("deadline_interval_hours")
        val DEADLINE_REMINDER_TIME = stringPreferencesKey("deadline_reminder_time")
    }

    val hapticsEnabledFlow: Flow<Boolean> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.HAPTICS_ENABLED] ?: true
    }

    val standaloneModeFlow: Flow<Boolean> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.STANDALONE_MODE] ?: false
    }

    val screenshotWatchEnabledFlow: Flow<Boolean> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.SCREENSHOT_WATCH_ENABLED] ?: false
    }

    val contextMonitorEnabledFlow: Flow<Boolean> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.CONTEXT_MONITOR_ENABLED] ?: false
    }

    val webSearchEnabledFlow: Flow<Boolean> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.WEB_SEARCH_ENABLED] ?: true
    }

    val flipFocusEnabledFlow: Flow<Boolean> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.FLIP_FOCUS_ENABLED] ?: true
    }

    val deadlineIntervalHoursFlow: Flow<Int> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.DEADLINE_INTERVAL_HOURS] ?: 24
    }

    val deadlineReminderTimeFlow: Flow<String> = context.pairingDataStore.data.map { prefs ->
        prefs[Keys.DEADLINE_REMINDER_TIME] ?: "09:30"
    }

    suspend fun setHapticsEnabled(enabled: Boolean) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.HAPTICS_ENABLED] = enabled
        }
    }

    suspend fun setStandaloneMode(enabled: Boolean) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.STANDALONE_MODE] = enabled
        }
    }

    suspend fun setScreenshotWatchEnabled(enabled: Boolean) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.SCREENSHOT_WATCH_ENABLED] = enabled
        }
    }

    suspend fun setContextMonitorEnabled(enabled: Boolean) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.CONTEXT_MONITOR_ENABLED] = enabled
        }
    }

    suspend fun setWebSearchEnabled(enabled: Boolean) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.WEB_SEARCH_ENABLED] = enabled
        }
    }

    suspend fun setFlipFocusEnabled(enabled: Boolean) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.FLIP_FOCUS_ENABLED] = enabled
        }
    }

    suspend fun setDeadlineDefaults(intervalHours: Int, dailyTime: String) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.DEADLINE_INTERVAL_HOURS] = intervalHours.coerceIn(1, 168)
            prefs[Keys.DEADLINE_REMINDER_TIME] = dailyTime
        }
    }

    val flow: Flow<PairingConfig> = context.pairingDataStore.data.map { prefs ->
        PairingConfig(
            deviceId = prefs[Keys.DEVICE_ID] ?: "",
            deviceSecret = prefs[Keys.DEVICE_SECRET] ?: "",
            hosts = (prefs[Keys.HOSTS] ?: "").split(',').map { it.trim() }.filter { it.isNotEmpty() },
            port = prefs[Keys.PORT] ?: 38517,
            desktopName = prefs[Keys.DESKTOP_NAME] ?: "",
            lastSyncAt = prefs[Keys.LAST_SYNC_AT] ?: 0L
        )
    }

    suspend fun ensureDeviceId(): String {
        val existing = flow.first().deviceId
        if (existing.isNotBlank()) return existing
        val generated = "android_${UUID.randomUUID()}"
        context.pairingDataStore.edit { prefs ->
            if ((prefs[Keys.DEVICE_ID] ?: "").isBlank()) {
                prefs[Keys.DEVICE_ID] = generated
            }
        }
        return flow.first().deviceId
    }

    suspend fun current(): PairingConfig {
        val cfg = flow.first()
        return if (cfg.deviceId.isBlank()) {
            cfg.copy(deviceId = ensureDeviceId())
        } else {
            cfg
        }
    }

    suspend fun savePaired(
        deviceId: String,
        deviceSecret: String,
        hosts: List<String>,
        port: Int,
        desktopName: String
    ) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.DEVICE_ID] = deviceId
            prefs[Keys.DEVICE_SECRET] = deviceSecret
            prefs[Keys.HOSTS] = hosts.joinToString(",")
            prefs[Keys.PORT] = port
            prefs[Keys.DESKTOP_NAME] = desktopName
        }
    }

    suspend fun updateLastSync(at: Long) {
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.LAST_SYNC_AT] = at
        }
    }

    suspend fun clearPairing() {
        val nextDeviceId = "android_${UUID.randomUUID()}"
        context.pairingDataStore.edit { prefs ->
            prefs[Keys.DEVICE_ID] = nextDeviceId
            prefs.remove(Keys.DEVICE_SECRET)
            prefs.remove(Keys.HOSTS)
            prefs.remove(Keys.PORT)
            prefs.remove(Keys.DESKTOP_NAME)
            prefs.remove(Keys.LAST_SYNC_AT)
        }
    }
}
