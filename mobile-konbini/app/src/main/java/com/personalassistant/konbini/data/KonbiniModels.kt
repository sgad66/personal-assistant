package com.personalassistant.konbini.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

val KonbiniJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    isLenient = true
}

@Serializable
enum class ReceiptCategory(val label: String, val shortCode: String, val tag: String) {
    IDEA("灵感", "IDEA", "灵感"),
    TODO("待办", "TODO", "待办"),
    SCHEDULE("日程", "PLAN", "日程"),
    ASK("问答", "ASK", "问答")
}

@Serializable
enum class NightWeatherMood(val label: String, val defaultTemp: String, val glyph: String) {
    LIGHT_RAIN("微雨夜", "14°C", "RAIN"),
    DRIZZLE("细雨风", "16°C", "MIST"),
    CLEAR_NIGHT("晴朗夜", "12°C", "MOON"),
    MISTY_DAWN("暖雾夜", "11°C", "FOG")
}

@Serializable
data class ReceiptLineItem(
    val index: Int = 1,
    val text: String = "",
    val badge: String = ""
)

@Serializable
data class ThermalReceipt(
    val receiptId: String = "",
    val serialNo: Int = 1,
    val inputText: String = "",
    val category: ReceiptCategory = ReceiptCategory.IDEA,
    val lines: List<ReceiptLineItem> = emptyList(),
    val tags: List<String> = emptyList(),
    val barcodeCode: String = "",
    val weatherStamp: String = "微雨夜 14°C",
    val createdAt: Long = 0L,
    val syncedToPc: Boolean = false,
    val archived: Boolean = false,
    val archivedAt: Long? = null,
    val relatedEventId: String? = null,
    val sourceLabel: String = "深夜收银台",
    val pendingSync: Boolean = false
)

@Serializable
data class KonbiniPreferences(
    val hapticsEnabled: Boolean = true,
    val soundEnabled: Boolean = true,
    val weatherMood: NightWeatherMood = NightWeatherMood.LIGHT_RAIN,
    val liveWeatherText: String = "",
    val nextSerial: Int = 1
)

@Serializable
data class PairingConfig(
    val hosts: List<String> = emptyList(),
    val port: Int = 0,
    val deviceId: String = "",
    val deviceSecret: String = "",
    val desktopName: String = ""
) {
    val isPaired: Boolean
        get() = hosts.isNotEmpty() && port in 1..65535 && deviceId.isNotBlank() && deviceSecret.isNotBlank()
}

@Serializable
data class OutboxEntry(
    val receiptId: String = "",
    val clientMessageId: String = "",
    val text: String = "",
    val createdAt: Long = 0L
)

// ==================== Desktop LAN Sync Protocol DTOs ====================

@Serializable
data class MobileAttachmentPayload(
    val kind: String,
    val mimeType: String,
    val fileName: String,
    val base64: String,
    val durationMs: Int? = null
)

@Serializable
data class ScheduleEventDto(
    val eventId: String = "",
    val title: String = "",
    val startAt: Long = 0L,
    val endAt: Long = 0L,
    val location: String? = null,
    val note: String? = null,
    val hasConflict: Boolean = false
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
    val relatedGoalId: String? = null,
    val sourceLabel: String? = null
)

@Serializable
data class GoalViewDto(
    val goalId: String = "",
    val title: String = "",
    val progress: Int = 0,
    val status: String = "active",
    val nextStep: String? = null
)

@Serializable
data class MemoryViewDto(
    val memoryId: String = "",
    val content: String = "",
    val kind: String = "fact",
    val pinned: Boolean = false
)

@Serializable
data class ParsePreviewDto(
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
data class ConversationTurnDto(
    val userMessage: ConversationMessageDto = ConversationMessageDto(),
    val assistantMessage: ConversationMessageDto = ConversationMessageDto(),
    val state: String = "idle",
    val parsePreview: ParsePreviewDto? = null,
    val candidates: List<ParsePreviewDto>? = null,
    val conflicts: List<ConflictItemDto>? = null,
    val createdEventId: String? = null,
    val errorText: String? = null
)

@Serializable
data class SnapshotDto(
    val revision: Long = 0L,
    val serverTime: Long = 0L,
    val timeZone: String = "Asia/Shanghai",
    val aiStatus: String = "local",
    val desktopName: String = "",
    val events: List<ScheduleEventDto> = emptyList(),
    val messages: List<ConversationMessageDto> = emptyList(),
    val goals: List<GoalViewDto> = emptyList(),
    val memories: List<MemoryViewDto> = emptyList()
)

@Serializable
data class RevisionResponseDto(
    val revision: Long = 0L,
    val serverTime: Long = 0L
)

@Serializable
data class HealthResponseDto(
    val service: String = "",
    val protocolVersion: Int = 1,
    val pairingAvailable: Boolean = false,
    val deviceCount: Int = 0,
    val maxDevices: Int = 3
)

@Serializable
data class PairCompleteResponseDto(
    val deviceSecret: String = "",
    val deviceId: String = "",
    val serverTime: Long = 0L
)

@Serializable
data class EventMutationOutcomeDto(
    val eventId: String = "",
    val conflicts: List<ConflictItemDto> = emptyList()
)
