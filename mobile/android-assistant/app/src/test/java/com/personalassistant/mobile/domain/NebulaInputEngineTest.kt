package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.AsteroidItem
import com.personalassistant.mobile.model.NebulaInputPreferKind
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetSource
import com.personalassistant.mobile.model.ScheduleItem
import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class NebulaInputEngineTest {

    private val today = LocalDate.of(2026, 12, 14)

    @Test
    fun repeatedQuickEntryMatchesOnlyTheSameTitleDateAndInterval() {
        val planet = NebulaInputEngine.classifyNebulaInput(
            raw = "QA-Check 18:30",
            nowMs = NebulaOrbitMath.dayStartMillis(0, today) + 10 * NebulaOrbitMath.HOUR_MS,
            today = today
        ) as NebulaIntent.Planet
        val saved = ScheduleItem("saved", " QA-Check ", 18 * 60 + 30, 19 * 60 + 30)
        fun duplicate(event: ScheduleItem) = NebulaInputEngine.isDuplicate(planet, listOf(event))
        assertTrue(duplicate(saved))
        assertFalse(duplicate(saved.copy(dayOffset = 1)))
        assertFalse(duplicate(saved.copy(startMinute = saved.startMinute + 1)))
        assertFalse(duplicate(saved.copy(endMinute = saved.endMinute + 1)))
        assertFalse(duplicate(saved.copy(title = "Other")))
    }

    @Test
    fun `classifyNebulaInput decomposes three-body multi-clause sentence into planet satellites and asteroids`() {
        val nowMs = NebulaOrbitMath.dayStartMillis(0, today) + 10L * NebulaOrbitMath.HOUR_MS
        val intent = NebulaInputEngine.classifyNebulaInput(
            raw = "晚上9点打绝区零，提前更新补丁和领体力，顺便取个快递",
            nowMs = nowMs,
            today = today
        )

        assertTrue("Expected Planet intent, got $intent", intent is NebulaIntent.Planet)
        val planet = intent as NebulaIntent.Planet
        assertEquals(0, planet.dayOffset)
        assertEquals(21 * 60, planet.startMinute)
        assertEquals("打绝区零", planet.title)
        assertEquals(PlanetCategory.PLAY, planet.category)
        assertEquals(listOf("更新补丁", "领体力"), planet.satellites)
        assertEquals(listOf("取个快递"), planet.asteroids)
    }

    @Test
    fun `classifyNebulaInput extracts duration asteroid and focused satellite toggle`() {
        val astIntent = NebulaInputEngine.classifyNebulaInput(
            raw = "记得喝水 20分钟",
            today = today
        )
        assertTrue(astIntent is NebulaIntent.Asteroid)
        astIntent as NebulaIntent.Asteroid
        assertEquals("喝水 20分钟", astIntent.title)
        assertEquals(20, astIntent.estimatedMinutes)
        assertEquals(PlanetCategory.LIFE, astIntent.category)

        val satIntent = NebulaInputEngine.classifyNebulaInput(
            raw = "带充电器",
            today = today,
            focusedPlanetKey = "evt-2"
        )
        assertTrue(satIntent is NebulaIntent.Satellite)
        assertEquals("带充电器", (satIntent as NebulaIntent.Satellite).title)

        val overridden = NebulaInputEngine.classifyNebulaInput(
            raw = "带充电器",
            today = today,
            focusedPlanetKey = "evt-2",
            preferKind = NebulaInputPreferKind.ASTEROID
        )
        assertTrue(overridden is NebulaIntent.Asteroid)
    }

    @Test
    fun `classifyNebulaInput handles auto schedule pc command and reschedule`() {
        val autoIntent = NebulaInputEngine.classifyNebulaInput("把小行星见缝插针塞进今天空档", today = today)
        assertEquals(NebulaIntent.AutoSchedule, autoIntent)

        val toPcIntent = NebulaInputEngine.classifyNebulaInput("发给电脑：今晚8点同步资料", today = today)
        assertEquals(NebulaIntent.ToPc("今晚8点同步资料"), toPcIntent)

        val moveIntent = NebulaInputEngine.classifyNebulaInput("把下午3点的会改到明天", today = today)
        assertTrue(moveIntent is NebulaIntent.RescheduleOrCancel)
    }

    @Test
    fun `planAsteroidAutoSchedule packs asteroids sequentially with 5m buffer and marks overflow`() {
        val dayStart = NebulaOrbitMath.dayStartMillis(0, today)
        val at = { h: Int, m: Int -> dayStart + (h * 60L + m) * NebulaOrbitMath.MINUTE_MS }
        val planets = listOf(
            PlanetSource("p1", "下午忙", at(15, 30), at(24, 0))
        )
        val asteroids = listOf(
            AsteroidItem("a1", "取快递", createdAt = dayStart, estimatedMinutes = 20),
            AsteroidItem("a2", "背单词", createdAt = dayStart, estimatedMinutes = 30),
            AsteroidItem("a3", "超长整理", createdAt = dayStart, estimatedMinutes = 90)
        )

        val plan = NebulaInputEngine.planAsteroidAutoSchedule(
            asteroids = asteroids,
            planets = planets,
            dayStart = dayStart,
            nowMs = at(14, 25), // rounds to 14:30 -> gap is 14:30..15:30 (60 min)
            isToday = true
        )

        assertEquals(2, plan.scheduled.size)
        assertEquals(at(14, 30), plan.scheduled[0].startAt)
        assertEquals(at(14, 50), plan.scheduled[0].endAt)
        // 5 min buffer -> 14:55..15:25 (fits 30 min before 15:30!)
        assertEquals(at(14, 55), plan.scheduled[1].startAt)
        assertEquals(at(15, 25), plan.scheduled[1].endAt)
        assertEquals(listOf("超长整理"), plan.unscheduled)
    }

    @Test
    fun `classifyNebulaInput parses satellite deadline when focused or explicit deadline`() {
        val dayStart = NebulaOrbitMath.dayStartMillis(0, today)
        val nowMs = dayStart + 14L * NebulaOrbitMath.HOUR_MS
        val satDeadlineIntent = NebulaInputEngine.classifyNebulaInput(
            raw = "22:30前交作业",
            nowMs = nowMs,
            today = today,
            focusedPlanetKey = "evt-2"
        )
        assertTrue("Expected Satellite intent, got $satDeadlineIntent", satDeadlineIntent is NebulaIntent.Satellite)
        satDeadlineIntent as NebulaIntent.Satellite
        assertEquals(dayStart + (22 * 60L + 30L) * NebulaOrbitMath.MINUTE_MS, satDeadlineIntent.deadlineAt)

        val relSatIntent = NebulaInputEngine.classifyNebulaInput(
            raw = "15分钟后检查邮件",
            nowMs = nowMs,
            today = today,
            focusedPlanetKey = "evt-2"
        )
        assertTrue(relSatIntent is NebulaIntent.Satellite)
        relSatIntent as NebulaIntent.Satellite
        assertEquals(nowMs + 15L * NebulaOrbitMath.MINUTE_MS, relSatIntent.deadlineAt)
    }
}
