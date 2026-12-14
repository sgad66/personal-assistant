package com.personalassistant.mobile.context

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import com.personalassistant.mobile.data.changeEvent
import com.personalassistant.mobile.data.CacheStore
import com.personalassistant.mobile.reminder.ReminderReceiver
import com.personalassistant.mobile.reminder.ReminderScheduler
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern

class ContextTriggerActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, 0)
        if (notifId != 0) {
            NotificationManagerCompat.from(context).cancel(notifId)
        }
        val appCtx = context.applicationContext
        val haptics = AndroidHapticEngine(appCtx) { true }

        when (intent.action) {
            ACTION_ACK -> {
                haptics.play(HapticPattern.TICK)
            }
            ACTION_SNOOZE_10M -> {
                haptics.play(HapticPattern.SOFT_TAP)
                val triggerId = intent.getStringExtra(EXTRA_TRIGGER_ID).orEmpty().ifBlank { "ctx" }
                val title = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "情境提醒" }
                val snoozeAt = System.currentTimeMillis() + 10 * 60_000L
                val alarmIntent = Intent(appCtx, ReminderReceiver::class.java).apply {
                    putExtra("eventId", "ctx_snooze_$triggerId")
                    putExtra("title", "🔔 $title")
                    putExtra("startAt", snoozeAt)
                    putExtra("location", "情境延后 10 分钟再提醒")
                }
                val pi = PendingIntent.getBroadcast(
                    appCtx,
                    ("ctx_snooze_$triggerId").hashCode(),
                    alarmIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val am = appCtx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
                am?.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, snoozeAt, pi)
            }
            ACTION_STOP_DEADLINE -> {
                haptics.play(HapticPattern.TICK)
                val eventId = intent.getStringExtra(EXTRA_EVENT_ID) ?: return
                val cache = CacheStore(appCtx)
                val saved = cache.updateSnapshot { cur ->
                    val event = cur.events.find { it.eventId == eventId } ?: return@updateSnapshot cur
                    cur.changeEvent(eventId, event.copy(deadlineReminderIntervalHours = 0))
                }
                ReminderScheduler.rescheduleAll(appCtx, saved.events)
            }
        }
    }

    companion object {
        const val ACTION_ACK = "com.personalassistant.mobile.ACTION_CONTEXT_ACK"
        const val ACTION_SNOOZE_10M = "com.personalassistant.mobile.ACTION_CONTEXT_SNOOZE_10M"
        const val ACTION_STOP_DEADLINE = "com.personalassistant.mobile.ACTION_STOP_DEADLINE"

        const val EXTRA_NOTIF_ID = "notifId"
        const val EXTRA_TRIGGER_ID = "triggerId"
        const val EXTRA_TITLE = "title"
        const val EXTRA_EVENT_ID = "eventId"
    }
}
