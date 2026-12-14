import XCTest
@testable import KonbiniReceipt

final class KonbiniCoreTests: XCTestCase {

    func testInferCategories() {
        XCTAssertEqual(ReceiptFormatter.inferCategory(input: "明天下午3点开产品评审会", selected: .idea), .schedule)
        XCTAssertEqual(ReceiptFormatter.inferCategory(input: "记得买牛奶和电池", selected: .idea), .todo)
        XCTAssertEqual(ReceiptFormatter.inferCategory(input: "帮我查一下今晚北京天气？", selected: .idea), .ask)
        XCTAssertEqual(ReceiptFormatter.inferCategory(input: "做一个雨夜便利店风格的小票机", selected: .idea), .idea)
    }

    func testParseReplyToLines() {
        let reply = """
        1. 已安排：设计评审，明天 15:00-16:00
        - 第一步：提前整理像素风原型截图
        - 注意：15:30 附近有重叠提醒
        """
        let lines = ReceiptFormatter.parseReplyToReceiptLines(rawReply: reply, fallbackInput: "设计评审")
        XCTAssertEqual(lines.count, 3)
        XCTAssertEqual(lines[0].badge, "日程")
        XCTAssertEqual(lines[1].badge, "行动")
        XCTAssertEqual(lines[2].badge, "注意")
    }

    func testBarcodeGenerationAndModules() {
        var comps = DateComponents()
        comps.year = 2026
        comps.month = 12
        comps.day = 9
        comps.hour = 23
        comps.minute = 15
        let date = Calendar.current.date(from: comps)!
        let ms = Int64(date.timeIntervalSince1970 * 1000)

        let code = ReceiptFormatter.generateBarcodeCode(serialNo: 7, createdAtMs: ms, category: .idea)
        XCTAssertEqual(code, "KBN-IDEA-1209-0007")

        let a = ReceiptFormatter.encodeBarcodeModules(code)
        let b = ReceiptFormatter.encodeBarcodeModules(code)
        XCTAssertEqual(a, b)
        XCTAssertGreaterThan(a.count, 40)
        XCTAssertTrue(a.allSatisfy { (1...3).contains($0) })
    }

    func testQrPayloadParsing() {
        let parsed = QrPayload.parse("pa-sync://pair?h=192.168.1.8,10.0.0.4&p=45812&c=654321&n=My%20PC")
        XCTAssertNotNil(parsed)
        XCTAssertEqual(parsed?.hosts, ["192.168.1.8", "10.0.0.4"])
        XCTAssertEqual(parsed?.port, 45812)
        XCTAssertEqual(parsed?.code, "654321")
        XCTAssertEqual(parsed?.desktopName, "My PC")

        XCTAssertNil(QrPayload.parse("https://example.com"))
        XCTAssertNil(QrPayload.parse("pa-sync://pair?h=192.168.1.8&p=45812&c=12345"))
    }

    func testPaperTear3DPhysicsSymmetry() {
        let right = PaperTearPhysics.computePose(dragX: 110, snapThreshold: 180, detached: false)
        let left = PaperTearPhysics.computePose(dragX: -110, snapThreshold: 180, detached: false)
        XCTAssertGreaterThan(right.hingePivotX, 0.75)
        XCTAssertLessThan(left.hingePivotX, 0.25)
        XCTAssertEqual(right.rotationY, -left.rotationY, accuracy: 0.01)
        XCTAssertEqual(right.rotationZ, -left.rotationZ, accuracy: 0.01)
        XCTAssertGreaterThan(right.cornerCurlSize, 0.4)
    }

    func testTearPerforationTracker() {
        let tracker = TearPerforationTracker(stepPt: 20, snapThresholdPt: 70)
        XCTAssertEqual(tracker.onDrag(absOffsetPt: 10), .none)
        XCTAssertEqual(tracker.onDrag(absOffsetPt: 25), .fiberTick)
        XCTAssertEqual(tracker.onDrag(absOffsetPt: 48), .fiberTick)
        XCTAssertEqual(tracker.onDrag(absOffsetPt: 75), .snapReady)
        XCTAssertEqual(tracker.onDrag(absOffsetPt: 95), .none)
    }

