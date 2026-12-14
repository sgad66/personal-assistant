package com.personalassistant.mobile.data

import kotlinx.serialization.encodeToString
import org.junit.Assert.*
import org.junit.Test

class EventSyncTest {
    private val pc = ScheduleEvent("evt_1", "原日程", 120000, 240000, location = "教室")
    private val local = pc.copy(eventId = newMobileEventId(), title = "手机新建")
    private val base = Snapshot(paired = true, events = listOf(pc))
    private fun restart(value: Snapshot) = AppJson.decodeFromString<Snapshot>(AppJson.encodeToString(value))

    @Test fun standaloneDataSurvivesPairingAndOnlyChosenEventsLeavePhone() {
        val legacy = AppJson.decodeFromString<Snapshot>("""{"revision":4,"messages":[{"messageId":"old","content":"草稿"}]}""")
        val original = legacy.copy(events = listOf(local), memories = listOf(MemoryView("m")), goals = listOf(GoalView("g")))
        val paired = restart(original.connectPhone()).mergeDesktop(base).mergeDesktop(base)
        assertEquals(2, paired.events.size)
        assertEquals(0, paired.pendingEvents.size)
        assertEquals(original.messages, paired.messages)
        assertEquals(original.memories, paired.memories)
        assertEquals(original.goals, paired.goals)
        val shared = paired.sharePhoneEvents().sharePhoneEvents()
        assertEquals(local.title, shared.pendingEvents.single().after?.title)
        assertTrue(shared.pendingEvents.single().eventId.matches(Regex("evt_m_[a-f0-9]{32}")))
        assertTrue("old" in shared.phoneOnly)
    }

    @Test fun offlineEditsSurvivePollingAndCollapseUntilSent() {
        val created = base.changeEvent(local.eventId, local)
        val changed = restart(created).changeEvent(local.eventId, local.copy(title = "修改")).mergeDesktop(base)
        assertEquals(2, changed.events.size)
        assertEquals("修改", changed.pendingEvents.single().after?.title)
        assertNull(changed.pendingEvents.single().before)
        assertEquals(base, changed.changeEvent(local.eventId, null))
    }

    @Test fun deletingExistingEventKeepsOriginalUntilConfirmed() {
        val edited = base.changeEvent(pc.eventId, pc.copy(title = "更改"))
        val deleted = restart(edited.changeEvent(pc.eventId, null)).mergeDesktop(base)
        assertTrue(deleted.events.isEmpty())
        assertEquals(EventChange(pc.eventId, before = pc), deleted.pendingEvents.single())
        val confirmed = deleted.replaceChange(deleted.pendingEvents.single(), null)
        assertTrue(confirmed.pendingEvents.isEmpty())
    }

    @Test fun networkTimeoutDoesNotLoseAnEditMadeWhileWaiting() {
        val first = base.changeEvent(local.eventId, local)
        val claimed = first.pendingEvents.single().copy(attempted = true)
        val sending = restart(first.replaceChange(first.pendingEvents.single(), claimed))
        val later = sending.changeEvent(local.eventId, local.copy(title = "补充内容"))
        val confirmed = later.replaceChange(claimed, null).mergeDesktop(Snapshot(events = listOf(pc, local)))
        assertEquals(local, confirmed.pendingEvents.single().before)
        assertEquals("补充内容", confirmed.events.single { it.eventId == local.eventId }.title)
    }

    @Test fun conflictCanKeepBothOrUseComputerAndIgnoreStaleDecision() {
        val remote = pc.copy(title = "电脑改")
        val mine = pc.copy(title = "手机改")
        val conflict = EventChange(pc.eventId, pc, mine, true, "冲突", remote)
        val data = restart(base.copy(events = listOf(mine), pendingEvents = listOf(conflict)))
        val both = data.resolveChange(conflict, true)
        assertEquals(setOf("电脑改", "手机改"), both.events.map { it.title }.toSet())
        assertEquals("手机改", both.events.single { it.eventId in both.phoneOnly }.title)
        assertTrue(both.pendingEvents.isEmpty())
        assertEquals(listOf(remote), data.resolveChange(conflict, false).events)
        assertEquals(both, both.resolveChange(conflict, true))
    }

    @Test fun unpairKeepsPendingWorkButNeverForwardsItToAnotherComputer() {
        val unsent = OutboxItem("id", "勿自动转发", 100)
        val saved = base.changeEvent(local.eventId, local).disconnectPhone(listOf(unsent))
        assertFalse(saved.paired)
        assertEquals(listOf(local), saved.events)
        assertEquals(unsent.text, saved.messages.single().content)
        assertTrue(saved.connectPhone().pendingEvents.isEmpty())
    }
}
