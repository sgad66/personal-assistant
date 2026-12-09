import SwiftUI

public struct ThermalReceiptView: View {
    public let receipt: ThermalReceipt
    public let animatePrint: Bool
    public let tearable: Bool
    public var onTearArchive: (() -> Void)?
    public var onTagClick: (String) -> Void
    public let feedback: KonbiniFeedbackEngine

    @State private var revealedSteps: Int = 0
    @State private var dragX: Double = 0
    @State private var tearingOut: Bool = false
    @State private var stubOpacity: Double = 1.0
    @State private var cardWidth: Double = 340.0
    @State private var isHorizontalTear: Bool = false
    @State private var perfTracker = TearPerforationTracker(stepPt: 18, snapThresholdPt: 130)

    private var totalSteps: Int { receipt.lines.count + 2 }
    private var snapThreshold: Double { max(115.0, cardWidth * 0.36) }

    private var pose: PaperTearPose {
        PaperTearPhysics.computePose(dragX: dragX, snapThreshold: snapThreshold, detached: tearingOut)
    }

    private var barcodeBars: [Int] {
        ReceiptFormatter.encodeBarcodeModules(receipt.barcodeCode)
    }

    private var formattedTimestamp: String {
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        df.dateFormat = "yyyy-MM-dd HH:mm"
        return df.string(from: Date(timeIntervalSince1970: TimeInterval(receipt.createdAt) / 1000.0))
    }

    public init(
        receipt: ThermalReceipt,
        animatePrint: Bool,
        tearable: Bool,
        feedback: KonbiniFeedbackEngine,
        onTearArchive: (() -> Void)? = nil,
        onTagClick: @escaping (String) -> Void
    ) {
        self.receipt = receipt
        self.animatePrint = animatePrint
        self.tearable = tearable
        self.feedback = feedback
        self.onTearArchive = onTearArchive
        self.onTagClick = onTagClick
    }

