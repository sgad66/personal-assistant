import SwiftUI

public enum KonbiniColors {
    public static let nightSkyDeep = Color(hex: 0x0A0F21)
    public static let nightWindow = Color(hex: 0x131C38)
    public static let shelfWarmGlow = Color(hex: 0xFFBE5C)
    public static let warmLamp = Color(hex: 0xFFE4A8)
    public static let counterWood = Color(hex: 0x1A1E2E)

    public static let registerDark = Color(hex: 0x171C2C)
    public static let registerFace = Color(hex: 0x242C42)
    public static let registerRaised = Color(hex: 0x303B57)
    public static let registerHighlight = Color(hex: 0x5D6F99)
    public static let registerShadow = Color(hex: 0x090C16)
    public static let registerBorder = Color(hex: 0x06080F)

    public static let lcdBg = Color(hex: 0x111B24)
    public static let lcdText = Color(hex: 0x9DF0B6)
    public static let lcdAmber = Color(hex: 0xFFD166)

    public static let paperCream = Color(hex: 0xFAF5E8)
    public static let paperEdge = Color(hex: 0xE5DAC0)
    public static let paperRule = Color(hex: 0xCBBFA3)
    public static let inkCharcoal = Color(hex: 0x1A1D26)
    public static let inkSub = Color(hex: 0x5A6073)

    public static let stampCoral = Color(hex: 0xD94B38)
    public static let scanOrange = Color(hex: 0xFF6B3D)
    public static let scanLaser = Color(hex: 0xFF3B30)
    public static let ledGreen = Color(hex: 0x4ADE80)
    public static let ledAmber = Color(hex: 0xFACC15)
    public static let neonCyan = Color(hex: 0x38BDF8)

    public static let textPrimary = Color(hex: 0xF2F5FF)
    public static let textSub = Color(hex: 0xA7B5D6)
}

public extension Color {
    init(hex: UInt32, alpha: Double = 1.0) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: alpha)
    }
}

public struct PixelBevelModifier: ViewModifier {
    var background: Color
    var border: Color
    var highlight: Color
    var shadow: Color
    var borderWidth: CGFloat

    public func body(content: Content) -> some View {
        content
            .background(background)
            .overlay(
                GeometryReader { geo in
                    let b = borderWidth
                    let bevel: CGFloat = 2
                    ZStack {
                        // Top & left highlight
                        Path { p in
                            p.addRect(CGRect(x: b, y: b, width: max(0, geo.size.width - b * 2), height: bevel))
                            p.addRect(CGRect(x: b, y: b, width: bevel, height: max(0, geo.size.height - b * 2)))
                        }.fill(highlight)
                        // Bottom & right inner shadow
                        Path { p in
                            p.addRect(CGRect(x: b, y: max(0, geo.size.height - b - bevel), width: max(0, geo.size.width - b * 2), height: bevel))
                            p.addRect(CGRect(x: max(0, geo.size.width - b - bevel), y: b, width: bevel, height: max(0, geo.size.height - b * 2)))
                        }.fill(shadow)
                        Rectangle().stroke(border, lineWidth: b)
                    }
                }
                .allowsHitTesting(false)
            )
    }
}

public extension View {
    func pixelBevel(
        background: Color = KonbiniColors.registerFace,
        border: Color = KonbiniColors.registerBorder,
        highlight: Color = KonbiniColors.registerHighlight,
        shadow: Color = KonbiniColors.registerShadow,
        borderWidth: CGFloat = 2
    ) -> some View {
        modifier(PixelBevelModifier(
            background: background,
            border: border,
            highlight: highlight,
            shadow: shadow,
            borderWidth: borderWidth
        ))
    }

    @ViewBuilder
    func konbiniScrollClipDisabled() -> some View {
        if #available(iOS 17.0, *) {
            self.scrollClipDisabled()
        } else {
            self
        }
    }
}

public struct KonbiniFlowLayout: Layout {
    public var spacing: CGFloat = 6
    public var rowSpacing: CGFloat = 5

    public init(spacing: CGFloat = 6, rowSpacing: CGFloat = 5) {
        self.spacing = spacing
        self.rowSpacing = rowSpacing
    }

    public func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxW = proposal.width ?? .infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowH: CGFloat = 0
        for sub in subviews {
            let size = sub.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > maxW {
                x = 0
                y += rowH + rowSpacing
                rowH = 0
            }
            x += size.width + spacing
            rowH = max(rowH, size.height)
        }
        return CGSize(width: maxW.isFinite ? maxW : x, height: y + rowH)
    }

    public func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var rowH: CGFloat = 0
        for sub in subviews {
            let size = sub.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX {
                x = bounds.minX
                y += rowH + rowSpacing
                rowH = 0
            }
            sub.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowH = max(rowH, size.height)
        }
    }
}
