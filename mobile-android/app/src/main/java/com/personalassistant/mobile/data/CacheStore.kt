package com.personalassistant.mobile.data

import android.content.Context
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

@OptIn(ExperimentalSerializationApi::class)
val AppJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
}

class CacheStore(context: Context) {
    private val snapshotFile = File(context.filesDir, "snapshot.json")
    private val outboxFile = File(context.filesDir, "outbox.json")

    fun loadSnapshot(): Snapshot {
        if (!snapshotFile.exists()) return Snapshot()
        return try {
            AppJson.decodeFromString<Snapshot>(snapshotFile.readText(Charsets.UTF_8))
        } catch (_: Exception) {
            Snapshot()
        }
    }

    fun saveSnapshot(snapshot: Snapshot) {
        writeAtomically(snapshotFile, AppJson.encodeToString(snapshot))
    }

    fun loadOutbox(): List<OutboxItem> {
        if (!outboxFile.exists()) return emptyList()
        return try {
            AppJson.decodeFromString<List<OutboxItem>>(outboxFile.readText(Charsets.UTF_8))
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun saveOutbox(items: List<OutboxItem>) {
        writeAtomically(outboxFile, AppJson.encodeToString(items))
    }

    private fun writeAtomically(target: File, content: String) {
        val tmp = File(target.parentFile, "${target.name}.tmp")
        tmp.writeText(content, Charsets.UTF_8)
        if (!tmp.renameTo(target)) {
            target.writeText(content, Charsets.UTF_8)
            tmp.delete()
        }
    }
}
