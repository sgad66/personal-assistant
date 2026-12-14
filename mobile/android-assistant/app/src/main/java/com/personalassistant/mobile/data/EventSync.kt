package com.personalassistant.mobile.data

import java.util.UUID

fun newMobileEventId() = "evt_m_" + UUID.randomUUID().toString().replace("-", "")

// The first connection is not consent to send old notes, memories or conversations.
fun Snapshot.connectPhone(): Snapshot = copy(
    paired = true,
    phoneOnly = buildSet {
        events.forEach { add(it.eventId) }
        goals.forEach { add(it.goalId) }
        memories.forEach { add(it.memoryId) }
        messages.forEach { add(it.messageId) }
    }
)

fun Snapshot.disconnectPhone(outbox: List<OutboxItem>): Snapshot {
    val keep = phoneOnly + changes.map { it.id }
    val pendingIds = pendingEvents.map { it.eventId }.toSet()
    return Snapshot(
        events = events.filter { it.eventId in phoneOnly || it.eventId in pendingIds },
        goals = goals.filter { it.goalId in keep },
        memories = memories.filter { it.memoryId in keep },
        messages = messages.filter { it.messageId in keep } + outbox.map {
            ConversationMessageDto(it.clientMessageId, "user", it.text, createdAt = it.createdAt, status = "unsent")
        },
        proactiveSettings = proactiveSettings
    )
}

fun Snapshot.mergeDesktop(remote: Snapshot): Snapshot {
    val protected = phoneOnly + pendingEvents.map { it.eventId }
    return remote.copy(
        paired = true,
        phoneOnly = phoneOnly,
        changes = changes,
        pendingEvents = pendingEvents.map { item ->
            if (item.issue == null) item else item.copy(desktop = remote.events.find { it.eventId == item.eventId })
        },
        events = (events.filter { it.eventId in protected } + remote.events.filterNot { it.eventId in protected })
            .sortedBy { it.startAt },
        messages = (messages.filter { it.messageId in phoneOnly } + remote.messages).distinctBy { it.messageId }.sortedBy { it.createdAt },
        goals = (goals.filter { it.goalId in phoneOnly } + remote.goals).distinctBy { it.goalId },
        memories = (memories.filter { it.memoryId in phoneOnly } + remote.memories).distinctBy { it.memoryId }
    ).mergeLibrary(remote)
}

fun Snapshot.changeEvent(eventId: String, after: ScheduleEvent?): Snapshot {
    val before = events.find { it.eventId == eventId }
    require(before != null || after != null) { "日程已被移除" }
    require(after == null || after.eventId == eventId && after.title.isNotBlank() && after.endAt > after.startAt) {
        "请检查日程标题和时间"
    }
    val next = copy(events = (events.filterNot { it.eventId == eventId } + listOfNotNull(after)).sortedBy { it.startAt })
    if (!paired || eventId in phoneOnly) {
        return if (after == null) next.copy(phoneOnly = phoneOnly - eventId) else next
    }

    // Only compact changes that have never left the phone. A timed-out request may have succeeded.
    val unsent = pendingEvents.lastOrNull { it.eventId == eventId }?.takeUnless { it.attempted }
    val remaining = if (unsent != null) pendingEvents - unsent else pendingEvents
    val base = if (unsent != null) unsent.before else before
    return next.copy(pendingEvents = if (base == after) remaining else remaining + EventChange(eventId, base, after))
}

fun Snapshot.replaceChange(previous: EventChange, next: EventChange?): Snapshot {
    val index = pendingEvents.indexOf(previous)
    if (index < 0) return this
    return copy(pendingEvents = pendingEvents.toMutableList().apply {
        if (next == null) removeAt(index) else set(index, next)
    })
}

fun Snapshot.sharePhoneEvents(): Snapshot {
    if (!paired) return this
    val local = events.filter { it.eventId in phoneOnly }
    val changes = local.map {
        val created = it.copy(eventId = newMobileEventId())
        EventChange(created.eventId, after = created)
    }
    return copy(
        events = (events.filterNot { it.eventId in phoneOnly } + changes.mapNotNull { it.after }).sortedBy { it.startAt },
        phoneOnly = phoneOnly - local.map { it.eventId }.toSet(),
        pendingEvents = pendingEvents + changes
    )
}

fun Snapshot.resolveChange(item: EventChange, keepCopy: Boolean): Snapshot {
    if (item !in pendingEvents || item.issue == null) return this
    val local = events.find { it.eventId == item.eventId }
    val duplicate = if (keepCopy) local?.copy(eventId = newMobileEventId()) else null
    return copy(
        events = (events.filterNot { it.eventId == item.eventId } + listOfNotNull(item.desktop, duplicate)).sortedBy { it.startAt },
        phoneOnly = if (duplicate == null) phoneOnly else phoneOnly + duplicate.eventId,
        pendingEvents = pendingEvents.filterNot { it.eventId == item.eventId }
    )
}
