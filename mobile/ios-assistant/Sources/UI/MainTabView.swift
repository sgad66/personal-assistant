import PhotosUI
import SwiftUI
import UIKit

struct MainTabView: View {
    @ObservedObject var store: ShiyuStore
    @Environment(\.appAppearance) private var appearance

    @State private var orbOnRight: Bool = true
    @State private var orbYRatio: CGFloat = 0.62
    @State private var orbDragOffset: CGSize = .zero
    @State private var dragHoveringOrb: Bool = false

    var body: some View {
        ZStack {
            if store.fullWeekOpen {
                WeekTimetableView(store: store)
                    .transition(.opacity)
            } else {
                ZStack {
                    NebulaBackdropView()
                        .ignoresSafeArea()

                    VStack(spacing: 0) {
                        Group {
                            switch store.activeTab {
                            case .today:
                                NebulaTodayView(store: store)
                            case .goals:
                                GoalsView(store: store)
                            case .monitor:
                                MonitorView(store: store)
                            case .settings:
                                SettingsView(store: store)
                            }
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)

                        bottomNavBar
                    }
                }
            }

            // Floating Pure Cardless Small Black Hole Orb + Active Drop Portal (ZERO card!)
            floatingBlackHoleLayer

            // Lightweight toast
            if let toast = store.toastText {
                VStack {
                    Text(toast)
                        .font(appearance.bodyFont(12.5, weight: .medium))
                        .foregroundColor(AppColors.textPrimary)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 9)
                        .background(Color(hex: 0x0E1630, alpha: 0.94))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(AppColors.cardBorderStrong, lineWidth: 1))
                        .shadow(color: .black.opacity(0.35), radius: 8, y: 4)
                        .padding(.top, 54)
                    Spacer()
                }
                .transition(.move(edge: .top).combined(with: .opacity))
                .allowsHitTesting(false)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: store.fullWeekOpen)
        .animation(.easeInOut(duration: 0.2), value: store.toastText)
        .sheet(isPresented: $store.photoPickerRequested) {
            PhotoLibraryPicker { img in
                if let img { store.openBlackHole(image: img) }
            }
        }
        .sheet(isPresented: $store.pcSheetOpen) {
            PcBridgeSheet(store: store)
                .environment(\.appAppearance, store.appearance)
                .preferredColorScheme(.dark)
        }
        .sheet(isPresented: Binding(
            get: { store.blackHoleSession?.results != nil },
            set: { open in if !open { store.closeBlackHole() } }
        )) {
            if let session = store.blackHoleSession {
                CaptureResultSheet(store: store, session: session)
                    .environment(\.appAppearance, store.appearance)
                    .preferredColorScheme(.dark)
            }
        }
    }

    private var bottomNavBar: some View {
        HStack(spacing: 0) {
            ForEach(MainTab.allCases, id: \.rawValue) { tab in
                let selected = store.activeTab == tab
                Button {
                    withAnimation(.easeInOut(duration: 0.18)) {
                        store.activeTab = tab
                    }
                } label: {
                    VStack(spacing: 4) {
                        ZStack(alignment: .topTrailing) {
                            Image(systemName: tab.iconName)
                                .font(.system(size: 18, weight: selected ? .semibold : .regular))
                                .foregroundColor(selected ? AppColors.primary : AppColors.textSecondary)
                            if tab == .monitor && store.monitorHasUnread && !selected {
                                Circle()
                                    .fill(AppColors.nowRose)
                                    .frame(width: 7, height: 7)
                                    .offset(x: 4, y: -2)
                            }
                        }
                        Text(tab.title)
                            .font(appearance.bodyFont(10.5, weight: selected ? .semibold : .regular))
                            .foregroundColor(selected ? AppColors.primary : AppColors.textSecondary)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .background(selected ? AppColors.primarySoft.opacity(0.6) : Color.clear)
                    .cornerRadius(12)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 8)
        .padding(.top, 6)
        .padding(.bottom, 6)
        .background(AppColors.cardSurface.opacity(0.95))
        .overlay(
            Rectangle()
                .fill(AppColors.cardBorder)
                .frame(height: 0.8),
            alignment: .top
        )
    }

    @ViewBuilder
    private var floatingBlackHoleLayer: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            let clampedY = min(max(120, h * orbYRatio), h - 160)

            if let session = store.blackHoleSession, session.results == nil {
                if session.running {
                    // Minimal translucent spinning pill while extracting — no heavy card.
                    HStack(spacing: 8) {
                        BlackHoleOrbView(agitation: 0.78)
                            .frame(width: 34, height: 28)
                        Text("小黑洞解析中…")
                            .font(appearance.bodyFont(13, weight: .medium))
                            .foregroundColor(AppColors.textPrimary)
                        Button(action: store.closeBlackHole) {
                            Image(systemName: "xmark")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundColor(AppColors.textSecondary)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(Color(hex: 0x091024, alpha: 0.84))
                    .clipShape(Capsule())
                    .position(x: orbOnRight ? w - 98 : 98, y: clampedY)
                } else if session.previewImage != nil || !(session.previewText?.isEmpty ?? true) {
                    // Pure cardless BlackHoleDropView directly in open air!
                    BlackHoleDropView(
                        photo: session.previewImage,
                        text: session.previewText,
                        mode: session.mode,
                        holeOnRight: orbOnRight,
                        onClose: store.closeBlackHole,
                        onSubmitImage: { img, m in store.acceptBlackHoleImage(img, mode: m) },
                        onSubmitText: { txt, m in store.acceptBlackHoleText(txt, mode: m) }
                    )
                    .position(x: orbOnRight ? w - 130 : 130, y: clampedY)
                }
            } else if store.captureBook.showFloatingOrb {
                // Idle: PURE small spinning black hole orb at screen edge (NO card, NO border!)
                HStack(spacing: 4) {
                    if orbOnRight, let hint = store.orbHint {
                        orbHintPill(hint)
                    }
                    BlackHoleOrbView(agitation: dragHoveringOrb ? 0.95 : 0.0)
                        .frame(width: 74, height: 60)
                        .contentShape(Circle())
                        .onTapGesture {
                            store.grabClipboardIntoBlackHole()
                        }
                        .onLongPressGesture(minimumDuration: 0.45) {
                            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                            store.photoPickerRequested = true
                        }
                        .dropDestination(for: String.self) { items, _ in
                            guard let first = items.first, !first.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                                return false
                            }
                            store.acceptBlackHoleText(first, mode: store.captureBook.shareMode)
                            return true
                        } isTargeted: { targeted in
                            dragHoveringOrb = targeted
                        }
                        .dropDestination(for: Data.self) { items, _ in
                            for data in items {
                                if let img = UIImage(data: data) {
                                    store.acceptBlackHoleImage(img, mode: store.captureBook.shareMode)
                                    return true
                                }
                            }
                            return false
                        } isTargeted: { targeted in
                            dragHoveringOrb = targeted
                        }
                    if !orbOnRight, let hint = store.orbHint {
                        orbHintPill(hint)
                    }
                }
                .position(
                    x: (orbOnRight ? (w - (store.orbHint != nil ? 122 : 41)) : (store.orbHint != nil ? 122 : 41)) + orbDragOffset.width,
                    y: clampedY + orbDragOffset.height
                )
                .gesture(
                    DragGesture(minimumDistance: 6)
                        .onChanged { value in
                            orbDragOffset = value.translation
                        }
                        .onEnded { value in
                            let baseX: CGFloat = orbOnRight ? (w - 41) : 41
                            let endX = baseX + value.translation.width
                            let endY = clampedY + value.translation.height
                            withAnimation(.spring(response: 0.34, dampingFraction: 0.78)) {
                                orbOnRight = endX >= w * 0.5
                                orbYRatio = min(max(120, endY), h - 160) / max(1, h)
                                orbDragOffset = .zero
                            }
                        }
                )
                .accessibilityLabel("时屿小黑洞：点按吸入剪贴板，长按选图，或拖入文字和图片")
            }
        }
        .ignoresSafeArea(.keyboard)
    }

    private func orbHintPill(_ text: String) -> some View {
        Text(text)
            .font(appearance.bodyFont(11, weight: .medium))
            .foregroundColor(Color(hex: 0xEAF2FF))
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(Color(hex: 0x0A1126, alpha: 0.84))
            .clipShape(Capsule())
    }
}

struct NebulaBackdropView: View {
    private let stars: [(CGFloat, CGFloat, CGFloat, Double)] = [
        (0.08, 0.06, 1.6, 0.52), (0.22, 0.12, 1.1, 0.30), (0.38, 0.04, 1.3, 0.44),
        (0.56, 0.09, 1.7, 0.50), (0.74, 0.05, 1.0, 0.28), (0.91, 0.14, 1.4, 0.46),
        (0.14, 0.24, 1.2, 0.36), (0.45, 0.21, 1.0, 0.26), (0.67, 0.28, 1.6, 0.48),
        (0.86, 0.31, 1.1, 0.30), (0.05, 0.42, 1.4, 0.44), (0.31, 0.48, 1.0, 0.25),
        (0.58, 0.43, 1.5, 0.42), (0.79, 0.52, 1.1, 0.32), (0.94, 0.58, 1.6, 0.45),
        (0.17, 0.65, 1.1, 0.28), (0.42, 0.71, 1.3, 0.35), (0.69, 0.68, 1.0, 0.26),
        (0.88, 0.78, 1.5, 0.42), (0.11, 0.84, 1.2, 0.34), (0.61, 0.87, 1.4, 0.40)
    ]

    var body: some View {
        Canvas { context, size in
            let bg = Gradient(colors: [AppColors.bgDeep, AppColors.bgCanvas, AppColors.bgDeep])
            context.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .linearGradient(bg, startPoint: .zero, endPoint: CGPoint(x: 0, y: size.height))
            )
            let glowCenter = CGPoint(x: size.width * 0.5, y: size.height * 0.18)
            let glowR = size.width * 0.78
            let glow = Gradient(colors: [Color(hex: 0x354690, alpha: 0.22), Color(hex: 0x1C2758, alpha: 0.08), .clear])
            context.fill(
                Path(ellipseIn: CGRect(x: glowCenter.x - glowR, y: glowCenter.y - glowR, width: glowR * 2, height: glowR * 2)),
                with: .radialGradient(glow, center: glowCenter, startRadius: 0, endRadius: glowR)
            )
            for (rx, ry, r, a) in stars {
                let pt = CGPoint(x: size.width * rx, y: size.height * ry)
                context.fill(
                    Path(ellipseIn: CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2)),
                    with: .color(Color(hex: 0xDCE6FF, alpha: a))
                )
            }
        }
    }
}

struct PhotoLibraryPicker: UIViewControllerRepresentable {
    let onPicked: (UIImage?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onPicked: onPicked) }

    func makeUIViewController(context: Context) -> PHPickerViewController {
        var config = PHPickerConfiguration()
        config.filter = .images
        config.selectionLimit = 1
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: PHPickerViewController, context: Context) {}

    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        let onPicked: (UIImage?) -> Void
        init(onPicked: @escaping (UIImage?) -> Void) { self.onPicked = onPicked }

        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            picker.dismiss(animated: true)
            guard let provider = results.first?.itemProvider, provider.canLoadObject(ofClass: UIImage.self) else {
                onPicked(nil)
                return
            }
            provider.loadObject(ofClass: UIImage.self) { object, _ in
                let img = object as? UIImage
                DispatchQueue.main.async { self.onPicked(img) }
            }
        }
    }
}
