package com.personalassistant.mobile.data

import java.util.UUID
import kotlinx.serialization.Serializable

@Serializable
data class LibraryRow(
    val id: String, val type: String, val text: String, val updated: Long = 0,
    val status: String = "active", val pinned: Boolean = false, val kind: String = "fact",
    val role: String = "assistant", val created: Long = 0, val details: String = "",
    val progress: Int = 0, val cadence: String = "daily", val hour: Int = 9,
    val minute: Int = 0, val weekday: Int = 1, val intervalMinutes: Int = 60, val onceAt: Long? = null
)

@Serializable
data class LibraryChange(
    val before: LibraryRow? = null, val after: LibraryRow? = null,
    val attempted: Boolean = false, val issue: String? = null, val desktop: LibraryRow? = null
) {
    val id get() = (before ?: requireNotNull(after)).id
}

@Serializable
data class LibraryReply(val received: Boolean, val issue: String? = null)

fun Snapshot.library(): List<LibraryRow> =
    goals.map { LibraryRow(it.goalId, "goal", it.title, it.updatedAt, it.status, details = it.instruction,
        cadence = it.cadence, hour = it.hour, minute = it.minute, weekday = it.weekday,
        progress = it.progress, intervalMinutes = it.intervalMinutes, onceAt = it.onceAt) } +
    memories.map { LibraryRow(it.memoryId, "memory", it.content, it.updatedAt, pinned = it.pinned, kind = it.kind, created = it.createdAt) } +
    messages.map { LibraryRow(it.messageId, "message", it.content, role = it.role, created = it.createdAt) }

fun Snapshot.overlay(id: String, row: LibraryRow?): Snapshot {
    val oldGoal = goals.find { it.goalId == id }
    val oldMemory = memories.find { it.memoryId == id }
    val goal = row?.takeIf { it.type == "goal" }?.let {
        (oldGoal ?: GoalView(goalId = id)).copy(title = it.text, instruction = it.details, status = it.status,
            cadence = it.cadence, hour = it.hour, minute = it.minute, weekday = it.weekday, intervalMinutes = it.intervalMinutes,
            onceAt = it.onceAt, progress = it.progress, updatedAt = it.updated)
    }
    val memory = row?.takeIf { it.type == "memory" }?.let {
        (oldMemory ?: MemoryView(memoryId = id)).copy(content = it.text, pinned = it.pinned, kind = it.kind,
            createdAt = it.created, updatedAt = it.updated)
    }
    val message = row?.takeIf { it.type == "message" }?.let { ConversationMessageDto(id, it.role, it.text, createdAt = it.created) }
    return copy(goals = listOfNotNull(goal) + goals.filterNot { it.goalId == id },
        memories = listOfNotNull(memory) + memories.filterNot { it.memoryId == id },
        messages = (messages.filterNot { it.messageId == id } + listOfNotNull(message)).sortedBy { it.createdAt })
}

fun Snapshot.changeLibrary(id: String, row: LibraryRow?, share: Boolean = false): Snapshot {
    val next = overlay(id, row)
    if (!paired || (id in phoneOnly && !share)) return next.copy(phoneOnly = if (row == null) phoneOnly - id else phoneOnly + id)
    val unsent = changes.lastOrNull { it.id == id }?.takeUnless { it.attempted }
    val before = if (share) null else if (unsent != null) unsent.before else library().find { it.id == id }
    val queue = if (unsent == null) changes else changes - unsent
    return next.copy(phoneOnly = phoneOnly - id, changes = if (before == row) queue else queue + LibraryChange(before, row))
}

fun Snapshot.mergeLibrary(remote: Snapshot): Snapshot {
    val rows = remote.library().associateBy { it.id }
    return changes.fold(this) { snap, change -> snap.overlay(change.id, change.after) }.copy(
        changes = changes.map { if (it.issue == null) it else it.copy(desktop = rows[it.id]) }
    )
}

fun Snapshot.resolveLibrary(id: String, keepCopy: Boolean): Snapshot {
    val item = changes.firstOrNull { it.id == id && it.issue != null } ?: return this
    val desired = changes.last { it.id == id }.after
    val accepted = overlay(id, item.desktop).copy(changes = changes.filterNot { it.id == id })
    if (!keepCopy || desired == null) return accepted
    val copyId = "mobile_${UUID.randomUUID()}"
    return accepted.overlay(copyId, desired.copy(id = copyId)).copy(phoneOnly = phoneOnly + copyId)
}
