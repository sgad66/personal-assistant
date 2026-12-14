package com.personalassistant.mobile.data

import kotlinx.serialization.encodeToString
import org.junit.Assert.*
import org.junit.Test

class PocketBookTest {
    private val row = RecordEntry("todo:a", RecordValue("报告", due = "2026-12-28"))
    private val enabled = PocketBook(owner = "phone")

    @Test fun newDetailsSurviveSyncAndDetach() {
        val note = PocketNote.draft("todo")
        val extra = RecordExtra(deadline = "2027-02-09", parent = "abc", file = PhoneFile("a.txt", "YQ=="))
        val edited = enabled.edit(note, note.copy(text = "事项", extra = extra))
        val sent = edited.request().copy(details = true)
        assertEquals(sent, AppJson.decodeFromString<RecordRequest>(AppJson.encodeToString(sent)))
        val accepted = edited.accept(sent, RecordReply("2", true, listOf(RecordEntry(note.key,
            RecordValue("事项", due = extra.deadline, extra = extra)))))
        assertTrue(accepted.pending().isEmpty())
        assertEquals(extra.deadline, accepted.detach().items.getValue(note.key).due)
        assertEquals(extra, accepted.detach().items.getValue(note.key).extra)
    }

    @Test fun phoneOnlySummarySurvivesDetachAndConflictCopy() {
        val note = PocketNote.draft("review")
        val modified = enabled.edit(note, note.copy(extra = RecordExtra(summary = "手机复盘")))
        assertEquals("手机复盘", modified.detach().items.getValue(note.key).ai)
        val conflict = modified.accept(modified.request(), RecordReply("2", true, listOf(
            RecordEntry(note.key, RecordValue("现有手记", ai = "电脑"), "不一致"))))
        assertTrue(conflict.resolve(note.key, true).items.values.single { it.type == "thought" }.text.contains("手机复盘"))
    }
    private val initial = enabled.accept(RecordRequest(), RecordReply("pc/1", true, listOf(row)))
    private val todo = initial.items.getValue(row.key)

    @Test fun oldLocalDataRequiresOptInAndSurvivesDetach() {
        val old = """{"id":"one","type":"thought","day":"2026-12-01","text":"草稿","modified":1}"""
        val book = PocketBook.load(mapOf("one" to old))
        assertFalse(book.enabled)
        val opted = book.copy(owner = "phone")
        val key = "thought:one"
        val sync = opted.accept(opted.request(), RecordReply("1", true, listOf(row, RecordEntry(key, RecordValue("草稿")))))
        assertTrue(sync.pending().isEmpty())
        assertEquals(book, sync.detach())
        assertEquals(sync, PocketBook.load(mapOf("book" to AppJson.encodeToString(sync))))
        assertThrows(Exception::class.java) { PocketBook.load(mapOf("book" to "bad")) }
    }

    @Test fun oversizedLegacyEntryDoesNotBlockValidRecords() {
        val legacy = PocketNote.draft("todo").copy(text = "x".repeat(121), modified = 1)
        val changed = initial.edit(todo, todo.copy(done = true))
        val book = changed.copy(items = changed.items + (legacy.key to legacy))
        assertTrue(book.tooLong(legacy.key))
        assertEquals(row.key, book.request().changes.single().key)
        assertEquals(2, book.edit(legacy, legacy.copy(text = "已缩短")).request().changes.size)
    }

    @Test fun deletingHandwritingKeepsTheCachedAiSummaryWhileOffline() {
        val draft = PocketNote.draft("review")
        val remote = RecordEntry(draft.key, RecordValue("日记", day = draft.day, ai = "电脑复盘"))
        val book = enabled.accept(RecordRequest(), RecordReply("1", true, listOf(remote)))
        val edited = book.edit(book.items.getValue(draft.key), null)
        assertEquals("电脑复盘", edited.items[draft.key]?.ai)
        assertEquals("", edited.request().changes.single().after?.text)
        assertTrue(edited.detach().items.isEmpty())
    }

    @Test fun deltasAndRestartRecognizeDeletedRows() {
        assertEquals("2026-12-28", todo.due)
        assertTrue(initial.pending().isEmpty())
        assertSame(initial, initial.accept(initial.request(), RecordReply("pc/1", false, emptyList())))
        assertTrue(initial.accept(initial.request(), RecordReply("pc/2", false, listOf(RecordEntry(row.key)))).items.isEmpty())
        assertTrue(initial.accept(initial.request(), RecordReply("other/0", true, emptyList())).items.isEmpty())
        val edited = initial.edit(todo, todo.copy(done = true))
        val afterRestart = edited.accept(initial.request(), RecordReply("other/0", true, emptyList()))
        assertTrue(afterRestart.items.getValue(row.key).done)
        assertTrue(row.key in afterRestart.conflicts)
    }

