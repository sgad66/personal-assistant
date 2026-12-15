import SwiftUI

public enum AppColors {
    public static let bgDeep = Color(hex: 0x050814)
    public static let bgCanvas = Color(hex: 0x0A1024)
    public static let cardSurface = Color(hex: 0x111936)
    public static let subtleSurface = Color(hex: 0x192347)
    public static let cardBorder = Color.white.opacity(0.09)
    public static let cardBorderStrong = Color(hex: 0x6EA8FF).opacity(0.28)
    public static let primary = Color(hex: 0x6EA8FF)
    public static let primarySoft = Color(hex: 0x6EA8FF).opacity(0.18)
    public static let primaryAccent = Color(hex: 0xB396FF)
    public static let onPrimary = Color(hex: 0x061026)
    public static let success = Color(hex: 0x5CE1B8)
    public static let warning = Color(hex: 0xF5B971)
    public static let warningSoft = Color(hex: 0xF5B971).opacity(0.18)
    public static let nowRose = Color(hex: 0xFF7B93)
    public static let textPrimary = Color(hex: 0xF0F5FF)
    public static let textSecondary = Color(hex: 0xA6B6D8)
    public static let textMuted = Color(hex: 0x6F80A6)
}

public extension Color {
    init(hex: UInt32, alpha: Double = 1.0) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255.0,
            green: Double((hex >> 8) & 0xFF) / 255.0,
            blue: Double(hex & 0xFF) / 255.0,
            opacity: alpha
        )
    }
}

public enum AppFontPreset: String, Codable, CaseIterable, Identifiable {
    case `default` = "default"
    case sans = "sans"
    case serif = "serif"
    case mono = "mono"
    case cursive = "cursive"

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .default: return "星云默认"
        case .sans: return "清朗黑体"
        case .serif: return "书页宋体"
        case .mono: return "终端等宽"
        case .cursive: return "轻逸手写"
        }
    }

    public var descriptionText: String {
        switch self {
        case .default: return "沿用星云原版搭配（时钟衬线 + 正文系统字体）"
        case .sans: return "统一现代无衬线字体，简洁利落"
        case .serif: return "优雅衬线与宋体气质，阅读更沉静"
        case .mono: return "清晰等宽字符与数字，排程对齐直观"
        case .cursive: return "柔和圆润笔触，让时间与数字更有温度"
        }
    }

    public var samplePrimary: String { "晨光星轨" }
    public var sampleMeta: String { "Aa 09:30" }

    public var bodyDesign: Font.Design {
        switch self {
        case .default, .sans: return .default
        case .serif: return .serif
        case .mono: return .monospaced
        case .cursive: return .rounded
        }
    }

    public var clockDesign: Font.Design {
        switch self {
        case .default, .serif: return .serif
        case .sans: return .default
        case .mono: return .monospaced
        case .cursive: return .rounded
        }
    }
}

public enum AppFontScale: String, Codable, CaseIterable, Identifiable {
    case compact = "compact"
    case standard = "standard"
    case comfort = "comfort"
    case large = "large"

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .compact: return "紧凑"
        case .standard: return "标准"
        case .comfort: return "舒适"
        case .large: return "偏大"
        }
    }

    public var scale: CGFloat {
        switch self {
        case .compact: return 0.90
        case .standard: return 1.00
        case .comfort: return 1.10
        case .large: return 1.20
        }
    }
}

public struct AppAppearance: Equatable {
    public var preset: AppFontPreset = .default
    public var scale: AppFontScale = .standard

    public init(preset: AppFontPreset = .default, scale: AppFontScale = .standard) {
        self.preset = preset
        self.scale = scale
    }

    public func bodyFont(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        .system(size: size * scale.scale, weight: weight, design: preset.bodyDesign)
    }

    public func clockFont(_ size: CGFloat, weight: Font.Weight = .light) -> Font {
        .system(size: size * scale.scale, weight: weight, design: preset.clockDesign)
    }

    public func monoFont(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        .system(size: size * scale.scale, weight: weight, design: .monospaced)
    }
}

private struct AppAppearanceKey: EnvironmentKey {
    static let defaultValue = AppAppearance()
}

public extension EnvironmentValues {
    var appAppearance: AppAppearance {
        get { self[AppAppearanceKey.self] }
        set { self[AppAppearanceKey.self] = newValue }
    }
}
