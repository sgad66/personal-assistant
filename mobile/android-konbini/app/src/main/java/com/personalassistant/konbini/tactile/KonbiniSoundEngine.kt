package com.personalassistant.konbini.tactile

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

/**
 * Pure procedural PCM synthesizer for authentic convenience-store POS register sound effects:
 * barcode scanner "嘀!" beep, mechanical thermal printer step ticks, and crisp paper tear rip.
 */
class KonbiniSoundEngine(
    private val isEnabled: () -> Boolean
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val sampleRate = 22050
    @Volatile
    private var lastFiberMs: Long = 0L

    fun playFiberSnap(intensity: Float = 0.6f) {
        if (!isEnabled()) return
        val now = System.currentTimeMillis()
        if (now - lastFiberMs < 38L) return
        lastFiberMs = now
        val amp = (0.10 + intensity.coerceIn(0f, 1f) * 0.22)
        scope.launch {
            val count = (sampleRate * 46) / 1000
            val out = ShortArray(count)
            val rng = Random(System.nanoTime())
            var prev = 0.0
            for (i in 0 until count) {
                val t = i.toDouble() / count
                val env = exp(-t * 4.2) * (if (rng.nextDouble() > 0.88) 1.45 else 0.75)
                val white = rng.nextDouble(-1.0, 1.0)
                val bp = white - prev * 0.74
                prev = white
                val s = (bp * amp * env).coerceIn(-0.9, 0.9)
                out[i] = (s * Short.MAX_VALUE).toInt().toShort()
            }
            playPcm(out)
        }
    }

    fun playPaperFlex(strength: Float = 0.5f) {
        if (!isEnabled()) return
        val amp = (0.12 * strength.coerceIn(0.2f, 1f))
        scope.launch {
            val count = (sampleRate * 95) / 1000
            val out = ShortArray(count)
            val rng = Random(System.nanoTime())
            var lp = 0.0
            for (i in 0 until count) {
                val t = i.toDouble() / count
                val env = sin(PI * t)
                val white = rng.nextDouble(-1.0, 1.0)
                lp = lp * 0.65 + white * 0.35
                val s = (lp * amp * env).coerceIn(-0.9, 0.9)
                out[i] = (s * Short.MAX_VALUE).toInt().toShort()
            }
            playPcm(out)
        }
    }

    fun playScanBeep() {
        if (!isEnabled()) return
        scope.launch {
            val pcm = synthesizeTone(freqHz = 2620.0, durationMs = 78, volume = 0.24)
            playPcm(pcm)
        }
    }

    fun playKeyClick() {
        if (!isEnabled()) return
        scope.launch {
            val pcm = synthesizeTone(freqHz = 1180.0, durationMs = 15, volume = 0.12)
            playPcm(pcm)
        }
    }

    fun playPrinterTick() {
        if (!isEnabled()) return
        scope.launch {
            val count = (sampleRate * 16) / 1000
            val out = ShortArray(count)
            val rng = Random(System.nanoTime())
            var lp = 0.0
            for (i in 0 until count) {
                val env = exp(-i.toDouble() / (count * 0.28))
                val noise = rng.nextDouble(-1.0, 1.0)
                lp = lp * 0.55 + noise * 0.45
                val sample = (lp * 0.14 + sin(2.0 * PI * 420.0 * i / sampleRate) * 0.08) * env
                out[i] = (sample * Short.MAX_VALUE).toInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
            }
            playPcm(out)
        }
    }

    fun playPaperTear() {
        if (!isEnabled()) return
        scope.launch {
            val count = (sampleRate * 155) / 1000
            val out = ShortArray(count)
            val rng = Random(System.nanoTime())
            var prev = 0.0
            for (i in 0 until count) {
                val progress = i.toDouble() / count
                // Crisp rising rip followed by sharp snap-off tail
                val envelope = when {
                    progress < 0.12 -> progress / 0.12
                    progress < 0.78 -> 0.72 + 0.28 * sin(progress * 28.0)
                    else -> ((1.0 - progress) / 0.22).coerceAtLeast(0.0) * 1.15
                }
                val white = rng.nextDouble(-1.0, 1.0)
                // High-pass coloration to sound like crisp thermal paper fiber tearing
                val hp = white - prev * 0.72
                prev = white
                val sample = hp * 0.22 * envelope
                out[i] = (sample * Short.MAX_VALUE).toInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
            }
            playPcm(out)
        }
    }

    private fun synthesizeTone(freqHz: Double, durationMs: Int, volume: Double): ShortArray {
        val count = (sampleRate * durationMs) / 1000
        val out = ShortArray(count)
        val fadeSamples = (sampleRate * 6) / 1000
        for (i in 0 until count) {
            val attack = if (i < fadeSamples) i.toDouble() / fadeSamples else 1.0
            val release = if (i > count - fadeSamples) (count - i).toDouble() / fadeSamples else 1.0
            val env = (attack * release).coerceIn(0.0, 1.0)
            // Soft square-ish POS scanner timbre (fundamental + gentle 3rd harmonic)
            val phase = 2.0 * PI * freqHz * i / sampleRate
            val wave = sin(phase) * 0.82 + sin(phase * 3.0) * 0.18
            val sample = wave * volume * env
            out[i] = (sample * Short.MAX_VALUE).toInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
        }
        return out
    }

    private fun playPcm(pcm: ShortArray) {
        if (pcm.isEmpty()) return
        runCatching {
            val minBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val bufBytes = maxOf(minBuf, pcm.size * 2)
            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(bufBytes)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()
            try {
                track.write(pcm, 0, pcm.size)
                track.play()
                val sleepMs = (pcm.size * 1000L) / sampleRate + 35L
                Thread.sleep(sleepMs)
            } finally {
                runCatching { track.stop() }
                runCatching { track.release() }
            }
        }
    }
}
