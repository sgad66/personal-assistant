package com.personalassistant.mobile.focus

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FlipFocusEngineTest {
    @Test
    fun triggersFocusAfterFaceDownDebounceAndEmitsRedFoxAfter42Minutes() {
        val engine = FlipFocusEngine(
            faceDownHoldMs = 1_500L,
            faceUpHoldMs = 500L,
            minQualifyingMs = 5_000L
        )
        val t0 = 1_700_000_000_000L

        // Initial face-down sample starts debounce
        assertEquals(FlipFocusTransition.None, engine.onSample(0.2f, -0.1f, -9.6f, true, t0))
        assertEquals(FlipFocusPhase.PENDING_FACE_DOWN, engine.phase)

        // Still before 1500ms
        assertEquals(FlipFocusTransition.None, engine.onSample(0.1f, 0.2f, -9.5f, true, t0 + 1_000L))
        assertEquals(FlipFocusPhase.PENDING_FACE_DOWN, engine.phase)

        // Held >= 1500ms -> starts focusing
        assertEquals(FlipFocusTransition.FocusStarted, engine.onSample(0.1f, 0.1f, -9.7f, true, t0 + 1_600L))
        assertEquals(FlipFocusPhase.FOCUSING, engine.phase)

        // Flip phone face-up 42 minutes later
        val tEnd = t0 + 1_600L + 42 * 60_000L
        assertEquals(FlipFocusTransition.None, engine.onSample(0.3f, 1.0f, 9.2f, false, tEnd))
        val done = engine.onSample(0.3f, 1.0f, 9.2f, false, tEnd + 600L)
        assertTrue(done is FlipFocusTransition.FocusCompleted)
        val reward = (done as FlipFocusTransition.FocusCompleted).reward
        assertEquals(42, reward.displayMinutes)
        assertEquals(
            "你刚刚专注了 42 分钟，期间有一只像素小红狐来你的输入框上睡了一觉！",
            reward.message
        )
    }

    @Test
    fun ignoresShortAccidentalFaceDownBelowMinimumDuration() {
        val engine = FlipFocusEngine(
            faceDownHoldMs = 1_500L,
            faceUpHoldMs = 500L,
            minQualifyingMs = 5_000L
        )
        val t0 = 1_700_000_000_000L
        engine.onSample(0f, 0f, -9.5f, true, t0)
        assertEquals(FlipFocusTransition.FocusStarted, engine.onSample(0f, 0f, -9.5f, true, t0 + 1_600L))

        // Flipped back after 2 seconds -> cancelled
        engine.onSample(0f, 0f, 9.5f, false, t0 + 3_600L)
        val outcome = engine.onSample(0f, 0f, 9.5f, false, t0 + 4_200L)
        assertEquals(FlipFocusTransition.CancelledTooShort, outcome)
        assertEquals(FlipFocusPhase.IDLE, engine.phase)
    }
}
