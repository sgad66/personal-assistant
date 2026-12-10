package com.personalassistant.mobile.reminder

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.personalassistant.mobile.data.ScheduleEvent

object ReminderScheduler {
    private const val PREFS_NAME = "pa_reminders"
    private const val KEY_IDS = "scheduled_event_ids"
    private const val KEY_DEF_INTERVAL = "deadline_default_interval_hours"
    private const val KEY_DEF_TIME = "deadline_default_time"
    private const val LEAD_MS = 10 * 60_000L
    private const val NORMAL_WINDOW_MS = 7 * 24 * 3600_000L
    private const val DEADLINE_WINDOW_MS = 90L * 24 * 3600_000L

    fun saveDeadlineDefaults(context: Context, intervalHours: Int, dailyTime: String) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putInt(KEY_DEF_INTERVAL, intervalHours.coerceIn(1, 168))
            .putString(KEY_DEF_TIME, dailyTime)
            .apply()
    }

    fun getDeadlineDefaults(context: Context): Pair<Int, String> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val interval = prefs.getInt(KEY_DEF_INTERVAL, DeadlineReminderCalculator.DEFAULT_INTERVAL_HOURS)
        val time = prefs.getString(KEY_DEF_TIME, DeadlineReminderCalculator.DEFAULT_DAILY_TIME)
            ?: DeadlineReminderCalculator.DEFAULT_DAILY_TIME
        return interval to time
    }

    fun rescheduleAll(
        context: Context,
        events: List<ScheduleEvent>,
        defaultIntervalHours: Int? = null,
        defaultDailyTime: String? = null
    ) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (defaultIntervalHours != null && defaultDailyTime != null) {
            saveDeadlineDefaults(context, defaultIntervalHours, defaultDailyTime)
        }
        val (storedInterval, storedTime) = getDeadlineDefaults(context)
        val effInterval = defaultIntervalHours ?: storedInterval
        val effTime = defaultDailyTime ?: storedTime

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
        val normalHorizon = now + NORMAL_WINDOW_MS
        val deadlineHorizon = now + DEADLINE_WINDOW_MS
        val nextIds = mutableSetOf<String>()

        for (event in events) {
            val triggerAt = if (event.isDeadlineOnly) {
                val dl = event.deadlineAt ?: event.endAt
                if (dl <= now || dl > deadlineHorizon) continue
                val interval = event.deadlineReminderIntervalHours ?: effInterval
                DeadlineReminderCalculator.computeNextDeadlineReminderAt(now, dl, interval, effTime) ?: continue
            } else {
                if (event.startAt <= now || event.startAt > normalHorizon) continue
                val plannedAt = event.startAt - LEAD_MS
                if (plannedAt > now) plannedAt else now + 2_000L
            }

            val intent = Intent(context, ReminderReceiver::class.java).apply {
                putExtra("eventId", event.eventId)
                putExtra("title", event.title)
                putExtra("startAt", event.startAt)
                putExtra("location", event.location ?: "")
                putExtra("isDeadlineOnly", event.isDeadlineOnly)
                putExtra("deadlineAt", event.deadlineAt ?: event.endAt)
                putExtra("intervalHours", event.deadlineReminderIntervalHours ?: effInterval)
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
