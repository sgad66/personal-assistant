package com.personalassistant.mobile.capture

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object FloatingCapsuleManager {
    private const val CHANNEL_ID = "capture_capsule"
    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeView: View? = null

    fun showScreenshotRadar(context: Context, imageUri: Uri?, classified: ClassifiedCapture) {
        val appCtx = context.applicationContext
        if (Settings.canDrawOverlays(appCtx)) {
            mainHandler.post { PixelScreenshotRadarOverlay.show(appCtx, imageUri, classified) }
        } else if (classified.schedule != null) {
            postActionNotification(appCtx, classified.schedule)
        } else if (classified.knowledge != null) {
            postKnowledgeNotification(appCtx, classified.knowledge)
        }
    }

    fun showCandidate(context: Context, candidate: ParsedScheduleCandidate) {
        val appCtx = context.applicationContext
        if (Settings.canDrawOverlays(appCtx)) {
            mainHandler.post { showOverlayCapsule(appCtx, candidate) }
        } else {
            postActionNotification(appCtx, candidate)
        }
    }

    private fun showOverlayCapsule(context: Context, candidate: ParsedScheduleCandidate) {
        val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return
        dismissCurrent(wm)

        val haptics = AndroidHapticEngine(context) { true }
        val dp = { v: Int ->
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                v.toFloat(),
                context.resources.displayMetrics
            ).toInt()
        }

        val timeText = SimpleDateFormat("M/d HH:mm", Locale.getDefault()).format(Date(candidate.startAt))
        val subText = buildString {
            append(timeText)
            if (!candidate.location.isNullOrBlank()) append(" · ").append(candidate.location)
            if (candidate.avoidedConflict && !candidate.conflictHint.isNullOrBlank()) {
                append(" · ").append(candidate.conflictHint)
            } else {
                append(" · 已避开冲突时段")
            }
        }

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(12), dp(12), dp(12))
            elevation = dp(12).toFloat()
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(28).toFloat()
                setColor(Color.parseColor("#FCFAF6"))
                setStroke(dp(1), Color.parseColor("#4DFF8FAB"))
            }
        }

        val textCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(10)
            }
        }

        val titleView = TextView(context).apply {
            text = "识别到新日程 · ${candidate.title}"
            setTextColor(Color.parseColor("#2B262B"))
            textSize = 13.5f
            setTypeface(typeface, Typeface.BOLD)
            maxLines = 1
        }
        val subView = TextView(context).apply {
            text = subText
            setTextColor(Color.parseColor("#756A76"))
            textSize = 11.5f
            maxLines = 2
        }
        textCol.addView(titleView)
        textCol.addView(subView)

        val actionBtn = TextView(context).apply {
            text = "点一下入库"
            setTextColor(Color.WHITE)
            textSize = 12.5f
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(999).toFloat()
                setColor(Color.parseColor("#E06D53"))
            }
        }

        val closeBtn = TextView(context).apply {
            text = "✕"
            setTextColor(Color.parseColor("#9A8C98"))
            textSize = 14f
            setPadding(dp(10), dp(6), dp(6), dp(6))
        }

        card.addView(textCol)
        card.addView(actionBtn)
        card.addView(closeBtn)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = dp(48)
        }

        val dismissRunnable = Runnable { dismissCurrent(wm) }

        actionBtn.setOnClickListener {
            IngestHelper.persistCandidateAndSyncAsync(context, candidate)
            haptics.play(HapticPattern.TASK_COMPLETE)
            actionBtn.text = "已入库 ✓"
            actionBtn.background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(999).toFloat()
                setColor(Color.parseColor("#3D8B74"))
            }
            mainHandler.removeCallbacks(dismissRunnable)
            mainHandler.postDelayed(dismissRunnable, 1100L)
        }

        closeBtn.setOnClickListener {
            haptics.play(HapticPattern.TICK)
            mainHandler.removeCallbacks(dismissRunnable)
            dismissCurrent(wm)
        }

        card.translationY = -dp(24).toFloat()
        card.alpha = 0f
        runCatching {
            wm.addView(card, params)
            activeView = card
            card.animate().translationY(0f).alpha(1f).setDuration(240L).start()
            haptics.play(HapticPattern.SOFT_TAP)
            mainHandler.postDelayed(dismissRunnable, 12_000L)
        }
    }

    private fun dismissCurrent(wm: WindowManager) {
        val current = activeView ?: return
        activeView = null
        runCatching { wm.removeViewImmediate(current) }
    }

    private fun postActionNotification(context: Context, candidate: ParsedScheduleCandidate) {
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val notifId = (candidate.title.hashCode() * 31 + candidate.startAt.toInt()).let {
            if (it == 0) 9001 else it
        }
        val ingestIntent = Intent(context, QuickIngestReceiver::class.java).apply {
            putExtra(QuickIngestReceiver.EXTRA_TITLE, candidate.title)
            putExtra(QuickIngestReceiver.EXTRA_START, candidate.startAt)
            putExtra(QuickIngestReceiver.EXTRA_END, candidate.endAt)
            putExtra(QuickIngestReceiver.EXTRA_LOCATION, candidate.location)
            putExtra(QuickIngestReceiver.EXTRA_NOTE, candidate.note)
            putExtra(QuickIngestReceiver.EXTRA_NOTIF_ID, notifId)
        }
        val pendingAction = PendingIntent.getBroadcast(
            context,
            notifId,
            ingestIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val timeText = SimpleDateFormat("M/d HH:mm", Locale.getDefault()).format(Date(candidate.startAt))
        val body = "${candidate.title} · $timeText${candidate.conflictHint?.let { "（$it）" } ?: "（已避开冲突时段）"}"

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_my_calendar)
            .setContentTitle("识别到新日程 · 点一下直接入库？")
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .addAction(0, "一键入库", pendingAction)
            .build()

        NotificationManagerCompat.from(context).notify(notifId, notification)
    }

    private fun postKnowledgeNotification(context: Context, knowledge: FocusKnowledgeItem) {
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }
        val notifId = (knowledge.title.hashCode() * 31 + 77).let { if (it == 0) 9055 else it }
        val shareIntent = Intent(context, ShareIngestActivity::class.java).apply {
            action = Intent.ACTION_SEND
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, knowledge.summary)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val pendingOpen = PendingIntent.getActivity(
            context,
            notifId,
            shareIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_save)
            .setContentTitle("截屏攻略 · 放入「近期焦点」词云？")
            .setContentText("${knowledge.title}（${knowledge.keywords.joinToString(" / ")}）")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingOpen)
            .build()
        NotificationManagerCompat.from(context).notify(notifId, notification)
    }

    private fun ensureChannel(context: Context) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "截屏与分享快捷入库",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "识别截屏或分享内容里的日程后推送快捷入库提示"
        }
        manager.createNotificationChannel(channel)
    }
}
