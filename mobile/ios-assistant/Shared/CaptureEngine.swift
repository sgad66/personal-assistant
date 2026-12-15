import Foundation
import JavaScriptCore
import UIKit
import Vision

private final class ShiyuBundleToken {}

public enum ShiyuResources {
    public static var bundle: Bundle {
        Bundle(for: ShiyuBundleToken.self)
    }

    public static func loadUIImage(named name: String, ext: String = "png") -> UIImage? {
        guard let url = bundle.url(forResource: name, withExtension: ext)
            ?? Bundle.main.url(forResource: name, withExtension: ext) else {
            return nil
        }
        return UIImage(contentsOfFile: url.path)
    }

    public static func loadCaptureScript() -> String? {
        guard let url = bundle.url(forResource: "capture", withExtension: "js")
            ?? Bundle.main.url(forResource: "capture", withExtension: "js") else {
            return nil
        }
        return try? String(contentsOf: url, encoding: .utf8)
    }
}

/// Runs the exact desktop TypeScript parser (`src/shared/parse/capture.ts`) bundled as `capture.js`
/// inside Apple's native JavaScriptCore sandbox (zero network access, instant execution).
public final class OfflineCaptureParser {
    private let script: String?

    public init(script: String? = ShiyuResources.loadCaptureScript()) {
        self.script = script
    }

    public func parse(text: String, isImage: Bool, referenceTimeMs: Int64) -> CaptureAnalysis {
        guard let script, let ctx = JSContext() else {
            return CaptureAnalysis(engine: "本地解析不可用")
        }
        ctx.evaluateScript(script)
        let clipped = String(text.prefix(8000))
        ctx.setObject(clipped, forKeyedSubscript: "__shiyuInput" as NSString)
        let call = "JSON.stringify(Shiyu.parsePhoneCapture(__shiyuInput, \(isImage ? "true" : "false"), \(referenceTimeMs)))"
        guard let rawJson = ctx.evaluateScript(call)?.toString(),
              let data = rawJson.data(using: .utf8),
              var decoded = try? JSONDecoder().decode(CaptureAnalysis.self, from: data) else {
            return CaptureAnalysis(engine: "手机本地解析")
        }
        decoded.engine = "手机本地解析"
        return decoded
    }
}

/// On-device Chinese + English OCR using Apple Vision (100% offline).
public enum VisionTextReader {
    public static func recognizeText(from image: UIImage) async throws -> String {
        guard let cgImage = normalizedCGImage(image) else {
            return ""
        }
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let request = VNRecognizeTextRequest { req, err in
                    if let err {
                        continuation.resume(throwing: err)
                        return
                    }
                    let observations = (req.results as? [VNRecognizedTextObservation]) ?? []
                    let sorted = observations.sorted { a, b in
                        let ay = 1.0 - a.boundingBox.midY
                        let by = 1.0 - b.boundingBox.midY
                        if abs(ay - by) > min(a.boundingBox.height, b.boundingBox.height) * 0.55 {
                            return ay < by
                        }
                        return a.boundingBox.minX < b.boundingBox.minX
                    }
                    var rows: [[VNRecognizedTextObservation]] = []
                    for obs in sorted {
                        if var last = rows.last, let prev = last.first {
                            let dy = abs((1.0 - obs.boundingBox.midY) - (1.0 - prev.boundingBox.midY))
                            if dy < min(obs.boundingBox.height, prev.boundingBox.height) * 0.55 {
                                last.append(obs)
                                rows[rows.count - 1] = last
                                continue
                            }
                        }
                        rows.append([obs])
                    }
                    let lines = rows.map { row in
                        row.sorted { $0.boundingBox.minX < $1.boundingBox.minX }
                            .compactMap { $0.topCandidates(1).first?.string }
                            .joined(separator: " ")
                    }
                    let text = String(lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines).prefix(8000))
                    continuation.resume(returning: text)
                }
                request.recognitionLevel = .accurate
                request.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
                request.usesLanguageCorrection = true

