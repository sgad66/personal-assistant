package com.personalassistant.mobile.ui.haptics

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HapticEngineTest {
    @Test
    fun allCatalogWaveformsHaveValidTimingsAndAmplitudes() {
        for (pattern in HapticPattern.entries) {
            val spec = HapticCatalog.specFor(pattern)
            assertTrue("${pattern.name} timings must be non-empty", spec.timings.isNotEmpty())
            assertEquals(
                "${pattern.name} timings/amplitudes length mismatch",
                spec.timings.size,
                spec.amplitudes.size
            )
            assertTrue("${pattern.name} peak must exceed 0", spec.peakAmplitude > 0)
            for (amp in spec.amplitudes) {
                assertTrue("${pattern.name} amplitude $amp out of 0..255", amp in 0..255)
            }
        }
    }

    @Test
    fun taskCompleteHasAscendingDoublePulseAndTickIsLighterThanPrimary() {
        val tick = HapticCatalog.specFor(HapticPattern.TICK)
        val primary = HapticCatalog.specFor(HapticPattern.PRIMARY_PRESS)
        val complete = HapticCatalog.specFor(HapticPattern.TASK_COMPLETE)

        assertTrue(tick.peakAmplitude < primary.peakAmplitude)
        assertEquals(2, complete.pulseCount)
        assertTrue(
            "Second beat should be stronger than initial beat for ascending resolution",
            complete.amplitudes[3] > complete.amplitudes[1]
        )
    }

    @Test
    fun swipeDetentTrackerFiresOncePerThresholdCrossingWithHysteresis() {
        val tracker = SwipeDetentTracker(triggerThreshold = 100f, resetRatio = 0.7f)

        assertEquals(0, tracker.update(45f))
        assertEquals(0, tracker.update(99f))
        assertEquals(1, tracker.update(100f))
        // Staying beyond threshold or pulling back only slightly must NOT re-trigger
        assertEquals(0, tracker.update(130f))
        assertEquals(0, tracker.update(80f))
        // Dropping inside hysteresis band resets latch so a fresh crossing fires again
        assertEquals(0, tracker.update(65f))
        assertEquals(1, tracker.update(104f))

        // Negative drag works symmetrically
        tracker.reset()
        assertEquals(0, tracker.update(-60f))
        assertEquals(-1, tracker.update(-102f))
        assertEquals(0, tracker.update(-118f))
    }
}
