package com.personalassistant.konbini.tactile

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.runtime.staticCompositionLocalOf
import kotlin.math.abs

enum class KonbiniHaptic {
    KEY_CLICK,
    SCAN_BEEP,
    PRINTER_STEP,
    TEAR_FIBER,
    TEAR_SNAP,
    PRINT_COMPLETE,
    SYNC_OK,
    WARNING
}

data class HapticWaveform(
    val timings: LongArray,
    val amplitudes: IntArray
) {
    val pulseCount: Int
        get() = amplitudes.count { it > 0 }

    val peakAmplitude: Int
        get() = amplitudes.maxOrNull() ?: 0
}

object KonbiniHapticCatalog {
    fun waveformFor(pattern: KonbiniHaptic): HapticWaveform = when (pattern) {
        KonbiniHaptic.KEY_CLICK -> HapticWaveform(
            timings = longArrayOf(0L, 10L),
            amplitudes = intArrayOf(0, 88)
        )
        KonbiniHaptic.SCAN_BEEP -> HapticWaveform(
            timings = longArrayOf(0L, 12L, 20L, 18L),
            amplitudes = intArrayOf(0, 165, 0, 225)
        )
        KonbiniHaptic.PRINTER_STEP -> HapticWaveform(
            timings = longArrayOf(0L, 7L),
            amplitudes = intArrayOf(0, 48)
        )
        KonbiniHaptic.TEAR_FIBER -> HapticWaveform(
            timings = longArrayOf(0L, 9L),
            amplitudes = intArrayOf(0, 76)
        )
        KonbiniHaptic.TEAR_SNAP -> HapticWaveform(
            timings = longArrayOf(0L, 14L, 16L, 28L),
            amplitudes = intArrayOf(0, 140, 0, 255)
        )
        KonbiniHaptic.PRINT_COMPLETE -> HapticWaveform(
            timings = longArrayOf(0L, 12L, 44L, 18L),
            amplitudes = intArrayOf(0, 92, 0, 168)
        )
        KonbiniHaptic.SYNC_OK -> HapticWaveform(
            timings = longArrayOf(0L, 10L, 38L, 14L),
            amplitudes = intArrayOf(0, 74, 0, 128)
        )
        KonbiniHaptic.WARNING -> HapticWaveform(
            timings = longArrayOf(0L, 18L, 42L, 24L),
            amplitudes = intArrayOf(0, 156, 0, 204)
        )
    }
}

/**
 * Tracks finger drag distance across the receipt tear perforation line:
 * emits a fiber tick every [stepPx] pixels and a single snap signal once crossing [snapThresholdPx].
 */
class TearPerforationTracker(
    private val stepPx: Float = 36f,
    private val snapThresholdPx: Float = 220f
) {
    private var lastNotch: Int = 0
    private var snapped: Boolean = false

    enum class Event { NONE, FIBER_TICK, SNAP_READY }

    fun onDrag(absOffsetPx: Float): Event {
        val distance = abs(absOffsetPx)
        if (distance >= snapThresholdPx) {
            if (!snapped) {
                snapped = true
                return Event.SNAP_READY
            }
            return Event.NONE
        }
        if (snapped && distance < snapThresholdPx * 0.78f) {
            snapped = false
        }
        val notch = (distance / stepPx).toInt()
        if (notch > lastNotch) {
            lastNotch = notch
            return Event.FIBER_TICK
        }
        if (notch < lastNotch) {
            lastNotch = notch
        }
        return Event.NONE
    }

    fun reset() {
        lastNotch = 0
        snapped = false
    }
}

interface KonbiniFeedback {
    fun haptic(pattern: KonbiniHaptic)
    fun scanBeep()
    fun printerStep()
    fun tearFiber()
    fun tearFiberAudio(intensity: Float = 0.6f)
    fun paperFlex(strength: Float = 0.5f)
    fun tearSnap()
    fun keyClick()
}

object NoOpKonbiniFeedback : KonbiniFeedback {
    override fun haptic(pattern: KonbiniHaptic) = Unit
    override fun scanBeep() = Unit
    override fun printerStep() = Unit
    override fun tearFiber() = Unit
    override fun tearFiberAudio(intensity: Float) = Unit
    override fun paperFlex(strength: Float) = Unit
    override fun tearSnap() = Unit
    override fun keyClick() = Unit
}

val LocalKonbiniFeedback = staticCompositionLocalOf<KonbiniFeedback> { NoOpKonbiniFeedback }

