package com.personalassistant.mobile.capture

import com.personalassistant.mobile.data.ScheduleEvent
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

data class ParsedScheduleCandidate(
    val title: String,
    val startAt: Long,
    val endAt: Long,
    val location: String? = null,
    val note: String? = null,
    val isTicket: Boolean = false,
    val avoidedConflict: Boolean = false,
    val originalStartAt: Long = startAt,
    val conflictHint: String? = null,
    val isDeadlineOnly: Boolean = false,
    val deadlineAt: Long? = null
)

object LocalScheduleParser {
    private const val MINUTE_MS = 60_000L
    private const val HOUR_MS = 3_600_000L

    private val ticketTrainRegex = Regex("""\b([GDCZTK]\d{1,4})\b""")
    private val ticketRouteRegex = Regex("""([\u4e00-\u9fff]{2,6}站?)\s*(?:->|→|至|开往)\s*([\u4e00-\u9fff]{2,6}站?)""")
    private val ticketGateRegex = Regex("""检票口[:：\s]*([A-Za-z0-9]+)""")
    private val deadlineKeywordRegex = Regex("""(截止|DDL|之前交|前提交|前完成|之前完成|\bdue\b)""", RegexOption.IGNORE_CASE)
    private val explicitDetailRegex = Regex("""(?:[，,;；\s]+)?(?:备注|详情|详细内容|内容|要求|议题|议程|链接|会议号|密码|注意|注意事项|记得带|需要准备|步骤)\s*[:：]\s*(.+)$""")
    private val detailUrlRegex = Regex("""https?://\S+""", RegexOption.IGNORE_CASE)
    private val fullDateRegex = Regex("""(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?""")
    private val monthDayRegex = Regex("""(\d{1,2})月(\d{1,2})[日号]""")
    private val weekdayRegex = Regex("""(本周|这周|下周)?(?:周|星期)([一二三四五六日天])""")
    private val timeRangeRegex = Regex("""(\d{1,2})[:：](\d{2})\s*[-—~至]\s*(\d{1,2})[:：](\d{2})""")
    private val colonTimeRegex = Regex("""(上午|早上|清晨|中午|下午|晚上|今晚|明早)?\s*(\d{1,2})[:：](\d{2})""")
    private val spokenTimeRegex = Regex("""(上午|早上|清晨|中午|下午|晚上|今晚|明早)?\s*([0-9一二两三四五六七八九十]{1,3})\s*[点时](半|([0-9一二三四五六七八九十]{1,3})分?)?""")

