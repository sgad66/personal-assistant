package com.personalassistant.mobile.focus

import kotlin.math.abs

enum class FlipFocusPhase {
    IDLE,
    PENDING_FACE_DOWN,
    FOCUSING
}

data class FocusReward(
    val durationMs: Long,
    val displayMinutes: Int,
    val displaySeconds: Int,
    val message: String,
    val finishedAt: Long
)

sealed class FlipFocusTransition {
    data object None : FlipFocusTransition()
    data object FocusStarted : FlipFocusTransition()
    data class FocusCompleted(val reward: FocusReward) : FlipFocusTransition()
    data object CancelledTooShort : FlipFocusTransition()
}

class FlipFocusEngine(
    private val faceDownHoldMs: Long = 1_500L,
    private val faceUpHoldMs: Long = 500L,
    private val minQualifyingMs: Long = 5_000L
) {
    var phase: FlipFocusPhase = FlipFocusPhase.IDLE
        private set

    var focusStartedAtMs: Long = 0L
        private set

    private var pendingDownAtMs: Long = 0L
    private var pendingUpAtMs: Long = 0L

    fun restorePersistedStart(startedAtMs: Long) {
        if (startedAtMs > 0L) {
            focusStartedAtMs = startedAtMs
            phase = FlipFocusPhase.FOCUSING
            pendingDownAtMs = 0L
            pendingUpAtMs = 0L
        }
    }

    fun onSample(
        ax: Float,
        ay: Float,
        az: Float,
        proximityNear: Boolean?,
        nowMs: Long
    ): FlipFocusTransition {
        val faceDown = isFaceDown(ax, ay, az, proximityNear)
        val faceUp = isFaceUp(az, proximityNear)

        return when (phase) {
            FlipFocusPhase.IDLE -> {
                if (faceDown) {
                    phase = FlipFocusPhase.PENDING_FACE_DOWN
                    pendingDownAtMs = nowMs
                }
                FlipFocusTransition.None
            }

            FlipFocusPhase.PENDING_FACE_DOWN -> {
                if (!faceDown) {
                    phase = FlipFocusPhase.IDLE
                    pendingDownAtMs = 0L
                    FlipFocusTransition.None
                } else if (nowMs - pendingDownAtMs >= faceDownHoldMs) {
                    phase = FlipFocusPhase.FOCUSING
                    focusStartedAtMs = nowMs
                    pendingUpAtMs = 0L
                    FlipFocusTransition.FocusStarted
                } else {
                    FlipFocusTransition.None
                }
            }

            FlipFocusPhase.FOCUSING -> {
                if (faceUp) {
                    if (pendingUpAtMs == 0L) {
                        pendingUpAtMs = nowMs
                        FlipFocusTransition.None
                    } else if (nowMs - pendingUpAtMs >= faceUpHoldMs) {
                        val elapsed = (nowMs - focusStartedAtMs).coerceAtLeast(0L)
                        phase = FlipFocusPhase.IDLE
                        focusStartedAtMs = 0L
                        pendingUpAtMs = 0L
                        if (elapsed >= minQualifyingMs) {
                            FlipFocusTransition.FocusCompleted(buildReward(elapsed, nowMs))
                        } else {
                            FlipFocusTransition.CancelledTooShort
                        }
                    } else {
                        FlipFocusTransition.None
                    }
                } else {
                    pendingUpAtMs = 0L
                    FlipFocusTransition.None
                }
            }
        }
    }

    companion object {
        fun isFaceDown(ax: Float, ay: Float, az: Float, proximityNear: Boolean?): Boolean {
            val accelDown = az <= -7.8f && abs(ax) <= 3.5f && abs(ay) <= 3.5f
            return accelDown && (proximityNear != false)
        }

        fun isFaceUp(az: Float, proximityNear: Boolean?): Boolean {
            return az >= -3.0f || proximityNear == false
        }

        fun buildReward(durationMs: Long, nowMs: Long): FocusReward {
            val safeMs = durationMs.coerceAtLeast(1_000L)
            return if (safeMs >= 60_000L) {
                val mins = ((safeMs + 30_000L) / 60_000L).toInt().coerceAtLeast(1)
                FocusReward(
                    durationMs = safeMs,
                    displayMinutes = mins,
                    displaySeconds = (safeMs / 1000L).toInt(),
                    message = "你刚刚专注了 ${mins} 分钟，期间有一只像素小红狐来你的输入框上睡了一觉！",
                    finishedAt = nowMs
                )
            } else {
                val secs = (safeMs / 1000L).toInt().coerceAtLeast(1)
                FocusReward(
                    durationMs = safeMs,
                    displayMinutes = 0,
                    displaySeconds = secs,
                    message = "你刚刚专注了 ${secs} 秒，期间有一只像素小红狐来你的输入框上睡了一觉！",
                    finishedAt = nowMs
                )
            }
        }
    }
}
