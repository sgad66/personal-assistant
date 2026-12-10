package com.personalassistant.mobile.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class VoiceDumpDecomposerTest {
    private fun cal(year: Int, month: Int, day: Int, hour: Int, minute: Int = 0): Long {
        return Calendar.getInstance().apply {
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    @Test
    fun splitsMessySpokenStreamIntoScheduleTodoAndIdeaAndTargetsTomorrowAtNight() {
        val lateNight = cal(2026, 4, 15, 22, 30)
        val entry = VoiceDumpDecomposer.decompose(
            "明天上午十点评审方案，还有记得去楼下买牛奶，另外突然想到暗房可以做时间水位线",
            emptyList(),
            lateNight
        )

        assertEquals(1, entry.schedules.size)
        assertTrue(entry.todos.any { it.contains("牛奶") })
        assertTrue(entry.ideas.any { it.contains("水位线") })
        assertEquals("2026-04-16", entry.targetDateKey)
    }
}