    func testPaperMeshSolverClampsUntornEdgeAndRespondsToGrabAndAngle() {
        let w = 340.0
        let h = 460.0
        let topGrab = PaperMeshSolver.solveMesh(
            widthPt: w, heightPt: h,
            grabU: 0.15, grabV: 0.15,
            dragX: 120, dragY: 32,
            tearFromLeft: true, detached: false
        )
        XCTAssertGreaterThan(topGrab.ripFraction, 0.2)
        XCTAssertLessThan(topGrab.ripFraction, 0.96)
        // Top-right corner must stay strictly welded to cutter bar (x = w, y = 0)
        let topRight = topGrab.vertices[topGrab.cols]
        XCTAssertEqual(Double(topRight.sx), w, accuracy: 0.5)
        XCTAssertEqual(Double(topRight.sy), 0.0, accuracy: 0.5)
        // Top-left torn corner must peel smoothly downward away from cutter bar
        XCTAssertGreaterThan(Double(topGrab.vertices[0].sy), 8.0)

        // Grabbing low bends paper more before ripping as far along the top cutter
        let bottomGrab = PaperMeshSolver.solveMesh(
            widthPt: w, heightPt: h,
            grabU: 0.15, grabV: 0.85,
            dragX: 120, dragY: 32,
            tearFromLeft: true, detached: false
        )
        XCTAssertLessThan(bottomGrab.ripFraction, topGrab.ripFraction)

        // Upward vs downward pull from bottom produces distinctly different vertical curl
        let upPull = PaperMeshSolver.solveMesh(
            widthPt: w, heightPt: h,
            grabU: 0.25, grabV: 0.85,
            dragX: 90, dragY: -100,
            tearFromLeft: true, detached: false
        )
        let downPull = PaperMeshSolver.solveMesh(
            widthPt: w, heightPt: h,
            grabU: 0.25, grabV: 0.85,
            dragX: 90, dragY: 100,
            tearFromLeft: true, detached: false
        )
        let bottomLeftIdx = upPull.rows * (upPull.cols + 1)
        XCTAssertLessThan(Double(upPull.vertices[bottomLeftIdx].sy), Double(downPull.vertices[bottomLeftIdx].sy) - 30.0)
    }

    func testPaperTearGeom2DSplitAndSlitBake() {
        let rect = PaperTearEngine.defaultRectContour(w: 360, h: 520)
        let rectArea = PaperTearGeom2D.signedArea(rect)
        XCTAssertEqual(rectArea, 360 * 520, accuracy: 1.0)

        let crackOpp = [PolyPt(x: 0, y: 160, torn: true), PolyPt(x: 180, y: 180, torn: true), PolyPt(x: 360, y: 200, torn: false)]
        let split1 = PaperTearGeom2D.splitPolygonByCrack(
            poly: rect, entryEdge: 3, entryU: 0.69, exitEdge: 1, exitU: 0.38, crackPts: crackOpp, tornFlags: [true, false]
        )
        XCTAssertNotNil(split1)
        if let s1 = split1 {
            let sum = abs(PaperTearGeom2D.signedArea(s1.0)) + abs(PaperTearGeom2D.signedArea(s1.1))
            XCTAssertEqual(sum, rectArea, accuracy: 10.0)
        }

        let sameEdge = [PolyPt(x: 70, y: 0, torn: true), PolyPt(x: 180, y: 110, torn: true), PolyPt(x: 290, y: 0, torn: false)]
        let split2 = PaperTearGeom2D.splitPolygonByCrack(
            poly: rect, entryEdge: 0, entryU: 0.19, exitEdge: 0, exitU: 0.80, crackPts: sameEdge, tornFlags: [true, true]
        )
        XCTAssertNotNil(split2)

        let partial = [
            PolyPt(x: 0, y: 150, torn: true),
            PolyPt(x: 45, y: 156, torn: true),
            PolyPt(x: 92, y: 168, torn: true),
            PolyPt(x: 138, y: 178, torn: true)
        ]
        let baked = PaperTearGeom2D.bakeSlitIntoPolygon(poly: rect, entryEdge: 3, crackPts: partial, halfWidthPt: 3.0)
        XCTAssertNotNil(baked)
        if let b = baked {
            XCTAssertFalse(PaperTearGeom2D.hasSelfIntersection(b))
            XCTAssertTrue(b.contains(where: \.torn))
        }
    }

    func testPaperTearEngineProgressivePeelAndSplitCompletion() {
        let engine = PaperTearEngine(widthPt: 340, heightPt: 480)
        engine.beginTear(localX: 18, localY: 110)
        XCTAssertTrue(engine.isTearing)

        var firstSide = 0
        for step in 1...6 {
            let fb = engine.updateTear(localX: 18 + Float(step) * 26, localY: 112 + Float(step) * 5, dtSec: 0.016)
            XCTAssertFalse(fb.splitCompleted)
            if step == 1 { firstSide = engine.lockedSide }
            XCTAssertEqual(engine.lockedSide, firstSide)
        }

        let frameMid = engine.buildRenderFrame()
        XCTAssertTrue(frameMid.hasActiveTear)
        XCTAssertFalse(frameMid.paperVerts.isEmpty)
        XCTAssertFalse(frameMid.pulpVerts.isEmpty)

        var completed = false
        for step in 7...24 {
            let fb = engine.updateTear(localX: 18 + Float(step) * 26, localY: 142 + Float(step) * 2, dtSec: 0.016)
            if fb.splitCompleted {
                completed = true
                break
            }
        }
        XCTAssertTrue(completed)
        XCTAssertTrue(engine.isDetachedFalling)

        for _ in 0..<40 {
            engine.stepAnimation(dtSec: 0.016)
            if engine.isFinished { break }
        }
        XCTAssertTrue(engine.isFinished)
    }
}
