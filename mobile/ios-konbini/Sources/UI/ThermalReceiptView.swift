import SwiftUI
import UIKit

public struct ThermalReceiptView: View {
    public let receipt: ThermalReceipt
    public let animatePrint: Bool
    public let tearable: Bool
    public var onTearArchive: (() -> Void)?
    public var onTagClick: (String) -> Void
    public let feedback: KonbiniFeedbackEngine

    @State private var revealedSteps: Int = 0
    @State private var cardSize: CGSize = CGSize(width: 340, height: 380)
    @State private var snapshotImage: CGImage? = nil

    @State private var engine = PaperTearEngine(widthPt: 340, heightPt: 380)
    @State private var isTearEngaged: Bool = false
    @State private var lastDragTime: TimeInterval = 0
    @State private var animTask: Task<Void, Never>? = nil
    @State private var animRunning: Bool = false
    @State private var renderTick: Int = 0
    @State private var archiveTriggered: Bool = false
    @State private var perfTracker = TearPerforationTracker(stepPt: 0.09, snapThresholdPt: 0.94)

    private var totalSteps: Int { receipt.lines.count + 2 }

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
        let _ = renderTick
        let activeFrame: TearRenderFrame? = {
            guard tearable, snapshotImage != nil else { return nil }
            let f = engine.buildRenderFrame()
            return f.hasActiveTear ? f : nil
        }()

        let padX: CGFloat = 170
        let padTop: CGFloat = 40
        let padBottom: CGFloat = 220

        // 1. Crisp native SwiftUI receipt defines exact stable layout bounds (zero jump!)
        receiptCardContent(interactive: activeFrame == nil)
            .opacity(activeFrame != nil ? 0.0 : 1.0)
            .background(
                GeometryReader { geo in
                    Color.clear
                        .onAppear {
                            if geo.size.width > 10 && geo.size.height > 10 {
                                cardSize = geo.size
                                engine.resize(w: Float(geo.size.width), h: Float(geo.size.height))
                            }
                        }
                        .onChange(of: geo.size) { newSize in
                            if newSize.width > 10 && newSize.height > 10 {
                                cardSize = newSize
                                engine.resize(w: Float(newSize.width), h: Float(newSize.height))
                                renderTick &+= 1
                                if revealedSteps >= totalSteps {
                                    captureSnapshot(width: newSize.width)
                                }
                            }
                        }
                }
            )
            // 2. Overflow-safe Metal 3D Polygon-Fracture Renderer + Fiber Dust Overlay
            .overlay(alignment: .top) {
                if let frame = activeFrame, let img = snapshotImage {
                    ZStack(alignment: .top) {
                        PaperMeshMetalView(
                            cgImage: img,
                            frame: frame,
                            padX: padX,
                            padTop: padTop
                        )
                        .frame(
                            width: cardSize.width + padX * 2,
                            height: cardSize.height + padTop + padBottom
                        )
                        .offset(x: 0, y: -padTop)

                        if !frame.dustPoints.isEmpty {
                            Canvas { ctx, _ in
                                for dust in frame.dustPoints {
                                    ctx.fill(
                                        Path(CGRect(x: CGFloat(dust.x), y: CGFloat(dust.y), width: 2.8, height: 2.8)),
                                        with: .color(Color(hex: 0xFFFDF7, alpha: Double(dust.alpha)))
                                    )
                                }
                            }
                            .frame(width: cardSize.width, height: cardSize.height)
                        }

                        if engine.isTearing && frame.ripProgress > 0.05 {
                            let pct = min(99, max(1, Int(frame.ripProgress * 100)))
                            Text("✂ 撕裂 \(pct)%")
                                .font(.system(size: 10.5, weight: .heavy, design: .monospaced))
                                .foregroundColor(KonbiniColors.warmLamp)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(KonbiniColors.lcdBg.opacity(0.90))
                                .overlay(Rectangle().stroke(KonbiniColors.shelfWarmGlow, lineWidth: 1.5))
                                .padding(.top, 6)
                        }
                    }
                    .allowsHitTesting(false)
                }
            }
            .zIndex(activeFrame != nil ? 12 : 0)
            .simultaneousGesture(
                DragGesture(minimumDistance: 8, coordinateSpace: .local)
                    .onChanged { value in
                        guard tearable, onTearArchive != nil, !archiveTriggered, !engine.isDetachedFalling else { return }
                        let w = max(cardSize.width, 160)
                        let h = max(cardSize.height, 160)
                        let start = value.startLocation
                        let cur = value.location
                        let dx = cur.x - start.x
                        let dy = cur.y - start.y

                        if !isTearEngaged {
                            let nearEdge = start.x < w * 0.24 ||
                                start.x > w * 0.76 ||
                                start.y < h * 0.26 ||
                                engine.hasPartialSlit
                            let horizontalOrDiag = abs(dx) >= abs(dy) * 0.72
                            guard nearEdge || horizontalOrDiag else { return }

                            isTearEngaged = true
                            perfTracker.reset()
                            lastDragTime = CACurrentMediaTime()
                            if snapshotImage == nil {
                                captureSnapshot(width: cardSize.width)
                            }
                            engine.beginTear(localX: Float(start.x), localY: Float(start.y))
                            feedback.paperFlex(strength: 0.45)
                            startAnimLoop()
                        }

                        let now = CACurrentMediaTime()
                        let dt = Float(min(0.05, max(0.004, now - lastDragTime)))
                        lastDragTime = now

                        let fb = engine.updateTear(localX: Float(cur.x), localY: Float(cur.y), dtSec: dt)
                        renderTick &+= 1

                        if fb.splitCompleted {
                            feedback.tearSnap()
                            isTearEngaged = false
                            startAnimLoop()
                            return
                        }
                        if fb.snapIntensity > 0.04 {
                            feedback.tearFiberAudio(intensity: fb.snapIntensity)
                        }
                        let prog = Double(engine.buildRenderFrame().ripProgress)
                        switch perfTracker.onDrag(absOffsetPt: prog) {
                        case .fiberTick: feedback.tearFiber()
                        case .snapReady: feedback.haptic(.scanBeep)
                        case .none: break
                        }
                    }
                    .onEnded { _ in
                        guard isTearEngaged else { return }
                        isTearEngaged = false
                        guard tearable, onTearArchive != nil, !engine.isDetachedFalling else { return }
                        let didBake = engine.releaseTear()
                        if didBake {
                            feedback.paperFlex(strength: 0.85)
                            feedback.haptic(.keyClick)
                        } else {
                            feedback.paperFlex(strength: 0.45)
                        }
                        startAnimLoop()
                        renderTick &+= 1
                    }
            )
            .task(id: "\(receipt.receiptId)_\(animatePrint)") {
                archiveTriggered = false
                engine.resetToFreshPaper()
                if !animatePrint {
                    revealedSteps = totalSteps
                    try? await Task.sleep(nanoseconds: 40_000_000)
                    captureSnapshot(width: cardSize.width)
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
                try? await Task.sleep(nanoseconds: 40_000_000)
                captureSnapshot(width: cardSize.width)
            }
            .onDisappear {
                animTask?.cancel()
                animRunning = false
            }
    }

