import SwiftUI
import UIKit

private func smoothStep(_ t: Double) -> Double {
    let c = min(1.0, max(0.0, t))
    return c * c * (3.0 - 2.0 * c)
}

final class HorizonTextureCache {
    static let shared = HorizonTextureCache()
    let disk: CGImage?
    let plasmaFrames: [CGImage]
    let samples: [Double]

    private init() {
        self.disk = ShiyuResources.loadUIImage(named: "horizon")?.cgImage
        var frames: [CGImage] = []
        if let sheet = ShiyuResources.loadUIImage(named: "plasma")?.cgImage {
            let tw = sheet.width / 4
            let th = sheet.height / 4
            for idx in 0..<16 {
                let col = idx % 4
                let row = idx / 4
                let rect = CGRect(x: col * tw, y: row * th, width: tw, height: th)
                if let cropped = sheet.cropping(to: rect) {
                    frames.append(cropped)
                }
            }
        }
        self.plasmaFrames = frames

        var seed: UInt64 = 817
        var arr: [Double] = []
        arr.reserveCapacity(1200)
        for _ in 0..<1200 {
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            arr.append(Double((seed >> 33) & 0x7FFFFFFF) / Double(0x80000000))
        }
        self.samples = arr
    }
}

/// Renders captured text into a compact cosmic ink slip UIImage so text stretches and spirals
/// into the small black hole with the exact same relativistic distortion as screenshots.
public func renderTextSlipUIImage(raw: String) -> UIImage {
    let w: CGFloat = 240
    let h: CGFloat = 172
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: w, height: h), format: format)
    return renderer.image { ctx in
        let cg = ctx.cgContext
        let rect = CGRect(x: 4, y: 4, width: w - 8, height: h - 8)
        let path = UIBezierPath(roundedRect: rect, cornerRadius: 24)
        UIColor(red: 10/255, green: 16/255, blue: 36/255, alpha: 0.90).setFill()
        path.fill()

        let barRect = CGRect(x: 20, y: 24, width: 6, height: h - 48)
        UIColor(red: 1.0, green: 208/255, blue: 138/255, alpha: 0.92).setFill()
        UIBezierPath(roundedRect: barRect, cornerRadius: 3).fill()

        let cleaned = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .prefix(120)
        let para = NSMutableParagraphStyle()
        para.lineBreakMode = .byTruncatingTail
        para.lineSpacing = 4
        let attrs: [NSAttributedString.Key: Any] = [
            .font: UIFont.systemFont(ofSize: 23, weight: .medium),
            .foregroundColor: UIColor(red: 236/255, green: 243/255, blue: 1.0, alpha: 0.96),
            .paragraphStyle: para
        ]
        let textRect = CGRect(x: 38, y: 26, width: w - 58, height: h - 52)
        String(cleaned).draw(with: textRect, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: attrs, context: nil)

        cg.setStrokeColor(UIColor(red: 178/255, green: 214/255, blue: 1.0, alpha: 0.72).cgColor)
        cg.setLineWidth(2.6)
        cg.addPath(path.cgPath)
        cg.strokePath()
    }
}

