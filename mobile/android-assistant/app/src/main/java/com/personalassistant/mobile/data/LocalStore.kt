package com.personalassistant.mobile.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.personalassistant.mobile.model.NebulaSampleFactory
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
        val now = System.currentTimeMillis()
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
                val needsNebulaSeed = !decoded.nebulaSeeded && decoded.satellites.isEmpty() && decoded.asteroids.isEmpty()
                return decoded.copy(
                    events = hydratedEvents,
                    satellites = if (needsNebulaSeed) NebulaSampleFactory.initialRealSatellites(now) else decoded.satellites,
                    asteroids = if (needsNebulaSeed) NebulaSampleFactory.initialRealAsteroids(now) else decoded.asteroids,
                    nebulaSeeded = true
                )
            } catch (_: Exception) {
            }
        }
        return PersistedScheduleState(
            events = SampleScheduleData.initialEvents(),
            todos = SampleScheduleData.initialTodos(),
            goals = SampleScheduleData.initialGoals(),
            satellites = NebulaSampleFactory.initialRealSatellites(now),
            asteroids = NebulaSampleFactory.initialRealAsteroids(now),
            nebulaSeeded = true
        )
    }

    suspend fun save(state: PersistedScheduleState) {
        val encoded = json.encodeToString(state)
        context.scheduleDataStore.edit { prefs ->
            prefs[stateKey] = encoded
        }
    }
}
