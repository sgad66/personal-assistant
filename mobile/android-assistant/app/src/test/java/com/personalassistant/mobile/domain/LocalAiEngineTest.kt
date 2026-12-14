package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.SampleScheduleData
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalAiEngineTest {

    private fun initialEngineState() = AiEngineState(
        events = SampleScheduleData.initialEvents(),
        todos = SampleScheduleData.initialTodos(),
        goals = SampleScheduleData.initialGoals()
    )

    @Test
    fun movesAfternoonMeetingToTomorrow() {
        val state = initialEngineState()
        val res = LocalAiEngine.execute("帮我把下午3点的会改到明天", state)

        val todayEvents = res.nextState.events.filter { it.dayOffset == 0 }
        val tomorrowEvents = res.nextState.events.filter { it.dayOffset == 1 }
        assertEquals(3, todayEvents.size)
        assertEquals(1, tomorrowEvents.size)
        assertEquals("产品体验评审会", tomorrowEvents.first().title)
        assertTrue(res.feedback.canUndo)
    }

    @Test
    fun addsTodoAndSupportsCompletionAndNewSchedule() {
        val state0 = initialEngineState()
        val res1 = LocalAiEngine.execute("把买教材加进待办", state0)
        assertEquals(5, res1.nextState.todos.size)
        assertEquals("买教材", res1.nextState.todos.first().title)

        val res2 = LocalAiEngine.execute("下午4点15加个导师讨论", res1.nextState)
        assertTrue(res2.nextState.events.any { it.title.contains("导师讨论") && it.startMinute == 16 * 60 + 15 })

        val res3 = LocalAiEngine.execute("完成买教材", res2.nextState)
        assertTrue(res3.nextState.todos.first { it.title == "买教材" }.done)
    }

    @Test
    fun answersFreeSlotQueryAndParsesOutboundPcMessage() {
        val state = initialEngineState()
        val gapRes = LocalAiEngine.execute("今天下午还有空档吗？", state)
        assertTrue(gapRes.feedback.message.contains("空档") || gapRes.feedback.message.contains("待办"))

        val pcRes = LocalAiEngine.execute("发给电脑：今晚8点同步资料", state)
        assertNotNull(pcRes.feedback.outboundToPcText)
        assertEquals("今晚8点同步资料", pcRes.feedback.outboundToPcText)
    }
}
