package com.personalassistant.mobile.capture

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.MediaStore
import androidx.core.app.NotificationCompat
import com.personalassistant.mobile.MainActivity
import com.personalassistant.mobile.R
import com.personalassistant.mobile.data.CacheStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class ScreenshotWatchService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var observer: ContentObserver? = null
    private var lastHandledId: Long = -1L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startForegroundSafe()
        registerMediaObserver()
    }

    override fun onDestroy() {
        observer?.let { runCatching { contentResolver.unregisterContentObserver(it) } }
        observer = null
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun startForegroundSafe() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        if (manager != null && manager.getNotificationChannel(FG_CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                NotificationChannel(FG_CHANNEL_ID, "截屏即识别监听", NotificationManager.IMPORTANCE_MIN)
            )
        }
        val pi = PendingIntent.getActivity(
            this,
            301,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(this, FG_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notif_dango)
            .setColor(0xFFE06D53.toInt())
            .setContentTitle("截屏即识别已开启")
            .setContentText("截屏含会议、票务时自动滑出轻胶囊")
            .setOngoing(true)
            .setContentIntent(pi)
            .build()

        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(FG_NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(FG_NOTIF_ID, notification)
        }
    }

    private fun registerMediaObserver() {
        val obs = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean, uri: Uri?) {
                serviceScope.launch {
                    // Brief delay so Android finishes flushing the screenshot PNG to MediaStore
                    delay(450L)
                    inspectLatestScreenshot()
                }
            }
        }
        observer = obs
        runCatching {
            contentResolver.registerContentObserver(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                true,
                obs
            )
        }
    }

    private suspend fun inspectLatestScreenshot() {
        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.RELATIVE_PATH
        )
        val sort = "${MediaStore.Images.Media.DATE_ADDED} DESC"
        val nowSec = System.currentTimeMillis() / 1000L

        val target = runCatching {
            contentResolver.query(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                projection,
                null,
                null,
                sort
            )?.use { cursor ->
                if (!cursor.moveToFirst()) return@use null
                val id = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID))
                val name = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)).orEmpty()
                val added = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED))
                val rel = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.Images.Media.RELATIVE_PATH)).orEmpty()
                val isRecent = nowSec - added <= 20L
                val looksLikeScreenshot = name.contains("screenshot", ignoreCase = true) ||
                    rel.contains("screenshot", ignoreCase = true) ||
                    name.contains("截屏") ||
                    rel.contains("截屏")
                if (isRecent && looksLikeScreenshot && id != lastHandledId) id else null
            }
        }.getOrNull() ?: return

        lastHandledId = target
        val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, target)
        val ocrText = OnDeviceOcr.extractText(applicationContext, uri)
        if (ocrText.isBlank()) return

        val existing = CacheStore(applicationContext).loadSnapshot().events
        val classified = CaptureContentClassifier.classify(ocrText, existing)
        FloatingCapsuleManager.showScreenshotRadar(applicationContext, uri, classified)
    }

    companion object {
        private const val FG_CHANNEL_ID = "screenshot_watch_fg"
        private const val FG_NOTIF_ID = 3301

        fun start(context: Context) {
            val intent = Intent(context, ScreenshotWatchService::class.java)
            runCatching { context.startForegroundService(intent) }
        }

        fun stop(context: Context) {
            runCatching { context.stopService(Intent(context, ScreenshotWatchService::class.java)) }
        }
    }
}