private func drawBlackHoleCore(
    context: inout GraphicsContext,
    center: CGPoint,
    diameter: CGFloat,
    seconds: Double,
    flare: Double,
    wave: Double,
    agitation: Double,
    sparkCount: Int
) {
    let cache = HorizonTextureCache.shared
    let r = diameter * 0.1676
    let zoom = 1.0 + 0.13 * flare + 0.015 * sin(seconds * 1.15)
    let coreR = r * zoom * 0.96
    let coreRect = CGRect(x: center.x - coreR, y: center.y - coreR, width: coreR * 2, height: coreR * 2)
    context.fill(Path(ellipseIn: coreRect), with: .color(.black))

    let tiltDeg = -10.0 + 2.2 * sin(seconds * 0.38) + 6.5 * flare
    context.drawLayer { layer in
        layer.translateBy(x: center.x, y: center.y)
        layer.rotate(by: .degrees(tiltDeg))
        let w = diameter * zoom
        let h = w * 0.625
        let dst = CGRect(x: -w / 2, y: -h / 2, width: w, height: h)
        if let disk = cache.disk {
            layer.opacity = 0.98
            layer.draw(Image(decorative: disk, scale: 1.0), in: dst)
        }
        if cache.plasmaFrames.count == 16 {
            let phase = (seconds * (3.2 + 2.2 * flare)).truncatingRemainder(dividingBy: 16.0)
            let f0 = Int(phase) % 16
            let f1 = (f0 + 1) % 16
            let frac = phase - floor(phase)
            let baseAlpha = min(1.0, (92.0 + 158.0 * flare) / 255.0)
            layer.opacity = baseAlpha * (1.0 - frac)
            layer.draw(Image(decorative: cache.plasmaFrames[f0], scale: 1.0), in: dst)
            layer.opacity = baseAlpha * frac
            layer.draw(Image(decorative: cache.plasmaFrames[f1], scale: 1.0), in: dst)
        }
        layer.opacity = 1.0
        let tau = Double.pi * 2.0
        for i in 0..<sparkCount {
            let a = cache.samples[i] * tau + seconds * (0.32 + 0.45 * cache.samples[i + 120] + flare * 0.8)
            let rad = r * (1.00 + cache.samples[i + 240] * 1.68)
            let x = rad * cos(a)
            let y = rad * sin(a) * 0.20 + r * (cache.samples[i + 360] - 0.5) * 0.08
            if y < 0 && abs(x) < r * 1.04 { continue }
            let len = (0.02 + flare * 0.20) * rad
            var p = Path()
            p.move(to: CGPoint(x: x, y: y))
            p.addLine(to: CGPoint(x: x - sin(a) * len, y: y + cos(a) * 0.20 * len))
            let alpha = min(1.0, 0.26 + 0.55 * cache.samples[i + 480])
            let color = (i % 5 == 0) ? Color(hex: 0xAAD8FF, alpha: alpha) : Color(hex: 0xFFE5B8, alpha: alpha)
            layer.stroke(p, with: .color(color), lineWidth: 1.0)
        }
    }

    if agitation > 0.1 {
        let tau = Double.pi * 2.0
        for i in 0..<28 {
            let ph = (seconds * (1.1 + cache.samples[i + 600]) + cache.samples[i + 640]).truncatingRemainder(dividingBy: 1.0)
            let ang = cache.samples[i + 680] * tau + ph * 2.8
            let dist = r * (0.85 + (1.0 - ph) * 2.1)
            let head = CGPoint(x: center.x + cos(ang) * dist, y: center.y + sin(ang) * 0.68 * dist)
            let tail = CGPoint(x: head.x + cos(ang - 0.25) * r * 0.25, y: head.y + sin(ang - 0.25) * 0.68 * r * 0.25)
            var p = Path()
            p.move(to: head)
            p.addLine(to: tail)
            let alpha = sin(ph * .pi) * agitation * 0.8
            let col = (i % 3 == 0) ? Color(hex: 0x9CD9FF, alpha: alpha) : Color(hex: 0xFFDFB0, alpha: alpha)
            context.stroke(p, with: .color(col), lineWidth: 1.1)
        }
    }

    if wave > 0.0 && wave < 1.0 {
        let ringR = r * (0.82 + wave * 2.1)
        let ringRect = CGRect(x: center.x - ringR, y: center.y - ringR, width: ringR * 2, height: ringR * 2)
        context.stroke(
            Path(ellipseIn: ringRect),
            with: .color(Color(hex: 0xFFEDCB, alpha: (1.0 - wave) * 0.85)),
            lineWidth: max(0.7, (1.2 - wave) * 1.6)
        )
        let glowR = r * 2.4
        let glowRect = CGRect(x: center.x - glowR, y: center.y - glowR, width: glowR * 2, height: glowR * 2)
        let grad = Gradient(colors: [
            Color.white.opacity((1.0 - wave) * 0.72),
            Color(hex: 0xFF9F51, alpha: (1.0 - wave) * 0.24),
            Color.clear
        ])
        context.fill(
            Path(ellipseIn: glowRect),
            with: .radialGradient(grad, center: center, startRadius: 0, endRadius: glowR)
        )
    }
}

/// Pure cardless floating small black hole orb — zero container box, zero border, zero text.
public struct BlackHoleOrbView: View {
    public var agitation: Double
    public var swallowProgress: Double

    public init(agitation: Double = 0.0, swallowProgress: Double = 0.0) {
        self.agitation = agitation
        self.swallowProgress = swallowProgress
    }

