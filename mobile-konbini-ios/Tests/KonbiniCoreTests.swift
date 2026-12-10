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
}
