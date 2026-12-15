import XCTest
import UIKit
@testable import Shiyu

final class ShiyuCoreTests: XCTestCase {

    func testWanCryptoRoundTripAndTamperRejection() throws {
        XCTAssertTrue(WanCrypto.isValidWanPairCode("AB12-CD34"))
        XCTAssertFalse(WanCrypto.isValidWanPairCode("123"))
        XCTAssertEqual(WanCrypto.parsePairingInput("pa-sync://wan?c=ab12-cd34"), "AB12CD34")

        let keys = try XCTUnwrap(WanCrypto.deriveWanKeys("AB12CD34"))
        XCTAssertTrue(keys.topic.hasPrefix("pa_wan_v1_"))
        XCTAssertEqual(keys.topic.count, "pa_wan_v1_".count + 24)

        let fixedNonce = try XCTUnwrap(WanCrypto.fromHex("00112233445566778899aabb"))
        let plain = #"{"kind":"chat","text":"明天下午三点开会"}"#
        let env = WanCrypto.encryptEnvelope(plaintextJson: plain, keys: keys, msgId: "m-1", fixedNonce: fixedNonce)
        let encoded = try XCTUnwrap(WanCrypto.encodeEnvelopeJson(env))
        let decrypted = try XCTUnwrap(WanCrypto.decryptEnvelope(encoded, keys: keys))
        XCTAssertEqual(decrypted.0.id, "m-1")
        XCTAssertEqual(decrypted.1, plain)

        let tampered = encoded.replacingOccurrences(of: env.m, with: String(repeating: "0", count: 64))
        XCTAssertNil(WanCrypto.decryptEnvelope(tampered, keys: keys))
    }

    func testMqttWsCodecRoundTrip() {
        let connect = MqttWsCodec.encodeConnect(clientId: "pai_test_1", keepAliveSec: 25)
        XCTAssertEqual(connect.first, 0x10)

        let pub = MqttWsCodec.encodePublish(topic: "pa_wan_v1_demo", payload: Data("hello".utf8), qos: 0)
        let decoded = MqttWsCodec.decodePackets(pub)
        XCTAssertEqual(decoded.count, 1)
        if case let .publish(qos, topic, _, payload) = decoded[0] {
            XCTAssertEqual(qos, 0)
            XCTAssertEqual(topic, "pa_wan_v1_demo")
            XCTAssertEqual(String(data: payload, encoding: .utf8), "hello")
        } else {
            XCTFail("Expected publish packet")
        }

        let ping = MqttWsCodec.encodePingReq()
        XCTAssertEqual(ping, Data([0xC0, 0x00]))
    }

    func testJavaScriptCoreDesktopSharedParserTextAndScreenshot() {
        let parser = OfflineCaptureParser()
        let cal = Calendar.current
        let baseDate = cal.date(from: DateComponents(year: 2026, month: 12, day: 15, hour: 9, minute: 0))!
        let refMs = Int64(baseDate.timeIntervalSince1970 * 1000)

        // 1. Plain text black-hole capture
        let textRes = parser.parse(text: "明天下午两点半到四点在图书馆305讨论课程设计", isImage: false, referenceTimeMs: refMs)
        XCTAssertEqual(textRes.engine, "手机本地解析")
        XCTAssertEqual(textRes.drafts.count, 1)
        let d1 = textRes.drafts[0]
        XCTAssertTrue(d1.title.contains("课程设计") || d1.title.contains("讨论"))
        XCTAssertNotNil(d1.startAt)
        XCTAssertNotNil(d1.endAt)
        XCTAssertEqual((d1.endAt ?? 0) - (d1.startAt ?? 0), 90 * 60_000)

        // 2. Multi-line OCR screenshot text
        let ocrText = "会议通知\n主题：项目例会\n时间：明天 16:00 到 17:00\n地点：教学楼 302"
        let shotRes = parser.parse(text: ocrText, isImage: true, referenceTimeMs: refMs)
        XCTAssertEqual(shotRes.drafts.count, 1)
        XCTAssertTrue(shotRes.drafts[0].title.contains("例会"))
        XCTAssertTrue(shotRes.drafts[0].location.contains("302"))

        // 3. Declined / cancelled message must never schedule
        let cancelRes = parser.parse(text: "明天下午四点项目例会取消了，不用参加", isImage: false, referenceTimeMs: refMs)
        XCTAssertTrue(cancelRes.drafts.isEmpty)
    }