    public var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { timeline in
            let seconds = timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3600.0)
            Canvas { context, size in
                let center = CGPoint(x: size.width * 0.5, y: size.height * 0.5)
                let diameter = min(size.width * 0.94, size.height * 1.42)
                let p = min(1.0, max(0.0, swallowProgress))
                let wave = smoothStep((p - 0.58) / 0.42)
                let flare = min(1.25, agitation * 0.62 + smoothStep((p - 0.12) / 0.38) * (1.0 - smoothStep((p - 0.72) / 0.28)))
                drawBlackHoleCore(
                    context: &context,
                    center: center,
                    diameter: diameter,
                    seconds: seconds,
                    flare: flare,
                    wave: wave,
                    agitation: agitation,
                    sparkCount: 54
                )
            }
        }
        .background(Color.clear)
    }
}

/// Pure cardless drop portal: floating screenshot thumbnail or text slip beside a pure small black hole.
public struct BlackHoleDropView: View {
    public let photo: UIImage?
    public let text: String?
    public let mode: ShareMode
    public let holeOnRight: Bool
    public let onClose: () -> Void
    public let onSubmitImage: (UIImage, ShareMode) -> Void
    public let onSubmitText: (String, ShareMode) -> Void

    @State private var drag: CGSize = .zero
    @State private var dragging: Bool = false
    @State private var accepted: Bool = false
    @State private var swallowStart: Date? = nil
    @State private var strips: [CGImage] = []
    @State private var previewImage: UIImage? = nil

    private let width: CGFloat = 252
    private let height: CGFloat = 136
    private let stripCount = 24
    private let swallowDuration: Double = 1.32

    public init(
        photo: UIImage? = nil,
        text: String? = nil,
        mode: ShareMode = .local,
        holeOnRight: Bool = true,
        onClose: @escaping () -> Void,
        onSubmitImage: @escaping (UIImage, ShareMode) -> Void = { _, _ in },
        onSubmitText: @escaping (String, ShareMode) -> Void = { _, _ in }
    ) {
        self.photo = photo
        self.text = text
        self.mode = mode
        self.holeOnRight = holeOnRight
        self.onClose = onClose
        self.onSubmitImage = onSubmitImage
        self.onSubmitText = onSubmitText
    }

