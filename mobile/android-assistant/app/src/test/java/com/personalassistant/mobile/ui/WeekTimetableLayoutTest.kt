package com.personalassistant.mobile.ui

import com.personalassistant.mobile.model.ScheduleItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class WeekTimetableLayoutTest {

    @Test
    fun separatesOverlappingEventsIntoSideBySideLanes() {
        val events = listOf(
            ScheduleItem("a", "并行会议 A", 10 * 60, 11 * 60 + 30),
            ScheduleItem("b", "并行讨论 B", 10 * 60 + 30, 11 * 60 + 15),
            ScheduleItem("c", "傍晚独立安排", 18 * 60, 19 * 60)
        )

        val blocks = WeekTimetableLayout.layoutDayBlocks(events)
        assertEquals(3, blocks.size)

        val blockA = blocks.first { it.event.id == "a" }
        val blockB = blocks.first { it.event.id == "b" }
        val blockC = blocks.first { it.event.id == "c" }

        assertEquals(2, blockA.laneCount)
        assertEquals(2, blockB.laneCount)
        assertNotEquals(blockA.laneIndex, blockB.laneIndex)
        assertEquals(1, blockC.laneCount)
        assertEquals(0, blockC.laneIndex)
    }

    @Test
    fun centersCurrentTimeLineInViewportAndClampsEdges() {
        val viewportH = 352f
        val now2010 = 20 * 60 + 10
        val scrollY = WeekTimetableLayout.centeredScrollYDp(now2010, viewportH)
        val lineOnScreenY = WeekTimetableLayout.minuteToOffsetDp(now2010) - scrollY
        assertEquals(viewportH / 2f, lineOnScreenY, 0.01f)

        assertEquals(0f, WeekTimetableLayout.centeredScrollYDp(60, viewportH), 0.01f)
        val maxY = 24 * WeekTimetableLayout.HOUR_HEIGHT_DP - viewportH
        assertEquals(maxY, WeekTimetableLayout.centeredScrollYDp(23 * 60 + 45, viewportH), 0.01f)

        assertEquals(0f, WeekTimetableLayout.centeredScrollXDp(0, 114f, 316f), 0.01f)
        val midX = WeekTimetableLayout.centeredScrollXDp(3, 114f, 316f)
        val col3CenterOnScreen = (3 * 114f + 57f) - midX
        assertEquals(316f / 2f, col3CenterOnScreen, 0.01f)
    }
}
