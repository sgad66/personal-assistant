package com.personalassistant.mobile.focus

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.personalassistant.mobile.data.AppJson
import com.personalassistant.mobile.reminder.ReminderReceiver
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString

@Serializable
data class FocusEntry(val title: String, val duration: Long, val end: Long, val note: String = "")

@Serializable
data class FocusClock(
    val title: String = "", val total: Long = 0, val deadline: Long = 0,
    val paused: Long = 0, val rest: Boolean = false, val log: List<FocusEntry> = emptyList()
) {
    val active get() = total > 0
    fun left(now: Long) = if (paused > 0) paused else (deadline - now).coerceIn(0, total)
    fun start(name: String, minutes: Int, now: Long, rest: Boolean = false): FocusClock {
        require(!active && minutes in 1..180)
        val duration = minutes * 60000L
        return copy(title = name, total = duration, deadline = now + duration, rest = rest)
    }
    fun toggle(now: Long): FocusClock = when {
        !active || left(now) == 0L -> finish(now)
        paused > 0 -> copy(deadline = now + paused, paused = 0)
        else -> copy(paused = left(now), deadline = 0)
    }
    fun finish(now: Long): FocusClock {
        if (!active) return this
        val duration = total - left(now)
        val end = if (deadline > 0) minOf(now, deadline) else now
        return if (rest || duration < 1000) FocusClock(log = log)
            else FocusClock(log = (listOf(FocusEntry(title, duration, end)) + log).take(1000))
    }
}

object FocusStorage {
    fun read(context: Context): FocusClock {
        val json = context.getSharedPreferences("focus_clock", 0).getString("state", null)
        return if (json == null) FocusClock() else AppJson.decodeFromString(json)
    }

    @Synchronized
    fun change(context: Context, edit: (FocusClock) -> FocusClock): FocusClock {
        val clock = edit(read(context))
        context.getSharedPreferences("focus_clock", 0).edit().putString("state", AppJson.encodeToString(clock)).apply()
        val alarm = context.getSystemService(AlarmManager::class.java)
        val intent = Intent(context, ReminderReceiver::class.java).setAction("pa.focus.end")
            .putExtra("eventId", "pa_focus").putExtra("focusUntil", clock.deadline)
            .putExtra("title", if (clock.rest) "休息结束" else "专注结束 · ${clock.title}")
        val pending = PendingIntent.getBroadcast(context, 7642, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (clock.deadline > 0) alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, clock.deadline, pending)
        else alarm.cancel(pending)
        return clock
    }

    fun flipped(context: Context, reward: FocusReward) {
        change(context) { clock ->
            if (clock.active) clock else clock.copy(log = (listOf(FocusEntry("扣桌专注", reward.durationMs, reward.finishedAt)) + clock.log).take(1000))
        }
    }
}
