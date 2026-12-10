import SwiftUI
import PhotosUI

public struct PrinterHeadBezelView: View {
    public let isOnline: Bool
    public let desktopName: String
    public let isPrinting: Bool
    public let weatherStamp: String
    public let nextSerial: Int
    public let pendingCount: Int
    public let feedback: KonbiniFeedbackEngine
    public let onCycleWeather: () -> Void
    public let onOpenSync: () -> Void

    public var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack {
                Button {
                    feedback.keyClick()
                    onOpenSync()
                } label: {
                    HStack(spacing: 7) {
                        Rectangle()
                            .fill(isPrinting ? KonbiniColors.ledAmber : (isOnline ? KonbiniColors.ledGreen : KonbiniColors.neonCyan))
                            .frame(width: 9, height: 9)
                            .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
                        Text(isPrinting ? "PRINTING..." : (isOnline ? "PC已联机 · \(desktopName.isEmpty ? "电脑" : desktopName)" : "离线收银 · 点此联机"))
                            .font(.system(size: 11, weight: .bold, design: .monospaced))
                            .foregroundColor(KonbiniColors.lcdText)
                    }
                }
                .buttonStyle(.plain)

                Spacer()

                HStack(spacing: 6) {
                    Button {
                        feedback.keyClick()
                        onCycleWeather()
                    } label: {
                        Text(weatherStamp)
                            .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                            .foregroundColor(KonbiniColors.warmLamp)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(KonbiniColors.lcdBg)
                            .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
                    }
                    .buttonStyle(.plain)

                    Text(String(format: "#%04d", max(1, nextSerial)))
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundColor(KonbiniColors.textSub)
                }
            }

            if pendingCount > 0 {
                Text("▪ 有 \(pendingCount) 张离线小票待同步到电脑")
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundColor(KonbiniColors.ledAmber)
            }

            // Serrated metal exit slot
            Canvas { ctx, size in
                ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(KonbiniColors.registerBorder))
                var x: CGFloat = 6
                while x < size.width - 8 {
                    ctx.fill(Path(CGRect(x: x, y: 2, width: 4, height: 3)), with: .color(Color(hex: 0x6B7794)))
                    x += 8
                }
                if isPrinting {
                    ctx.fill(Path(CGRect(x: 6, y: 7, width: max(0, size.width - 12), height: 3)), with: .color(KonbiniColors.shelfWarmGlow.opacity(0.6)))
                }
            }
            .frame(height: 13)
            .overlay(Rectangle().stroke(KonbiniColors.registerHighlight.opacity(0.45), lineWidth: 1))
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .pixelBevel(background: KonbiniColors.registerFace)
    }
}

public struct RegisterInputDeckView: View {
    @Binding public var draft: String
    public let selectedCategory: ReceiptCategory
    public let busy: Bool
    public let scanFlashSignal: Int
    public let pendingImageLabel: String?
    public let isRecordingVoice: Bool
    public let feedback: KonbiniFeedbackEngine
    public let onCategoryChange: (ReceiptCategory) -> Void
    public let onImageSelected: (Data) -> Void
    public let onClearImage: () -> Void
    public let onToggleVoice: () -> Void
    public let onSubmit: () -> Void

    @State private var pickerItem: PhotosPickerItem?
    @State private var laserProgress: CGFloat = 0

