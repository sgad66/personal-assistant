package com.personalassistant.mobile.data

import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

class PocketNoteTest {
    @Test fun reviewIsDailyAndIndependentOfThoughts() {
        val day = LocalDate.of(2026, 1, 2)
        val review = PocketNote.draft("review", day)
        assertEquals(review.id, PocketNote.draft("review", day).id)
        assertNotEquals(review.id, PocketNote.draft("review", day.plusDays(1)).id)
        val thought = PocketNote.draft("thought", day)
        assertNotEquals(thought.id, PocketNote.draft("thought", day).id)
        assertEquals(listOf(thought), listOf(review, thought).forTab("thought"))
    }

    @Test fun openTodosAppearBeforeCompletedOnes() {
        val first = PocketNote.draft("todo").copy(modified = 1)
        val done = PocketNote.draft("todo").copy(done = true, modified = 3)
        val recent = PocketNote.draft("todo").copy(modified = 2)
        assertEquals(listOf(recent, first, done), listOf(first, done, recent).forTab("todo"))
    }
}