    @Test fun retryAfterLostResponseDoesNotResurrectADeletedCreation() {
        val draft = PocketNote.draft("todo")
        val created = enabled.edit(draft, draft.copy(text = "first"))
        val request = created.request()
        val sent = created.copy(inFlight = request)
        val deleted = sent.edit(sent.items.getValue(draft.key), null)
        val restored = AppJson.decodeFromString<PocketBook>(AppJson.encodeToString(deleted))
        assertEquals(request, restored.request())
        val ack = restored.accept(request, RecordReply("1", true, listOf(RecordEntry(draft.key, RecordValue("first")))))
        assertTrue(ack.items.isEmpty())
        assertEquals(RecordChange(draft.key, RecordValue("first"), null), ack.request().changes.single())
        assertFalse(AppJson.encodeToString(ack.request()).contains("null"))
    }

    @Test fun ackRebasesEditsMadeInFlightWithoutSendingReadonlyFields() {
        val changed = initial.edit(todo, todo.copy(done = true))
        val sent = changed.request()
        assertFalse(AppJson.encodeToString(sent).contains("due"))
        val checked = changed.items.getValue(row.key)
        val edited = changed.edit(checked, checked.copy(text = "更新"))
        val remote = RecordEntry(row.key, RecordValue("报告", true, due = "2026-12-29"))
        val ack = edited.accept(sent, RecordReply("2", false, listOf(remote)))
        assertEquals(RecordChange(row.key, RecordValue("报告", true), RecordValue("更新", true)), ack.pending().single())
        assertEquals("2026-12-29", ack.items.getValue(row.key).due)
        assertTrue(ack.conflicts.isEmpty())
    }

    @Test fun detachKeepsUnsentChangesAndSavedCopiesButNotTheDesktopOriginal() {
        val changed = initial.edit(todo, todo.copy(done = true))
        assertTrue(changed.detach().items.getValue(todo.key).done)
        val other = RecordEntry(todo.key, RecordValue("电脑修改"), "两端内容不同")
        val conflict = changed.accept(changed.request(), RecordReply("2", false, listOf(other)))
        assertTrue(conflict.resolve(todo.key, false).detach().items.isEmpty())
        val both = conflict.resolve(todo.key, true)
        val added = both.pending().single()
        val ack = both.accept(both.request(), RecordReply("3", false, listOf(RecordEntry(added.key, added.after))))
        val kept = ack.detach()
        assertEquals(setOf(added.key), kept.items.keys)
        assertTrue(kept.items.getValue(added.key).done)
        assertNull(kept.owner)
        assertNull(kept.inFlight)
        assertTrue(kept.base.isEmpty())
    }

    @Test fun pendingDeletionConflictCanRestoreDesktopCopy() {
        val deleted = initial.edit(todo, null)
        val conflict = deleted.accept(deleted.request(), RecordReply("2", false, listOf(row.copy(issue = "含附件"))))
        assertTrue(conflict.pending().isEmpty())
        assertEquals("含附件", conflict.conflicts[row.key])
        val resolved = conflict.resolve(row.key, false)
        assertEquals("报告", resolved.items[row.key]?.text)
        assertTrue(resolved.pending().isEmpty())
    }

    @Test fun sameDayReviewConflictKeepsAiAndCanSavePhoneTextAsThought() {
        val draft = PocketNote.draft("review")
        val phone = enabled.edit(draft, draft.copy(text = "本机"))
        val remote = RecordEntry(draft.key, RecordValue("电脑", day = draft.day, ai = "总结"), issue = "两端不同")
        val conflict = phone.accept(phone.request(), RecordReply("1", true, listOf(remote)))
        assertEquals("本机", conflict.items[draft.key]?.text)
        val resolved = conflict.resolve(draft.key, true)
        assertEquals("总结", resolved.items[draft.key]?.ai)
        assertEquals("电脑", resolved.items[draft.key]?.text)
        assertTrue(resolved.pending().single().key.startsWith("thought:"))
        assertTrue(resolved.pending().single().after!!.text.contains("本机"))
    }

    @Test fun changesBeyondFirstBatchAndEditsDuringPullArePreserved() {
        var book = enabled
        repeat(41) {
            val draft = PocketNote.draft("thought")
            book = book.edit(draft, draft.copy(text = "entry $it"))
        }
        val request = book.request()
        assertEquals(40, request.changes.size)
        val reply = RecordReply("1", true, request.changes.map { RecordEntry(it.key, it.after) })
        assertEquals(1, book.accept(request, reply).pending().size)
        val new = row.copy(value = RecordValue("变更"))
        val next = initial.accept(initial.request(), RecordReply("2", false, listOf(new)))
        val saved = next.edit(todo, todo.copy(text = "正在输入"))
        assertTrue(row.key in saved.conflicts)
        assertEquals("正在输入", saved.items[row.key]?.text)
    }
}
