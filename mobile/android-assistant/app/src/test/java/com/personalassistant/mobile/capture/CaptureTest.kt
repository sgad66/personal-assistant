package com.personalassistant.mobile.capture

import com.personalassistant.mobile.data.LocalStoreCodec
import com.personalassistant.mobile.model.ScheduleItem
import kotlinx.serialization.encodeToString
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class CaptureTest {
    private val wechat = "com.tencent.mm"
    private val qq = "com.tencent.mobileqq"
    private val target = MessageRules(true, true, names = "测试甲，测试乙\nBob")
    private val today = LocalDate.now().atStartOfDay(ZoneId.systemDefault())
    private val start = today.plusDays(1).plusHours(10).toInstant().toEpochMilli()
    private val now = today.plusHours(8).toInstant().toEpochMilli()
    private val notice = ChatNotice("微信", "测试甲", "明天十点开会", now)
    private val draft = CaptureDraft("开会", start, start + 3600_000, certain = true)
    private val result = CaptureAnalysis(drafts = listOf(draft))
    private val book = CaptureBook(target)

    @Test fun optInAndSourceRestriction() {
        assertNull(MessageReader.read(MessageRules(), wechat, "测试甲", "开会", now))
        assertNull(MessageReader.read(target, wechat + ".fake", "测试甲", "开会", now))
        assertNull(MessageReader.read(target.copy(qq = false), qq, "测试甲", "开会", now))
        assertEquals(notice, MessageReader.read(target, wechat, "测试甲(2条新消息)", "[2条]明天十点开会", now))
        assertEquals("QQ", MessageReader.read(target, qq, "Ｂoｂ", "开会", now)?.app)
    }

    @Test fun senderNotSubstringOrQuote() {
        assertFalse(target.accepts("测试甲同学"))
        assertFalse(target.accepts("测试"))
        assertFalse(target.copy(mode = SenderMode.EXCEPT).accepts("测试甲"))
        assertTrue(target.copy(mode = SenderMode.EXCEPT).accepts("其他人"))
        assertFalse(target.copy(mode = SenderMode.EXCEPT, names = "").accepts("其他人"))
        assertFalse(target.copy(mode = SenderMode.ALL).accepts("微信"))
        assertNull(MessageReader.read(target, qq, "测试甲", "测试甲: 明天开会", now, "测试丙", true))
        assertNull(MessageReader.read(target, wechat, "测试丙", "转发给测试甲，明天开会", now))
    }

    @Test fun groupAndTimestamp() {
        assertNull(MessageReader.read(target, wechat, "测试甲", "明天开会", now, group = true))
        assertEquals("测试乙", MessageReader.read(target, qq, "课程群", "测试乙：明天开会", now, group = true)?.sender)
        assertEquals("测试甲", MessageReader.read(target, qq, "测试甲", "明天10:30开会", now)?.sender)
        assertEquals("测试甲", MessageReader.read(target, wechat, "测试甲", "时间：明天十点", now)?.sender)
        assertEquals("测试甲", MessageReader.read(target, wechat, "课程群", "开会", now, "测试甲", true)?.sender)
    }

    @Test fun ambiguousAuthorCantOverrideATitle() {
        assertNull(MessageReader.read(target, wechat, "测试丙", "测试甲：明天开会", now))
        assertNull(MessageReader.read(target.copy(mode = SenderMode.EXCEPT), qq, "测试甲", "其他人：明天开会", now))
        assertEquals("测试乙", MessageReader.read(target, qq, "课程群", "测试乙：明天10:00开会", now)?.sender)
        assertEquals("测试1", MessageReader.read(target.copy(names = "测试1"), qq, "QQ", "测试1：明天开会", now)?.sender)
        assertNull(MessageReader.read(target.copy(mode = SenderMode.ALL), wechat, "课程群", "9:10开会", now))
    }

    @Test fun screenshotMetadata() {
        assertTrue(ScreenshotWatchService.isScreenshot("Screenshot_20261212.png", "Pictures"))
        assertTrue(ScreenshotWatchService.isScreenshot("截屏2026.png", "DCIM"))
        assertTrue(ScreenshotWatchService.isScreenshot("sample.png", "Screenshots"))
        assertFalse(ScreenshotWatchService.isScreenshot("IMG_12.jpg", "Camera"))
        assertFalse(ScreenshotWatchService.isScreenshot("Screenshot_12.jpg", "Download"))
    }

    @Test fun skipSensitiveOrUnavailable() {
        for (body in listOf("", "你收到了一条新消息", "通知内容已隐藏", "[语音]", "明天十点，验证码 123456")) {
            assertNull(MessageReader.read(target, wechat, "测试甲", body, now))
        }
    }

    @Test fun dedupSurvivesPersistenceNoRawMessage() {
        val added = book.receive(notice, result, emptyList(), now)
        val saved = LocalStoreCodec.json.encodeToString(added)
        assertFalse(saved.contains(notice.body))
        val loaded = LocalStoreCodec.json.decodeFromString<CaptureBook>(saved)
        assertEquals(added, loaded.receive(notice.copy(time = now + 1000), result, emptyList(), now))
        assertEquals(1, loaded.merge(emptyList(), now).single().dayOffset)
        assertEquals(0, loaded.merge(emptyList(), start).single().dayOffset)
        assertEquals(1, loaded.merge(loaded.merge(emptyList(), now), now).size)
        val next = loaded.receive(notice.copy(time = now + 700_000), result, emptyList(), now)
        assertEquals(CaptureState.DUPLICATE, next.entries.first().state)
        assertEquals(1, next.merge(emptyList(), now).size)
    }

    @Test fun conflictsAndUncertainAreNeverAutomatic() {
        val existing = ScheduleItem("e", "已有安排", 610, 660, dayOffset = 1)
        val conflict = book.receive(notice, result, listOf(existing), now)
        assertEquals(CaptureState.REVIEW, conflict.entries.single().state)
        assertTrue(conflict.entries.single().reason.contains("冲突"))
        assertEquals(listOf(existing), conflict.merge(listOf(existing), now))
        for (item in listOf(draft.copy(certain = false), draft.copy(endAt = null), draft.copy(deadline = true),
            draft.copy(startAt = now - 60_000), draft.copy(endAt = start + 86_400_000))) {
            assertEquals(CaptureState.REVIEW, book.receive(notice, result.copy(drafts = listOf(item)), emptyList(), now).entries.single().state)
        }
        val review = book.copy(rules = target.copy(autoAdd = false)).receive(notice, result, emptyList(), now)
        assertTrue(review.merge(emptyList(), now).isEmpty())
        val approved = review.place(review.entries.single(), emptyList(), now, automatic = false)
        assertEquals("开会", approved.merge(emptyList(), now).single().title)
    }

    @Test fun preserveNewerEntriesAndAllowEditing() {
        val added = book.receive(notice, result, emptyList(), now)
        assertEquals(added, added.reconcile(book, emptyList(), now))
        val item = added.merge(emptyList(), now).single()
        val later = added.reconcile(added, listOf(item.copy(startMinute = 615)), now)
        assertEquals(615, later.merge(emptyList(), now).single().startMinute)
        val cancelled = later.reconcile(later, emptyList(), now)
        assertTrue(cancelled.merge(emptyList(), now).isEmpty())
        assertTrue(cancelled.remove(item.id).entries.isEmpty())
    }

    @Test fun blackHolePreferencesPersist() {
        val custom = CaptureBook(rules = target, shareMode = ShareMode.IMAGE, persistentOrb = false)
        val saved = LocalStoreCodec.json.encodeToString(custom)
        val loaded = LocalStoreCodec.json.decodeFromString<CaptureBook>(saved)
        assertEquals(ShareMode.IMAGE, loaded.shareMode)
        assertFalse(loaded.persistentOrb)
        // Legacy JSON without new fields still defaults cleanly to redacted OCR + persistent orb.
        val legacy = LocalStoreCodec.json.decodeFromString<CaptureBook>("{}")
        assertEquals(ShareMode.OCR, legacy.shareMode)
        assertTrue(legacy.persistentOrb)
    }
}
