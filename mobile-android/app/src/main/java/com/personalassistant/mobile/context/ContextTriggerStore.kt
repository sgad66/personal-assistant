package com.personalassistant.mobile.context

import android.content.Context
import com.personalassistant.mobile.data.AppJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.io.File

@Serializable
data class ContextStateFile(
    val anchors: List<PlaceAnchor> = listOf(
        PlaceAnchor(label = "家"),
        PlaceAnchor(label = "公司")
    ),
    val triggers: List<ContextTrigger> = emptyList(),
    val insideByPlace: Map<String, Boolean> = emptyMap(),
    val lastSsid: String? = null
)

class ContextTriggerStore(context: Context) {
    private val file = File(context.filesDir, "context_triggers.json")

    fun load(): ContextStateFile {
        if (!file.exists()) return ContextStateFile()
        return try {
            AppJson.decodeFromString<ContextStateFile>(file.readText(Charsets.UTF_8))
        } catch (_: Exception) {
            ContextStateFile()
        }
    }

    fun save(state: ContextStateFile) {
        val tmp = File(file.parentFile, "${file.name}.tmp")
        tmp.writeText(AppJson.encodeToString(state), Charsets.UTF_8)
        if (!tmp.renameTo(file)) {
            file.writeText(AppJson.encodeToString(state), Charsets.UTF_8)
            tmp.delete()
        }
    }

    fun addTrigger(trigger: ContextTrigger) {
        val cur = load()
        val hasAnchor = cur.anchors.any { it.label == trigger.placeLabel }
        val nextAnchors = if (hasAnchor || trigger.placeLabel == "开始移动") {
            cur.anchors
        } else {
            cur.anchors + PlaceAnchor(label = trigger.placeLabel)
        }
        save(cur.copy(anchors = nextAnchors, triggers = listOf(trigger) + cur.triggers))
    }

    fun toggleTrigger(triggerId: String, enabled: Boolean) {
        val cur = load()
        save(
            cur.copy(
                triggers = cur.triggers.map {
                    if (it.triggerId == triggerId) it.copy(enabled = enabled, triggeredAt = if (enabled) null else it.triggeredAt) else it
                }
            )
        )
    }

    fun deleteTrigger(triggerId: String) {
        val cur = load()
        save(cur.copy(triggers = cur.triggers.filterNot { it.triggerId == triggerId }))
    }

    fun upsertAnchor(anchor: PlaceAnchor) {
        val cur = load()
        val existing = cur.anchors.any { it.label == anchor.label }
        val next = if (existing) {
            cur.anchors.map { if (it.label == anchor.label) anchor else it }
        } else {
            cur.anchors + anchor
        }
        save(cur.copy(anchors = next))
    }

    fun markTriggered(triggerIds: Set<String>, at: Long) {
        if (triggerIds.isEmpty()) return
        val cur = load()
        save(
            cur.copy(
                triggers = cur.triggers.map {
                    if (triggerIds.contains(it.triggerId)) it.copy(triggeredAt = at) else it
                }
            )
        )
    }
}