    fun parse(
        text: String,
        existingEvents: List<ScheduleEvent>,
        now: Long = System.currentTimeMillis()
    ): ParsedScheduleCandidate? {
        val rawLines = text.replace("\r\n", "\n")
            .split('\n')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        if (rawLines.isEmpty()) return null

        val cleaned = text.replace('\r', ' ').replace('\n', ' ').trim()
        if (cleaned.length < 2) return null

        val extractedDetail = extractScheduleDetail(rawLines)

        val cal = Calendar.getInstance().apply { timeInMillis = now }
        var hasExplicitDate = false

        when {
            cleaned.contains("大后天") -> {
                cal.add(Calendar.DAY_OF_MONTH, 3)
                hasExplicitDate = true
            }
            cleaned.contains("后天") -> {
                cal.add(Calendar.DAY_OF_MONTH, 2)
                hasExplicitDate = true
            }
            cleaned.contains("明天") || cleaned.contains("明早") || cleaned.contains("明晚") -> {
                cal.add(Calendar.DAY_OF_MONTH, 1)
                hasExplicitDate = true
            }
            cleaned.contains("今天") || cleaned.contains("今晚") || cleaned.contains("今早") -> {
                hasExplicitDate = true
            }
        }

        val fullDate = fullDateRegex.find(cleaned)
        if (fullDate != null) {
            val y = fullDate.groupValues[1].toIntOrNull()
            val m = fullDate.groupValues[2].toIntOrNull()
            val d = fullDate.groupValues[3].toIntOrNull()
            if (y != null && m != null && d != null && m in 1..12 && d in 1..31) {
                cal.set(Calendar.YEAR, y)
                cal.set(Calendar.MONTH, m - 1)
                cal.set(Calendar.DAY_OF_MONTH, d)
                hasExplicitDate = true
            }
        } else {
            val md = monthDayRegex.find(cleaned)
            if (md != null) {
                val m = md.groupValues[1].toIntOrNull()
                val d = md.groupValues[2].toIntOrNull()
                if (m != null && d != null && m in 1..12 && d in 1..31) {
                    cal.set(Calendar.MONTH, m - 1)
                    cal.set(Calendar.DAY_OF_MONTH, d)
                    hasExplicitDate = true
                }
            } else if (!hasExplicitDate) {
                val wd = weekdayRegex.find(cleaned)
                if (wd != null) {
                    val prefix = wd.groupValues[1]
                    val targetDow = parseChineseWeekday(wd.groupValues[2])
                    val currentDow = toIsoWeekday(cal.get(Calendar.DAY_OF_WEEK))
                    var diff = targetDow - currentDow
                    if (prefix == "下周") {
                        diff += 7
                    } else if (diff < 0 || (diff == 0 && prefix != "本周" && prefix != "这周")) {
                        if (prefix.isEmpty() && diff < 0) diff += 7
                    }
                    cal.add(Calendar.DAY_OF_MONTH, diff)
                    hasExplicitDate = true
                }
            }
        }

        var hour = -1
        var minute = 0
        var endHour = -1
        var endMinute = 0

        val rangeMatch = timeRangeRegex.find(cleaned)
        val colonMatch = colonTimeRegex.find(cleaned)
        val spokenMatch = spokenTimeRegex.find(cleaned)

        when {
            rangeMatch != null -> {
                hour = rangeMatch.groupValues[1].toIntOrNull() ?: -1
                minute = rangeMatch.groupValues[2].toIntOrNull() ?: 0
                endHour = rangeMatch.groupValues[3].toIntOrNull() ?: -1
                endMinute = rangeMatch.groupValues[4].toIntOrNull() ?: 0
            }
            colonMatch != null -> {
                val period = colonMatch.groupValues[1]
                val rawH = colonMatch.groupValues[2].toIntOrNull() ?: -1
                hour = adjustPeriod(rawH, period)
                minute = colonMatch.groupValues[3].toIntOrNull() ?: 0
            }
            spokenMatch != null -> {
                val period = spokenMatch.groupValues[1]
                val rawH = parseNumberToken(spokenMatch.groupValues[2])
                hour = adjustPeriod(rawH, period)
                val minToken = spokenMatch.groupValues[3]
                minute = when {
                    minToken == "半" -> 30
                    spokenMatch.groupValues[4].isNotEmpty() ->
                        parseNumberToken(spokenMatch.groupValues[4]).coerceIn(0, 59)
                    else -> 0
                }
            }
        }

        val hasDeadlineCue = deadlineKeywordRegex.containsMatchIn(cleaned)
        if (hour !in 0..23) {
            if (!hasExplicitDate || !hasDeadlineCue) return null
            hour = 23
            minute = 59
        }

        cal.set(Calendar.HOUR_OF_DAY, hour)
        cal.set(Calendar.MINUTE, minute)
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        if (!hasExplicitDate && cal.timeInMillis <= now - 5 * MINUTE_MS) {
            cal.add(Calendar.DAY_OF_MONTH, 1)
        }

        val deadlineTimestamp = if (hasDeadlineCue) cal.timeInMillis else null
        val originalStartAt = if (deadlineTimestamp != null) deadlineTimestamp - 30 * MINUTE_MS else cal.timeInMillis
        val durationMs = if (deadlineTimestamp != null) {
            30 * MINUTE_MS
        } else if (endHour in 0..23) {
            val endCal = (cal.clone() as Calendar).apply {
                set(Calendar.HOUR_OF_DAY, endHour)
                set(Calendar.MINUTE, endMinute)
            }
            val diff = endCal.timeInMillis - originalStartAt
            if (diff in (15 * MINUTE_MS)..(8 * HOUR_MS)) diff else HOUR_MS
        } else {
            HOUR_MS
        }

        val trainMatch = ticketTrainRegex.find(cleaned)
        val routeMatch = ticketRouteRegex.find(cleaned)
        val gateMatch = ticketGateRegex.find(cleaned)
        val isTicket = trainMatch != null && (routeMatch != null || gateMatch != null || cleaned.contains("高铁") || cleaned.contains("次"))

        val title = if (isTicket) {
            val trainNo = trainMatch?.groupValues?.get(1).orEmpty()
            val routeText = if (routeMatch != null) {
                "${routeMatch.groupValues[1]}→${routeMatch.groupValues[2]}"
            } else {
                "列车出行"
            }
            "$trainNo $routeText".trim()
        } else {
            extractCleanTitle(cleaned)
        }

        val location = if (isTicket) {
            listOfNotNull(
                routeMatch?.groupValues?.get(1),
                gateMatch?.let { "检票口 ${it.groupValues[1]}" }
            ).joinToString(" · ").ifBlank { null }
        } else {
            extractLocation(cleaned)
        }

        // Conflict resolution against existing events (skip shifting deadlines)
        var resolvedStart = originalStartAt
        var avoidedConflict = false
        var conflictHint: String? = null
        if (deadlineTimestamp == null && overlapsAny(resolvedStart, resolvedStart + durationMs, existingEvents)) {
            val dayLimit = (cal.clone() as Calendar).apply {
                set(Calendar.HOUR_OF_DAY, 22)
                set(Calendar.MINUTE, 0)
            }.timeInMillis
            var candidate = resolvedStart + 30 * MINUTE_MS
            while (candidate <= dayLimit) {
                if (!overlapsAny(candidate, candidate + durationMs, existingEvents)) {
                    resolvedStart = candidate
                    avoidedConflict = true
                    val hhmm = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(resolvedStart))
                    conflictHint = "已避开冲突时段，自动改期至 $hhmm"
                    break
                }
                candidate += 30 * MINUTE_MS
            }
        }

