package com.personalassistant.mobile.data

import java.time.LocalDate
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString

@Serializable
data class PhoneFile(val name: String, val data: String)

@Serializable
data class RecordExtra(
    val deadline: String? = null, val place: String? = null, val minutes: Int? = null,
    val parent: String? = null, val html: String? = null, val summary: String? = null,
    val source: String? = null, val file: PhoneFile? = null, val report: String? = null
)

@Serializable
data class RecordValue(
    val text: String, val done: Boolean = false,
    val day: String? = null, val due: String? = null, val ai: String? = null, val extra: RecordExtra? = null
) {
    val content get() = RecordValue(text, done, extra = extra)
}

@Serializable
data class RecordChange(val key: String, val before: RecordValue?, val after: RecordValue?)

@Serializable
data class RecordRequest(val cursor: String? = null, val changes: List<RecordChange> = emptyList(), val details: Boolean = false)

@Serializable
data class RecordEntry(val key: String, val value: RecordValue? = null, val issue: String? = null)

@Serializable
data class RecordReply(val cursor: String, val full: Boolean, val entries: List<RecordEntry>)

private fun RecordValue.note(key: String, old: PocketNote?): PocketNote = PocketNote(
    id = key.substringAfter(':'), type = key.substringBefore(':'),
    day = day ?: old?.day ?: LocalDate.now().toString(), text = text, done = done,
    modified = if (old?.content == content) old.modified else System.currentTimeMillis(),
    due = due, ai = ai, extra = extra
)

@Serializable
data class PocketBook(
    val items: Map<String, PocketNote> = emptyMap(),
    val owner: String? = null,
    val paused: Boolean = false,
    val base: Map<String, RecordValue> = emptyMap(),
    val cursor: String? = null,
    val owned: Set<String> = emptySet(),
    val conflicts: Map<String, String> = emptyMap(),
    val inFlight: RecordRequest? = null
) {
    val enabled get() = owner != null && !paused

    // Old installations stored a separate JSON string under each note ID.
    companion object {
        fun load(values: Map<String, *>): PocketBook {
            val saved = values["book"] as? String
            if (saved != null) return AppJson.decodeFromString(saved)
            val notes = values.values.filterIsInstance<String>().map { AppJson.decodeFromString<PocketNote>(it) }
            val items = notes.associateBy { it.key }
            return PocketBook(items = items, owned = items.keys)
        }
    }

    fun detach(): PocketBook {
        if (owner == null) return this
        val local = items.filterValues { it.key in owned || it.content != base[it.key]?.content }
            .mapValues { (key, row) ->
                val summary = row.extra?.summary?.takeIf { key in owned || it != base[key]?.extra?.summary }
                row.copy(due = row.extra?.deadline, ai = summary,
                    extra = row.extra?.copy(summary = summary)?.takeUnless { it == RecordExtra() })
            }.filterValues { it.text.isNotEmpty() || !it.ai.isNullOrBlank() }
        return PocketBook(items = local, owned = local.keys)
    }

    fun edit(previous: PocketNote, updated: PocketNote?): PocketBook {
        val key = previous.key
        val current = items[key]
        val keepSummary = current?.takeIf { !it.ai.isNullOrBlank() }?.copy(text = "")
        val value = updated ?: keepSummary
        val next = value?.copy(modified = System.currentTimeMillis(), due = value.extra?.deadline,
            ai = value.extra?.summary ?: current?.ai)
        val original = previous.takeIf { it.modified != 0L }?.content
        val issue = when {
            next?.content == base[key]?.content -> null
            current?.content != original && current?.content != next?.content -> "编辑期间记录已变化"
            else -> conflicts[key]
        }
        return copy(
            items = if (next == null) items - key else items + (key to next),
            // Editing a desktop item does not turn the original into a phone-created item.
            owned = when {
                key in base -> owned
                updated == null -> owned - key
                else -> owned + key
            },
            conflicts = if (issue == null) conflicts - key else conflicts + (key to issue)
        )
    }

    // Legacy notes had no length limit. Keep oversized edits local without blocking other changes.
    fun tooLongOnDesktop(key: String) = (base[key]?.text?.length ?: 0) > 100_000

    fun tooLong(key: String): Boolean {
        val note = items[key]
        return (note != null && note.text.length > note.maxLength) || tooLongOnDesktop(key)
    }

    fun pending(): List<RecordChange> = (items.keys + base.keys).mapNotNull { key ->
        val before = base[key]?.content
        val after = items[key]?.content
        if (before == after || key in conflicts) null else RecordChange(key, before, after)
    }

    fun request(): RecordRequest {
        inFlight?.let { return it }
        // Keep even heavily escaped UTF-8 requests below the server's body limit.
        var remaining = 2_000_000
        val batch = pending().filterNot { tooLong(it.key) }.take(40).takeWhile {
            remaining -= AppJson.encodeToString(it).length
            remaining >= 0
        }
        return RecordRequest(cursor, batch)
    }

    fun accept(sent: RecordRequest, reply: RecordReply): PocketBook {
        val changes = sent.changes.associateBy { it.key }
        val delta = reply.entries.associateBy { it.key }
        require(delta.keys.containsAll(changes.keys))
        if (!reply.full && delta.isEmpty()) return if (reply.cursor == cursor) this else copy(cursor = reply.cursor)
        val next = items.toMutableMap()
        val remote = if (reply.full) mutableMapOf() else base.toMutableMap()
        val issues = conflicts.toMutableMap()
        val keys = if (reply.full) delta.keys + base.keys else delta.keys
        for (key in keys) {
            val entry = delta[key]
            val value = entry?.value
            if (value == null) remote.remove(key) else remote[key] = value
            val local = items[key]
            val change = changes[key]
            val dirty = local?.content != base[key]?.content
            // An edit made during the request must be compared against the acknowledged version next time.
            val newer = change != null && change.after != local?.content
            val problem = when {
                local?.content == value?.content -> null
                entry?.issue != null -> entry.issue
                key in conflicts -> conflicts[key]
                change == null && dirty && value?.content != base[key]?.content -> "两端内容不同"
                else -> null
            }
            if (problem == null) issues.remove(key) else issues[key] = problem
            if (problem != null || newer || (change == null && dirty)) {
                if (local != null) next[key] = local.copy(ai = local.extra?.summary ?: value?.ai,
                    due = if (local.extra?.deadline != base[key]?.extra?.deadline) local.extra?.deadline else value?.due)
            } else if (value == null) next.remove(key)
            else next[key] = value.note(key, local)
        }
        return copy(items = next, base = remote, cursor = reply.cursor, conflicts = issues,
            owned = owned.intersect(next.keys + issues.keys), inFlight = null)
    }

    fun resolve(key: String, keepCopy: Boolean): PocketBook {
        if (key !in conflicts) return this
        val local = items[key]
        val desktop = base[key]?.note(key, local)
        val resolved = copy(
            conflicts = conflicts - key,
            items = if (desktop == null) items - key else items + (key to desktop),
            owned = if (desktop == null) owned - key else owned
        )
        if (!keepCopy || local == null) return resolved
        // A day has only one review. Keep a second version as a thought.
        val draft = PocketNote.draft(if (local.type == "review") "thought" else local.type)
        val text = if (local.type == "review") listOfNotNull("${local.day} 复盘", local.text,
            local.extra?.summary?.takeIf { it != desktop?.ai }).joinToString("\n") else local.text
        return resolved.edit(draft, draft.copy(text = text, done = local.done, extra = local.extra?.takeUnless { local.type == "review" }))
    }
}
