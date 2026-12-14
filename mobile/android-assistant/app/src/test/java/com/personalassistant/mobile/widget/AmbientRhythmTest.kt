package com.personalassistant.mobile.widget

import com.personalassistant.mobile.data.ScheduleEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class AmbientRhythmTest {
    private fun cal(year: Int, month: Int, day: Int, hour: Int, minute: Int = 0): Long {
        return Calendar.getInstance().apply {
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    @Test
    fun computesCalmAndDenseLevelsPlusCountdownHeadline() {
        val now = cal(2026, 4, 15, 14, 0)
        val calm = AmbientRhythm.compute(
            listOf(
                ScheduleEvent(
                    eventId = "e1",
                    title = "周会",
                    startAt = cal(2026, 4, 15, 14, 25),
                    endAt = cal(2026, 4, 15, 15, 25)
                )
            ),
            now
        )
        assertEquals(BusynessLevel.CALM, calm.level)
        assertTrue(calm.headline.contains("25 分钟"))
        assertTrue(calm.dayProgress in 0.06f..0.94f)

        val heavyEvents = (0 until 7).map { idx ->
            ScheduleEvent(
                eventId = "h$idx",
                title = "会议$idx",
                startAt = cal(2026, 4, 15, 9 + idx, 0),
                endAt = cal(2026, 4, 15, 10 + idx, 0)
            )
        }
        val dense = AmbientRhythm.compute(heavyEvents, cal(2026, 4, 15, 10, 15))
        assertEquals(BusynessLevel.DENSE, dense.level)
        assertTrue(dense.headline.contains("还剩"))
    }
}