    public var body: some View {
        VStack(spacing: 8) {
            // Row 1: Category register keys
            HStack(spacing: 6) {
                ForEach(ReceiptCategory.allCases, id: \.self) { cat in
                    let active = cat == selectedCategory
                    Button {
                        feedback.keyClick()
                        onCategoryChange(cat)
                    } label: {
                        Text(cat.label)
                            .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                            .foregroundColor(active ? KonbiniColors.inkCharcoal : KonbiniColors.textPrimary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                            .pixelBevel(
                                background: active ? KonbiniColors.shelfWarmGlow : KonbiniColors.registerFace,
                                highlight: active ? KonbiniColors.warmLamp : KonbiniColors.registerHighlight,
                                borderWidth: 1.5
                            )
                    }
                    .buttonStyle(.plain)
                }
            }

            if let label = pendingImageLabel {
                HStack {
                    Text("📷 已附加图片：\(label)")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(KonbiniColors.lcdAmber)
                    Spacer()
                    Button {
                        feedback.keyClick()
                        onClearImage()
                    } label: {
                        Text("✕ 移除")
                            .font(.system(size: 11, weight: .bold, design: .monospaced))
                            .foregroundColor(KonbiniColors.stampCoral)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(KonbiniColors.lcdBg)
                .overlay(Rectangle().stroke(KonbiniColors.ledAmber, lineWidth: 1))
            }

            // Row 2: LCD scanner input strip + red laser beam
            ZStack(alignment: .leading) {
                if draft.isEmpty {
                    Text("输入灵感 / 待办 / 日程，嘀一声扫码入账…")
                        .font(.system(size: 12.5, design: .monospaced))
                        .foregroundColor(KonbiniColors.lcdText.opacity(0.42))
                        .padding(.horizontal, 10)
                        .allowsHitTesting(false)
                }

                TextField("", text: $draft, axis: .vertical)
                    .lineLimit(1...3)
                    .font(.system(size: 14, design: .monospaced))
                    .foregroundColor(KonbiniColors.lcdText)
                    .tint(KonbiniColors.shelfWarmGlow)
                    .submitLabel(.send)
                    .onSubmit {
                        if !busy && (!draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || pendingImageLabel != nil) {
                            onSubmit()
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 9)

                if laserProgress > 0 {
                    GeometryReader { geo in
                        let bx = geo.size.width * laserProgress
                        ZStack(alignment: .leading) {
                            Rectangle()
                                .fill(KonbiniColors.scanLaser.opacity(0.24))
                                .frame(width: 44, height: geo.size.height)
                                .offset(x: max(0, bx - 22))
                            Rectangle()
                                .fill(KonbiniColors.scanLaser.opacity(0.95))
                                .frame(width: 3, height: geo.size.height)
                                .offset(x: bx)
                        }
                    }
                    .allowsHitTesting(false)
                }
            }
            .background(KonbiniColors.lcdBg)
            .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 2))

            // Row 3: Camera/Photo + Voice + Chunky POS Submit Key
            HStack(spacing: 8) {
                PhotosPicker(selection: $pickerItem, matching: .images) {
                    Image(systemName: "camera.fill")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundColor(KonbiniColors.warmLamp)
                        .frame(width: 44, height: 40)
                        .pixelBevel(background: KonbiniColors.registerRaised, borderWidth: 2)
                }
                .disabled(busy)
                .onChange(of: pickerItem) { newItem in
                    guard let newItem else { return }
                    Task {
                        if let data = try? await newItem.loadTransferable(type: Data.self) {
                            onImageSelected(data)
                        }
                        pickerItem = nil
                    }
                }

                Button {
                    feedback.keyClick()
                    onToggleVoice()
                } label: {
                    Image(systemName: isRecordingVoice ? "stop.fill" : "mic.fill")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundColor(isRecordingVoice ? .white : KonbiniColors.neonCyan)
                        .frame(width: 44, height: 40)
                        .pixelBevel(
                            background: isRecordingVoice ? KonbiniColors.stampCoral : KonbiniColors.registerRaised,
                            borderWidth: 2
                        )
                }
                .buttonStyle(.plain)
                .disabled(busy)

                let canSend = !busy && (!draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || pendingImageLabel != nil)
                Button {
                    onSubmit()
                } label: {
                    Text(busy ? "出纸中..." : "嘀 · 扫码入账")
                        .font(.system(size: 14, weight: .heavy, design: .monospaced))
                        .tracking(1)
                        .foregroundColor(canSend ? .white : KonbiniColors.textSub)
                        .frame(maxWidth: .infinity)
                        .frame(height: 40)
                        .pixelBevel(
                            background: canSend ? KonbiniColors.scanOrange : KonbiniColors.registerFace,
                            highlight: canSend ? Color(hex: 0xFFB088) : KonbiniColors.registerHighlight,
                            shadow: canSend ? Color(hex: 0x9C3014) : KonbiniColors.registerShadow,
                            borderWidth: 2
                        )
                }
                .buttonStyle(.plain)
                .disabled(!canSend)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 9)
        .pixelBevel(background: KonbiniColors.registerDark)
        .onChange(of: scanFlashSignal) { val in
            guard val > 0 else { return }
            laserProgress = 0.01
            withAnimation(.linear(duration: 0.34)) {
                laserProgress = 1.0
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 360_000_000)
                laserProgress = 0
            }
        }
    }
}
