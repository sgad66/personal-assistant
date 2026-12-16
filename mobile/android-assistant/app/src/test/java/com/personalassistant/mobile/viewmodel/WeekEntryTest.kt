package com.personalassistant.mobile.viewmodel

import com.personalassistant.mobile.model.WeekViewMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WeekEntryTest {
    @Test
    fun fullWeekOpensSevenDaysEvenAfterUsingClearMode() {
        val first = MainUiState().openWeekTimetable()
        assertTrue(first.fullWeekOpen)
        assertEquals(WeekViewMode.FULL, first.weekViewMode)

        val returned = first.copy(weekViewMode = WeekViewMode.CLEAR, fullWeekOpen = false)
        assertEquals(WeekViewMode.FULL, returned.openWeekTimetable().weekViewMode)
    }
}