    private var isText: Bool {
        photo == nil && !(text?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }

    private var center: CGPoint {
        CGPoint(x: width * (holeOnRight ? 0.735 : 0.265), y: height * 0.52)
    }

    private var dock: CGPoint {
        CGPoint(x: width * (holeOnRight ? 0.215 : 0.785), y: height * 0.52)
    }

    private var holeDiameter: CGFloat {
        min(width * 0.56, height * 1.12)
    }

    private var holeRadius: CGFloat {
        holeDiameter * 0.1676
    }

    private func cardSize(for img: UIImage) -> CGSize {
        let aspect = max(0.45, min(2.1, img.size.width / max(1, img.size.height)))
        let maxW = width * 0.30
        let maxH = height * 0.64
        if maxW / aspect <= maxH {
            return CGSize(width: maxW, height: maxW / aspect)
        } else {
            return CGSize(width: maxH * aspect, height: maxH)
        }
    }

    public var body: some View {
        let activeImg = previewImage ?? photo
        let cSize = activeImg.map(cardSize(for:)) ?? CGSize(width: 72, height: 54)
        ZStack(alignment: .topLeading) {
            TimelineView(.animation(minimumInterval: 1.0 / 60.0)) { timeline in
                let now = timeline.date
                let seconds = now.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3600.0)
                let p: Double = {
                    guard let start = swallowStart else { return 0.0 }
                    return min(1.0, max(0.0, now.timeIntervalSince(start) / swallowDuration))
                }()
                Canvas { context, _ in
                    let origin = CGPoint(x: dock.x + drag.width, y: dock.y + drag.height)
                    let dist = hypot(origin.x - center.x, origin.y - center.y)
                    let approach = (drag == .zero) ? 0.0 : smoothStep(1.45 - dist / max(1.0, holeRadius * 2.2))
                    let flare = smoothStep((p - 0.35) / 0.42) * (1.0 - smoothStep((p - 0.77) / 0.23)) + 0.28 * approach * (1.0 - p)
                    let wave = smoothStep((p - 0.72) / 0.28)

                    drawBlackHoleCore(
                        context: &context,
                        center: center,
                        diameter: holeDiameter,
                        seconds: seconds + p * 0.92,
                        flare: flare,
                        wave: wave,
                        agitation: approach,
                        sparkCount: 88
                    )

                    let cache = HorizonTextureCache.shared
                    // Drifting gravitational dust wisps from fragment toward black hole
                    if p == 0.0 {
                        let spanX = center.x - origin.x
                        let spanY = center.y - origin.y
                        let spanLen = max(1.0, hypot(spanX, spanY))
                        let perpX = -spanY / spanLen
                        let perpY = spanX / spanLen
                        for i in 0..<14 {
                            let u = (seconds * (0.55 + 0.35 * cache.samples[i + 800]) + cache.samples[i + 820]).truncatingRemainder(dividingBy: 1.0)
                            let arc = sin(u * .pi) * (cache.samples[i + 840] - 0.5) * holeRadius * 1.15
                            let pt = CGPoint(
                                x: origin.x + spanX * (0.22 + u * 0.60) + perpX * arc,
                                y: origin.y + spanY * (0.22 + u * 0.60) + perpY * arc
                            )
                            let uPrev = max(0.0, u - 0.07)
                            let prev = CGPoint(
                                x: origin.x + spanX * (0.22 + uPrev * 0.60) + perpX * arc * 0.92,
                                y: origin.y + spanY * (0.22 + uPrev * 0.60) + perpY * arc * 0.92
                            )
                            var path = Path()
                            path.move(to: prev)
                            path.addLine(to: pt)
                            let alpha = sin(u * .pi) * (0.34 + 0.45 * approach)
                            let col = (isText && i % 2 == 0) ? Color(hex: 0x9AD8FF, alpha: alpha) : Color(hex: 0xFFDBA6, alpha: alpha)
                            context.stroke(path, with: .color(col), lineWidth: 1.3)
                        }
                    }

                    // Fragment rendering: crisp preview when idle/dragging, differential twisted strips during swallow
                    if p < 0.85, let img = activeImg {
                        if p < 0.06 {
                            let rect = CGRect(
                                x: origin.x - cSize.width / 2,
                                y: origin.y - cSize.height / 2,
                                width: cSize.width,
                                height: cSize.height
                            )
                            let corner: CGFloat = isText ? 10 : 8
                            let shadowRect = rect.offsetBy(dx: 0, dy: 3)
                            context.fill(
                                Path(roundedRect: shadowRect, cornerRadius: corner),
                                with: .color(Color(hex: 0x040816, alpha: 0.38))
                            )
                            context.drawLayer { clipLayer in
                                clipLayer.clip(to: Path(roundedRect: rect, cornerRadius: corner))
                                clipLayer.draw(Image(uiImage: img), in: rect)
                            }
                            if !isText {
                                context.stroke(
                                    Path(roundedRect: rect, cornerRadius: corner),
                                    with: .color(Color(hex: 0xCBE2FF, alpha: 0.82)),
                                    lineWidth: 1.2
                                )
                            }
                        } else if !strips.isEmpty {
                            let spinSign = holeOnRight ? 1.0 : -1.0
                            let stripH = cSize.height / CGFloat(strips.count)
                            for row in 0..<strips.count {
                                let v = Double(row) / Double(max(1, strips.count - 1))
                                let fall = smoothStep((p - 0.06 - v * 0.24) / 0.53)
                                let alpha = 1.0 - smoothStep((fall - 0.55) / 0.38)
                                if alpha <= 0.01 { continue }
                                let twist = spinSign * fall * (1.25 + 3.05 * fall)
                                let scale = pow(max(0.0, 1.0 - fall), 1.14)
                                let midX = origin.x - center.x
                                let midY = origin.y - center.y + (v - 0.5) * cSize.height
                                let distance = hypot(midX, midY)
                                let orbit = distance * pow(scale, 1.42) + holeRadius * 0.61 * sin(fall * .pi)
                                let phase = atan2(midY, midX) + twist
                                let sx = center.x + orbit * cos(phase)
                                let sy = center.y + orbit * sin(phase) * (1.0 - 0.48 * sin(fall * .pi))
                                let roll = twist + spinSign * 0.62 * sin(fall * .pi)
                                let drawW = max(1.0, cSize.width * scale)
                                let drawH = max(1.5, stripH * (1.0 + 0.55 * sin(fall * .pi)) * max(0.25, scale))

                                context.drawLayer { stripLayer in
                                    stripLayer.opacity = alpha * (1.0 - smoothStep((p - 0.62) / 0.22))
                                    stripLayer.translateBy(x: sx, y: sy)
                                    stripLayer.rotate(by: .radians(roll))
                                    let dst = CGRect(x: -drawW / 2, y: -drawH / 2, width: drawW, height: drawH)
                                    stripLayer.draw(Image(decorative: strips[row], scale: 1.0), in: dst)
                                    if fall > 0.2 {
                                        stripLayer.fill(
                                            Path(dst),
                                            with: .color(Color(hex: 0xFFB968, alpha: min(0.65, fall * 0.55)))
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // Swirling capture sparks during swallow
                    if p > 0.13 && p < 0.96 {
                        for i in 0..<180 {
                            let age = (p - 0.13 - 0.54 * cache.samples[i]) / 0.29
                            if age < 0.0 || age > 1.0 { continue }
                            let a = 1.565 + cache.samples[i + 180] * 0.84 + age * age * 6.8 + cache.samples[i + 360] * p * 3.2
                            let d = holeRadius * (0.08 + (1.0 - age) * (1.12 + cache.samples[i + 540] * 1.24))
                            let head = CGPoint(
                                x: center.x + cos(a) * d,
                                y: center.y + sin(a) * (0.56 + 0.36 * cache.samples[i + 720]) * d
                            )
                            let tail = CGPoint(
                                x: head.x + sin(a) * holeRadius * (0.02 + age * 0.19),
                                y: head.y - cos(a) * 0.62 * holeRadius * (0.02 + age * 0.19)
                            )
                            var path = Path()
                            path.move(to: head)
                            path.addLine(to: tail)
                            let alpha = sin(age * .pi)
                            let col = (i % 3 == 0) ? Color(hex: 0x97D7FF, alpha: alpha) : Color(hex: 0xFFDFB0, alpha: alpha)
                            context.stroke(path, with: .color(col), lineWidth: 0.7 + cache.samples[i + 900] * 1.1)
                        }
                    }
                }
            }
            .frame(width: width, height: height)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 2)
                    .onChanged { value in
                        guard !accepted else { return }
                        if !dragging {
                            let nearX = abs(value.startLocation.x - dock.x) < max(cSize.width * 0.75, width * 0.22)
                            let nearY = abs(value.startLocation.y - dock.y) < max(cSize.height * 0.75, height * 0.45)
                            dragging = nearX && nearY
                        }
                        if dragging {
                            drag = value.translation
                        }
                    }
                    .onEnded { value in
                        guard !accepted else { return }
                        if dragging {
                            let finalPos = CGPoint(x: dock.x + value.translation.width, y: dock.y + value.translation.height)
                            let dist = hypot(finalPos.x - center.x, finalPos.y - center.y)
                            if dist < holeRadius * 2.15 {
                                triggerSwallow()
                            } else {
                                withAnimation(.spring(response: 0.32, dampingFraction: 0.72)) {
                                    drag = .zero
                                }
                            }
                        }
                        dragging = false
                    }
            )
            .accessibilityLabel(isText ? "将文字片段拖入小黑洞，交给时屿助手" : "将截图拖入小黑洞，交给时屿助手")
            .accessibilityAction(named: "送入黑洞") {
                if !accepted { triggerSwallow() }
            }

            // Minimal circular close pip tucked on the corner of the floating fragment (no card chrome)
            if !dragging && !accepted {
                let pipX = dock.x + (holeOnRight ? -cSize.width / 2 : cSize.width / 2) - 11
                let pipY = dock.y - cSize.height / 2 - 11
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundColor(Color(hex: 0xDDE7FF))
                        .frame(width: 22, height: 22)
                        .background(Color(hex: 0x080E20, alpha: 0.72))
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .offset(x: pipX, y: pipY)
                .accessibilityLabel(isText ? "忽略文字" : "忽略截图")
            }
        }
        .frame(width: width, height: height)
        .background(Color.clear)
        .onAppear { prepareVisual() }
        .onChange(of: text) { _ in prepareVisual() }
    }

    private func prepareVisual() {
        let img: UIImage?
        if let photo {
            img = photo
        } else if let text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            img = renderTextSlipUIImage(raw: text)
        } else {
            img = nil
        }
        previewImage = img
        guard let cg = img?.cgImage else {
            strips = []
            return
        }
        let sh = max(1, cg.height / stripCount)
        var out: [CGImage] = []
        out.reserveCapacity(stripCount)
        for row in 0..<stripCount {
            let y = row * sh
            let h = (row == stripCount - 1) ? max(1, cg.height - y) : sh
            if let slice = cg.cropping(to: CGRect(x: 0, y: y, width: cg.width, height: h)) {
                out.append(slice)
            }
        }
        strips = out
    }

    private func triggerSwallow() {
        accepted = true
        UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        swallowStart = Date()
        DispatchQueue.main.asyncAfter(deadline: .now() + swallowDuration) {
            if isText, let text {
                onSubmitText(text, mode == .image ? .ocr : mode)
            } else if let photo {
                onSubmitImage(photo, mode)
            }
        }
    }
}
