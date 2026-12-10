package com.personalassistant.mobile.ui.haptics

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.runtime.staticCompositionLocalOf
import kotlin.math.abs

/**
 * Semantic haptic signatures tailored to porcelain UI actions.
 */
enum class HapticPattern {
    TICK,
    SOFT_TAP,
    PRIMARY_PRESS,
    TASK_COMPLETE,
    SWIPE_DETENT,
    VOICE_START,
    VOICE_STOP,
    WARNING
}

/**
 * Pure JVM-testable waveform specification (`timings` ms, `amplitudes` 0..255).
 */
data class HapticWaveformSpec(
    val timings: LongArray,
    val amplitudes: IntArray
) {
    val peakAmplitude: Int
        get() = amplitudes.maxOrNull() ?: 0

    val pulseCount: Int
        get() = amplitudes.count { it > 0 }
}

object HapticCatalog {
    fun specFor(pattern: HapticPattern): HapticWaveformSpec = when (pattern) {
        HapticPattern.TICK -> HapticWaveformSpec(
            timings = longArrayOf(0L, 10L),
            amplitudes = intArrayOf(0, 55)
        )
        HapticPattern.SOFT_TAP -> HapticWaveformSpec(
            timings = longArrayOf(0L, 14L),
            amplitudes = intArrayOf(0, 82)
        )
        HapticPattern.PRIMARY_PRESS -> HapticWaveformSpec(
            timings = longArrayOf(0L, 18L),
            amplitudes = intArrayOf(0, 138)
        )
        HapticPattern.TASK_COMPLETE -> HapticWaveformSpec(
            timings = longArrayOf(0L, 14L, 52L, 26L),
            amplitudes = intArrayOf(0, 95, 0, 190)
        )
        HapticPattern.SWIPE_DETENT -> HapticWaveformSpec(
            timings = longArrayOf(0L, 15L),
            amplitudes = intArrayOf(0, 126)
        )
        HapticPattern.VOICE_START -> HapticWaveformSpec(
            timings = longArrayOf(0L, 16L),
            amplitudes = intArrayOf(0, 118)
        )
        HapticPattern.VOICE_STOP -> HapticWaveformSpec(
            timings = longArrayOf(0L, 10L, 32L, 12L),
            amplitudes = intArrayOf(0, 78, 0, 52)
        )
        HapticPattern.WARNING -> HapticWaveformSpec(
            timings = longArrayOf(0L, 18L, 46L, 24L),
            amplitudes = intArrayOf(0, 150, 0, 196)
        )
    }
}

/**
 * Pure threshold-crossing tracker with hysteresis so card/week swipes emit
 * exactly one crisp detent tick when passing the trigger boundary.
 */
class SwipeDetentTracker(
    private val triggerThreshold: Float,
    private val resetRatio: Float = 0.72f
) {
    private var latchedSign: Int = 0

    fun update(offset: Float): Int {
        val sign = when {
            offset >= triggerThreshold -> 1
            offset <= -triggerThreshold -> -1
            else -> 0
        }
        if (sign != 0) {
            if (latchedSign != sign) {
                latchedSign = sign
                return sign
            }
            return 0
        }
        if (latchedSign != 0 && abs(offset) <= triggerThreshold * resetRatio) {
            latchedSign = 0
        }
        return 0
    }

    fun reset() {
        latchedSign = 0
    }
}

interface HapticPlayer {
    fun play(pattern: HapticPattern)
}

object NoOpHapticPlayer : HapticPlayer {
    override fun play(pattern: HapticPattern) = Unit
}

val LocalHaptics = staticCompositionLocalOf<HapticPlayer> { NoOpHapticPlayer }

class AndroidHapticEngine(
    context: Context,
    private val isEnabled: () -> Boolean
) : HapticPlayer {
    private val vibrator: Vibrator? = resolveVibrator(context)

    override fun play(pattern: HapticPattern) {
        if (!isEnabled()) return
        val vib = vibrator ?: return
        if (!vib.hasVibrator()) return

        runCatching {
            if (Build.VERSION.SDK_INT >= 30 && tryPlayComposition(vib, pattern)) {
                return
            }
            val spec = HapticCatalog.specFor(pattern)
            val effect = buildLegacyOrWaveformEffect(vib, pattern, spec)
            vib.vibrate(effect)
        }
    }

    private fun tryPlayComposition(vib: Vibrator, pattern: HapticPattern): Boolean {
        if (Build.VERSION.SDK_INT < 30) return false
        return when (pattern) {
            HapticPattern.TICK -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.45f)
                        .compose()
                )
                true
            }
            HapticPattern.SOFT_TAP -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.68f)
                        .compose()
                )
                true
            }
            HapticPattern.PRIMARY_PRESS -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.72f)
                        .compose()
                )
                true
            }
            HapticPattern.TASK_COMPLETE -> {
                if (!vib.areAllPrimitivesSupported(
                        VibrationEffect.Composition.PRIMITIVE_TICK,
                        VibrationEffect.Composition.PRIMITIVE_CLICK
                    )
                ) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.48f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.92f, 52)
                        .compose()
                )
                true
            }
            HapticPattern.SWIPE_DETENT -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.85f)
                        .compose()
                )
                true
            }
            HapticPattern.VOICE_START -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.65f)
                        .compose()
                )
                true
            }
            HapticPattern.VOICE_STOP -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.55f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.35f, 36)
                        .compose()
                )
                true
            }
            HapticPattern.WARNING -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.76f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.95f, 48)
                        .compose()
                )
                true
            }
        }
    }

    private fun buildLegacyOrWaveformEffect(
        vib: Vibrator,
        pattern: HapticPattern,
        spec: HapticWaveformSpec
    ): VibrationEffect {
        if (vib.hasAmplitudeControl()) {
            return if (spec.timings.size == 2) {
                VibrationEffect.createOneShot(spec.timings[1], spec.amplitudes[1])
            } else {
                VibrationEffect.createWaveform(spec.timings, spec.amplitudes, -1)
            }
        }
        if (Build.VERSION.SDK_INT >= 29) {
            return when (pattern) {
                HapticPattern.TICK, HapticPattern.SOFT_TAP ->
                    VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)
                HapticPattern.PRIMARY_PRESS, HapticPattern.SWIPE_DETENT ->
                    VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK)
                HapticPattern.WARNING, HapticPattern.TASK_COMPLETE ->
                    VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK)
                else -> VibrationEffect.createOneShot(spec.timings.sum().coerceIn(12L, 36L), VibrationEffect.DEFAULT_AMPLITUDE)
            }
        }
        return VibrationEffect.createOneShot(
            if (spec.timings.size == 2) spec.timings[1] else 22L,
            VibrationEffect.DEFAULT_AMPLITUDE
        )
    }

    private companion object {
        fun resolveVibrator(context: Context): Vibrator? {
            return if (Build.VERSION.SDK_INT >= 31) {
                val manager = context.getSystemService(VibratorManager::class.java)
                manager?.defaultVibrator
            } else {
                context.getSystemService(Vibrator::class.java)
            }
        }
    }
}
