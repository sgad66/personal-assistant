package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.SampleScheduleData
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class LocalAiEngineTest {
    private val fixedMonday = LocalDate.of(2026, 12, 14)

    private fun initialEngineState() = AiEngineState(
        events = SampleScheduleData.initialEvents(fixedMonday),
        todos = SampleScheduleData.initialTodos(),
        goals = SampleScheduleData.initialGoals()
    )

    @Test
    fun movesAfternoonMeetingToTomorrowAndSupportsWeekdayReschedule() {
        val state = initialEngineState()
        val beforeTomorrowCount = state.events.count { it.dayOffset == 1 }
        val res = LocalAiEngine.execute("帮我把下午3点的会改到明天", state, fixedMonday)

        val todayEvents = res.nextState.events.filter { it.dayOffset == 0 }
        val tomorrowEvents = res.nextState.events.filter { it.dayOffset == 1 }
        assertEquals(3, todayEvents.size)
        assertEquals(beforeTomorrowCount + 1, tomorrowEvents.size)
        assertTrue(tomorrowEvents.any { it.title == "产品体验评审会" })
        assertEquals(1, res.feedback.focusDayOffset)
        assertTrue(res.feedback.canUndo)

        val thuRes = LocalAiEngine.execute("把下午3点的会改到周四", state, fixedMonday)
        assertEquals(3, thuRes.feedback.focusDayOffset)
        assertTrue(thuRes.nextState.events.any { it.dayOffset == 3 && it.title == "产品体验评审会" })
    }

    @Test
    fun addsTodoAndSupportsCompletionAndWeekdaySchedule() {
        val state0 = initialEngineState()
        val res1 = LocalAiEngine.execute("把买教材加进待办", state0, fixedMonday)
        assertEquals(5, res1.nextState.todos.size)
        assertEquals("买教材", res1.nextState.todos.first().title)

        val res2 = LocalAiEngine.execute("周五上午10点加个组会", res1.nextState, fixedMonday)
        assertEquals(4, res2.feedback.focusDayOffset)
        assertTrue(res2.nextState.events.any { it.dayOffset == 4 && it.title.contains("组会") && it.startMinute == 10 * 60 })

        val res3 = LocalAiEngine.execute("完成买教材", res2.nextState, fixedMonday)
        assertTrue(res3.nextState.todos.first { it.title == "买教材" }.done)
    }

    @Test
    fun answersFreeSlotQueryAndParsesOutboundPcMessage() {
        val state = initialEngineState()
        val gapRes = LocalAiEngine.execute("今天下午还有空档吗？", state, fixedMonday)
        assertTrue(gapRes.feedback.message.contains("空档") || gapRes.feedback.message.contains("待办"))

        val pcRes = LocalAiEngine.execute("发给电脑：今晚8点同步资料", state, fixedMonday)
        assertNotNull(pcRes.feedback.outboundToPcText)
        assertEquals("今晚8点同步资料", pcRes.feedback.outboundToPcText)
    }
}
