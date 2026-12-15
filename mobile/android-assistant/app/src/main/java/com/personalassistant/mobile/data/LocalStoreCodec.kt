package com.personalassistant.mobile.data

import com.personalassistant.mobile.model.MonitorSource
import com.personalassistant.mobile.model.NebulaSampleFactory
import com.personalassistant.mobile.model.PersistedScheduleState
import com.personalassistant.mobile.model.SampleScheduleData
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

object LocalStoreCodec {
    val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    fun emptyClearedState(): PersistedScheduleState = PersistedScheduleState(
        events = emptyList(),
        todos = emptyList(),
        goals = emptyList(),
        wanMessages = emptyList(),
        pairCode = "",
        deviceName = "我的安卓手机",
        wanAutoConnect = false,
        satellites = emptyList(),
        asteroids = emptyList(),
        categoryOverrides = emptyMap(),
        nebulaSeeded = true
    )

    fun encodeState(state: PersistedScheduleState): String = json.encodeToString(state)

    fun decodeOrSeedState(raw: String?, nowMs: Long): PersistedScheduleState {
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
                    satellites = if (needsNebulaSeed) NebulaSampleFactory.initialRealSatellites(nowMs) else decoded.satellites,
                    asteroids = if (needsNebulaSeed) NebulaSampleFactory.initialRealAsteroids(nowMs) else decoded.asteroids,
                    nebulaSeeded = true
                )
            } catch (_: Exception) {
            }
        }
        return PersistedScheduleState(
            events = SampleScheduleData.initialEvents(),
            todos = SampleScheduleData.initialTodos(),
            goals = SampleScheduleData.initialGoals(),
            satellites = NebulaSampleFactory.initialRealSatellites(nowMs),
            asteroids = NebulaSampleFactory.initialRealAsteroids(nowMs),
            nebulaSeeded = true
        )
    }

    fun encodeMonitorSources(sources: List<MonitorSource>): String = json.encodeToString(sources)

    fun decodeMonitorSources(raw: String?): List<MonitorSource> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            json.decodeFromString<List<MonitorSource>>(raw)
        } catch (_: Exception) {
            emptyList()
        }
    }
}
