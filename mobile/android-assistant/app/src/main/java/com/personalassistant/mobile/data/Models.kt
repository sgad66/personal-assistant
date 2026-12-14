package com.personalassistant.mobile.data

import kotlinx.serialization.Serializable

@Serializable
data class ScheduleEvent(
    val eventId: String = "",
    val title: String = "",
    val startAt: Long = 0L,
    val endAt: Long = 0L,
    val location: String? = null,
    val note: String? = null,
    val hasConflict: Boolean = false,
    val isDeadlineOnly: Boolean = false,
    val deadlineAt: Long? = null,
    val deadlineReminderIntervalHours: Int? = null
)

@Serializable
data class ProactiveSettingsDto(
    val deadlineReminderIntervalHours: Int = 24,
    val deadlineReminderTime: String = "09:30"
)

@Serializable
data class ConversationMessageDto(
    val messageId: String = "",
    val role: String = "assistant",
    val content: String = "",
    val modality: String = "text",
    val createdAt: Long = 0L,
    val status: String = "parsed",
    val relatedEventId: String? = null,
    val relatedGoalId: String? = null
)

@Serializable
data class GoalCheckpointDto(
    val at: Long = 0L,
    val progress: Int = 0,
    val status: String = "success",
    val summary: String = "",
    val nextStep: String? = null
)

@Serializable
data class GoalView(
    val goalId: String = "",
    val title: String = "",
    val instruction: String = "",
    val cadence: String = "daily",
    val hour: Int = 9,
    val minute: Int = 0,
    val weekday: Int = 1,
    val intervalMinutes: Int = 60,
    val onceAt: Long? = null,
    val progress: Int = 0,
    val status: String = "active",
    val createdBy: String = "user",
    val nextRunAt: Long = 0L,
    val lastRunAt: Long? = null,
    val lastSummary: String? = null,
    val nextStep: String? = null,
    val runCount: Int = 0,
    val checkpoints: List<GoalCheckpointDto> = emptyList(),
    val updatedAt: Long = 0
)

@Serializable
data class MemoryView(
    val memoryId: String = "",
    val content: String = "",
    val kind: String = "fact",
    val source: String = "user",
    val confidence: Double = 1.0,
    val pinned: Boolean = false,
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L
)

@Serializable
data class ParsePreview(
    val title: String? = null,
    val startAt: Long? = null,
    val endAt: Long? = null,
    val location: String? = null,
    val note: String? = null,
    val missingFields: List<String> = emptyList()
)

@Serializable
data class ConflictItemDto(
    val eventId: String = "",
    val title: String = "",
    val startAt: Long = 0L,
    val endAt: Long = 0L
)

@Serializable
data class ConversationTurn(
    val userMessage: ConversationMessageDto = ConversationMessageDto(),
    val assistantMessage: ConversationMessageDto = ConversationMessageDto(),
    val state: String = "idle",
    val parsePreview: ParsePreview? = null,
    val candidates: List<ParsePreview>? = null,
    val conflicts: List<ConflictItemDto>? = null,
    val createdEventId: String? = null,
    val errorText: String? = null
)

@Serializable
data class Snapshot(
    val changes: List<LibraryChange> = emptyList(),
    val phoneOnly: Set<String> = emptySet(),
    val pendingEvents: List<EventChange> = emptyList(),
    val paired: Boolean = false,
    val revision: Long = 0L,
    val serverTime: Long = 0L,
    val timeZone: String = "Asia/Shanghai",
    val aiStatus: String = "local",
    val desktopName: String = "",
    val events: List<ScheduleEvent> = emptyList(),
    val messages: List<ConversationMessageDto> = emptyList(),
    val goals: List<GoalView> = emptyList(),
    val memories: List<MemoryView> = emptyList(),
    val proactiveSettings: ProactiveSettingsDto = ProactiveSettingsDto()
)

@Serializable
data class RevisionResponse(
    val eventSync: Boolean = false,
    val recordDetails: Boolean = false,
    val recordSync: Boolean = false,
    val librarySync: Boolean = false,
    val revision: Long = 0L,
    val serverTime: Long = 0L
)

@Serializable
data class HealthResponse(
    val service: String = "",
    val protocolVersion: Int = 1,
    val pairingAvailable: Boolean = false,
    val deviceCount: Int = 0,
    val maxDevices: Int = 3
)

@Serializable
data class PairCompleteResponse(
    val deviceSecret: String = "",
    val deviceId: String = "",
    val serverTime: Long = 0L
)

@Serializable
data class OutboxItem(
    val clientMessageId: String = "",
    val text: String = "",
    val createdAt: Long = 0L
)

@Serializable
data class EventMutationOutcome(
    val eventId: String = "",
    val conflicts: List<ConflictItemDto> = emptyList()
)

@Serializable
data class EventChange(
    val eventId: String,
    val before: ScheduleEvent? = null,
    val after: ScheduleEvent? = null,
    val attempted: Boolean = false,
    val issue: String? = null,
    val desktop: ScheduleEvent? = null
)

@Serializable
data class EventReply(
    val eventId: String,
    val conflict: Boolean = false,
    val current: ScheduleEvent? = null
)
