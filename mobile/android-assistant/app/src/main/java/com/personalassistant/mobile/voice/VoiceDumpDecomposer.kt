package com.personalassistant.mobile.voice

import com.personalassistant.mobile.capture.LocalScheduleParser
import com.personalassistant.mobile.data.ScheduleEvent
import kotlinx.serialization.Serializable
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID

@Serializable
data class ParsedVoiceSchedule(
    val title: String,
    val startAt: Long,
    val endAt: Long,
    val location: String? = null,
    val ingested: Boolean = false
)

@Serializable
data class VoiceDumpEntry(
    val dumpId: String = "",
    val rawText: String = "",
    val schedules: List<ParsedVoiceSchedule> = emptyList(),
    val todos: List<String> = emptyList(),
    val ideas: List<String> = emptyList(),
    val createdAt: Long = 0L,
    val targetDateKey: String = "",
    val acknowledged: Boolean = false
)

object VoiceDumpDecomposer {
    private val splitRegex = Regex("""[。！？；\n]+|(?:还有|另外|对了|顺便|以及|然后|此外)[，,\s]*""")
    private val todoPattern = Regex("""(要|需要|记得|别忘了|得去|要去|待办|买|拿|取|寄|交|提交|修改|联系|打电话|回复|整理|检查|预约)""")
    private val ideaPattern = Regex("""(思路|灵感|想法|可以做成|感觉|设计|方案|试试|如果|不如|或许|突然想到)""")

    fun decompose(
        rawText: String,
        existingEvents: List<ScheduleEvent>,
        now: Long = System.currentTimeMillis()
    ): VoiceDumpEntry {
        val trimmed = rawText.trim()
        val clauses = trimmed
            .split(splitRegex)
            .map { it.trim(' ', '，', ',', '、') }
            .filter { it.length >= 2 }

        val schedules = mutableListOf<ParsedVoiceSchedule>()
        val todos = mutableListOf<String>()
        val ideas = mutableListOf<String>()

        for (clause in clauses) {
            val candidate = LocalScheduleParser.parse(clause, existingEvents, now)
            if (candidate != null) {
                schedules.add(
                    ParsedVoiceSchedule(
                        title = candidate.title,
                        startAt = candidate.startAt,
                        endAt = candidate.endAt,
                        location = candidate.location
                    )
                )
            } else if (ideaPattern.containsMatchIn(clause) && !todoPattern.containsMatchIn(clause)) {
                ideas.add(clause.take(64))
            } else if (todoPattern.containsMatchIn(clause)) {
                todos.add(clause.take(64))
            } else {
                ideas.add(clause.take(64))
            }
        }

        val targetCal = Calendar.getInstance().apply {
            timeInMillis = now
            if (get(Calendar.HOUR_OF_DAY) >= 20) {
                add(Calendar.DAY_OF_MONTH, 1)
            }
        }
        val key = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(targetCal.timeInMillis))

        return VoiceDumpEntry(
            dumpId = "vd_${UUID.randomUUID().toString().take(8)}",
            rawText = trimmed.take(1000),
            schedules = schedules,
            todos = todos.distinct(),
            ideas = ideas.distinct(),
            createdAt = now,
            targetDateKey = key,
            acknowledged = false
        )
    }
}
