package com.personalassistant.mobile.capture

import com.personalassistant.mobile.data.ScheduleEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class LocalScheduleParserTest {
    private fun cal(year: Int, month: Int, day: Int, hour: Int, minute: Int = 0): Long {
        return Calendar.getInstance().apply {
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    @Test
    fun parsesChineseWeekdayAfternoonMeeting() {
        // 2026-04-13 is Monday; "周五下午 3 点开会" should resolve to Friday 2026-04-17 15:00
        val monday = cal(2026, 4, 13, 10, 0)
        val parsed = LocalScheduleParser.parse("周五下午 3 点项目评审开会", emptyList(), monday)
        assertNotNull(parsed)
        assertEquals(cal(2026, 4, 17, 15, 0), parsed!!.startAt)
        assertFalse(parsed.avoidedConflict)
    }

    @Test
    fun parsesNextWeekAndKeepsPeriodAcrossClockRange() {
        val wednesday = cal(2026, 4, 15, 10)
        val parsed = LocalScheduleParser.parse("下周一下午３：００到４：３０项目评审", emptyList(), wednesday)
        assertNotNull(parsed)
        assertEquals(cal(2026, 4, 20, 15), parsed!!.startAt)
        assertEquals(cal(2026, 4, 20, 16, 30), parsed.endAt)
    }

    @Test
    fun parsesTomorrowEveningAsAnEveningTime() {
        val parsed = LocalScheduleParser.parse("明晚8点电影", emptyList(), cal(2026, 4, 15, 10))
        assertEquals(cal(2026, 4, 16, 20), parsed?.startAt)
    }

    @Test
    fun parsesRelativeMorningAndEveningWithBothClockFormats() {
        val now = cal(2026, 4, 15, 10)
        assertEquals(cal(2026, 4, 16, 20, 30), LocalScheduleParser.parse("明晚8:30电影", emptyList(), now)?.startAt)
        assertEquals(cal(2026, 4, 15, 8, 30), LocalScheduleParser.parse("今早8:30会议", emptyList(), now)?.startAt)
        assertEquals(cal(2026, 4, 15, 8, 30), LocalScheduleParser.parse("今早八点半会议", emptyList(), now)?.startAt)
    }

    @Test
    fun rollsPastMonthDayIntoTheNextValidYear() {
        val now = cal(2026, 12, 11, 10)
        assertEquals(cal(2027, 1, 2, 14), LocalScheduleParser.parse("1月2日14:00开会", emptyList(), now)?.startAt)
        assertEquals(cal(2026, 12, 11, 8), LocalScheduleParser.parse("12月11日8:00开会", emptyList(), now)?.startAt)
        assertEquals(cal(2028, 2, 29, 14), LocalScheduleParser.parse("2月29日14:00开会", emptyList(), now)?.startAt)
        assertEquals(cal(2026, 1, 2, 14), LocalScheduleParser.parse("2026年1月2日14:00开会", emptyList(), now)?.startAt)
    }

    @Test
    fun rejectsInvalidClockAndDate() {
        val now = cal(2026, 4, 15, 10)
        assertNull(LocalScheduleParser.parse("明天14:75开会", emptyList(), now))
        assertNull(LocalScheduleParser.parse("2026年2月30日 14:00开会", emptyList(), now))
    }

    @Test
    fun preservesLabeledFieldsFromOcr() {
        val input = "主题：项目评审\n日期：明天\n时间：下午3:00到4:30\n地点：A302\n备注：带纸质材料"
        val parsed = LocalScheduleParser.parse(input, emptyList(), cal(2026, 4, 15, 10))
        assertNotNull(parsed)
        assertEquals("项目评审", parsed!!.title)
        assertEquals(cal(2026, 4, 16, 15), parsed.startAt)
        assertEquals(cal(2026, 4, 16, 16, 30), parsed.endAt)
        assertEquals("A302", parsed.location)
        assertEquals("带纸质材料", parsed.note)
    }

    @Test
    fun recognizesHighSpeedRailTicketInfo() {
        val now = cal(2026, 4, 15, 9, 0)
        val parsed = LocalScheduleParser.parse(
            "明天 14:25 G1234 北京南站→上海虹桥站 检票口12A",
            emptyList(),
            now
        )
        assertNotNull(parsed)
        assertTrue(parsed!!.isTicket)
        assertTrue(parsed.title.contains("G1234"))
        assertEquals(cal(2026, 4, 16, 14, 25), parsed.startAt)
        assertTrue(parsed.location.orEmpty().contains("12A"))
    }

    @Test
    fun shiftsPastOverlappingEventWhenConflictDetected() {
        val now = cal(2026, 4, 15, 9, 0)
        val existing = listOf(
            ScheduleEvent(
                eventId = "e1",
                title = "已有站会",
                startAt = cal(2026, 4, 16, 15, 0),
                endAt = cal(2026, 4, 16, 16, 0)
            )
        )
        val parsed = LocalScheduleParser.parse("明天下午三点产品对齐", existing, now)
        assertNotNull(parsed)
        assertTrue(parsed!!.avoidedConflict)
        assertTrue(parsed.startAt >= cal(2026, 4, 16, 16, 0))
    }

    @Test
    fun parsesDeadlineOnlyExpressionsAtDefaultEndOfDay() {
        val monday = cal(2026, 4, 13, 10, 0)
        val parsed = LocalScheduleParser.parse("周五前完成项目结题报告", emptyList(), monday)
        assertNotNull(parsed)
        assertTrue(parsed!!.isDeadlineOnly)
        assertEquals(cal(2026, 4, 17, 23, 59), parsed.deadlineAt)
        assertEquals(cal(2026, 4, 17, 23, 59), parsed.endAt)
    }

    @Test
    fun preservesMultilineDetailLinesInNote() {
        val monday = cal(2026, 4, 13, 10, 0)
        val input = "周五下午 2 点 技术评审会\n1. 确认发版节奏\n2. 链接：https://meet.example.com/123"
        val parsed = LocalScheduleParser.parse(input, emptyList(), monday)
        assertNotNull(parsed)
        val note = parsed!!.note.orEmpty()
        assertTrue(note.contains("确认发版节奏"))
        assertTrue(note.contains("https://meet.example.com/123"))
    }
}
