package com.personalassistant.mobile.focus
import com.personalassistant.mobile.data.AppJson
import kotlinx.serialization.encodeToString
import org.junit.Assert.*
import org.junit.Test

class FocusClockTest {
    @Test fun pausedTimeAndBreaksAreExcluded() {
        val paused = FocusClock().start("阅读", 1, 100).toggle(10100)
        val resumed = AppJson.decodeFromString<FocusClock>(AppJson.encodeToString(paused)).toggle(50100)
        assertEquals(50000L, resumed.left(50100))
        val done = resumed.finish(110100)
        assertEquals(60000L, done.log.single().duration)
        assertEquals(done, done.finish(111000))
        assertEquals(done, done.start("休息", 5, 120000, true).finish(420000))
    }
}