class AndroidKonbiniFeedback(
    context: Context,
    private val isHapticsEnabled: () -> Boolean,
    private val isSoundEnabled: () -> Boolean
) : KonbiniFeedback {
    private val vibrator: Vibrator? = resolveVibrator(context)
    private val sound = KonbiniSoundEngine(isSoundEnabled)

    override fun haptic(pattern: KonbiniHaptic) {
        if (!isHapticsEnabled()) return
        val vib = vibrator ?: return
        if (!vib.hasVibrator()) return
        runCatching {
            if (Build.VERSION.SDK_INT >= 30 && tryPlayPrimitive(vib, pattern)) return
            val wave = KonbiniHapticCatalog.waveformFor(pattern)
            val effect = buildFallbackEffect(vib, pattern, wave)
            vib.vibrate(effect)
        }
    }

    override fun scanBeep() {
        haptic(KonbiniHaptic.SCAN_BEEP)
        sound.playScanBeep()
    }

    override fun printerStep() {
        haptic(KonbiniHaptic.PRINTER_STEP)
        sound.playPrinterTick()
    }

    override fun tearFiber() {
        haptic(KonbiniHaptic.TEAR_FIBER)
    }

    override fun tearFiberAudio(intensity: Float) {
        sound.playFiberSnap(intensity)
    }

    override fun paperFlex(strength: Float) {
        sound.playPaperFlex(strength)
    }

    override fun tearSnap() {
        haptic(KonbiniHaptic.TEAR_SNAP)
        sound.playPaperTear()
    }

    override fun keyClick() {
        haptic(KonbiniHaptic.KEY_CLICK)
        sound.playKeyClick()
    }

    private fun tryPlayPrimitive(vib: Vibrator, pattern: KonbiniHaptic): Boolean {
        if (Build.VERSION.SDK_INT < 30) return false
        return when (pattern) {
            KonbiniHaptic.KEY_CLICK -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.58f)
                        .compose()
                )
                true
            }
            KonbiniHaptic.PRINTER_STEP -> {
                val prim = if (Build.VERSION.SDK_INT >= 31) {
                    VibrationEffect.Composition.PRIMITIVE_LOW_TICK
                } else {
                    VibrationEffect.Composition.PRIMITIVE_TICK
                }
                if (!vib.areAllPrimitivesSupported(prim)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(prim, 0.36f)
                        .compose()
                )
                true
            }
            KonbiniHaptic.TEAR_FIBER -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.48f)
                        .compose()
                )
                true
            }
            KonbiniHaptic.SCAN_BEEP -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.72f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.94f, 22)
                        .compose()
                )
                true
            }
            KonbiniHaptic.TEAR_SNAP -> {
                if (!vib.areAllPrimitivesSupported(
                        VibrationEffect.Composition.PRIMITIVE_QUICK_RISE,
                        VibrationEffect.Composition.PRIMITIVE_CLICK
                    )
                ) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.65f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 1.0f, 18)
                        .compose()
                )
                true
            }
            KonbiniHaptic.PRINT_COMPLETE, KonbiniHaptic.SYNC_OK -> {
                if (!vib.areAllPrimitivesSupported(
                        VibrationEffect.Composition.PRIMITIVE_TICK,
                        VibrationEffect.Composition.PRIMITIVE_CLICK
                    )
                ) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.5f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.8f, 40)
                        .compose()
                )
                true
            }
            KonbiniHaptic.WARNING -> {
                if (!vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK)) return false
                vib.vibrate(
                    VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.8f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.95f, 44)
                        .compose()
                )
                true
            }
        }
    }

    private fun buildFallbackEffect(
        vib: Vibrator,
        pattern: KonbiniHaptic,
        wave: HapticWaveform
    ): VibrationEffect {
        if (vib.hasAmplitudeControl()) {
            return if (wave.timings.size == 2) {
                VibrationEffect.createOneShot(wave.timings[1], wave.amplitudes[1])
            } else {
                VibrationEffect.createWaveform(wave.timings, wave.amplitudes, -1)
            }
        }
        if (Build.VERSION.SDK_INT >= 29) {
            return when (pattern) {
                KonbiniHaptic.KEY_CLICK, KonbiniHaptic.PRINTER_STEP, KonbiniHaptic.TEAR_FIBER ->
                    VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)
                KonbiniHaptic.TEAR_SNAP ->
                    VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK)
                KonbiniHaptic.SCAN_BEEP, KonbiniHaptic.PRINT_COMPLETE ->
                    VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK)
                else -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK)
            }
        }
        return VibrationEffect.createOneShot(
            if (wave.timings.size == 2) wave.timings[1] else 20L,
            VibrationEffect.DEFAULT_AMPLITUDE
        )
    }

    private companion object {
        fun resolveVibrator(context: Context): Vibrator? {
            return if (Build.VERSION.SDK_INT >= 31) {
                context.getSystemService(VibratorManager::class.java)?.defaultVibrator
            } else {
                context.getSystemService(Vibrator::class.java)
            }
        }
    }
}