    @MainActor
    private func captureSnapshot(width: CGFloat) {
        guard width > 40 else { return }
        let renderView = receiptCardContent(interactive: false)
            .frame(width: width)
        let renderer = ImageRenderer(content: renderView)
        renderer.scale = min(UIScreen.main.scale, 2.0)
        if let cg = renderer.cgImage {
            snapshotImage = cg
        }
    }

    private func startAnimLoop() {
        guard !animRunning else { return }
        animRunning = true
        animTask?.cancel()
        animTask = Task { @MainActor in
            var prevTime = CACurrentMediaTime()
            while !Task.isCancelled && animRunning {
                try? await Task.sleep(nanoseconds: 14_000_000)
                if Task.isCancelled { break }
                let now = CACurrentMediaTime()
                let dt = Float(min(0.05, max(0.004, now - prevTime)))
                prevTime = now

                engine.stepAnimation(dtSec: dt)
                renderTick &+= 1

                if engine.isFinished && !archiveTriggered {
                    archiveTriggered = true
                    animRunning = false
                    onTearArchive?()
                    break
                }
                if !engine.isTearing && !engine.isDetachedFalling {
                    let frame = engine.buildRenderFrame()
                    if (!frame.hasActiveTear && frame.dustPoints.isEmpty) ||
                        (engine.hasPartialSlit && frame.dustPoints.isEmpty) {
                        animRunning = false
                        break
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func receiptCardContent(interactive: Bool) -> some View {
        VStack(spacing: 0) {
            SerratedPaperEdgeView(isTop: true)

            VStack(alignment: .leading, spacing: 0) {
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
                                guard interactive else { return }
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
                        guard interactive else { return }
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
                            Text("◀ 按住任意边缘撕扯翻卷 ▶")
                                .font(.system(size: 10, design: .monospaced))
                                .foregroundColor(KonbiniColors.inkSub)
                            Spacer()
                            Button {
                                guard interactive, !archiveTriggered else { return }
                                if snapshotImage == nil {
                                    captureSnapshot(width: cardSize.width)
                                }
                                Task { @MainActor in
                                    let w = Float(max(cardSize.width, 300))
                                    let h = Float(max(cardSize.height, 300))
                                    engine.resetToFreshPaper()
                                    engine.beginTear(localX: 4, localY: h * 0.10)
                                    feedback.paperFlex(strength: 0.6)
                                    startAnimLoop()
                                    for step in 1...16 {
                                        let t = Float(step) / 16.0
                                        let fb = engine.updateTear(
                                            localX: w * (0.04 + 1.05 * t),
                                            localY: h * (0.10 + 0.06 * t),
                                            dtSec: 0.016
                                        )
                                        renderTick &+= 1
                                        if fb.snapIntensity > 0.05 {
                                            feedback.tearFiberAudio(intensity: fb.snapIntensity)
                                        }
                                        if step % 4 == 0 { feedback.tearFiber() }
                                        if fb.splitCompleted {
                                            feedback.tearSnap()
                                            break
                                        }
                                        try? await Task.sleep(nanoseconds: 16_000_000)
                                    }
                                    if !engine.isDetachedFalling && !engine.isFinished {
                                        engine.releaseTear()
                                        archiveTriggered = true
                                        onTearArchive?()
                                    }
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
            .background(KonbiniColors.paperCream)
            .overlay(Rectangle().stroke(KonbiniColors.paperEdge, lineWidth: 1))

            SerratedPaperEdgeView(isTop: false)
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

    var body: some View {
        Canvas { ctx, size in
            let teeth = max(10, Int(size.width / 10))
            let tw = size.width / CGFloat(teeth)
            var path = Path()
            if isTop {
                path.move(to: CGPoint(x: 0, y: size.height))
                for i in 0..<teeth {
                    let x0 = CGFloat(i) * tw
                    path.addLine(to: CGPoint(x: x0 + tw * 0.5, y: 0))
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
