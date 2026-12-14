package com.personalassistant.mobile.domain

import com.personalassistant.mobile.domain.NebulaOrbitMath.LabelRequest
import com.personalassistant.mobile.domain.NebulaOrbitMath.RectF2
import com.personalassistant.mobile.model.CameraPreset
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import kotlin.math.abs

class NebulaOrbitMathTest {

    @Test
    fun `project and screenToOrbitPlane round-trip matches across camera presets`() {
        val vp = NebulaOrbitMath.makeViewport(1080.0, 2200.0, density = 2.75f)
        val point = NebulaOrbitMath.orbitPoint(angle = 2.15, radius = 1.0)

        for (preset in CameraPreset.entries) {
            val cam = NebulaOrbitMath.presetCamera(preset, nowAngle = 1.1, compactPortrait = true)
            val projected = NebulaOrbitMath.project(point, cam, vp)
            assertTrue("Expected visible for preset $preset", projected.visible)

            val restored = NebulaOrbitMath.screenToOrbitPlane(projected.x, projected.y, cam, vp)
            assertNotNull("Expected non-null inverse projection for $preset", restored)
            assertEquals(point.x, restored!!.x, 1e-4)
            assertEquals(0.0, restored.y, 1e-6)
            assertEquals(point.z, restored.z, 1e-4)
        }
    }

    @Test
    fun `buildPlanets separates overlapping start times into orbital lanes and classifies categories`() {
        val today = LocalDate.of(2026, 12, 14)
        val dayStart = NebulaOrbitMath.dayStartMillis(0, today)
        val at = { h: Int, m: Int -> dayStart + (h * 60L + m) * NebulaOrbitMath.MINUTE_MS }
        val sources = listOf(
            PlanetSource("p1", "打绝区零", at(21, 0), at(22, 0)),
            PlanetSource("p2", "数据结构课", at(21, 5), at(22, 0)),
            PlanetSource("p3", "项目周会评审", at(11, 0), at(12, 0)),
            PlanetSource("p4", "操场跑步", at(18, 0), at(18, 45))
        )

        val models = NebulaOrbitMath.buildPlanets(sources, dayStart, at(14, 0), isToday = true)
        val byKey = models.associateBy { it.key }

        assertEquals(PlanetCategory.PLAY, byKey.getValue("p1").resolvedCategory)
        assertEquals(PlanetCategory.STUDY, byKey.getValue("p2").resolvedCategory)
        assertEquals(PlanetCategory.WORK, byKey.getValue("p3").resolvedCategory)
        assertEquals(PlanetCategory.LIFE, byKey.getValue("p4").resolvedCategory)

        assertTrue(
            "Overlapping planets should occupy different orbit lanes",
            abs(byKey.getValue("p1").orbitRadius - byKey.getValue("p2").orbitRadius) >= 0.08
        )
    }

    @Test
    fun `computeOrbitGaps finds free windows after busy blocks and excludes past hours`() {
        val today = LocalDate.of(2026, 12, 14)
        val dayStart = NebulaOrbitMath.dayStartMillis(0, today)
        val at = { h: Int, m: Int -> dayStart + (h * 60L + m) * NebulaOrbitMath.MINUTE_MS }
        val busy = listOf(
            PlanetSource("b1", "实验课", at(14, 0), at(16, 0)),
            PlanetSource("b2", "跑步", at(18, 0), at(19, 0))
        )

        val now = at(14, 10) // rounds up to 14:15, inside b1 -> free window starts at 16:00
        val gaps = NebulaOrbitMath.computeOrbitGaps(busy, dayStart, now, isToday = true, minMinutes = 25)

        assertEquals(2, gaps.size)
        assertEquals(at(16, 0), gaps[0].startAt)
        assertEquals(at(18, 0), gaps[0].endAt)
        assertEquals(120, gaps[0].minutes)
        assertEquals(at(19, 0), gaps[1].startAt)
        assertEquals(at(24, 0), gaps[1].endAt)
    }

    @Test
    fun `placeLabels avoids overlap with reserved rects and neighboring labels`() {
        val bounds = RectF2(0.0, 0.0, 400.0, 600.0)
        val reserved = listOf(RectF2(180.0, 180.0, 120.0, 60.0))
        val requests = listOf(
            LabelRequest("a", anchorX = 160.0, anchorY = 210.0, gap = 12.0, width = 80.0, height = 24.0, priority = 1.0),
            LabelRequest("b", anchorX = 140.0, anchorY = 140.0, gap = 12.0, width = 80.0, height = 24.0, priority = 2.0)
        )

        val placements = NebulaOrbitMath.placeLabels(requests, bounds, reserved)
        val visible = placements.filter { it.visible }
        assertEquals(2, visible.size)

        val rectA = RectF2(visible[0].x, visible[0].y, 80.0, 24.0)
        val rectB = RectF2(visible[1].x, visible[1].y, 80.0, 24.0)
        assertFalse(NebulaOrbitMath.rectsOverlap(rectA, rectB, 0.0))
        assertFalse(NebulaOrbitMath.rectsOverlap(rectA, reserved[0], 0.0))
        assertFalse(NebulaOrbitMath.rectsOverlap(rectB, reserved[0], 0.0))
    }
}
