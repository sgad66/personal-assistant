import SwiftUI
import UIKit

@main
struct ShiyuApp: App {
    @StateObject private var store = ShiyuStore()
    @StateObject private var launchBridge = ShiyuLaunchBridge.shared
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            MainTabView(store: store)
                .environment(\.appAppearance, store.appearance)
                .preferredColorScheme(.dark)
                .onOpenURL { url in
                    store.handleIncomingURL(url)
                }
                .onChange(of: launchBridge.pendingAction) { _ in
                    if let action = launchBridge.consume() {
                        store.handleShortcutAction(action)
                    }
                }
                .onChange(of: scenePhase) { phase in
                    if phase == .active {
                        store.reloadFromDisk()
                        if let action = launchBridge.consume() {
                            store.handleShortcutAction(action)
                        }
                    }
                }
                .onReceive(NotificationCenter.default.publisher(for: UIApplication.userDidTakeScreenshotNotification)) { _ in
                    store.showToast("已截屏 · 点左下角截图分享到「时屿黑洞」或点小黑洞吞入")
                }
        }
    }
}
