package com.personalassistant.mobile.reminder

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.personalassistant.mobile.MainActivity
import com.personalassistant.mobile.R
import com.personalassistant.mobile.context.ContextTriggerActionReceiver
import com.personalassistant.mobile.data.CacheStore
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val eventId = intent.getStringExtra("eventId") ?: return
        val focus = intent.action == "pa.focus.end"
        if (focus) {
            val deadline = intent.getLongExtra("focusUntil", 0)
            val storage = com.personalassistant.mobile.focus.FocusStorage
            if (deadline == 0L || deadline != storage.read(context).deadline || deadline > System.currentTimeMillis()) return
            storage.change(context) { it.finish(System.currentTimeMillis()) }
        }
        val title = intent.getStringExtra("title") ?: "日程提醒"
        val startAt = intent.getLongExtra("startAt", 0L)
        val location = intent.getStringExtra("location").orEmpty()
        val isDeadlineOnly = intent.getBooleanExtra("isDeadlineOnly", false)
        val deadlineAt = intent.getLongExtra("deadlineAt", 0L)
        val intervalHours = intent.getIntExtra("intervalHours", DeadlineReminderCalculator.DEFAULT_INTERVAL_HOURS)

        ensureChannel(context)

        if (isDeadlineOnly) {
            val events = CacheStore(context).loadSnapshot().events
            ReminderScheduler.rescheduleAll(context, events)
        }

        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val notifTitle = if (isDeadlineOnly) "⏰ 截止提醒 · $title" else title
        val body = if (focus) "打开专注面板查看计时与复盘" else if (isDeadlineOnly && deadlineAt > 0L) {
            val remaining = DeadlineReminderCalculator.formatDeadlineRemaining(deadlineAt)
            val cadence = DeadlineReminderCalculator.formatIntervalLabel(intervalHours)
            val dlTime = SimpleDateFormat("M月d日 HH:mm", Locale.getDefault()).format(Date(deadlineAt))
            "$remaining（截止：$dlTime · $cadence）"
        } else {
            val timeText = if (startAt > 0L) {
                SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(startAt))
            } else {
                "即将开始"
            }
            buildString {
                append("将于 ").append(timeText).append(" 开始")
                if (location.isNotBlank()) append(" · ").append(location)
            }
        }

        val notifId = eventId.hashCode().let { if (it == 0) 5501 else it }
        val tapIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            context,
            notifId,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notif_dango)
            .setColor(0xFFE06D53.toInt())
            .setContentTitle(notifTitle)
            .setContentText(body)
            .setStyle(
                NotificationCompat.BigTextStyle()
                    .setBigContentTitle(notifTitle)
                    .bigText(body)
            )
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setDefaults(NotificationCompat.DEFAULT_SOUND or NotificationCompat.DEFAULT_LIGHTS)
            .setVibrate(longArrayOf(0L, 220L, 120L, 240L))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)

        if (isDeadlineOnly) {
            val stopIntent = Intent(context, ContextTriggerActionReceiver::class.java).apply {
                action = ContextTriggerActionReceiver.ACTION_STOP_DEADLINE
                putExtra(ContextTriggerActionReceiver.EXTRA_NOTIF_ID, notifId)
                putExtra(ContextTriggerActionReceiver.EXTRA_EVENT_ID, eventId)
            }
            val stopPi = PendingIntent.getBroadcast(
                context,
                notifId * 31 + 3,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.addAction(0, "不再提醒", stopPi)
        }

        NotificationManagerCompat.from(context).notify(notifId, builder.build())
    }

    companion object {
        private const val LEGACY_CHANNEL_ID = "schedule_reminders"
        const val CHANNEL_ID = "schedule_reminders_v2"

        fun ensureChannel(context: Context) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            runCatching { manager.deleteNotificationChannel(LEGACY_CHANNEL_ID) }
            if (manager.getNotificationChannel(CHANNEL_ID) != null) return
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val channel = NotificationChannel(
                CHANNEL_ID,
                "日程与截止高优先级提醒",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "事项开始前与截止倒计时提醒（响铃、震动与横幅通知）"
                enableVibration(true)
                vibrationPattern = longArrayOf(0L, 220L, 120L, 240L)
                enableLights(true)
                lightColor = 0xFFE06D53.toInt()
                setSound(soundUri, audioAttrs)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setShowBadge(true)
            }
            manager.createNotificationChannel(channel)
        }
    }
}
