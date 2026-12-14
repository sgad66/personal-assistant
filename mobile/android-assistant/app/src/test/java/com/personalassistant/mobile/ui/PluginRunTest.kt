package com.personalassistant.mobile.ui

import com.personalassistant.mobile.data.ScheduleEvent
import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.*
import org.junit.Test

class PluginRunTest {
    @Test fun summaryContainsOnlyDatesAndNumbers() {
        val day = LocalDate.of(2026, 12, 14)
        val start = day.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
        val event = ScheduleEvent(title = "个人内容", startAt = start, endAt = start + 900000, hasConflict = true)
        val days = pluginDays(listOf(event, event.copy(isDeadlineOnly = true, hasConflict = false)), day, 7)
        assertEquals(7, days.size)
        assertEquals("0", days.first().str("count"))
        assertEquals("2", days.last().str("count"))
        assertEquals("15", days.last().str("minutes"))
        assertEquals("1", days.last().str("conflicts"))
        assertEquals(setOf("date", "count", "minutes", "conflicts"), days.last().keys)
        assertFalse(days.toString().contains("个人内容"))
    }
}
