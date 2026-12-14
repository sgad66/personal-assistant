package com.personalassistant.mobile.data
import org.junit.Assert.*
import org.junit.Test

class LibraryTest {
    @Test fun offlineChangesAndConflictsSurviveRefreshAndDetach() {
        val desktop = Snapshot(paired = true, memories = listOf(MemoryView(memoryId = "m", content = "原文")))
        val row = desktop.library().single()
        val edited = desktop.changeLibrary("m", row.copy(text = "手机")).changeLibrary("m", row.copy(text = "再次编辑"))
        assertEquals(row, edited.changes.single().before)
        val conflict = edited.copy(changes = listOf(edited.changes.single().copy(issue = "冲突"))).mergeDesktop(desktop)
        assertEquals("再次编辑", conflict.memories.single().content)
        assertEquals(2, conflict.resolveLibrary("m", true).memories.size)
        assertEquals("原文", conflict.resolveLibrary("m", false).memories.single().content)
        assertEquals("再次编辑", edited.disconnectPhone(emptyList()).memories.single().content)
    }

    @Test fun importsAreExplicitAndUnsentCreationCanBeCancelled() {
        val local = Snapshot(messages = listOf(ConversationMessageDto("id", "user", "hi"))).connectPhone()
        assertTrue(local.changes.isEmpty())
        val uploaded = local.changeLibrary("id", local.library().single(), true)
        assertNull(uploaded.changes.single().before)
        assertTrue(uploaded.changeLibrary("id", null).changes.isEmpty())
    }
}
