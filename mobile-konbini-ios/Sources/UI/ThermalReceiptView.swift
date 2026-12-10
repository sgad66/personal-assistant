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
    @State private var cardSize: CGSize = CGSize(width: 340, height: 360)
    @State private var snapshotImage: CGImage? = nil

    // Full 2D real-world hand grab & tear physics state
    @State private var dragX: Double = 0
    @State private var dragY: Double = 0
    @State private var grabU: Double = 0.22
    @State private var grabV: Double = 0.30
    @State private var tearFromLeft: Bool = true
    @State private var isTearActive: Bool = false
    @State private var tearingOut: Bool = false
    @State private var detachProgress: Double = 0
    @State private var springTask: Task<Void, Never>? = nil
    @State private var perfTracker = TearPerforationTracker(stepPt: 0.085, snapThresholdPt: 0.96)

    private var totalSteps: Int { receipt.lines.count + 2 }
    private var isDeforming: Bool {
        tearable && (abs(dragX) > 1.2 || abs(dragY) > 1.2 || tearingOut)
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
        let activeMesh: PaperMeshResult? = isDeforming ? PaperMeshSolver.solveMesh(
            widthPt: Double(max(cardSize.width, 180)),
            heightPt: Double(max(cardSize.height, 180)),
            grabU: grabU,
            grabV: grabV,
            dragX: dragX,
            dragY: dragY,
            tearFromLeft: tearFromLeft,
            detached: tearingOut,
            detachProgress: detachProgress
        ) : nil

        let padX: CGFloat = 170
        let padTop: CGFloat = 32
        let padBottom: CGFloat = 210

        // 1. Crisp native SwiftUI receipt defines exact stable layout bounds (zero jump during tear!)
        receiptCardContent(interactive: !isDeforming)
            .opacity((isDeforming && snapshotImage != nil) ? 0.0 : 1.0)
            .background(
                GeometryReader { geo in
                    Color.clear
                        .onAppear {
                            if geo.size.width > 10 && geo.size.height > 10 {
                                cardSize = geo.size
                            }
                        }
                        .onChange(of: geo.size) { newSize in
                            if newSize.width > 10 && newSize.height > 10 {
                                cardSize = newSize
                                if revealedSteps >= totalSteps {
                                    captureSnapshot(width: newSize.width)
                                }
                            }
                        }
                }
            )
            // 2. Overflow-safe Metal 3D Curved Paper Mesh + Seamless Cutter Stub in .overlay (never shifts layout!)
            .overlay(alignment: .top) {
                if isDeforming, let mesh = activeMesh, let img = snapshotImage {
                    let fadeAlpha: Float = tearingOut ? Float(max(0.08, 1.0 - detachProgress * 0.85)) : 1.0

                    ZStack(alignment: .top) {
                        if mesh.ripFraction > 0.015 {
                            let stubFade = tearingOut ? max(0.0, 1.0 - detachProgress * 2.2) : 1.0
                            if stubFade > 0.01 {
                                SeamlessTornStubView(mesh: mesh, tearingOut: tearingOut)
                                    .frame(width: cardSize.width)
                                    .opacity(stubFade)
                            }
                        }

                        PaperMeshMetalView(
                            cgImage: img,
                            mesh: mesh,
                            fadeAlpha: fadeAlpha,
                            padX: padX,
                            padTop: padTop
                        )
                        .frame(
                            width: cardSize.width + padX * 2,
                            height: cardSize.height + padTop + padBottom
                        )
                        .offset(x: 0, y: -padTop)

                        if !tearingOut && mesh.ripFraction > 0.06 {
                            let ready = mesh.ripFraction >= 0.88
                            Text(ready ? "✂ 松手撕断归档" : "✂ 撕开 \(min(99, Int(mesh.ripFraction * 100)))%")
                                .font(.system(size: 10.5, weight: .heavy, design: .monospaced))
                                .foregroundColor(ready ? .white : KonbiniColors.warmLamp)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(ready ? KonbiniColors.stampCoral : KonbiniColors.lcdBg.opacity(0.92))
                                .overlay(Rectangle().stroke(ready ? Color.white : KonbiniColors.shelfWarmGlow, lineWidth: 1.5))
                                .padding(.top, 6)
                        }
                    }
                    .allowsHitTesting(false)
                }
            }
            .zIndex(isDeforming ? 10 : 0)
        .simultaneousGesture(
            DragGesture(minimumDistance: 10, coordinateSpace: .local)
                .onChanged { value in
                    guard tearable, onTearArchive != nil, !tearingOut else { return }
                    let w = Double(max(cardSize.width, 180))
                    let h = Double(max(cardSize.height, 180))
                    let dx = Double(value.translation.width)
                    let dy = Double(value.translation.height)
                    let startU = min(0.95, max(0.05, Double(value.startLocation.x) / w))
                    let startV = min(0.95, max(0.05, Double(value.startLocation.y) / h))

                    if !isTearActive {
                        let isHorizontalIntent = abs(dx) > abs(dy) * 0.85 && hypot(dx, dy) > 10
                        let isBottomCornerCurl = startV > 0.68 && dy < -10 && abs(dx) > 5
                        guard isHorizontalIntent || isBottomCornerCurl else { return }
                        springTask?.cancel()
                        isTearActive = true
                        grabU = startU
                        grabV = startV
                        tearFromLeft = PaperMeshSolver.resolveTearFromLeft(dragX: dx, grabU: startU)
                        perfTracker.reset()
                        if snapshotImage == nil {
                            captureSnapshot(width: cardSize.width)
                        }
                    }

                    dragX = dx
                    dragY = dy
                    let rip = PaperMeshSolver.computeRipFraction(
                        dragX: dx,
                        dragY: dy,
                        grabV: grabV,
                        widthPt: w,
                        detached: false
                    )
                    switch perfTracker.onDrag(absOffsetPt: rip) {
                    case .fiberTick: feedback.tearFiber()
                    case .snapReady: feedback.haptic(.scanBeep)
                    case .none: break
                    }
                }
                .onEnded { value in
                    guard isTearActive else { return }
                    isTearActive = false
                    guard tearable, onTearArchive != nil, !tearingOut else { return }
                    let w = Double(max(cardSize.width, 180))
                    let dx = Double(value.translation.width)
                    let dy = Double(value.translation.height)
                    let finalRip = PaperMeshSolver.computeRipFraction(
                        dragX: dx,
                        dragY: dy,
                        grabV: grabV,
                        widthPt: w,
                        detached: false
                    )
                    if finalRip >= 0.88 {
                        triggerDetachedFlutter(leftToRight: tearFromLeft)
                    } else {
                        perfTracker.reset()
                        animateSpringBack(fromX: dx, fromY: dy)
                    }
                }
        )
        .task(id: "\(receipt.receiptId)_\(animatePrint)") {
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

    private func animateSpringBack(fromX: Double, fromY: Double) {
        springTask?.cancel()
        springTask = Task { @MainActor in
            let steps = 20
            for k in 1...steps {
                if Task.isCancelled { return }
                let t = Double(k) / Double(steps)
                // Underdamped spring curve so bent paper snaps back with gentle elastic rebound
                let decay = exp(-5.2 * t) * cos(7.5 * t)
                dragX = fromX * decay
                dragY = fromY * decay
                try? await Task.sleep(nanoseconds: 14_000_000)
            }
            dragX = 0
            dragY = 0
        }
    }

    private func triggerDetachedFlutter(leftToRight: Bool) {
        guard !tearingOut, let onTearArchive else { return }
        springTask?.cancel()
        if snapshotImage == nil {
            captureSnapshot(width: cardSize.width)
        }
        tearingOut = true
        tearFromLeft = leftToRight
        feedback.tearSnap()

        let startX = dragX
        let startY = dragY
        let targetX = (leftToRight ? 1.0 : -1.0) * Double(max(cardSize.width, 300)) * 1.25
        let targetY = startY + Double(max(cardSize.height, 300)) * 0.28

        Task { @MainActor in
            let frames = 22
            for f in 1...frames {
                let t = Double(f) / Double(frames)
                let ease = 1.0 - pow(1.0 - t, 2.2)
                detachProgress = t
                dragX = startX + (targetX - startX) * ease
                dragY = startY + (targetY - startY) * ease
                try? await Task.sleep(nanoseconds: 14_000_000)
            }
            onTearArchive()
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
                            Text("◀ 任意位置拉扯弯曲撕下 ▶")
                                .font(.system(size: 10, design: .monospaced))
                                .foregroundColor(KonbiniColors.inkSub)
                            Spacer()
                            Button {
                                guard interactive, !tearingOut else { return }
                                if snapshotImage == nil {
                                    captureSnapshot(width: cardSize.width)
                                }
                                Task { @MainActor in
                                    grabU = 0.16
                                    grabV = 0.22
                                    tearFromLeft = true
                                    let w = Double(max(cardSize.width, 300))
                                    let h = Double(max(cardSize.height, 300))
                                    feedback.tearFiber()
                                    for step in 1...10 {
                                        let t = Double(step) / 10.0
                                        dragX = w * 0.56 * t
                                        dragY = h * 0.10 * t
                                        if step == 5 { feedback.tearFiber() }
                                        try? await Task.sleep(nanoseconds: 16_000_000)
                                    }
                                    triggerDetachedFlutter(leftToRight: true)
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

/// Anchored torn paper stub drawn ONLY along the already-ripped top span [0..rip] at exact y = 0,
/// so the un-torn portion of the Metal receipt stays 100% seamlessly welded to the printer slot.
private struct SeamlessTornStubView: View {
    let mesh: PaperMeshResult
    let tearingOut: Bool

    var body: some View {
        Canvas { ctx, size in
            let w = size.width
            let ripW = w * CGFloat(min(1, max(0, mesh.ripFraction)))
            guard ripW > 2 else { return }
            let startX: CGFloat = mesh.tearFromLeft ? 0 : (w - ripW)
            let endX = startX + ripW
            let toothW: CGFloat = 10
            let stubH: CGFloat = 7

            var path = Path()
            path.move(to: CGPoint(x: startX, y: 3.5))
            var x = startX
            while x < endX - 1.5 {
                let nextX = min(endX, x + toothW)
                path.addLine(to: CGPoint(x: (x + nextX) * 0.5, y: 0))
                path.addLine(to: CGPoint(x: nextX, y: 3.5))
                x = nextX
            }
            path.addLine(to: CGPoint(x: endX, y: stubH))
            var bx = endX
            var stepIdx = 0
            while bx > startX + 1.5 {
                let prevX = max(startX, bx - 7)
                let jag = CGFloat((stepIdx * 13) % 5 - 2) * 1.05
                path.addLine(to: CGPoint(x: prevX, y: stubH + jag))
                bx = prevX
                stepIdx += 1
            }
            path.closeSubpath()
            ctx.fill(path, with: .color(KonbiniColors.paperEdge.opacity(0.95)))

            // Tiny cream pixel paper dust bursting from active tear tip
            if !tearingOut && mesh.ripFraction > 0.04 && mesh.ripFraction < 0.97 {
                let tipX = CGFloat(mesh.tearTipX)
                let sign: CGFloat = mesh.tearFromLeft ? -1 : 1
                for p in 0..<5 {
                    let seed = Double(p) * 1.43 + mesh.ripFraction * 24.0
                    let fx = min(w - 4, max(2, tipX + sign * CGFloat(3 + p * 3) + CGFloat(sin(seed) * 6.0)))
                    let fy = stubH + 1 + CGFloat((p * 7) % 9)
                    ctx.fill(
                        Path(CGRect(x: fx, y: fy, width: 2.5, height: 2.5)),
                        with: .color(KonbiniColors.paperCream.opacity(0.88 - Double(p) * 0.14))
                    )
                }
            }
        }
        .frame(height: 18)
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
