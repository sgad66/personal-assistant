package com.personalassistant.konbini

import com.personalassistant.konbini.data.QrPayload
import com.personalassistant.konbini.data.ReceiptCategory
import com.personalassistant.konbini.data.ReceiptFormatter
import com.personalassistant.konbini.data.ReceiptLineItem
import com.personalassistant.konbini.data.ThermalReceipt
import com.personalassistant.konbini.tactile.KonbiniHaptic
import com.personalassistant.konbini.tactile.KonbiniHapticCatalog
import com.personalassistant.konbini.tactile.PaperMeshSolver
import com.personalassistant.konbini.tactile.PaperTearPhysics
import com.personalassistant.konbini.tactile.TearPerforationTracker
import org.junit.Assert.assertEquals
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
}