    func testMonitorFeedParserAndWebpageSha256() throws {
        let (name, url) = try MonitorFeedParser.parseGitHubRepoInput("https://github.com/apple/swift", event: .releases)
        XCTAssertEqual(name, "apple/swift · 版本发布")
        XCTAssertTrue(url.contains("api.github.com/repos/apple/swift/releases"))

        XCTAssertThrowsError(try MonitorFeedParser.validatePublicHttpUrl("http://127.0.0.1:8080/test"))
        XCTAssertThrowsError(try MonitorFeedParser.validatePublicHttpUrl("https://mp.weixin.qq.com/s/abc", rejectWechatArticle: true))

        let rss = """
        <rss><channel>
          <item><title>新版本发布</title><link>https://example.com/1</link><description>包含小黑洞优化</description></item>
        </channel></rss>
        """
        let entries = MonitorFeedParser.parseFeedEntries(rss)
        XCTAssertEqual(entries.count, 1)
        XCTAssertEqual(entries[0].title, "新版本发布")

        let s1 = MonitorFeedParser.extractWebpageSnapshot(html: "<html><title>通知</title><body>第一版</body></html>", url: "https://example.com")
        let s2 = MonitorFeedParser.extractWebpageSnapshot(html: "<html><title>通知</title><body>第二版</body></html>", url: "https://example.com")
        XCTAssertNotEqual(s1.contentHash, s2.contentHash)
        let src = MonitorSource(kind: .webpage, name: "通知", url: "https://example.com")
        let (baseSrc, baseNew) = MonitorFeedParser.applyWebpageCheckResult(source: src, snapshot: s1, nowMs: 1000)
        XCTAssertEqual(baseNew, 0)
        let (_, changedNew) = MonitorFeedParser.applyWebpageCheckResult(source: baseSrc, snapshot: s2, nowMs: 2000)
        XCTAssertEqual(changedNew, 1)
    }

    func testCaptureBookConflictAndLocalStoreClear() {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let tomorrowStart = Calendar.current.startOfDay(for: Date()).addingTimeInterval(86400 + 10 * 3600)
        let startMs = Int64(tomorrowStart.timeIntervalSince1970 * 1000)
        let draft = CaptureDraft(title: "评审会", startAt: startMs, endAt: startMs + 3600_000, certain: true)
        let entry = CaptureEntry(source: "文字", engine: "手机本地解析", received: nowMs, draft: draft)
        let existing = ScheduleItem(id: "e1", title: "已有安排", startMinute: 10 * 60 + 15, endMinute: 11 * 60, dayOffset: 1)

        let (_, conflictResult) = CaptureBook().place(entry: entry, events: [existing], nowMs: nowMs)
        XCTAssertEqual(conflictResult.state, .review)
        XCTAssertTrue(conflictResult.reason.contains("冲突"))

        let (addedBook, addedResult) = CaptureBook().place(entry: entry, events: [], nowMs: nowMs)
        XCTAssertEqual(addedResult.state, .added)
        XCTAssertEqual(addedBook.merge(events: [], nowMs: nowMs).count, 1)

        let suite = UserDefaults(suiteName: "shiyu.test.\(UUID().uuidString)")!
        let store = LocalStore(defaults: suite)
        store.saveAppearance(AppAppearance(preset: .mono, scale: .large))
        store.clearAllData(resetAppearance: false)
        let cleared = store.loadState()
        XCTAssertTrue(cleared.events.isEmpty)
        XCTAssertTrue(cleared.nebulaSeeded)
        XCTAssertEqual(store.loadAppearance().preset, .mono)
    }

    func testTransparentBlackHoleAssetsAndTextSlip() throws {
        let cache = HorizonTextureCache.shared
        let disk = try XCTUnwrap(cache.disk)
        XCTAssertEqual(cache.plasmaFrames.count, 16)
        XCTAssertGreaterThan(disk.width, 200)

        let slip = renderTextSlipUIImage(raw: "明天下午三点在教学楼402开设计评审会")
        XCTAssertEqual(Int(slip.size.width), 240)
        XCTAssertEqual(Int(slip.size.height), 172)
    }
}
