package com.personalassistant.mobile.ui

import com.personalassistant.mobile.data.ConversationMessageDto
import com.personalassistant.mobile.data.GoalView
import com.personalassistant.mobile.data.MemoryView
import com.personalassistant.mobile.data.ScheduleEvent
import com.personalassistant.mobile.data.Snapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FocusWordExtractorTest {
    @Test
    fun cleansStrayPrefixAndDropsNoiseWhilePreservingCourseCodes() {
        val snap = Snapshot(
            events = listOf(
                ScheduleEvent(eventId = "e1", title = "35上课 EBU4213 Foundations", startAt = 1000L, endAt = 2000L)
            ),
            goals = listOf(
                GoalView(goalId = "g1", title = "AI Development Plan", status = "active")
            ),
            memories = listOf(
                MemoryView(memoryId = "m1", content = "【攻略】Foundations 重点", pinned = true)
            ),
            messages = listOf(
                ConversationMessageDto(messageId = "c1", role = "user", content = "December GB 图片 和 EBC4002")
            )
        )

        val words = FocusWordExtractor.extract(snap)
        val texts = words.map { it.word }

        assertTrue(texts.contains("Foundations"))
        assertTrue(texts.contains("EBU4213"))
        assertTrue(texts.contains("上课"))
        assertTrue(texts.contains("EBC4002"))
        assertFalse(texts.contains("35上课"))
        assertFalse(texts.contains("图片"))
        assertFalse(texts.contains("December"))
        assertFalse(texts.contains("GB"))

        val goalWord = words.first { it.word == "Development" }
        assertEquals(FocusWordKind.GOAL, goalWord.primaryKind)
    }
}
