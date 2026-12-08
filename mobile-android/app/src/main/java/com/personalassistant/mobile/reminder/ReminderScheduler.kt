package com.personalassistant.mobile.reminder

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.personalassistant.mobile.data.ScheduleEvent

object ReminderScheduler {
    private const val PREFS_NAME = "pa_reminders"
    private const val KEY_IDS = "scheduled_event_ids"
    private const val LEAD_MS = 10 * 60_000L
    private const val WINDOW_MS = 7 * 24 * 3600_000L

    fun rescheduleAll(context: Context, events: List<ScheduleEvent>) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val oldIds = prefs.getStringSet(KEY_IDS, emptySet()).orEmpty()
        for (id in oldIds) {
            val intent = Intent(context, ReminderReceiver::class.java)
            val pi = PendingIntent.getBroadcast(
                context,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (pi != null) {
                alarmManager.cancel(pi)
                pi.cancel()
            }
        }

        val now = System.currentTimeMillis()
        val horizon = now + WINDOW_MS
        val nextIds = mutableSetOf<String>()

        for (event in events) {
            if (event.startAt <= now || event.startAt > horizon) continue
            val plannedAt = event.startAt - LEAD_MS
            val triggerAt = if (plannedAt > now) plannedAt else now + 2_000L
            val intent = Intent(context, ReminderReceiver::class.java).apply {
                putExtra("eventId", event.eventId)
                putExtra("title", event.title)
                putExtra("startAt", event.startAt)
                putExtra("location", event.location ?: "")
            }
            val pi = PendingIntent.getBroadcast(
                context,
                event.eventId.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            nextIds.add(event.eventId)
        }

        prefs.edit().putStringSet(KEY_IDS, nextIds).apply()
    }
}
