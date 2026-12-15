import SwiftUI

struct SettingsView: View {
    @ObservedObject var store: ShiyuStore
    @Environment(\.appAppearance) private var appearance

    @State private var confirmClearOpen = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("设置")
                        .font(appearance.bodyFont(21, weight: .semibold))
                        .foregroundColor(AppColors.textPrimary)
                    Text("小黑洞交互、界面字体、跨网互联与本地数据")
                        .font(appearance.bodyFont(12.5))
                        .foregroundColor(AppColors.textSecondary)
                }

                if let notice = store.settingsNotice {
                    HStack(spacing: 8) {
                        Image(systemName: "checkmark.circle.fill")
                            .foregroundColor(AppColors.success)
                        Text(notice)
                            .font(appearance.bodyFont(12.5))
                            .foregroundColor(AppColors.textPrimary)
                        Spacer()
                        Button { store.settingsNotice = nil } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 11))
                                .foregroundColor(AppColors.textMuted)
                        }
                    }
                    .padding(12)
                    .background(AppColors.subtleSurface)
                    .cornerRadius(14)
                }

                blackHoleSettingsCard
                fontSettingsCard
                pcBridgeCard
                dataManagementCard
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 28)
        }
        .alert("确认删除所有本地数据？", isPresented: $confirmClearOpen) {
            Button("保留字体并删除", role: .destructive) {
                store.clearAllData(resetAppearance: false)
            }
            Button("删除并恢复默认字体", role: .destructive) {
                store.clearAllData(resetAppearance: true)
            }
            Button("取消", role: .cancel) {}
        } message: {
            let parts = store.dataSummary.formatParts()
            Text(parts.isEmpty ? "将永久清除本机缓存与连接配置，重启后不会自动恢复示例数据。" : "将永久清除：\(parts.joined(separator: "、"))，并断开电脑互联。此操作不可撤销，重启后不会自动回填示例数据。")
        }
    }

    private var blackHoleSettingsCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                BlackHoleOrbView(agitation: 0.15)
                    .frame(width: 30, height: 24)
                Text("纯透明小黑洞（图片与文字）")
                    .font(appearance.bodyFont(15.5, weight: .semibold))
                    .foregroundColor(AppColors.textPrimary)
            }

            Toggle(isOn: Binding(
                get: { store.captureBook.showFloatingOrb },
                set: { store.updateBlackHolePreferences(showFloatingOrb: $0) }
            )) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("应用内常驻边缘纯小黑洞")
                        .font(appearance.bodyFont(13.5, weight: .medium))
                        .foregroundColor(AppColors.textPrimary)
                    Text("无卡片遮挡，支持拖拽文字/图片进入、点按吸入剪贴板、长按选图")
                        .font(appearance.bodyFont(11.5))
                        .foregroundColor(AppColors.textSecondary)
                }
            }
            .tint(AppColors.primary)

            VStack(alignment: .leading, spacing: 6) {
                Text("连接电脑时的默认处理")
                    .font(appearance.bodyFont(12))
                    .foregroundColor(AppColors.textSecondary)
                HStack(spacing: 8) {
                    ForEach(ShareMode.allCases) { mode in
                        let selected = store.captureBook.shareMode == mode
                        Button {
                            store.updateBlackHolePreferences(shareMode: mode)
                        } label: {
                            Text(mode.label)
                                .font(appearance.bodyFont(12, weight: selected ? .semibold : .regular))
                                .foregroundColor(selected ? AppColors.primary : AppColors.textSecondary)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(selected ? AppColors.primarySoft : AppColors.subtleSurface)
                                .clipShape(Capsule())
                                .overlay(Capsule().stroke(selected ? AppColors.primary : AppColors.cardBorder, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
                Text(modeExplanation(store.captureBook.shareMode))
                    .font(appearance.bodyFont(11.5))
                    .foregroundColor(AppColors.textSecondary)
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("跨应用快捷用法（iOS 原生支持）")
                    .font(appearance.bodyFont(12, weight: .semibold))
                    .foregroundColor(AppColors.warning)
                Text("1. 截屏或选中微信/QQ/网页文字 → 点「分享 → 时屿黑洞」，直接在当前页面浮出纯透明小黑洞拖入。")
                    .font(appearance.bodyFont(11.5))
                    .foregroundColor(AppColors.textSecondary)
                Text("2. 在 iOS「设置 → 辅助功能 → 触控 → 轻点背面」绑定快捷指令「剪贴板喂给时屿小黑洞」，随时敲两下机背一键吸入。")
                    .font(appearance.bodyFont(11.5))
                    .foregroundColor(AppColors.textSecondary)
            }
            .padding(10)
            .background(AppColors.subtleSurface.opacity(0.65))
            .cornerRadius(12)
        }
        .padding(14)
        .background(AppColors.cardSurface)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorder, lineWidth: 1))
    }

    private func modeExplanation(_ mode: ShareMode) -> String {
        switch mode {
        case .local: return "始终只在手机本地使用 Apple Vision 识图与桌面同源解析规则，不发给电脑。"
        case .ocr: return "连接电脑时仅发送脱敏后的文字，调用电脑当前 AI；断联自动回退手机本地解析。"
        case .image: return "连接电脑时发送压缩截图（文字仍只传脱敏正文），可能调用电脑配置的第三方 API。"
        }
    }

    private var fontSettingsCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: "textformat")
                    .foregroundColor(AppColors.primary)
                VStack(alignment: .leading, spacing: 2) {
                    Text("修改字体")
                        .font(appearance.bodyFont(15.5, weight: .semibold))
                        .foregroundColor(AppColors.textPrimary)
                    Text("即时应用到全端界面、星云时钟与日程表")
                        .font(appearance.bodyFont(11.5))
                        .foregroundColor(AppColors.textSecondary)
                }
                Spacer()
                if appearance.preset != .default || appearance.scale != .standard {
                    Button("恢复默认") { store.resetFonts() }
                        .font(appearance.bodyFont(11.5, weight: .medium))
                        .foregroundColor(AppColors.primary)
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .bottom) {
                    Text("09:30")
                        .font(appearance.clockFont(22, weight: .light))
                        .foregroundColor(AppColors.primary)
                    Spacer()
                    Text("\(appearance.preset.label) · \(appearance.scale.label) (\(Int(appearance.scale.scale * 100))%)")
                        .font(appearance.bodyFont(11))
                        .foregroundColor(AppColors.textSecondary)
                }
                Text("晨光星轨 · 数据结构实验代码联调")
                    .font(appearance.bodyFont(13.5, weight: .medium))
                    .foregroundColor(AppColors.textPrimary)
                Text("Aa Bb Cc 0123456789 · 今日待办与周日程预览")
                    .font(appearance.monoFont(11.5))
                    .foregroundColor(AppColors.textSecondary)
            }
            .padding(11)
            .background(AppColors.subtleSurface.opacity(0.75))
            .cornerRadius(12)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppColors.cardBorderStrong, lineWidth: 1))

            VStack(spacing: 6) {
                ForEach(AppFontPreset.allCases) { preset in
                    let selected = appearance.preset == preset
                    Button {
                        store.setFontPreset(preset)
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 8) {
                                    Text(preset.label)
                                        .font(appearance.bodyFont(13.5, weight: selected ? .semibold : .medium))
                                        .foregroundColor(selected ? AppColors.primary : AppColors.textPrimary)
                                    Text("\(preset.samplePrimary) \(preset.sampleMeta)")
                                        .font(.system(size: 12, design: preset.bodyDesign))
                                        .foregroundColor(AppColors.textSecondary)
                                }
                                Text(preset.descriptionText)
                                    .font(appearance.bodyFont(11))
                                    .foregroundColor(AppColors.textMuted)
                            }
                            Spacer()
                            if selected {
                                Image(systemName: "checkmark.circle.fill")
                                    .foregroundColor(AppColors.primary)
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(selected ? AppColors.primarySoft : AppColors.subtleSurface.opacity(0.5))
                        .cornerRadius(12)
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(selected ? AppColors.primary : AppColors.cardBorder, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }

            HStack(spacing: 6) {
                ForEach(AppFontScale.allCases) { scaleOption in
                    let selected = appearance.scale == scaleOption
                    Button {
                        store.setFontScale(scaleOption)
                    } label: {
                        VStack(spacing: 2) {
                            Text(scaleOption.label)
                                .font(appearance.bodyFont(12, weight: selected ? .semibold : .regular))
                                .foregroundColor(selected ? AppColors.primary : AppColors.textPrimary)
                            Text("\(Int(scaleOption.scale * 100))%")
                                .font(appearance.monoFont(10))
                                .foregroundColor(selected ? AppColors.primary : AppColors.textMuted)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .background(selected ? AppColors.primarySoft : AppColors.subtleSurface.opacity(0.65))
                        .cornerRadius(10)
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(selected ? AppColors.primary : AppColors.cardBorder, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(14)
        .background(AppColors.cardSurface)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorder, lineWidth: 1))
    }

    private var pcBridgeCard: some View {
        HStack(spacing: 10) {
            Image(systemName: "laptopcomputer")
                .font(.system(size: 18))
                .foregroundColor(AppColors.primaryAccent)
            VStack(alignment: .leading, spacing: 2) {
                Text("跨网电脑互联")
                    .font(appearance.bodyFont(14.5, weight: .semibold))
                    .foregroundColor(AppColors.textPrimary)
                Text(pcStatusDescription)
                    .font(appearance.bodyFont(11.5))
                    .foregroundColor(AppColors.textSecondary)
            }
            Spacer()
            Button("管理连接") { store.pcSheetOpen = true }
                .font(appearance.bodyFont(12.5, weight: .semibold))
                .foregroundColor(AppColors.primary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(AppColors.primarySoft)
                .clipShape(Capsule())
        }
        .padding(14)
        .background(AppColors.cardSurface)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorder, lineWidth: 1))
    }

    private var pcStatusDescription: String {
        switch store.relay.status {
        case .connected where !store.relay.peers.isEmpty:
            return "电脑在线 · \(store.relay.activeRelay ?? "已加密连接")"
        case .connected:
            return "中继已连接 · 等待电脑上线"
        case .connecting, .reconnecting:
            return "正在连接跨网中继…"
        default:
            return store.pairCode.isEmpty ? "未配对电脑，点击管理连接输入配对码" : "已保存配对码（当前未连接）"
        }
    }

    private var dataManagementCard: some View {
        let parts = store.dataSummary.formatParts()
        let canClear = store.dataSummary.hasAnyData || store.relay.status != .disabled
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "trash.fill")
                    .foregroundColor(AppColors.nowRose)
                VStack(alignment: .leading, spacing: 2) {
                    Text("本地数据管理")
                        .font(appearance.bodyFont(15, weight: .semibold))
                        .foregroundColor(AppColors.textPrimary)
                    Text("清空本机保存的所有日程、待办、目标、星云对象、监控源与互联记录")
                        .font(appearance.bodyFont(11.5))
                        .foregroundColor(AppColors.textSecondary)
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                Text(parts.isEmpty ? "当前本机暂无数据记录" : "当前本机数据：\(parts.joined(separator: " · "))")
                    .font(appearance.bodyFont(12))
                    .foregroundColor(parts.isEmpty ? AppColors.textMuted : AppColors.textPrimary)
                Text("删除后不可恢复，重启应用后也不会重新填充示例数据；仅影响本机，不删除电脑端记录。")
                    .font(appearance.bodyFont(11))
                    .foregroundColor(AppColors.textMuted)
            }
            .padding(11)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(AppColors.subtleSurface.opacity(0.6))
            .cornerRadius(12)

            Button {
                confirmClearOpen = true
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "trash")
                    Text(canClear ? "删除所有数据" : "本地数据已清空")
                        .font(appearance.bodyFont(13.5, weight: .semibold))
                }
                .foregroundColor(canClear ? AppColors.nowRose : AppColors.textMuted)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 10)
                .background(canClear ? AppColors.nowRose.opacity(0.18) : AppColors.subtleSurface)
                .cornerRadius(12)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(canClear ? AppColors.nowRose.opacity(0.55) : AppColors.cardBorder, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(!canClear)
        }
        .padding(14)
        .background(AppColors.cardSurface)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.nowRose.opacity(0.28), lineWidth: 1))
    }
}