    public var body: some View {
        let currentPose = pose
        let hinge = UnitPoint(x: currentPose.hingePivotX, y: 0)

        ZStack(alignment: .top) {
            // Layer 1: Anchored top cutter stub clamped in slot while ripping
            if tearable && (currentPose.progress > 0.01 || tearingOut) {
                AnchoredCutterStubView(pose: currentPose)
                    .opacity(stubOpacity)
            }

            // Layer 2 & 3: 3D perspective-curled thermal paper sheet + matched lifted cast shadow behind it
            ZStack {
                VStack(spacing: 0) {
                    SerratedPaperEdgeView(isTop: true, pose: currentPose, isDetached: tearingOut)

                    receiptBodyContent(pose: currentPose)
                        .background(KonbiniColors.paperCream)
                        .overlay(Rectangle().stroke(KonbiniColors.paperEdge, lineWidth: 1))

                    SerratedPaperEdgeView(isTop: false, pose: PaperTearPose(), isDetached: false)
                }

                // Cylindrical bend lighting + lifted edge rim + rolled-back underside corner flap
                if currentPose.curlIntensity > 0.02 {
                    PaperCurlOverlayView(pose: currentPose)
                        .allowsHitTesting(false)
                }
            }
            .rotation3DEffect(.degrees(currentPose.rotationX), axis: (x: 1, y: 0, z: 0), anchor: hinge, perspective: 0.46)
            .rotation3DEffect(.degrees(currentPose.rotationY), axis: (x: 0, y: 1, z: 0), anchor: hinge, perspective: 0.46)
            .rotationEffect(.degrees(currentPose.rotationZ), anchor: hinge)
            .offset(x: currentPose.translationX, y: currentPose.translationY)
            .opacity(tearingOut ? max(0.12, 1.0 - (abs(dragX) - snapThreshold) / (cardWidth * 1.15)) : 1.0)
            .background(
                Group {
                    if currentPose.curlIntensity > 0.02 {
                        Rectangle()
                            .fill(Color(hex: 0x040711))
                            .padding(.horizontal, 4)
                            .padding(.vertical, 6)
                            .rotation3DEffect(.degrees(currentPose.rotationX * 0.65), axis: (x: 1, y: 0, z: 0), anchor: hinge, perspective: 0.45)
                            .rotation3DEffect(.degrees(currentPose.rotationY * 0.72), axis: (x: 0, y: 1, z: 0), anchor: hinge, perspective: 0.45)
                            .rotationEffect(.degrees(currentPose.rotationZ * 0.92), anchor: hinge)
                            .offset(
                                x: currentPose.translationX + currentPose.direction * (currentPose.shadowElevation * 0.45),
                                y: currentPose.translationY + currentPose.shadowElevation * 0.85
                            )
                            .opacity(min(0.55, currentPose.curlIntensity * 0.52) * max(0, 1.0 - abs(dragX) / (cardWidth * 1.55)))
                    }
                }
            )
        }
        .background(
            GeometryReader { geo in
                Color.clear.onAppear {
                    if geo.size.width > 0 {
                        cardWidth = Double(geo.size.width)
                        perfTracker = TearPerforationTracker(stepPt: 18, snapThresholdPt: max(115, cardWidth * 0.36))
                    }
                }
            }
        )
        .simultaneousGesture(
            DragGesture(minimumDistance: 12)
                .onChanged { value in
                    guard tearable, onTearArchive != nil, !tearingOut else { return }
                    let dx = Double(value.translation.width)
                    let dy = Double(value.translation.height)
                    if !isHorizontalTear {
                        if abs(dx) > abs(dy) * 1.15 && abs(dx) > 12 {
                            isHorizontalTear = true
                        } else {
                            return
                        }
                    }
                    dragX = dx
                    switch perfTracker.onDrag(absOffsetPt: abs(dx)) {
                    case .fiberTick: feedback.tearFiber()
                    case .snapReady: feedback.haptic(.scanBeep)
                    case .none: break
                    }
                }
                .onEnded { value in
                    guard isHorizontalTear else { return }
                    isHorizontalTear = false
                    guard tearable, onTearArchive != nil, !tearingOut else { return }
                    let dx = Double(value.translation.width)
                    if abs(dx) >= snapThreshold {
                        triggerDetachedFlutter(direction: dx >= 0 ? 1.0 : -1.0)
                    } else {
                        perfTracker.reset()
                        withAnimation(.interpolatingSpring(stiffness: 220, damping: 18)) {
                            dragX = 0
                        }
                    }
                }
        )
        .task(id: "\(receipt.receiptId)_\(animatePrint)") {
            if !animatePrint {
                revealedSteps = totalSteps
                return
            }
            revealedSteps = 1
            feedback.printerStep()
            for step in 2...totalSteps {
                try? await Task.sleep(nanoseconds: 105_000_000)
                if Task.isCancelled { return }
                revealedSteps = step
                feedback.printerStep()
            }
            try? await Task.sleep(nanoseconds: 60_000_000)
            feedback.haptic(.printComplete)
        }
    }

