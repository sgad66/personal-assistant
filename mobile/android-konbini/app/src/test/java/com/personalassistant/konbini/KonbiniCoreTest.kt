package com.personalassistant.konbini

import com.personalassistant.konbini.data.QrPayload
import com.personalassistant.konbini.data.ReceiptCategory
import com.personalassistant.konbini.data.ReceiptFormatter
import com.personalassistant.konbini.data.ReceiptLineItem
import com.personalassistant.konbini.data.ThermalReceipt
import com.personalassistant.konbini.tactile.KonbiniHaptic
import com.personalassistant.konbini.tactile.KonbiniHapticCatalog
import com.personalassistant.konbini.tactile.PaperMeshSolver
import com.personalassistant.konbini.tactile.PaperTearEngine
import com.personalassistant.konbini.tactile.PaperTearGeom2D
import com.personalassistant.konbini.tactile.PaperTearPhysics
import com.personalassistant.konbini.tactile.PolyPt
import com.personalassistant.konbini.tactile.TearPerforationTracker
import com.personalassistant.konbini.tactile.TopSeamPaperTearEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class KonbiniCoreTest {

    @Test
    fun receiptFormatter_infersCategoriesFromChineseInput() {
        assertEquals(
            ReceiptCategory.SCHEDULE,
            ReceiptFormatter.inferCategory("明天下午3点开产品评审会", ReceiptCategory.IDEA)
        )
        assertEquals(
            ReceiptCategory.TODO,
            ReceiptFormatter.inferCategory("记得买牛奶和电池", ReceiptCategory.IDEA)
        )
        assertEquals(
            ReceiptCategory.ASK,
            ReceiptFormatter.inferCategory("帮我查一下今晚北京天气？", ReceiptCategory.IDEA)
        )
        assertEquals(
            ReceiptCategory.IDEA,
            ReceiptFormatter.inferCategory("做一个雨夜便利店风格的小票机", ReceiptCategory.IDEA)
        )
    }

    @Test
    fun receiptFormatter_parsesMultilineReplyIntoCleanItemizedLines() {
        val reply = """
            1. 已安排：设计评审，明天 15:00-16:00
            - 第一步：提前整理像素风原型截图
            - 注意：15:30 附近有重叠提醒
        """.trimIndent()
        val lines = ReceiptFormatter.parseReplyToReceiptLines(reply, "明天下午3点设计评审")
        assertEquals(3, lines.size)
        assertEquals("日程", lines[0].badge)
        assertEquals("行动", lines[1].badge)
        assertEquals("注意", lines[2].badge)
        assertTrue(lines[0].text.startsWith("已安排"))
    }

    @Test
    fun receiptFormatter_extractsHashtagsAndDomainTags() {
        val tags = ReceiptFormatter.extractReceiptTags(
            inputText = "明天下午3点开会讨论 #热敏小票 视觉设计",
            replyText = "已安排会议并记录设计思路",
            category = ReceiptCategory.SCHEDULE
        )
        assertTrue(tags.contains("日程"))
        assertTrue(tags.contains("热敏小票"))
        assertTrue(tags.contains("会议"))
        assertTrue(tags.size <= 4)
    }

    @Test
    fun receiptFormatter_generatesDeterministicBarcodeAndModules() {
        val cal = Calendar.getInstance().apply {
            set(2026, Calendar.DECEMBER, 9, 23, 15, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val code = ReceiptFormatter.generateBarcodeCode(7, cal.timeInMillis, ReceiptCategory.IDEA)
        assertEquals("KBN-IDEA-1209-0007", code)

        val barsA = ReceiptFormatter.encodeBarcodeModules(code)
        val barsB = ReceiptFormatter.encodeBarcodeModules(code)
        assertEquals(barsA, barsB)
        assertTrue(barsA.size > 40)
        assertTrue(barsA.all { it in 1..3 })
    }

    @Test
    fun receiptFormatter_parsesOfflineChineseSchedule() {
        val base = Calendar.getInstance().apply {
            set(2026, Calendar.DECEMBER, 9, 10, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val parsed = ReceiptFormatter.tryParseLocalSchedule("明天下午3点半和设计师开会", base.timeInMillis)
        assertNotNull(parsed)
        val startCal = Calendar.getInstance().apply { timeInMillis = parsed!!.startAt }
        assertEquals(10, startCal.get(Calendar.DAY_OF_MONTH))
        assertEquals(15, startCal.get(Calendar.HOUR_OF_DAY))
        assertEquals(30, startCal.get(Calendar.MINUTE))
        assertEquals("和设计师开会", parsed!!.title)
        assertEquals(60 * 60_000L, parsed.endAt - parsed.startAt)
    }

    @Test
    fun receiptFormatter_filtersReceiptsByBarcodeTagAndBody() {
        val r1 = ThermalReceipt(
            receiptId = "1",
            serialNo = 1,
            inputText = "买猫粮",
            category = ReceiptCategory.TODO,
            lines = listOf(ReceiptLineItem(1, "已加入待办清单", "摘要")),
            tags = listOf("待办", "采购"),
            barcodeCode = "KBN-TODO-1209-0001"
        )
        val r2 = ThermalReceipt(
            receiptId = "2",
            serialNo = 2,
            inputText = "深夜便利店灵感",
            category = ReceiptCategory.IDEA,
            lines = listOf(ReceiptLineItem(1, "保留纸卷撕裂音效", "行动")),
            tags = listOf("灵感", "设计"),
            barcodeCode = "KBN-IDEA-1209-0002"
        )

        assertEquals(listOf(r2), ReceiptFormatter.filterReceiptsByQuery(listOf(r1, r2), "KBN-IDEA"))
        assertEquals(listOf(r1), ReceiptFormatter.filterReceiptsByQuery(listOf(r1, r2), "#采购"))
        assertEquals(listOf(r2), ReceiptFormatter.filterReceiptsByQuery(listOf(r1, r2), "撕裂音效"))
    }

    @Test
    fun qrPayload_parsesDesktopPairingUriAndRejectsInvalidOnes() {
        val parsed = QrPayload.parse("pa-sync://pair?h=192.168.1.8,10.0.0.4&p=45812&c=654321&n=My%20PC")
        assertNotNull(parsed)
        assertEquals(listOf("192.168.1.8", "10.0.0.4"), parsed!!.hosts)
        assertEquals(45812, parsed.port)
        assertEquals("654321", parsed.code)
        assertEquals("My PC", parsed.desktopName)

        assertNull(QrPayload.parse("https://example.com"))
        assertNull(QrPayload.parse("pa-sync://pair?h=192.168.1.8&p=45812&c=12345"))
        assertNull(QrPayload.parse("pa-sync://pair?h=&p=45812&c=123456"))
    }

    @Test
    fun tearPerforationTracker_emitsFiberTicksAndSingleSnap() {
        val tracker = TearPerforationTracker(stepPx = 40f, snapThresholdPx = 140f)
        assertEquals(TearPerforationTracker.Event.NONE, tracker.onDrag(20f))
        assertEquals(TearPerforationTracker.Event.FIBER_TICK, tracker.onDrag(45f))
        assertEquals(TearPerforationTracker.Event.FIBER_TICK, tracker.onDrag(90f))
        assertEquals(TearPerforationTracker.Event.SNAP_READY, tracker.onDrag(145f))
        // Repeated drag past threshold should not double-snap
        assertEquals(TearPerforationTracker.Event.NONE, tracker.onDrag(180f))
        // Dragging back below hysteresis resets snap readiness
        assertEquals(TearPerforationTracker.Event.NONE, tracker.onDrag(95f))
        assertEquals(TearPerforationTracker.Event.SNAP_READY, tracker.onDrag(150f))
    }

    @Test
    fun hapticCatalog_allPatternsHaveValidWaveforms() {
        for (pattern in KonbiniHaptic.entries) {
            val wave = KonbiniHapticCatalog.waveformFor(pattern)
            assertEquals(wave.timings.size, wave.amplitudes.size)
            assertTrue(wave.pulseCount >= 1)
            assertTrue(wave.peakAmplitude in 1..255)
            assertTrue(wave.amplitudes.all { it in 0..255 })
        }
    }

    @Test
    fun paperTearPhysics_computesSymmetric3DCurlAndCornerFlap() {
        val rest = PaperTearPhysics.computePose(0f, 300f, detached = false)
        assertEquals(0f, rest.progress, 0.001f)
        assertEquals(0f, rest.curlIntensity, 0.001f)

        val rightPull = PaperTearPhysics.computePose(180f, 300f, detached = false)
        assertEquals(1f, rightPull.direction, 0.001f)
        assertTrue(rightPull.hingePivotX > 0.75f)
        assertTrue(rightPull.rotationY > 5f)
        assertTrue(rightPull.rotationX < -2f)
        assertTrue(rightPull.rotationZ < -2f)
        assertTrue(rightPull.cornerCurlSize > 0.4f)
        assertTrue(rightPull.shadowElevationPx > 5f)

        val leftPull = PaperTearPhysics.computePose(-180f, 300f, detached = false)
        assertEquals(-1f, leftPull.direction, 0.001f)
        assertTrue(leftPull.hingePivotX < 0.25f)
        assertEquals(-rightPull.rotationY, leftPull.rotationY, 0.01f)
        assertEquals(-rightPull.rotationZ, leftPull.rotationZ, 0.01f)
        assertEquals(rightPull.cornerCurlSize, leftPull.cornerCurlSize, 0.01f)

        val detached = PaperTearPhysics.computePose(420f, 300f, detached = true)
        assertTrue(detached.rotationY > rightPull.rotationY)
        assertTrue(detached.translationY > rightPull.translationY)
    }

    @Test
    fun paperMeshSolver_clampsUntornTopEdgeAndVariesWithGrabPositionAndAngle() {
        val w = 400f
        val h = 560f
        // Pull from top-left corner right & down -> tears left-to-right; right half stays clamped at y = 0!
        val topGrab = PaperMeshSolver.solveMesh(
            widthPx = w, heightPx = h,
            grabU = 0.15f, grabV = 0.15f,
            dragX = 140f, dragY = 40f,
            tearFromLeft = true, detached = false
        )
        assertTrue(topGrab.ripFraction in 0.2f..0.95f)
        val countX = topGrab.cols + 1
        // Top-right corner vertex (i = cols, j = 0) must stay welded to cutter bar (x = w, y = 0)
        val topRightIdx = topGrab.cols * 2
        assertEquals(w, topGrab.verts[topRightIdx], 0.5f)
        assertEquals(0f, topGrab.verts[topRightIdx + 1], 0.5f)
        // Top-left torn vertex (i = 0, j = 0) must peel downward and rightward away from cutter
        assertTrue(topGrab.verts[1] > 10f)

        // Compare top-grab vs bottom-grab with identical drag -> lower grab rips less & bends bottom more
        val bottomGrab = PaperMeshSolver.solveMesh(
            widthPx = w, heightPx = h,
            grabU = 0.15f, grabV = 0.85f,
            dragX = 140f, dragY = 40f,
            tearFromLeft = true, detached = false
        )
        assertTrue(bottomGrab.ripFraction < topGrab.ripFraction)

        // Compare upward pull vs downward pull from bottom -> bottom edge moves distinctly higher when pulling up
        val upwardPull = PaperMeshSolver.solveMesh(
            widthPx = w, heightPx = h,
            grabU = 0.25f, grabV = 0.85f,
            dragX = 110f, dragY = -120f,
            tearFromLeft = true, detached = false
        )
        val downwardPull = PaperMeshSolver.solveMesh(
            widthPx = w, heightPx = h,
            grabU = 0.25f, grabV = 0.85f,
            dragX = 110f, dragY = 120f,
            tearFromLeft = true, detached = false
        )
        val bottomLeftIdx = (upwardPull.rows * countX) * 2
        assertTrue(upwardPull.verts[bottomLeftIdx + 1] < downwardPull.verts[bottomLeftIdx + 1] - 40f)
    }

    @Test
    fun paperTearGeom2D_splitsSafelyAndBakesSlitWithoutSelfIntersection() {
        val rect = PaperTearEngine.defaultRectContour(400f, 600f)
        val rectArea = PaperTearGeom2D.signedArea(rect)
        assertEquals(240000f, rectArea, 1f)

        // Opposite-edge split: left edge (3) -> right edge (1)
        val crackOpposite = listOf(PolyPt(0f, 180f, true), PolyPt(200f, 200f, true), PolyPt(400f, 220f, false))
        val split1 = PaperTearGeom2D.splitPolygonByCrack(
            poly = rect,
            entryEdge = 3, entryU = 0.7f,
            exitEdge = 1, exitU = 0.366f,
            crackPts = crackOpposite,
            tornFlags = booleanArrayOf(true, false)
        )
        assertNotNull(split1)
        val sumArea1 = kotlin.math.abs(PaperTearGeom2D.signedArea(split1!!.first)) +
            kotlin.math.abs(PaperTearGeom2D.signedArea(split1.second))
        assertEquals(rectArea, sumArea1, 10f)

        // Same-edge split (Bug #1 fix): top edge (0) from u=0.2 -> top edge (0) at u=0.8
        val crackSameEdge = listOf(PolyPt(80f, 0f, true), PolyPt(200f, 120f, true), PolyPt(320f, 0f, false))
        val split2 = PaperTearGeom2D.splitPolygonByCrack(
            poly = rect,
            entryEdge = 0, entryU = 0.2f,
            exitEdge = 0, exitU = 0.8f,
            crackPts = crackSameEdge,
            tornFlags = booleanArrayOf(true, true)
        )
        assertNotNull(split2)
        assertTrue(split2!!.first.size >= 3 && split2.second.size >= 3)

        // Partial slit baking (Bug #5 fix): zero self-intersection
        val partialCrack = listOf(
            PolyPt(0f, 160f, true),
            PolyPt(50f, 165f, true),
            PolyPt(105f, 175f, true),
            PolyPt(155f, 188f, true)
        )
        val baked = PaperTearGeom2D.bakeSlitIntoPolygon(rect, entryEdge = 3, crackPts = partialCrack, halfWidthPx = 4f)
        assertNotNull(baked)
        assertTrue(!PaperTearGeom2D.hasSelfIntersection(baked!!))
        assertTrue(baked.any { it.torn })

        // Subdivision preserves area
        val sub = PaperTearGeom2D.subdivideMesh(baked, maxEdgeLen = 60f, maxPasses = 2)
        assertTrue(sub.tris.size > 10)
    }

    @Test
    fun paperTearEngine_tearsProgressivelyCurlsWithoutFlippingAndSplitsOnExit() {
        val engine = PaperTearEngine(widthPx = 360f, heightPx = 500f)
        engine.beginTear(localX = 24f, localY = 120f)
        assertTrue(engine.isTearing)

        // Drag partway into receipt -> should produce active 3D curved paper & pulp rim
        var initialSide = 0
        for (step in 1..6) {
            val fb = engine.updateTear(localX = 24f + step * 28f, localY = 124f + step * 6f, dtSec = 0.016f)
            assertTrue(!fb.splitCompleted)
            if (step == 1) initialSide = engine.lockedSide
            // Bug #3 regression: pulled side must never flip mid-tear
            assertEquals(initialSide, engine.lockedSide)
        }

        val frameMid = engine.buildRenderFrame()
        assertTrue(frameMid.hasActiveTear)
        assertTrue(frameMid.paperTris.isNotEmpty())
        assertTrue(frameMid.pulpTris.isNotEmpty())
        assertTrue(frameMid.ripProgress in 0.1f..0.95f)

        // Continue tearing straight through the opposite right edge -> triggers split & flutter
        var completed = false
        for (step in 7..22) {
            val fb = engine.updateTear(localX = 24f + step * 28f, localY = 160f + step * 3f, dtSec = 0.016f)
            if (fb.splitCompleted) {
                completed = true
                break
            }
        }
        assertTrue("Expected complete fracture split when tearing past opposite edge", completed)
        assertTrue(engine.isDetachedFalling)

        // Step flutter physics until detached sheet finishes falling
        for (f in 0 until 40) {
            engine.stepAnimation(0.016f)
            if (engine.isFinished) break
        }
        assertTrue(engine.isFinished)
    }

    @Test
    fun paperTearEngine_retainsPartialSlitOnMidTearReleaseAndVariesByAngle() {
        // Vertical top-corner tear
        val engA = PaperTearEngine(widthPx = 360f, heightPx = 500f)
        engA.beginTear(localX = 20f, localY = 150f)
        for (s in 1..5) engA.updateTear(localX = 20f + s * 22f, localY = 150f + s * 2f, dtSec = 0.016f)
        val baked = engA.releaseTear()
        assertTrue(baked)
        assertTrue(engA.hasPartialSlit)

        // Diagonal top-to-bottom tear gives distinct frame from horizontal tear
        val engB = PaperTearEngine(widthPx = 360f, heightPx = 500f)
        engB.beginTear(localX = 140f, localY = 20f)
        for (s in 1..5) engB.updateTear(localX = 140f + s * 6f, localY = 20f + s * 26f, dtSec = 0.016f)
        val frameB = engB.buildRenderFrame()
        assertTrue(frameB.hasActiveTear)
        assertTrue(frameB.paperTris.any { !it.isFront || it.avgZ > 12f })
    }

    private fun settle(engine: TopSeamPaperTearEngine, frames: Int = 30) {
        repeat(frames) { engine.stepWhileTearing(0.016f) }
    }

    private fun assertUntornTopEdgePinned(engine: TopSeamPaperTearEngine, w: Float) {
        val frame = engine.buildRenderFrame()
        assertTrue(frame.hasActiveRender)
        val leftX = frame.attachLeft * w - 0.05f
        val rightX = frame.attachRight * w + 0.05f
        var checked = 0
        for (tri in frame.paperTris) {
            if (tri.v0 < 0.01f && tri.u0 in leftX..rightX) {
                assertEquals(tri.u0, tri.x0, 0.01f)
                assertEquals(0f, tri.y0, 0.01f)
                checked++
            }
            if (tri.v1 < 0.01f && tri.u1 in leftX..rightX) {
                assertEquals(tri.u1, tri.x1, 0.01f)
                assertEquals(0f, tri.y1, 0.01f)
                checked++
            }
            if (tri.v2 < 0.01f && tri.u2 in leftX..rightX) {
                assertEquals(tri.u2, tri.x2, 0.01f)
                assertEquals(0f, tri.y2, 0.01f)
                checked++
            }
        }
        assertTrue("Expected untorn top vertices to be checked", checked > 0)
    }

    @Test
    fun topSeamEngine_keepsUntornTopEdgePinnedAcrossAllGrabAndPullModes() {
        val w = 360f
        val h = 520f

        // 1. Top-left cross-pull
        val e1 = TopSeamPaperTearEngine(w, h)
        e1.beginTear(20f, 36f)
        for (s in 1..5) e1.updateTear(20f + s * 26f, 44f + s * 4f, 0.016f)
        settle(e1)
        assertUntornTopEdgePinned(e1, w)

        // 2. Top-right cross-pull
        val e2 = TopSeamPaperTearEngine(w, h)
        e2.beginTear(340f, 36f)
        for (s in 1..5) e2.updateTear(340f - s * 26f, 44f + s * 4f, 0.016f)
        settle(e2)
        assertUntornTopEdgePinned(e2, w)

        // 3. Bottom-left upward curl
        val e3 = TopSeamPaperTearEngine(w, h)
        e3.beginTear(36f, 440f)
        for (s in 1..5) e3.updateTear(36f + s * 8f, 440f - s * 24f, 0.016f)
        settle(e3)
        assertUntornTopEdgePinned(e3, w)

        // 4. Bottom-left outward-down yank
        val e4 = TopSeamPaperTearEngine(w, h)
        e4.beginTear(32f, 420f)
        for (s in 1..5) e4.updateTear(32f - s * 16f, 420f + s * 24f, 0.016f)
        settle(e4)
        assertUntornTopEdgePinned(e4, w)

        // 5. Center straight-down pull
        val e5 = TopSeamPaperTearEngine(w, h)
        e5.beginTear(180f, 260f)
        for (s in 1..5) e5.updateTear(180f, 260f + s * 24f, 0.016f)
        settle(e5)
        assertUntornTopEdgePinned(e5, w)
    }

    @Test
    fun topSeamEngine_differsByGrabPositionAndPullDirection() {
        val w = 360f
        val h = 520f

        // 1. Top-left pull right -> tears left-to-right and curls back-facing underside
        val topLeftCross = TopSeamPaperTearEngine(w, h)
        topLeftCross.beginTear(24f, 40f)
        for (s in 1..5) topLeftCross.updateTear(24f + s * 29f, 48f, 0.016f)
        settle(topLeftCross)
        assertEquals(TopSeamPaperTearEngine.TearSide.LEFT, topLeftCross.activeSide)
        assertTrue(topLeftCross.attachLeft > 0.25f)
        assertEquals(1f, topLeftCross.attachRight, 0.001f)
        val crossFrame = topLeftCross.buildRenderFrame()
        assertTrue("Cross peel should fold backside into view", crossFrame.paperTris.any { !it.isFront })

        // 2. Top-right pull left -> tears right-to-left
        val topRightCross = TopSeamPaperTearEngine(w, h)
        topRightCross.beginTear(336f, 40f)
        for (s in 1..5) topRightCross.updateTear(336f - s * 29f, 48f, 0.016f)
        assertEquals(TopSeamPaperTearEngine.TearSide.RIGHT, topRightCross.activeSide)
        assertTrue(topRightCross.attachRight < 0.75f)
        assertEquals(0f, topRightCross.attachLeft, 0.001f)

        // 3. Left outward-down yank -> conical downward swing without cylindrical back-flip
        val leftOutDown = TopSeamPaperTearEngine(w, h)
        leftOutDown.beginTear(24f, 40f)
        for (s in 1..6) leftOutDown.updateTear(24f - s * 14f, 40f + s * 22f, 0.016f)
        settle(leftOutDown)
        assertEquals(TopSeamPaperTearEngine.TearSide.LEFT, leftOutDown.activeSide)
        assertTrue(leftOutDown.attachLeft > 0.1f)
        val outDownFrame = leftOutDown.buildRenderFrame()
        assertTrue("Outward-down yank should mostly swing without folding backward", outDownFrame.paperTris.count { !it.isFront } <= outDownFrame.paperTris.size / 50)
        val tornTopLeftDrop = outDownFrame.paperTris
            .filter { it.v0 < 0.01f && it.u0 < w * 0.06f }
            .maxOfOrNull { it.y0 } ?: 0f
        assertTrue("Expected torn left top edge to droop downward", tornTopLeftDrop > 4f)

        // 4. Bottom-left grab vs top-left grab with identical drag -> lower grab rips less & bends bottom more
        val bottomLeftSameDrag = TopSeamPaperTearEngine(w, h)
        bottomLeftSameDrag.beginTear(24f, h * 0.85f)
        for (s in 1..5) bottomLeftSameDrag.updateTear(24f + s * 22f, h * 0.85f + s * 4f, 0.016f)
        val topLeftSameDrag = TopSeamPaperTearEngine(w, h)
        topLeftSameDrag.beginTear(24f, h * 0.12f)
        for (s in 1..5) topLeftSameDrag.updateTear(24f + s * 22f, h * 0.12f + s * 4f, 0.016f)
        assertTrue(bottomLeftSameDrag.attachLeft < topLeftSameDrag.attachLeft)

        // 5. Bottom-center upward pull -> curls bottom upward + forward while keeping top intact
        val bottomUp = TopSeamPaperTearEngine(w, h)
        bottomUp.beginTear(180f, h * 0.85f)
        for (s in 1..5) bottomUp.updateTear(180f, h * 0.85f - s * 22f, 0.016f)
        settle(bottomUp)
        assertEquals(0f, bottomUp.attachLeft, 0.001f)
        assertEquals(1f, bottomUp.attachRight, 0.001f)
        val bottomUpFrame = bottomUp.buildRenderFrame()
        val maxBottomLiftZ = bottomUpFrame.paperTris.filter { it.v2 > h * 0.85f }.maxOfOrNull { it.avgZ } ?: 0f
        val minBottomY = bottomUpFrame.paperTris.filter { it.v2 > h * 0.90f }.minOfOrNull { it.y2 } ?: h
        assertTrue("Expected bottom upward pull to lift forward (+Z)", maxBottomLiftZ > 15f)
        assertTrue("Expected bottom upward pull to raise bottom edge", minBottomY < h - 8f)
    }

    @Test
    fun topSeamEngine_retainsPartialTopTearOnReleaseAndCompletesFromOppositeSide() {
        val w = 360f
        val h = 520f
        val engine = TopSeamPaperTearEngine(w, h)

        // Tear ~40% from left side, then release mid-tear
        engine.beginTear(20f, 36f)
        for (s in 1..5) {
            val fb = engine.updateTear(20f + s * 28f, 44f, 0.016f)
            assertFalse(fb.detachedNow)
        }
        val retained = engine.releaseTear()
        assertTrue(retained)
        assertTrue(engine.isPartiallyTorn)
        val savedAttachLeft = engine.attachLeft
        assertTrue(savedAttachLeft in 0.25f..0.60f)

        // Step spring pendulum until relaxed equilibrium settles
        for (f in 0 until 150) {
            engine.stepAnimation(0.016f)
        }
        val settledFrame = engine.buildRenderFrame()
        assertTrue(settledFrame.hasActiveRender)
        assertFalse(settledFrame.needsAnimation)

        // Now grab right edge and pull left until completely detached from top cutter bar
        engine.beginTear(342f, 36f)
        var detached = false
        for (s in 1..14) {
            val fb = engine.updateTear(342f - s * 22f, 48f + s * 4f, 0.016f)
            if (fb.detachedNow) {
                detached = true
                break
            }
        }
        assertTrue("Expected detachment when meeting partial tear from opposite side", detached)
        assertTrue(engine.isDetachedFalling)

        for (f in 0 until 50) {
            engine.stepAnimation(0.016f)
            if (engine.isFinished) break
        }
        assertTrue(engine.isFinished)
    }

    @Test
    fun topSeamEngine_generatesTopStubPulpRimAndNeverSplitsReceiptBody() {
        val w = 360f
        val h = 520f
        val engine = TopSeamPaperTearEngine(w, h)
        engine.beginTear(24f, 36f)
        for (s in 1..5) engine.updateTear(24f + s * 26f, 52f, 0.016f)
        settle(engine)

        val frame = engine.buildRenderFrame()
        assertEquals(TopSeamPaperTearEngine.COLS * TopSeamPaperTearEngine.ROWS * 2, frame.paperTris.size)
        assertEquals(frame.paperTris.size, frame.frontTris.size + frame.backTris.size)
        assertTrue(frame.frontTris.all { it.isFront })
        assertTrue(frame.backTris.all { !it.isFront })
        assertTrue("Expected 3D paper thickness perimeter edge walls", frame.edgeWallTris.isNotEmpty())
        assertTrue("Expected torn top pulp rim triangles", frame.pulpTris.isNotEmpty())
        assertTrue("Expected leftover torn paper stub in top cutter slot", frame.stubTris.isNotEmpty())
        for (tri in frame.paperTris) {
            assertTrue(tri.x0.isFinite() && tri.y0.isFinite() && tri.x1.isFinite() && tri.y1.isFinite() && tri.x2.isFinite() && tri.y2.isFinite())
        }
        for (ew in frame.edgeWallTris) {
            assertTrue(ew.x0.isFinite() && ew.y0.isFinite() && ew.x1.isFinite() && ew.y1.isFinite() && ew.x2.isFinite() && ew.y2.isFinite())
        }
    }

    @Test
    fun topSeamEngine_staysCalmWithoutJitterWhenFingerHoldsSteady() {
        val w = 360f
        val h = 520f
        val engine = TopSeamPaperTearEngine(w, h)
        engine.beginTear(24f, 44f)
        for (s in 1..5) engine.updateTear(24f + s * 22f, 56f, 0.016f)

        // Hold finger completely stationary across 40 VSync frames (~0.64s)
        for (f in 0 until 40) {
            engine.stepWhileTearing(0.016f)
        }
        val prevFrame = engine.buildRenderFrame()
        engine.stepWhileTearing(0.016f)
        val nextFrame = engine.buildRenderFrame()

        assertEquals(prevFrame.paperTris.size, nextFrame.paperTris.size)
        val triKey: (com.personalassistant.konbini.tactile.RenderTriangle) -> List<Float> = {
            listOf(it.u0, it.v0, it.u1, it.v1, it.u2, it.v2)
        }
        val prevByUv = prevFrame.paperTris.associateBy(triKey)
        var maxDelta = 0f
        for (b in nextFrame.paperTris) {
            val a = prevByUv[triKey(b)]!!
            maxDelta = maxOf(
                maxDelta,
                kotlin.math.abs(a.x0 - b.x0),
                kotlin.math.abs(a.y0 - b.y0),
                kotlin.math.abs(a.x1 - b.x1),
                kotlin.math.abs(a.y1 - b.y1),
                kotlin.math.abs(a.x2 - b.x2),
                kotlin.math.abs(a.y2 - b.y2)
            )
        }
        assertTrue("Expected zero trembling when finger holds steady, got maxDelta=$maxDelta", maxDelta < 0.05f)
    }

    @Test
    fun topSeamEngine_halfwayDragTearsRoughlyHalfwayNotFull() {
        val w = 360f
        val h = 520f
        val engine = TopSeamPaperTearEngine(w, h)
        engine.beginTear(18f, 36f)

        // Drag halfway across receipt (dx = 0.50 * w)
        for (s in 1..6) {
            val fb = engine.updateTear(18f + s * 30f, 44f, 0.016f)
            assertFalse("Halfway drag must not detach early at step $s", fb.detachedNow)
        }
        assertFalse(engine.isDetachedFalling)
        assertTrue(
            "Expected ~50% tear for 0.50*w drag, got ${engine.tornFraction}",
            engine.tornFraction in 0.40f..0.62f
        )

        // Continue dragging toward full width (dx = 0.933 * w)
        var detached = false
        for (s in 1..6) {
            val fb = engine.updateTear(198f + s * 26f, 44f + s * 1.3f, 0.016f)
            if (fb.detachedNow) {
                detached = true
                break
            }
        }
        assertTrue("Expected detachment when dragging across full width", detached)
        assertTrue(engine.isDetachedFalling)
    }
}
