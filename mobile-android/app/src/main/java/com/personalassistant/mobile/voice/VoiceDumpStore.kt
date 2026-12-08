package com.personalassistant.mobile.voice

import android.content.Context
import com.personalassistant.mobile.data.AppJson
import kotlinx.serialization.encodeToString
import java.io.File

class VoiceDumpStore(context: Context) {
    private val file = File(context.filesDir, "voice_dumps.json")

    fun loadAll(): List<VoiceDumpEntry> {
        if (!file.exists()) return emptyList()
        return try {
            AppJson.decodeFromString<List<VoiceDumpEntry>>(file.readText(Charsets.UTF_8))
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun add(entry: VoiceDumpEntry) {
        val next = (listOf(entry) + loadAll()).take(40)
        saveAll(next)
    }

    fun markScheduleIngested(dumpId: String, scheduleIndex: Int) {
        val next = loadAll().map { dump ->
            if (dump.dumpId != dumpId) dump
            else dump.copy(
                schedules = dump.schedules.mapIndexed { idx, s ->
                    if (idx == scheduleIndex) s.copy(ingested = true) else s
                }
            )
        }
        saveAll(next)
    }

    fun acknowledge(dumpId: String) {
        val next = loadAll().map {
            if (it.dumpId == dumpId) it.copy(acknowledged = true) else it
        }
        saveAll(next)
    }

    private fun saveAll(items: List<VoiceDumpEntry>) {
        val tmp = File(file.parentFile, "${file.name}.tmp")
        tmp.writeText(AppJson.encodeToString(items), Charsets.UTF_8)
        if (!tmp.renameTo(file)) {
            file.writeText(AppJson.encodeToString(items), Charsets.UTF_8)
            tmp.delete()
        }
    }
}
