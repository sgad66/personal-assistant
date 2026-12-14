package com.personalassistant.mobile.focus

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern

class FlipFocusController(
    context: Context,
    private val onStarted: () -> Unit,
    private val onCompleted: (FocusReward) -> Unit
) : SensorEventListener {

    private val appCtx = context.applicationContext
    private val sensorManager = appCtx.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    private val accelSensor = sensorManager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val proximitySensor = sensorManager?.getDefaultSensor(Sensor.TYPE_PROXIMITY)
    private val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val haptics = AndroidHapticEngine(appCtx) { true }
    private val engine = FlipFocusEngine()

    private var proximityNear: Boolean? = null
    private var started = false

    fun start() {
        if (started) return
        val restored = prefs.getLong(KEY_ACTIVE_START, 0L)
        if (restored > 0L) {
            engine.restorePersistedStart(restored)
        }
        val sm = sensorManager ?: return
        val acc = accelSensor ?: return
        started = true
        sm.registerListener(this, acc, SensorManager.SENSOR_DELAY_NORMAL)
        proximitySensor?.let { prox ->
            sm.registerListener(this, prox, SensorManager.SENSOR_DELAY_NORMAL)
        }
    }

    fun stop() {
        if (!started) return
        started = false
        sensorManager?.unregisterListener(this)
    }

    override fun onSensorChanged(event: SensorEvent?) {
        val ev = event ?: return
        when (ev.sensor.type) {
            Sensor.TYPE_PROXIMITY -> {
                val maxRange = proximitySensor?.maximumRange ?: 5f
                val dist = ev.values.firstOrNull() ?: maxRange
                proximityNear = dist < maxRange && dist < 5f
            }
            Sensor.TYPE_ACCELEROMETER -> {
                if (ev.values.size < 3) return
                val now = System.currentTimeMillis()
                when (val transition = engine.onSample(ev.values[0], ev.values[1], ev.values[2], proximityNear, now)) {
                    is FlipFocusTransition.FocusStarted -> {
                        prefs.edit().putLong(KEY_ACTIVE_START, engine.focusStartedAtMs).apply()
                        haptics.play(HapticPattern.SOFT_TAP)
                        onStarted()
                    }
                    is FlipFocusTransition.FocusCompleted -> {
                        prefs.edit().remove(KEY_ACTIVE_START).apply()
                        haptics.play(HapticPattern.TASK_COMPLETE)
                        onCompleted(transition.reward)
                    }
                    is FlipFocusTransition.CancelledTooShort -> {
                        prefs.edit().remove(KEY_ACTIVE_START).apply()
                    }
                    FlipFocusTransition.None -> Unit
                }
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    companion object {
        private const val PREFS_NAME = "pa_flip_focus"
        private const val KEY_ACTIVE_START = "active_focus_started_at"
    }
}