    @ViewBuilder
    private func receiptBodyContent(pose: PaperTearPose) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if tearable && pose.progress > 0.05 {
                let ready = pose.progress >= 1.0
                HStack {
                    Text(ready ? "✂ 松手撕断小票并归档！" : "✂ 沿齿孔撕开 (\(min(99, Int(pose.progress * 100)))%)")
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundColor(ready ? .white : KonbiniColors.inkCharcoal)
                    Spacer()
                    Text(pose.direction >= 0 ? ">>>" : "<<<")
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundColor(ready ? .white : KonbiniColors.stampCoral)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(ready ? KonbiniColors.stampCoral : KonbiniColors.paperEdge)
                .padding(.bottom, 8)
            }

            if revealedSteps >= 1 {
                HStack {
                    Text("★ 深夜便利店 · 24H ★")
                        .font(.system(size: 13, weight: .heavy, design: .monospaced))
                        .foregroundColor(KonbiniColors.inkCharcoal)
                    Spacer()
                    Text(String(format: "NO.%04d", max(1, receipt.serialNo)))
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundColor(KonbiniColors.stampCoral)
                }

                HStack {
                    Text(formattedTimestamp)
                    Spacer()
                    Text(receipt.weatherStamp)
                }
                .font(.system(size: 10.5, design: .monospaced))
                .foregroundColor(KonbiniColors.inkSub)
                .padding(.top, 3)

                ReceiptDashedRuleView().padding(.vertical, 6)

                HStack(alignment: .top, spacing: 8) {
                    Text("[\(receipt.category.label)] \(receipt.inputText)")
                        .font(.system(size: 12, weight: .bold, design: .monospaced))
                        .foregroundColor(KonbiniColors.inkCharcoal)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    Text(receipt.syncedToPc ? "PC同步" : (receipt.pendingSync ? "待同步" : "本机"))
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundColor(receipt.syncedToPc ? Color(hex: 0x1F7A4C) : KonbiniColors.inkSub)
                }

                ReceiptDashedRuleView().padding(.vertical, 7)
            }

            let visibleCount = max(0, min(receipt.lines.count, revealedSteps - 1))
            ForEach(0..<visibleCount, id: \.self) { idx in
                let item = receipt.lines[idx]
                HStack(alignment: .top, spacing: 6) {
                    Text(String(format: "%02d", item.index))
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundColor(KonbiniColors.inkSub)
                        .frame(width: 22, alignment: .leading)
                    Text(item.text)
                        .font(.system(size: 12.5, design: .monospaced))
                        .foregroundColor(KonbiniColors.inkCharcoal)
                        .lineSpacing(3)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    if !item.badge.isEmpty {
                        Text(item.badge)
                            .font(.system(size: 10, weight: .bold, design: .monospaced))
                            .foregroundColor(item.badge == "日程" ? KonbiniColors.stampCoral : KonbiniColors.inkSub)
                            .padding(.horizontal, 4)
                            .padding(.vertical, 1)
                            .overlay(Rectangle().stroke(KonbiniColors.paperRule, lineWidth: 1))
                    }
                }
                .padding(.vertical, 3)
            }

            if revealedSteps < totalSteps {
                Text("▪ 正在热敏出纸...")
                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                    .foregroundColor(KonbiniColors.stampCoral)
                    .padding(.top, 4)
            }

            if revealedSteps >= totalSteps {
                ReceiptDashedRuleView().padding(.vertical, 8)

                HStack {
                    Text("来源: \(receipt.sourceLabel)")
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundColor(KonbiniColors.inkSub)
                        .lineLimit(1)
                    Spacer()
                    if receipt.relatedEventId != nil {
                        Text("【已写入日程】")
                            .font(.system(size: 10.5, weight: .heavy, design: .monospaced))
                            .foregroundColor(KonbiniColors.stampCoral)
                    }
                }
                .padding(.bottom, 8)

                KonbiniFlowLayout(spacing: 6, rowSpacing: 5) {
                    ForEach(receipt.tags, id: \.self) { tag in
                        Button {
                            feedback.keyClick()
                            onTagClick(tag)
                        } label: {
                            Text("#\(tag)")
                                .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                                .foregroundColor(KonbiniColors.inkCharcoal)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(KonbiniColors.paperEdge)
                                .overlay(Rectangle().stroke(KonbiniColors.paperRule, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.bottom, 10)

                Button {
                    feedback.keyClick()
                    onTagClick(receipt.tags.first ?? receipt.barcodeCode)
                } label: {
                    VStack(spacing: 3) {
                        PixelBarcodeView(modules: barcodeBars)
                            .frame(height: 34)
                            .padding(.horizontal, 22)
                        Text(receipt.barcodeCode)
                            .font(.system(size: 10, design: .monospaced))
                            .tracking(1.6)
                            .foregroundColor(KonbiniColors.inkSub)
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.plain)

                if tearable, onTearArchive != nil {
                    HStack {
                        Text("◀ 立体滑撕小票归档 ▶")
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundColor(KonbiniColors.inkSub)
                        Spacer()
                        Button {
                            guard !tearingOut else { return }
                            Task { @MainActor in
                                feedback.tearFiber()
                                withAnimation(.easeOut(duration: 0.09)) {
                                    dragX = snapThreshold * 0.56
                                }
                                try? await Task.sleep(nanoseconds: 95_000_000)
                                feedback.tearFiber()
                                withAnimation(.easeOut(duration: 0.09)) {
                                    dragX = snapThreshold * 1.06
                                }
                                try? await Task.sleep(nanoseconds: 95_000_000)
                                triggerDetachedFlutter(direction: 1.0)
                            }
                        } label: {
                            Text("✂ 撕下")
                                .font(.system(size: 11, weight: .heavy, design: .monospaced))
                                .foregroundColor(KonbiniColors.stampCoral)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .overlay(Rectangle().stroke(KonbiniColors.stampCoral, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.top, 8)
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func triggerDetachedFlutter(direction: Double) {
        guard !tearingOut, let onTearArchive else { return }
        tearingOut = true
        feedback.tearSnap()
        withAnimation(.easeOut(duration: 0.22)) {
            stubOpacity = 0
        }
        withAnimation(.easeInOut(duration: 0.28)) {
            dragX = direction * (cardWidth * 1.38)
        }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 290_000_000)
            onTearArchive()
        }
    }
}

private struct AnchoredCutterStubView: View {
    let pose: PaperTearPose

    var body: some View {
        Canvas { ctx, size in
            let w = size.width
            let stubH: CGFloat = 11
            let ripLen = w * CGFloat(min(1, max(0, pose.progress)))
            let ripFromLeft = pose.direction >= 0

            if ripLen > 2 {
                let gapX = ripFromLeft ? 0 : (w - ripLen)
                ctx.fill(
                    Path(CGRect(x: gapX, y: stubH - 2, width: ripLen, height: size.height - stubH + 2)),
                    with: .color(Color(hex: 0x070B16, alpha: 0.72))
                )
            }

            let teeth = max(10, Int(w / 10))
            let tw = w / CGFloat(teeth)
            var path = Path()
            path.move(to: CGPoint(x: 0, y: 4))
            for i in 0..<teeth {
                let x0 = CGFloat(i) * tw
                path.addLine(to: CGPoint(x: x0 + tw * 0.5, y: 0))
                path.addLine(to: CGPoint(x: x0 + tw, y: 4))
            }
            path.addLine(to: CGPoint(x: w, y: stubH))
            for i in stride(from: teeth, through: 0, by: -1) {
                let x = CGFloat(i) * tw
                let ripped = ripFromLeft ? (x <= ripLen) : (x >= w - ripLen)
                let jag: CGFloat = ripped ? CGFloat((i * 17) % 5 - 2) * 1.4 : 0
                path.addLine(to: CGPoint(x: x, y: stubH + jag))
            }
            path.closeSubpath()
            ctx.fill(path, with: .color(KonbiniColors.paperEdge))

            if pose.progress > 0.04 && pose.progress < 0.98 {
                let tipX = ripFromLeft ? ripLen : (w - ripLen)
                for p in 0..<5 {
                    let seed = Double(p) * 1.37 + pose.progress * 18.0
                    let dx = CGFloat(sin(seed) * 11.0) + (ripFromLeft ? -CGFloat(p) * 2.5 : CGFloat(p) * 2.5)
                    let dy = stubH + 2 + CGFloat((p * 7) % 8)
                    let px = min(w - 5, max(2, tipX + dx))
                    ctx.fill(
                        Path(CGRect(x: px, y: dy, width: 3, height: 3)),
                        with: .color(KonbiniColors.paperCream.opacity(0.9 - Double(p) * 0.14))
                    )
                }
            }
        }
        .frame(height: 22)
    }
}

private struct PaperCurlOverlayView: View {
    let pose: PaperTearPose

    var body: some View {
        Canvas { ctx, size in
            let w = size.width
            let h = size.height
            let intensity = min(1, max(0, pose.curlIntensity))
            let ripFromLeft = pose.direction >= 0

            // 1. Cylindrical bend lighting across diagonal fold ridge
            let start = ripFromLeft ? CGPoint(x: 0, y: 0) : CGPoint(x: w, y: 0)
            let end = ripFromLeft ? CGPoint(x: w, y: h * 0.68) : CGPoint(x: 0, y: h * 0.68)
            let bendGrad = Gradient(stops: [
                .init(color: Color(hex: 0x2B2218, alpha: 0.20 * intensity), location: 0.00),
                .init(color: Color(hex: 0xFFFEF7, alpha: 0.44 * intensity), location: 0.18),
                .init(color: .clear, location: 0.38),
                .init(color: Color(hex: 0x3E3324, alpha: 0.15 * intensity), location: 0.70),
                .init(color: Color(hex: 0xFFFBF0, alpha: 0.22 * intensity), location: 0.88),
                .init(color: Color(hex: 0x1F1912, alpha: 0.24 * intensity), location: 1.00)
            ])
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .linearGradient(bendGrad, startPoint: start, endPoint: end))

            // 2. Rolled-back underside paper corner flap
            let curl = min(1, max(0, pose.cornerCurlSize))
            if curl > 0.08 {
                let topY: CGFloat = 7
                let flapW = min(105, max(12, w * 0.28 * CGFloat(curl)))
                let flapH = min(h * 0.38, flapW * 0.82)

                if ripFromLeft {
                    var reveal = Path()
                    reveal.move(to: CGPoint(x: 0, y: topY))
                    reveal.addLine(to: CGPoint(x: flapW, y: topY))
                    reveal.addLine(to: CGPoint(x: 0, y: topY + flapH))
                    reveal.closeSubpath()
                    ctx.fill(reveal, with: .color(Color(hex: 0x0A0E1B, alpha: 0.78)))

                    var shadow = Path()
                    shadow.move(to: CGPoint(x: flapW, y: topY))
                    shadow.addCurve(
                        to: CGPoint(x: 0, y: topY + flapH),
                        control1: CGPoint(x: flapW * 0.82, y: topY + flapH * 0.72),
                        control2: CGPoint(x: flapW * 0.42, y: topY + flapH * 1.08)
                    )
                    shadow.addLine(to: CGPoint(x: flapW * 1.12, y: topY + flapH * 1.12))
                    shadow.closeSubpath()
                    ctx.fill(
                        shadow,
                        with: .linearGradient(
                            Gradient(colors: [Color(hex: 0x231C14, alpha: 0.34 * curl), .clear]),
                            startPoint: CGPoint(x: flapW * 0.55, y: topY + flapH * 0.55),
                            endPoint: CGPoint(x: flapW * 1.1, y: topY + flapH * 1.1)
                        )
                    )

                    var flap = Path()
                    flap.move(to: CGPoint(x: flapW, y: topY))
                    flap.addLine(to: CGPoint(x: 0, y: topY + flapH))
                    flap.addCurve(
                        to: CGPoint(x: flapW, y: topY),
                        control1: CGPoint(x: flapW * 0.44, y: topY + flapH * 0.88),
                        control2: CGPoint(x: flapW * 0.82, y: topY + flapH * 0.52)
                    )
                    flap.closeSubpath()
                    ctx.fill(
                        flap,
                        with: .linearGradient(
                            Gradient(colors: [Color(hex: 0xD5C8AE), Color(hex: 0xF6EFE0), Color(hex: 0xC2B397)]),
                            startPoint: CGPoint(x: 0, y: topY + flapH),
                            endPoint: CGPoint(x: flapW, y: topY)
                        )
                    )
                    ctx.stroke(flap, with: .color(Color(hex: 0x9F9075, alpha: 0.65)), lineWidth: 1.0)
                } else {
                    var reveal = Path()
                    reveal.move(to: CGPoint(x: w, y: topY))
                    reveal.addLine(to: CGPoint(x: w - flapW, y: topY))
                    reveal.addLine(to: CGPoint(x: w, y: topY + flapH))
                    reveal.closeSubpath()
                    ctx.fill(reveal, with: .color(Color(hex: 0x0A0E1B, alpha: 0.78)))

                    var shadow = Path()
                    shadow.move(to: CGPoint(x: w - flapW, y: topY))
                    shadow.addCurve(
                        to: CGPoint(x: w, y: topY + flapH),
                        control1: CGPoint(x: w - flapW * 0.82, y: topY + flapH * 0.72),
                        control2: CGPoint(x: w - flapW * 0.42, y: topY + flapH * 1.08)
                    )
                    shadow.addLine(to: CGPoint(x: w - flapW * 1.12, y: topY + flapH * 1.12))
                    shadow.closeSubpath()
                    ctx.fill(
                        shadow,
                        with: .linearGradient(
                            Gradient(colors: [Color(hex: 0x231C14, alpha: 0.34 * curl), .clear]),
                            startPoint: CGPoint(x: w - flapW * 0.55, y: topY + flapH * 0.55),
                            endPoint: CGPoint(x: w - flapW * 1.1, y: topY + flapH * 1.1)
                        )
                    )

                    var flap = Path()
                    flap.move(to: CGPoint(x: w - flapW, y: topY))
                    flap.addLine(to: CGPoint(x: w, y: topY + flapH))
                    flap.addCurve(
                        to: CGPoint(x: w - flapW, y: topY),
                        control1: CGPoint(x: w - flapW * 0.44, y: topY + flapH * 0.88),
                        control2: CGPoint(x: w - flapW * 0.82, y: topY + flapH * 0.52)
                    )
                    flap.closeSubpath()
                    ctx.fill(
                        flap,
                        with: .linearGradient(
                            Gradient(colors: [Color(hex: 0xD5C8AE), Color(hex: 0xF6EFE0), Color(hex: 0xC2B397)]),
                            startPoint: CGPoint(x: w, y: topY + flapH),
                            endPoint: CGPoint(x: w - flapW, y: topY)
                        )
                    )
                    ctx.stroke(flap, with: .color(Color(hex: 0x9F9075, alpha: 0.65)), lineWidth: 1.0)
                }
            }
        }
    }
}

private struct ReceiptDashedRuleView: View {
    var body: some View {
        Canvas { ctx, size in
            var x: CGFloat = 0
            while x < size.width {
                ctx.fill(
                    Path(CGRect(x: x, y: 0, width: min(6, size.width - x), height: size.height)),
                    with: .color(KonbiniColors.paperRule)
                )
                x += 10
            }
        }
        .frame(height: 1.5)
    }
}

private struct SerratedPaperEdgeView: View {
    let isTop: Bool
    let pose: PaperTearPose
    let isDetached: Bool

    var body: some View {
        Canvas { ctx, size in
            let teeth = max(10, Int(size.width / 10))
            let tw = size.width / CGFloat(teeth)
            let ripLen = size.width * CGFloat(isDetached ? 1.0 : min(1, max(0, pose.progress)))
            let ripFromLeft = pose.direction >= 0
            var path = Path()

            if isTop {
                path.move(to: CGPoint(x: 0, y: size.height))
                for i in 0..<teeth {
                    let x0 = CGFloat(i) * tw
                    let midX = x0 + tw * 0.5
                    let ripped = pose.progress > 0.02 && (ripFromLeft ? midX <= ripLen : midX >= size.width - ripLen)
                    let peakY: CGFloat = ripped ? CGFloat((i * 11) % 3) * 1.1 : 0
                    path.addLine(to: CGPoint(x: midX, y: peakY))
                    path.addLine(to: CGPoint(x: x0 + tw, y: size.height))
                }
                path.closeSubpath()
            } else {
                path.move(to: .zero)
                for i in 0..<teeth {
                    let x0 = CGFloat(i) * tw
                    path.addLine(to: CGPoint(x: x0 + tw * 0.5, y: size.height))
                    path.addLine(to: CGPoint(x: x0 + tw, y: 0))
                }
                path.closeSubpath()
            }
            ctx.fill(path, with: .color(KonbiniColors.paperCream))

            if isTop && pose.progress > 0.03 && !isDetached {
                let startX = ripFromLeft ? 0 : (size.width - ripLen)
                ctx.fill(
                    Path(CGRect(x: startX, y: 0, width: ripLen, height: 2)),
                    with: .color(KonbiniColors.stampCoral.opacity(0.78))
                )
            }
        }
        .frame(height: 7)
    }
}

public struct PixelBarcodeView: View {
    public let modules: [Int]

    public var body: some View {
        Canvas { ctx, size in
            let total = max(1, modules.reduce(0, +))
            let unitW = size.width / CGFloat(total)
            var x: CGFloat = 0
            for (idx, units) in modules.enumerated() {
                let bw = CGFloat(units) * unitW
                if idx % 2 == 0 {
                    ctx.fill(
                        Path(CGRect(x: x, y: 0, width: max(1.2, bw), height: size.height)),
                        with: .color(KonbiniColors.inkCharcoal)
                    )
                }
                x += bw
            }
        }
    }
}
