package com.personalassistant.mobile.reminder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class DeadlineReminderCalculatorTest {
    private fun cal(year: Int, month: Int, day: Int, hour: Int, minute: Int = 0): Long {
        return Calendar.getInstance().apply {
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    @Test
    fun schedulesDailyReminderAtConfiguredAnchorBeforeDeadline() {
        val now = cal(2026, 5, 10, 8, 0)
        val dl = cal(2026, 5, 13, 23, 59)
        val next = DeadlineReminderCalculator.computeNextDeadlineReminderAt(now, dl, 24, "09:30")
        assertEquals(cal(2026, 5, 10, 9, 30), next)

        val afternoon = cal(2026, 5, 10, 14, 0)
        val nextDay = DeadlineReminderCalculator.computeNextDeadlineReminderAt(afternoon, dl, 24, "09:30")
        assertEquals(cal(2026, 5, 11, 9, 30), nextDay)
    }

    @Test
    fun supportsEverySixHoursAndMultiDayCadence() {
        val now = cal(2026, 5, 10, 10, 15)
        val dl = cal(2026, 5, 20, 23, 59)

        val next6h = DeadlineReminderCalculator.computeNextDeadlineReminderAt(now, dl, 6, "09:30")
        assertEquals(cal(2026, 5, 10, 15, 30), next6h)

        val next72h = DeadlineReminderCalculator.computeNextDeadlineReminderAt(now, dl, 72, "09:30")
        assertEquals(cal(2026, 5, 13, 9, 30), next72h)
    }

    @Test
    fun fallsBackToPreDeadlineAlertAndStopsAfterDeadline() {
        val dl = cal(2026, 5, 10, 18, 0)
        val nearNow = cal(2026, 5, 10, 17, 10)
        val finalAlert = DeadlineReminderCalculator.computeNextDeadlineReminderAt(nearNow, dl, 24, "09:30")
        assertNotNull(finalAlert)
        assertTrue(finalAlert!! in (nearNow + 1) until dl)
        assertEquals(cal(2026, 5, 10, 17, 50), finalAlert)

        val disabled = DeadlineReminderCalculator.computeNextDeadlineReminderAt(cal(2026, 5, 10, 9, 0), dl, 0, "09:30")
        assertEquals(cal(2026, 5, 10, 17, 50), disabled)

        val expired = DeadlineReminderCalculator.computeNextDeadlineReminderAt(dl + 60_000L, dl, 24, "09:30")
        assertNull(expired)
    }
}
