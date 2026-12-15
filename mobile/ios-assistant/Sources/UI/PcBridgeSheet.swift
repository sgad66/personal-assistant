import SwiftUI

struct PcBridgeSheet: View {
    @ObservedObject var store: ShiyuStore
    @Environment(\.appAppearance) private var appearance
    @Environment(\.dismiss) private var dismiss

    @State private var codeInput = ""
    @State private var autoConnect = true
    @State private var chatInput = ""

    var body: some View {
        NavigationStack {
            ZStack {
                AppColors.bgCanvas.ignoresSafeArea()
                VStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Circle()
                                .fill(store.relay.isConnected ? AppColors.success : AppColors.warning)
                                .frame(width: 8, height: 8)
                            Text(statusTitle)
                                .font(appearance.bodyFont(14, weight: .semibold))
                                .foregroundColor(AppColors.textPrimary)
                            Spacer()
                            if store.relay.isConnected {
                                Button("同步日程") { Task { await store.syncFromDesktop() } }
                                    .font(appearance.bodyFont(12.5, weight: .semibold))
                                    .foregroundColor(AppColors.primary)
                            }
                        }

                        if let err = store.relay.lastError {
                            Text(err)
                                .font(appearance.bodyFont(11.5))
                                .foregroundColor(AppColors.nowRose)
                        }

                        TextField("输入电脑端配对码或 pa-sync:// 链接", text: $codeInput)
                            .font(appearance.monoFont(14))
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .padding(10)
                            .background(AppColors.subtleSurface)
                            .cornerRadius(10)

                        Toggle("启动时自动重连", isOn: $autoConnect)
                            .font(appearance.bodyFont(13))
                            .tint(AppColors.primary)

                        HStack(spacing: 10) {
                            Button {
                                store.connectWan(rawInput: codeInput, autoConnect: autoConnect)
                            } label: {
                                Text(store.relay.isConnected ? "重新连接" : "连接电脑")
                                    .font(appearance.bodyFont(13.5, weight: .semibold))
                                    .foregroundColor(AppColors.onPrimary)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 10)
                                    .background(AppColors.primary)
                                    .cornerRadius(12)
                            }
                            .buttonStyle(.plain)
                            .disabled(codeInput.trimmingCharacters(in: .whitespaces).isEmpty)

                            if store.relay.status != .disabled {
                                Button("断开") { store.disconnectWan() }
                                    .font(appearance.bodyFont(13.5, weight: .medium))
                                    .foregroundColor(AppColors.nowRose)
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 10)
                                    .background(AppColors.nowRose.opacity(0.16))
                                    .cornerRadius(12)
                                    .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(14)
                    .background(AppColors.cardSurface)
                    .cornerRadius(16)

                    // Bidirectional encrypted chat with PC
                    VStack(alignment: .leading, spacing: 8) {
                        Text("端到端加密消息")
                            .font(appearance.bodyFont(13.5, weight: .semibold))
                            .foregroundColor(AppColors.textSecondary)
                        ScrollView {
                            VStack(spacing: 8) {
                                if store.wanMessages.isEmpty {
                                    Text("配对后可与电脑端互发指令或备忘，小黑洞也可直接调用电脑端已配置的 AI。")
                                        .font(appearance.bodyFont(12.5))
                                        .foregroundColor(AppColors.textMuted)
                                        .padding(.top, 20)
                                } else {
                                    ForEach(store.wanMessages) { msg in
                                        let isMine = msg.fromId == store.relay.deviceId
                                        HStack {
                                            if isMine { Spacer() }
                                            VStack(alignment: isMine ? .trailing : .leading, spacing: 2) {
                                                Text(msg.fromName)
                                                    .font(appearance.bodyFont(10.5))
                                                    .foregroundColor(AppColors.textMuted)
                                                Text(msg.text)
                                                    .font(appearance.bodyFont(13.5))
                                                    .foregroundColor(AppColors.textPrimary)
                                                    .padding(.horizontal, 11)
                                                    .padding(.vertical, 7)
                                                    .background(isMine ? AppColors.primarySoft : AppColors.subtleSurface)
                                                    .cornerRadius(12)
                                            }
                                            if !isMine { Spacer() }
                                        }
                                    }
                                }
                            }
                        }
                        HStack(spacing: 8) {
                            TextField("给电脑端发消息…", text: $chatInput)
                                .font(appearance.bodyFont(13.5))
                                .padding(9)
                                .background(AppColors.subtleSurface)
                                .cornerRadius(10)
                            Button("发送") {
                                store.sendMessageToPc(chatInput)
                                chatInput = ""
                            }
                            .font(appearance.bodyFont(13, weight: .semibold))
                            .foregroundColor(AppColors.primary)
                            .disabled(chatInput.trimmingCharacters(in: .whitespaces).isEmpty || !store.relay.isConnected)
                        }
                    }
                    .padding(14)
                    .background(AppColors.cardSurface)
                    .cornerRadius(16)
                }
                .padding(16)
            }
            .navigationTitle("跨网电脑互联")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("完成") { dismiss() }
                }
            }
            .onAppear {
                codeInput = store.pairCode
                autoConnect = store.wanAutoConnect || store.pairCode.isEmpty
            }
        }
    }

    private var statusTitle: String {
        switch store.relay.status {
        case .connected:
            let pcCount = store.relay.peers.filter { $0.role == "desktop" }.count
            return pcCount > 0 ? "已连接电脑（\(store.relay.activeRelay ?? "加密中继")）" : "中继已连接 · 等待电脑上线"
        case .connecting, .reconnecting:
            return "正在连接 \(store.relay.activeRelay ?? "中继")…"
        case .error:
            return "连接失败"
        case .disabled:
            return "未连接"
        }
    }
}
