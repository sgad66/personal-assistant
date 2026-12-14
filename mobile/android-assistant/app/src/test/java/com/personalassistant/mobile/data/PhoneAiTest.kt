package com.personalassistant.mobile.data
import org.junit.Assert.*
import org.junit.Test

class PhoneAiTest {
    @Test fun validateAddressAndCalendar() {
        for (url in listOf("http://example.org", "https://user@example.org", "https://example.org/a?key=123"))
            assertThrows(IllegalArgumentException::class.java) { AiSettings(url, "test").checked() }
        val good = """计划【日程】{"title":"课堂","start":"2026-12-14T10:00","end":"2026-12-14T11:00"}"""
        assertEquals("课堂", parseAiReply(good).second?.title)
        assertNull(parseAiReply(good.replace("11:00", "09:00")).second)
        assertNull(parseAiReply("先确认时间").second)
    }
}
