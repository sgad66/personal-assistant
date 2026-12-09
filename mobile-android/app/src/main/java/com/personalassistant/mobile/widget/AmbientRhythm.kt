package com.personalassistant.mobile.widget

import com.personalassistant.mobile.data.ScheduleEvent
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.min

enum class BusynessLevel {
    CALM,
    BALANCED,
    DENSE
}

data class AmbientSnapshot(
    val dayProgress: Float,
    val busyRatio: Float,
    val level: BusynessLevel,
    val headline: String,
    val subline: String,
    val todayCount: Int,
    val statusWord: String = "清澈",
    val hoursText: String = "0.0",
    val percentText: String = "50%",
    val shortHeadline: String = headline,
    val hintLine: String = subline
)

object AmbientRhythm {
    private const val DAY_MS = 24 * 3_600_000L
    private const val MINUTE_MS = 60_000L

    fun compute(
        events: List<ScheduleEvent>,
        now: Long = System.currentTimeMillis()
    ): AmbientSnapshot {
        val cal = Calendar.getInstance().apply {
            timeInMillis = now
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val dayStart = cal.timeInMillis
        val dayEnd = dayStart + DAY_MS

        // Waking waterline spans 07:00 -> 23:00
        val wakeStart = dayStart + 7 * 3_600_000L
        val wakeSpan = 16 * 3_600_000L
        val dayProgress = ((now - wakeStart).toFloat() / wakeSpan.toFloat()).coerceIn(0.06f, 0.94f)

        val todayEvents = events
            .filter { it.endAt > dayStart && it.startAt < dayEnd }
            .sortedBy { it.startAt }

        val scheduledMinutes = todayEvents.sumOf { evt ->
            val s = max(evt.startAt, dayStart)
            val e = min(evt.endAt, dayEnd)
            max(0L, (e - s) / MINUTE_MS)
        }
        val busyRatio = (scheduledMinutes / 480f).coerceIn(0f, 1f)
        val level = when {
            busyRatio < 0.35f -> BusynessLevel.CALM
            busyRatio < 0.68f -> BusynessLevel.BALANCED
            else -> BusynessLevel.DENSE
        }

        val ongoing = todayEvents.firstOrNull { now in it.startAt until it.endAt }
        val next = todayEvents.firstOrNull { it.startAt >= now }
        val fmt = SimpleDateFormat("HH:mm", Locale.getDefault())

        val headline = when {
            ongoing != null -> {
                val left = max(1L, (ongoing.endAt - now) / MINUTE_MS)
                "正在「${shortTitle(ongoing.title)}」· 还剩 $left 分钟"
            }
            next != null -> {
                val mins = max(1L, (next.startAt - now) / MINUTE_MS)
                if (mins <= 90L) {
                    "距离「${shortTitle(next.title)}」还有 $mins 分钟"
                } else {
                    "此刻留白 · ${fmt.format(Date(next.startAt))}「${shortTitle(next.title)}」"
                }
            }
            todayEvents.isNotEmpty() -> "今日事已落定，可以慢下来了"
            else -> "今日清朗留白 · 长按右下角说话"
        }

        val shortHeadline = when {
            ongoing != null -> {
                val left = max(1L, (ongoing.endAt - now) / MINUTE_MS)
                "正在「${shortTitle(ongoing.title)}」· 剩 ${left}m"
            }
            next != null -> {
                val mins = max(1L, (next.startAt - now) / MINUTE_MS)
                if (mins <= 90L) {
                    "${mins}m 后「${shortTitle(next.title)}」"
                } else {
                    "${fmt.format(Date(next.startAt))}「${shortTitle(next.title)}」"
                }
            }
            todayEvents.isNotEmpty() -> "今日事项已安排妥当"
            else -> "今日清朗留白"
        }

        val hoursText = String.format(Locale.US, "%.1f", scheduledMinutes / 60f)
        val statusWord = when (level) {
            BusynessLevel.CALM -> "清澈"
            BusynessLevel.BALANCED -> "从容"
            BusynessLevel.DENSE -> "密集"
        }
        val percentText = "${(dayProgress * 100).toInt()}%"
        val subline = "时间水位 $percentText · 今日 ${todayEvents.size} 项（$hoursText h · $statusWord）"
        val hintLine = when {
            ongoing != null -> "轻点查看时间轴 · 点右下角随时记一笔"
            next != null -> "轻点查看详情 · 点右下角麦克风速记"
            else -> "轻点打开助手 · 点右下角盲操语音倾倒"
        }

        return AmbientSnapshot(
            dayProgress = dayProgress,
            busyRatio = busyRatio,
            level = level,
            headline = headline,
            subline = subline,
            todayCount = todayEvents.size,
            statusWord = statusWord,
            hoursText = hoursText,
            percentText = percentText,
            shortHeadline = shortHeadline,
            hintLine = hintLine
        )
    }

    private fun shortTitle(title: String): String {
        val clean = title.trim()
        return if (clean.length <= 12) clean else "${clean.take(11)}…"
    }
}
