package com.personalassistant.mobile.data

import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.util.UUID

@Serializable
data class PocketNote(
    val id: String,
    val type: String,
    val day: String,
    val text: String = "",
    val done: Boolean = false,
    val modified: Long = 0,
    val due: String? = null,
    val ai: String? = null,
    val extra: RecordExtra? = null
) {
    val key get() = "$type:$id"
    val content get() = RecordValue(text, done, extra = extra)
    val maxLength get() = when (type) {
        "todo" -> 120
        "review" -> 6000
        else -> 100_000
    }

    companion object {
        fun draft(type: String, day: LocalDate = LocalDate.now()): PocketNote {
            val id = if (type == "review") "review-$day" else UUID.randomUUID().toString()
            return PocketNote(id, type, day.toString())
        }
    }
}

fun List<PocketNote>.forTab(type: String): List<PocketNote> =
    filter { it.type == type }.sortedWith(
        compareBy<PocketNote> { it.done }
            .thenByDescending { if (type == "review") it.day else "" }
            .thenByDescending { it.modified }
    )
