package com.personalassistant.mobile.reminder

import java.util.Calendar
import kotlin.math.ceil
import kotlin.math.max

object DeadlineReminderCalculator {
    const val DEFAULT_INTERVAL_HOURS = 24
    const val DEFAULT_DAILY_TIME = "09:30"
    private const val MINUTE_MS = 60_000L
    private const val HOUR_MS = 3_600_000L
    private const val DAY_MS = 24 * HOUR_MS

    val PRESETS: List<Pair<Int, String>> = listOf(
        6 to "每 6 小时",
        12 to "每 12 小时",
        24 to "每天",
        48 to "每 2 天",
        72 to "每 3 天",
        168 to "每周"
    )

    fun normalizeClock(raw: String?): Pair<Int, Int> {
        val parts = raw.orEmpty().trim().split(':')
        val hour = parts.getOrNull(0)?.toIntOrNull()
        val minute = parts.getOrNull(1)?.toIntOrNull()
        if (hour != null && minute != null && hour in 0..23 && minute in 0..59) {
            return hour to minute
        }
        return 9 to 30
    }

    fun formatClock(hour: Int, minute: Int): String = "%02d:%02d".format(hour.coerceIn(0, 23), minute.coerceIn(0, 59))

    fun computeNextDeadlineReminderAt(
        now: Long,
        deadlineAt: Long,
        intervalHours: Int = DEFAULT_INTERVAL_HOURS,
        dailyTime: String = DEFAULT_DAILY_TIME
    ): Long? {
        if (deadlineAt <= now) return null

        val tenMinBefore = deadlineAt - 10 * MINUTE_MS
        val oneMinBefore = deadlineAt - MINUTE_MS
        val fallbackPreDeadline = when {
            tenMinBefore > now -> tenMinBefore
            oneMinBefore > now -> oneMinBefore
            else -> now + 15_000L
        }.coerceAtMost(deadlineAt - 1_000L)

        if (intervalHours <= 0) {
            return if (fallbackPreDeadline > now && fallbackPreDeadline < deadlineAt) fallbackPreDeadline else null
        }

        val clampedHours = intervalHours.coerceIn(1, 168)
        val (anchorH, anchorM) = normalizeClock(dailyTime)

        val nextCandidate = if (clampedHours < 24) {
            val stepMs = clampedHours * HOUR_MS
            val cal = Calendar.getInstance().apply {
                timeInMillis = now
                set(Calendar.HOUR_OF_DAY, anchorH)
                set(Calendar.MINUTE, anchorM)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            while (cal.timeInMillis > now) {
                cal.timeInMillis -= stepMs
            }
            while (cal.timeInMillis <= now) {
                cal.timeInMillis += stepMs
            }
            cal.timeInMillis
        } else {
            val stepDays = max(1, clampedHours / 24)
            val cal = Calendar.getInstance().apply {
                timeInMillis = now
                set(Calendar.HOUR_OF_DAY, anchorH)
                set(Calendar.MINUTE, anchorM)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            if (cal.timeInMillis <= now) {
                cal.add(Calendar.DAY_OF_MONTH, stepDays)
            }
            cal.timeInMillis
        }

        return if (nextCandidate < deadlineAt) {
            nextCandidate
        } else if (fallbackPreDeadline > now && fallbackPreDeadline < deadlineAt) {
            fallbackPreDeadline
        } else {
            null
        }
    }

    fun formatIntervalLabel(hours: Int?): String {
        if (hours == null) return "跟随全局"
        if (hours <= 0) return "仅截止前提醒"
        return PRESETS.firstOrNull { it.first == hours }?.second ?: when {
            hours < 24 -> "每 $hours 小时"
            hours % 24 == 0 -> "每 ${hours / 24} 天"
            else -> "每 $hours 小时"
        }
    }

    fun formatDeadlineRemaining(deadlineAt: Long, now: Long = System.currentTimeMillis()): String {
        val diff = deadlineAt - now
        if (diff <= 0L) return "已到截止时间"
        val totalMins = max(1L, ceil(diff.toDouble() / MINUTE_MS).toLong())
        val days = totalMins / (24 * 60)
        val hours = (totalMins % (24 * 60)) / 60
        val mins = totalMins % 60
        return when {
            days >= 1L && hours > 0L -> "还剩 ${days} 天 ${hours} 小时"
            days >= 1L -> "还剩 ${days} 天"
            hours >= 1L && mins > 0L -> "还剩 ${hours} 小时 ${mins} 分钟"
            hours >= 1L -> "还剩 ${hours} 小时"
            else -> "还剩 ${totalMins} 分钟"
        }
    }
}
