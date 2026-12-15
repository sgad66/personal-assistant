import AppIntents
import Combine
import Foundation

public enum ShiyuShortcutAction: Equatable {
    case grabClipboard
    case openText(String)
    case openPhotoPicker
}

@MainActor
public final class ShiyuLaunchBridge: ObservableObject {
    public static let shared = ShiyuLaunchBridge()
    @Published public var pendingAction: ShiyuShortcutAction? = nil

    public func enqueue(_ action: ShiyuShortcutAction) {
        pendingAction = action
    }

    public func consume() -> ShiyuShortcutAction? {
        let action = pendingAction
        pendingAction = nil
        return action
    }
}

public struct SwallowClipboardIntent: AppIntent {
    public static var title: LocalizedStringResource = "剪贴板喂给时屿小黑洞"
    public static var description = IntentDescription("读取当前剪贴板中的文字或图片，并在时屿中弹出无卡片纯小黑洞供拖入提取日程。适合绑定 iPhone 轻点背面或操作按钮。")
    public static var openAppWhenRun: Bool = true

    public init() {}

    @MainActor
    public func perform() async throws -> some IntentResult {
        ShiyuLaunchBridge.shared.enqueue(.grabClipboard)
        return .result()
    }
}

public struct SwallowTextIntent: AppIntent {
    public static var title: LocalizedStringResource = "文字喂给时屿小黑洞"
    public static var description = IntentDescription("将一段聊天记录或通知文字送入时屿小黑洞提取日程。")
    public static var openAppWhenRun: Bool = true

    @Parameter(title: "文字内容")
    public var text: String

    public init() {}

    @MainActor
    public func perform() async throws -> some IntentResult {
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleaned.isEmpty {
            ShiyuLaunchBridge.shared.enqueue(.openText(String(cleaned.prefix(8000))))
        } else {
            ShiyuLaunchBridge.shared.enqueue(.grabClipboard)
        }
        return .result()
    }
}

public struct OpenBlackHolePickerIntent: AppIntent {
    public static var title: LocalizedStringResource = "选图喂给时屿小黑洞"
    public static var description = IntentDescription("打开时屿并直接选择截图投入小黑洞。")
    public static var openAppWhenRun: Bool = true

    public init() {}

    @MainActor
    public func perform() async throws -> some IntentResult {
        ShiyuLaunchBridge.shared.enqueue(.openPhotoPicker)
        return .result()
    }
}

public struct ShiyuShortcutsProvider: AppShortcutsProvider {
    public static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: SwallowClipboardIntent(),
            phrases: [
                "用\(.applicationName)小黑洞吞入剪贴板",
                "打开\(.applicationName)小黑洞"
            ]
        )
        AppShortcut(
            intent: OpenBlackHolePickerIntent(),
            phrases: [
                "用\(.applicationName)小黑洞识图"
            ]
        )
    }
}
