import SwiftUI

@main
struct KonbiniReceiptApp: App {
    @StateObject private var viewModel = KonbiniViewModel()

    var body: some Scene {
        WindowGroup {
            KonbiniRootView(vm: viewModel)
                .preferredColorScheme(.dark)
        }
    }
}