                let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
                do {
                    try handler.perform([request])
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }

    public static func encodeJpegBase64(_ image: UIImage) -> String? {
        let longest = max(image.size.width, image.size.height)
        guard longest > 0 else { return nil }
        for limit in [2000.0, 1280.0, 900.0] {
            let factor = min(1.0, limit / longest)
            let targetSize = CGSize(
                width: max(1, (image.size.width * factor).rounded()),
                height: max(1, (image.size.height * factor).rounded())
            )
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1.0
            let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
            let resized = renderer.image { _ in
                image.draw(in: CGRect(origin: .zero, size: targetSize))
            }
            if let data = resized.jpegData(compressionQuality: 0.85), data.count <= 480_000 {
                return data.base64EncodedString()
            }
        }
        return nil
    }

    private static func normalizedCGImage(_ image: UIImage) -> CGImage? {
        if image.imageOrientation == .up, let cg = image.cgImage {
            return cg
        }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        let renderer = UIGraphicsImageRenderer(size: image.size, format: format)
        let redrawn = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
        return redrawn.cgImage
    }
}

@MainActor
public protocol DesktopCaptureRelay: AnyObject {
    var isConnected: Bool { get }
    var hasDesktopPeer: Bool { get }
    func requestCaptureRpc(jsonBody: String, timeoutSeconds: Double) async -> (Int, String)?
}

public final class CaptureAssistantEngine {
    private let parser = OfflineCaptureParser()
    public weak var desktopRelay: DesktopCaptureRelay?

    public init(desktopRelay: DesktopCaptureRelay? = nil) {
        self.desktopRelay = desktopRelay
    }

    public func analyze(
        text: String,
        isImage: Bool,
        atMs: Int64,
        useDesktop: Bool,
        jpegBase64: String? = nil
    ) async -> CaptureAnalysis {
        let local = parser.parse(text: text, isImage: isImage, referenceTimeMs: atMs)
        let fallback = CaptureAnalysis(engine: local.engine, drafts: local.drafts, outbound: "")
        let relayConnected = await MainActor.run { desktopRelay?.isConnected ?? false }
        guard useDesktop, let relay = desktopRelay, relayConnected else {
            return fallback
        }
        var bodyDict: [String: Any] = [:]
        if isImage, let jpegBase64 {
            bodyDict["kind"] = "image"
            bodyDict["jpeg"] = jpegBase64
        } else {
            guard !local.outbound.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                return fallback
            }
            bodyDict["kind"] = isImage ? "ocr" : "notification"
            bodyDict["text"] = String(local.outbound.prefix(8000))
        }
        guard let bodyData = try? JSONSerialization.data(withJSONObject: bodyDict),
              let bodyString = String(data: bodyData, encoding: .utf8) else {
            return fallback
        }
        let hasDesktop = await MainActor.run { relay.hasDesktopPeer }
        let timeout = hasDesktop ? 32.0 : 6.0
        guard let (status, respBody) = await relay.requestCaptureRpc(jsonBody: bodyString, timeoutSeconds: timeout),
              status == 200,
              let respData = respBody.data(using: .utf8),
              let remote = try? JSONDecoder().decode(CaptureAnalysis.self, from: respData) else {
            return CaptureAnalysis(engine: "电脑未响应 · \(local.engine)", drafts: local.drafts, outbound: "")
        }
        let sanitized = remote.drafts.prefix(10).map { item in
            CaptureDraft(
                title: String(item.title.prefix(50)),
                startAt: item.startAt,
                endAt: item.endAt,
                location: String(item.location.prefix(100)),
                certain: !isImage && item.certain && local.drafts.contains {
                    $0.certain && $0.startAt == item.startAt && $0.endAt == item.endAt
                },
                deadline: item.deadline
            )
        }
        return CaptureAnalysis(engine: remote.engine, drafts: Array(sanitized), outbound: "")
    }
}
