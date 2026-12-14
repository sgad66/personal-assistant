package com.personalassistant.mobile.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.personalassistant.mobile.model.PersistedScheduleState
import com.personalassistant.mobile.model.SampleScheduleData
import kotlinx.coroutines.flow.first
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

private val Context.scheduleDataStore by preferencesDataStore(name = "pa_android_schedule")

class LocalStore(private val context: Context) {
    private val stateKey = stringPreferencesKey("persisted_state_v1")
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    suspend fun load(): PersistedScheduleState {
        val prefs = context.scheduleDataStore.data.first()
        val raw = prefs[stateKey]
        if (raw != null) {
            try {
                val decoded = json.decodeFromString<PersistedScheduleState>(raw)
                val hydratedEvents = if (decoded.events.isNotEmpty() && decoded.events.all { it.dayOffset == 0 }) {
                    (decoded.events + SampleScheduleData.weekSupplementEvents())
                        .sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
                } else {
                    decoded.events
                }
                return decoded.copy(events = hydratedEvents)
            } catch (_: Exception) {
            }
        }
        return PersistedScheduleState(
            events = SampleScheduleData.initialEvents(),
            todos = SampleScheduleData.initialTodos(),
            goals = SampleScheduleData.initialGoals()
        )
    }

    suspend fun save(state: PersistedScheduleState) {
        val encoded = json.encodeToString(state)
        context.scheduleDataStore.edit { prefs ->
            prefs[stateKey] = encoded
        }
    }
}
