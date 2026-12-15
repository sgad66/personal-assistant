package com.personalassistant.mobile.capture

import com.personalassistant.mobile.model.EventStatus
import com.personalassistant.mobile.model.ScheduleItem
import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.UUID

@Serializable
enum class CaptureState { REVIEW, ADDED, DUPLICATE, IGNORED }

@Serializable
data class CaptureEntry(
    val id: String = "capture-" + UUID.randomUUID(),
    val source: String,
    val engine: String,
    val received: Long,
    val draft: CaptureDraft,
    val state: CaptureState = CaptureState.REVIEW,
    val reason: String = "",
    val done: Boolean = false
) {
    fun schedule(now: Long, zone: ZoneId = ZoneId.systemDefault()): ScheduleItem? {
        val start = Instant.ofEpochMilli(draft.startAt ?: return null).atZone(zone)
        val end = Instant.ofEpochMilli(draft.endAt ?: return null).atZone(zone)
        if (end.toLocalDate() != start.toLocalDate() || !end.isAfter(start)) return null
        val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
        val offset = ChronoUnit.DAYS.between(today, start.toLocalDate())
        if (offset !in -3650..3650) return null
        val status = when {
            done || draft.endAt <= now -> EventStatus.ENDED
            draft.startAt <= now -> EventStatus.ACTIVE
            else -> EventStatus.UPCOMING
        }
        return ScheduleItem(
            id, draft.title, start.hour * 60 + start.minute, end.hour * 60 + end.minute,
            draft.location, source.substringBefore(" · "), status, offset.toInt()
        )
    }
}

@Serializable
data class CaptureBook(
    val rules: MessageRules = MessageRules(),
    val entries: List<CaptureEntry> = emptyList(),
    val recent: Map<String, Long> = emptyMap(),
    val notice: String = "",
    val unread: Boolean = false,
    val shareMode: ShareMode = ShareMode.OCR,
    val persistentOrb: Boolean = true
) {
    fun alreadyRead(message: ChatNotice): Boolean =
        recent[message.fingerprint]?.let { message.time - it < 10 * 60_000L } ?: false

    fun merge(events: List<ScheduleItem>, now: Long = System.currentTimeMillis()): List<ScheduleItem> =
        (events.filterNot { it.id.startsWith("capture-") } + entries.mapNotNull {
            if (it.state == CaptureState.ADDED) it.schedule(now) else null
        }).sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))

    fun receive(
        message: ChatNotice, analysis: CaptureAnalysis, events: List<ScheduleItem>, now: Long
    ): CaptureBook {
        if (alreadyRead(message)) return this
        var book = copy(
            recent = (recent.filterValues { now - it < 86_400_000 }.toList().takeLast(255).toMap() +
                (message.fingerprint to message.time)),
            notice = message.app + " · " + analysis.engine + if (analysis.drafts.isEmpty()) " · 没有新日程" else ""
        )
        for (draft in analysis.drafts.asReversed()) {
            if (draft.title.isBlank()) continue
            val entry = CaptureEntry(source = message.app + " · " + message.sender,
                engine = analysis.engine, received = message.time, draft = draft)
            book = book.place(entry, events, now, automatic = true)
        }
        return book
    }

    /** A forwarded message can only add a new event. Never edit an existing booking. */
    fun place(entry: CaptureEntry, events: List<ScheduleItem>, now: Long, automatic: Boolean): CaptureBook {
        val draft = entry.draft
        val slot = entry.schedule(now)
        val day = merge(events, now).filter { it.dayOffset == slot?.dayOffset && it.id != entry.id }
        val conflict = day.firstOrNull { slot != null && it.startMinute < slot.endMinute && it.endMinute > slot.startMinute }
        val duplicate = day.any { slot != null && it.startMinute == slot.startMinute && it.title.trim() == slot.title.trim() }
        val issue = when {
            draft.title.isBlank() -> "请填写事项名称"
            duplicate -> "日程中已有这一项"
            draft.startAt == null || draft.endAt == null -> "请补全起止时间"
            draft.startAt <= now -> "开始时间已过，请核对日期"
            slot == null || slot.endMinute <= slot.startMinute -> "请设置同一天内的起止时间"
            conflict != null -> "与「" + conflict.title.take(25) + "」冲突"
            automatic && draft.deadline -> "仅有截止时间，请核对时段"
            automatic && !rules.autoAdd -> "等待你确认"
            automatic && !draft.certain -> "时间或意图需要确认"
            else -> ""
        }
        val state = when {
            duplicate -> CaptureState.DUPLICATE
            issue.isNotEmpty() -> CaptureState.REVIEW
            else -> CaptureState.ADDED
        }
        val next = entry.copy(state = state, reason = issue)
        val list = listOf(next) + entries.filterNot { it.id == entry.id }
        // Bound the suggestion log, never discard a scheduled event to make room.
        val kept = list.filterIndexed { index, it -> index < 80 || it.state == CaptureState.ADDED }
        return copy(entries = kept, unread = unread || automatic)
    }

    fun update(id: String, change: (CaptureEntry) -> CaptureEntry): CaptureBook =
        copy(entries = entries.map { if (it.id == id) change(it) else it })

    fun remove(id: String): CaptureBook = copy(entries = entries.filterNot { it.id == id })

    // Apply edits made in the regular orbit/week screens to the version they saw.
    // An old foreground save cannot remove a concurrently accepted background item.
    fun reconcile(previous: CaptureBook, events: List<ScheduleItem>, now: Long): CaptureBook {
        val before = previous.entries.associateBy { it.id }
        val after = events.associateBy { it.id }
        return copy(entries = entries.map { entry ->
            if (before[entry.id] != entry || entry.state !in setOf(CaptureState.ADDED, CaptureState.IGNORED)) return@map entry
            val old = entry.schedule(now) ?: return@map entry
            val edited = after[entry.id] ?: return@map entry.copy(state = CaptureState.IGNORED, reason = "已取消")
            if (edited == old && entry.state == CaptureState.ADDED) return@map entry
            val day = LocalDate.now().plusDays(edited.dayOffset.toLong()).atStartOfDay(ZoneId.systemDefault())
            entry.copy(state = CaptureState.ADDED, reason = "", done = edited.status == EventStatus.ENDED,
                draft = entry.draft.copy(title = edited.title, location = edited.location,
                    startAt = day.plusMinutes(edited.startMinute.toLong()).toInstant().toEpochMilli(),
                    endAt = day.plusMinutes(edited.endMinute.toLong()).toInstant().toEpochMilli()))
        })
    }

    fun visible(today: LocalDate = LocalDate.now()): List<CaptureEntry> =
        entries.filter { it.state == CaptureState.REVIEW } + entries.filter {
            it.state != CaptureState.REVIEW &&
                it.received >= today.minusDays(30).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
        }.take(30)
}