        return ParsedScheduleCandidate(
            title = title,
            startAt = resolvedStart,
            endAt = resolvedStart + durationMs,
            location = location,
            note = when {
                !extractedDetail.isNullOrBlank() -> extractedDetail
                isTicket -> "由截屏/分享票务自动识别"
                deadlineTimestamp != null -> "由截止时间自动识别（默认每日提醒）"
                else -> "由手机本地快捷识别"
            },
            isTicket = isTicket,
            avoidedConflict = avoidedConflict,
            originalStartAt = originalStartAt,
            conflictHint = conflictHint,
            isDeadlineOnly = deadlineTimestamp != null,
            deadlineAt = deadlineTimestamp
        )
    }

    private fun overlapsAny(startAt: Long, endAt: Long, events: List<ScheduleEvent>): Boolean {
        return events.any { startAt < it.endAt && endAt > it.startAt }
    }

    private fun extractScheduleDetail(rawLines: List<String>): String? {
        if (rawLines.size >= 2) {
            val rest = rawLines.drop(1).joinToString("\n").trim()
            if (rest.isNotBlank()) return rest.take(2000)
        }
        val first = rawLines.firstOrNull().orEmpty()
        val detailMatch = explicitDetailRegex.find(first)
        if (detailMatch != null) {
            val valText = detailMatch.groupValues[1].trim()
            if (valText.isNotEmpty()) return valText.take(2000)
        }
        val urlMatch = detailUrlRegex.find(first)
        if (urlMatch != null) {
            return urlMatch.value.trim().take(2000)
        }
        return null
    }

    private fun extractCleanTitle(text: String): String {
        var stripped = text
            .replace(fullDateRegex, " ")
            .replace(monthDayRegex, " ")
            .replace(weekdayRegex, " ")
            .replace(timeRangeRegex, " ")
            .replace(colonTimeRegex, " ")
            .replace(spokenTimeRegex, " ")
            .replace(deadlineKeywordRegex, " ")
            .replace(Regex("(帮我安排|请帮我|记得|需要|提醒我|安排一下|大后天|后天|明天|今天|今晚|明早)"), " ")
            .replace(Regex("[，。！？、：:\\s]+"), " ")
            .trim()
        if (stripped.length < 2) stripped = text.trim()
        return stripped.take(36)
    }

    private fun extractLocation(text: String): String? {
        val m = Regex("""在([\u4e00-\u9fffA-Za-z0-9]{2,14})(?:开会|见面|上课|吃饭|讨论|面谈)""").find(text)
        return m?.groupValues?.get(1)
    }

    private fun adjustPeriod(hour: Int, period: String): Int {
        if (hour !in 0..23) return -1
        return when (period) {
            "下午", "晚上", "今晚" -> if (hour in 1..11) hour + 12 else hour
            "中午" -> if (hour in 1..10) hour + 12 else hour
            else -> hour
        }
    }

    private fun parseChineseWeekday(token: String): Int = when (token) {
        "一" -> 1
        "二" -> 2
        "三" -> 3
        "四" -> 4
        "五" -> 5
        "六" -> 6
        else -> 7
    }

    private fun toIsoWeekday(calDow: Int): Int = when (calDow) {
        Calendar.MONDAY -> 1
        Calendar.TUESDAY -> 2
        Calendar.WEDNESDAY -> 3
        Calendar.THURSDAY -> 4
        Calendar.FRIDAY -> 5
        Calendar.SATURDAY -> 6
        else -> 7
    }

    private fun parseNumberToken(token: String): Int {
        token.toIntOrNull()?.let { return it }
        return when (token) {
            "零", "〇" -> 0
            "一", "壹" -> 1
            "二", "两" -> 2
            "三" -> 3
            "四" -> 4
            "五" -> 5
            "六" -> 6
            "七" -> 7
            "八" -> 8
            "九" -> 9
            "十" -> 10
            "十一" -> 11
            "十二" -> 12
            else -> {
                if (token.startsWith("十") && token.length == 2) {
                    10 + parseNumberToken(token.substring(1)).coerceAtLeast(0)
                } else if (token.startsWith("二十") && token.length == 3) {
                    20 + parseNumberToken(token.substring(2)).coerceAtLeast(0)
                } else {
                    -1
                }
            }
        }
    }
}
