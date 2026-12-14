package com.personalassistant.mobile.context

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.personalassistant.mobile.MainActivity
import com.personalassistant.mobile.R
import com.personalassistant.mobile.capture.FloatingCapsuleManager
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern

class ContextMonitorService : Service(), LocationListener, SensorEventListener {
    private lateinit var store: ContextTriggerStore
    private var netCallback: ConnectivityManager.NetworkCallback? = null
    private var locationManager: LocationManager? = null
    private var sensorManager: SensorManager? = null
    private var lastMotionEvalAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = ContextTriggerStore(applicationContext)
        startForegroundSafe()
        registerWifiMonitor()
        registerLocationIfGranted()
        registerStepSensor()
    }

    override fun onDestroy() {
        netCallback?.let { cb ->
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            runCatching { cm?.unregisterNetworkCallback(cb) }
        }
        runCatching { locationManager?.removeUpdates(this) }
        runCatching { sensorManager?.unregisterListener(this) }
        super.onDestroy()
    }

    private fun startForegroundSafe() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        if (manager != null && manager.getNotificationChannel(FG_CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                NotificationChannel(FG_CHANNEL_ID, "情境感知监听", NotificationManager.IMPORTANCE_MIN)
            )
        }
        if (manager != null) {
            ensureTriggerChannel(manager)
        }

        val pi = PendingIntent.getActivity(
            this,
            401,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notif = NotificationCompat.Builder(this, FG_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notif_dango)
            .setColor(0xFFE06D53.toInt())
            .setContentTitle("情境时机提醒运行中")
            .setContentText("正在守护地点围栏、Wi-Fi 与移动状态")
            .setOngoing(true)
            .setContentIntent(pi)
            .build()

        val hasLocation = hasLocationPermission(this)
        if (Build.VERSION.SDK_INT >= 34) {
            val type = if (hasLocation) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            }
            startForeground(FG_NOTIF_ID, notif, type)
        } else if (Build.VERSION.SDK_INT >= 29) {
            startForeground(FG_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(FG_NOTIF_ID, notif)
        }
    }

    private fun registerWifiMonitor() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val req = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                val ssid = currentWifiSsid(cm, network)
                evaluateWifi(ssid)
            }

            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                val ssid = if (Build.VERSION.SDK_INT >= 29) {
                    (caps.transportInfo as? WifiInfo)?.ssid
                } else {
                    currentWifiSsid(cm, network)
                }
                evaluateWifi(ssid)
            }

            override fun onLost(network: Network) {
                evaluateWifi(null)
            }
        }
        netCallback = cb
        runCatching { cm.registerNetworkCallback(req, cb) }
    }

    @Suppress("DEPRECATION")
    private fun currentWifiSsid(cm: ConnectivityManager, network: Network?): String? {
        if (Build.VERSION.SDK_INT >= 29 && network != null) {
            val info = cm.getNetworkCapabilities(network)?.transportInfo as? WifiInfo
            if (info?.ssid != null) return info.ssid
        }
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        return wm?.connectionInfo?.ssid
    }

    private fun evaluateWifi(rawSsid: String?) {
        val cleaned = rawSsid?.trim()?.trim('"')?.takeIf { it.isNotEmpty() && !it.equals("<unknown ssid>", true) }
        val state = store.load()
        if (cleaned == state.lastSsid) return

        val now = System.currentTimeMillis()
        val fired = ContextTriggerEvaluator.evaluateWifiChange(
            triggers = state.triggers,
            anchors = state.anchors,
            previousSsid = state.lastSsid,
            currentSsid = cleaned,
            now = now
        )
        store.save(state.copy(lastSsid = cleaned))
        if (fired.isNotEmpty()) {
            fireTriggers(fired, now)
        }
    }

    private fun registerLocationIfGranted() {
        if (!hasLocationPermission(this)) return
        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return
        locationManager = lm
        runCatching {
            if (lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.FUSED_PROVIDER, 60_000L, 40f, this, Looper.getMainLooper())
            } else {
                if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                    lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 60_000L, 40f, this, Looper.getMainLooper())
                }
                if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                    lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 60_000L, 40f, this, Looper.getMainLooper())
                }
            }
        }
    }

    override fun onLocationChanged(location: Location) {
        val state = store.load()
        val now = System.currentTimeMillis()
        val (nextInside, fired) = ContextTriggerEvaluator.evaluateLocationTransition(
            triggers = state.triggers,
            anchors = state.anchors,
            wasInsideByPlace = state.insideByPlace,
            latitude = location.latitude,
            longitude = location.longitude,
            now = now
        )
        if (nextInside != state.insideByPlace) {
            store.save(state.copy(insideByPlace = nextInside))
        }
        if (fired.isNotEmpty()) {
            fireTriggers(fired, now)
        }
    }

    private fun registerStepSensor() {
        val sm = getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return
        val step = sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) ?: return
        sensorManager = sm
        runCatching { sm.registerListener(this, step, SensorManager.SENSOR_DELAY_NORMAL) }
    }

    override fun onSensorChanged(event: SensorEvent?) {
        val now = System.currentTimeMillis()
        if (now - lastMotionEvalAt < 15_000L) return
        lastMotionEvalAt = now
        val state = store.load()
        val fired = ContextTriggerEvaluator.evaluateMotionStart(state.triggers, now)
        if (fired.isNotEmpty()) {
            fireTriggers(fired, now)
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun fireTriggers(fired: List<ContextTrigger>, now: Long) {
        store.markTriggered(fired.map { it.triggerId }.toSet(), now)
        fireNotifications(this, fired)
    }

    companion object {
        private const val FG_CHANNEL_ID = "context_monitor_fg"
        private const val LEGACY_TRIGGER_CHANNEL_ID = "context_trigger_alerts"
        private const val TRIGGER_CHANNEL_ID = "context_trigger_alerts_v2"
        private const val FG_NOTIF_ID = 4401

        private fun ensureTriggerChannel(manager: NotificationManager) {
            runCatching { manager.deleteNotificationChannel(LEGACY_TRIGGER_CHANNEL_ID) }
            if (manager.getNotificationChannel(TRIGGER_CHANNEL_ID) != null) return
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val channel = NotificationChannel(
                TRIGGER_CHANNEL_ID,
                "情境时机高优先级提醒",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "离开地点、连上 Wi-Fi 或起身移动时发出响铃、震动与横幅提醒"
                enableVibration(true)
                vibrationPattern = longArrayOf(0L, 260L, 140L, 320L, 140L, 260L)
                enableLights(true)
                lightColor = 0xFFE06D53.toInt()
                setSound(soundUri, audioAttrs)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setShowBadge(true)
            }
            manager.createNotificationChannel(channel)
        }

        fun hasLocationPermission(context: Context): Boolean {
            val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            return fine || coarse
        }

        fun readCurrentWifiSsid(context: Context): String? {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            @Suppress("DEPRECATION")
            val raw = wm?.connectionInfo?.ssid
            return raw?.trim()?.trim('"')?.takeIf { it.isNotEmpty() && !it.equals("<unknown ssid>", true) }
        }

        fun fireNotifications(context: Context, fired: List<ContextTrigger>) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            if (manager != null) {
                ensureTriggerChannel(manager)
            }
            AndroidHapticEngine(context) { true }.play(HapticPattern.TASK_COMPLETE)

            val firstTrigger = fired.firstOrNull()
            if (firstTrigger != null) {
                FloatingCapsuleManager.showTriggerBanner(
                    context = context,
                    label = kindLabel(firstTrigger),
                    reminderText = firstTrigger.reminderText,
                    triggerId = firstTrigger.triggerId
                )
            }

            if (Build.VERSION.SDK_INT >= 33) {
                val granted = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
                if (!granted) return
            }

            val pi = PendingIntent.getActivity(
                context,
                402,
                Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            for (trigger in fired) {
                val label = kindLabel(trigger)
                val notifId = trigger.triggerId.hashCode().let { if (it == 0) 4402 else it }

                val ackIntent = Intent(context, ContextTriggerActionReceiver::class.java).apply {
                    action = ContextTriggerActionReceiver.ACTION_ACK
                    putExtra(ContextTriggerActionReceiver.EXTRA_NOTIF_ID, notifId)
                }
                val ackPi = PendingIntent.getBroadcast(
                    context,
                    notifId * 31 + 1,
                    ackIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                val snoozeIntent = Intent(context, ContextTriggerActionReceiver::class.java).apply {
                    action = ContextTriggerActionReceiver.ACTION_SNOOZE_10M
                    putExtra(ContextTriggerActionReceiver.EXTRA_NOTIF_ID, notifId)
                    putExtra(ContextTriggerActionReceiver.EXTRA_TRIGGER_ID, trigger.triggerId)
                    putExtra(ContextTriggerActionReceiver.EXTRA_TITLE, trigger.reminderText)
                }
                val snoozePi = PendingIntent.getBroadcast(
                    context,
                    notifId * 31 + 2,
                    snoozeIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                val bigTitle = "🔔 情境时机已触发 · $label"
                val bigBody = "「${trigger.reminderText}」\n现在正是顺手处理的好时机。"

                val notif = NotificationCompat.Builder(context, TRIGGER_CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_notif_dango)
                    .setColor(0xFFE06D53.toInt())
                    .setContentTitle(bigTitle)
                    .setContentText(trigger.reminderText)
                    .setStyle(
                        NotificationCompat.BigTextStyle()
                            .setBigContentTitle(bigTitle)
                            .bigText(bigBody)
                    )
                    .setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setDefaults(NotificationCompat.DEFAULT_SOUND or NotificationCompat.DEFAULT_LIGHTS)
                    .setVibrate(longArrayOf(0L, 260L, 140L, 320L, 140L, 260L))
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .addAction(0, "✓ 知道了", ackPi)
                    .addAction(0, "⏰ 10 分钟后再提醒", snoozePi)
                    .build()
                NotificationManagerCompat.from(context).notify(notifId, notif)
            }
        }

        private fun kindLabel(trigger: ContextTrigger): String = when (trigger.kind) {
            ContextTriggerKind.PLACE_LEAVE -> "离开${trigger.placeLabel}"
            ContextTriggerKind.PLACE_ARRIVE -> "到达${trigger.placeLabel}"
            ContextTriggerKind.WIFI_CONNECT -> "连上${trigger.placeLabel} Wi-Fi"
            ContextTriggerKind.WIFI_DISCONNECT -> "断开${trigger.placeLabel} Wi-Fi"
            ContextTriggerKind.MOTION_START -> "开始移动"
        }

        fun start(context: Context) {
            runCatching { context.startForegroundService(Intent(context, ContextMonitorService::class.java)) }
        }

        fun stop(context: Context) {
            runCatching { context.stopService(Intent(context, ContextMonitorService::class.java)) }
        }
    }
}
