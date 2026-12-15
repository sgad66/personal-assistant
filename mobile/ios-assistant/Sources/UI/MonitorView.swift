import SwiftUI

struct MonitorView: View {
    @ObservedObject var store: ShiyuStore
    @Environment(\.appAppearance) private var appearance

    @State private var showAddForm = false
    @State private var addKind: MonitorSourceKind = .github
    @State private var addRepoEvent: MonitorRepoEvent = .commits
    @State private var addInput = ""
    @State private var addName = ""
    @State private var addKeywords = ""
    @State private var query = ""
    @State private var checking = false

    private var filteredSources: [MonitorSource] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return store.monitorSources }
        return store.monitorSources.filter { src in
            src.name.lowercased().contains(q) ||
            src.url.lowercased().contains(q) ||
            src.updates.contains { $0.title.lowercased().contains(q) || $0.summary.lowercased().contains(q) }
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                headerRow
                if let notice = store.monitorNotice {
                    HStack {
                        Text(notice)
                            .font(appearance.bodyFont(12))
                            .foregroundColor(AppColors.textPrimary)
                        Spacer()
                        Button { store.monitorNotice = nil } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 11))
                                .foregroundColor(AppColors.textSecondary)
                        }
                    }
                    .padding(10)
                    .background(AppColors.subtleSurface)
                    .cornerRadius(12)
                }

                // WeChat / QQ / Black Hole capture summary card
                blackHoleCaptureCard

                // Search bar
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .foregroundColor(AppColors.textMuted)
                    TextField("搜索监控源与动态…", text: $query)
                        .font(appearance.bodyFont(13))
                        .foregroundColor(AppColors.textPrimary)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(AppColors.cardSurface)
                .cornerRadius(12)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppColors.cardBorder, lineWidth: 1))

                if showAddForm {
                    addSourceCard
                }

                // Mobile independent sources
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("手机独立监控（GitHub / RSS / 公开网页）")
                            .font(appearance.bodyFont(14, weight: .semibold))
                            .foregroundColor(AppColors.textPrimary)
                        Spacer()
                        Button(showAddForm ? "收起" : "+ 添加") {
                            withAnimation { showAddForm.toggle() }
                        }
                        .font(appearance.bodyFont(12.5, weight: .semibold))
                        .foregroundColor(AppColors.primary)
                    }

                    if filteredSources.isEmpty {
                        Text("暂无监控源。点右上角「+ 添加」可独立跟踪公开 GitHub 仓库、RSS 订阅或网页正文变化。")
                            .font(appearance.bodyFont(12.5))
                            .foregroundColor(AppColors.textSecondary)
                            .padding(14)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(AppColors.cardSurface)
                            .cornerRadius(14)
                    } else {
                        ForEach(filteredSources) { src in
                            sourceCard(src)
                        }
                    }
                }

                // Paired Desktop Monitor Station
                desktopMonitorSection
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 28)
        }
    }

    private var headerRow: some View {
        HStack {
            VStack(alignment: .leading, spacing: 3) {
                Text("监控站")
                    .font(appearance.bodyFont(21, weight: .semibold))
                    .foregroundColor(AppColors.textPrimary)
                Text("手机独立监测与电脑监控站互通")
                    .font(appearance.bodyFont(12.5))
                    .foregroundColor(AppColors.textSecondary)
            }
            Spacer()
            Button {
                guard !checking else { return }
                checking = true
                Task {
                    await store.checkAllMonitors()
                    checking = false
                }
            } label: {
                HStack(spacing: 4) {
                    if checking {
                        ProgressView().scaleEffect(0.75)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 12, weight: .semibold))
                    }
                    Text("刷新")
                        .font(appearance.bodyFont(12.5, weight: .semibold))
                }
                .foregroundColor(AppColors.primary)
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .background(AppColors.primarySoft)
                .clipShape(Capsule())
            }
            .buttonStyle(.plain)
        }
    }

    private var blackHoleCaptureCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: "circle.dashed.inset.filled")
                    .foregroundColor(AppColors.warning)
                Text("小黑洞采集与消息排程")
                    .font(appearance.bodyFont(15, weight: .semibold))
                    .foregroundColor(AppColors.textPrimary)
                Spacer()
                Button("吞入剪贴板") {
                    store.grabClipboardIntoBlackHole()
                }
                .font(appearance.bodyFont(12, weight: .semibold))
                .foregroundColor(AppColors.primary)
            }
            Text("iOS 不允许后台读取微信/QQ 通知。在微信或 QQ 中复制消息或截屏，通过「分享 → 时屿黑洞」、快捷指令/轻点背面或直接点按小黑洞即可提取并排入日程。")
                .font(appearance.bodyFont(12))
                .foregroundColor(AppColors.textSecondary)
                .fixedSize(horizontal: false, vertical: true)

            if !store.captureBook.entries.isEmpty {
                Divider().background(AppColors.cardBorder)
                ForEach(store.captureBook.entries.prefix(5)) { entry in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(entry.draft.title)
                                .font(appearance.bodyFont(13.5, weight: .medium))
                                .foregroundColor(AppColors.textPrimary)
                            Text("\(entry.source) · \(entry.engine)")
                                .font(appearance.bodyFont(11))
                                .foregroundColor(AppColors.textSecondary)
                        }
                        Spacer()
                        if let slot = entry.toScheduleItem() {
                            Button("查看") {
                                store.selectedDayOffset = slot.dayOffset
                                store.activeTab = .today
                            }
                            .font(appearance.bodyFont(12, weight: .semibold))
                            .foregroundColor(AppColors.primary)
                        }
                        Button {
                            store.removeStoredCapture(entry.id)
                        } label: {
                            Image(systemName: "trash")
                                .font(.system(size: 12))
                                .foregroundColor(AppColors.textMuted)
                        }
                    }
                    .padding(.vertical, 3)
                }
            }
        }
        .padding(14)
        .background(AppColors.cardSurface)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorder, lineWidth: 1))
    }

    private var addSourceCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Picker("类型", selection: $addKind) {
                ForEach(MonitorSourceKind.allCases, id: \.rawValue) { k in
                    Text(k.label).tag(k)
                }
            }
            .pickerStyle(.segmented)

            if addKind == .github {
                Picker("事件", selection: $addRepoEvent) {
                    ForEach(MonitorRepoEvent.allCases, id: \.rawValue) { e in
                        Text(e.label).tag(e)
                    }
                }
                .pickerStyle(.segmented)
            }

            TextField(
                addKind == .github ? "仓库全称（如 owner/repo）" : "公开 https:// 地址",
                text: $addInput
            )
            .font(appearance.bodyFont(13))
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .padding(10)
            .background(AppColors.subtleSurface)
            .cornerRadius(10)

            TextField("备注名（选填）", text: $addName)
                .font(appearance.bodyFont(13))
                .padding(10)
                .background(AppColors.subtleSurface)
                .cornerRadius(10)

            TextField("关键词过滤（逗号分隔，选填）", text: $addKeywords)
                .font(appearance.bodyFont(13))
                .padding(10)
                .background(AppColors.subtleSurface)
                .cornerRadius(10)

            Button {
                store.addMonitorSource(
                    kind: addKind,
                    rawInput: addInput,
                    repoEvent: addRepoEvent,
                    keywordsRaw: addKeywords,
                    customName: addName
                )
                addInput = ""
                addName = ""
                addKeywords = ""
                showAddForm = false
            } label: {
                Text("保存并立即检查")
                    .font(appearance.bodyFont(13.5, weight: .semibold))
                    .foregroundColor(AppColors.onPrimary)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
                    .background(AppColors.primary)
                    .cornerRadius(12)
            }
            .buttonStyle(.plain)
            .disabled(addInput.trimmingCharacters(in: .whitespaces).isEmpty)
        }
        .padding(14)
        .background(AppColors.cardSurface)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorderStrong, lineWidth: 1))
    }

    private func sourceCard(_ src: MonitorSource) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(src.kind.label)
                    .font(appearance.bodyFont(10.5, weight: .semibold))
                    .foregroundColor(AppColors.primary)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(AppColors.primarySoft)
                    .clipShape(Capsule())
                Text(src.name)
                    .font(appearance.bodyFont(14.5, weight: .semibold))
                    .foregroundColor(AppColors.textPrimary)
                    .lineLimit(1)
                Spacer()
                Button {
                    Task { await store.checkMonitorSource(src.id) }
                } label: {
                    Image(systemName: "arrow.clockwise")
                        .font(.system(size: 13))
                        .foregroundColor(AppColors.primary)
                }
                Button {
                    store.removeMonitorSource(src.id)
                } label: {
                    Image(systemName: "trash")
                        .font(.system(size: 13))
                        .foregroundColor(AppColors.textMuted)
                }
            }
            if let err = src.lastError {
                Text(err)
                    .font(appearance.bodyFont(11.5))
                    .foregroundColor(AppColors.nowRose)
            }
            if src.updates.isEmpty {
                Text("暂无动态，点右上角刷新获取")
                    .font(appearance.bodyFont(12))
                    .foregroundColor(AppColors.textSecondary)
            } else {
                ForEach(src.updates.prefix(3)) { u in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(u.title)
                            .font(appearance.bodyFont(13, weight: .medium))
                            .foregroundColor(AppColors.textPrimary)
                            .lineLimit(2)
                        if !u.summary.isEmpty {
                            Text(u.summary)
                                .font(appearance.bodyFont(11.5))
                                .foregroundColor(AppColors.textSecondary)
                                .lineLimit(2)
                        }
                    }
                    .padding(.top, 2)
                }
            }
        }
        .padding(13)
        .background(AppColors.cardSurface)
        .cornerRadius(15)
        .overlay(RoundedRectangle(cornerRadius: 15).stroke(AppColors.cardBorder, lineWidth: 1))
    }

    private var desktopMonitorSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("电脑监控站（公众号 / 邮件 / 校园网）")
                    .font(appearance.bodyFont(14, weight: .semibold))
                    .foregroundColor(AppColors.textPrimary)
                Spacer()
                if store.relay.isConnected {
                    Button("同步") { Task { await store.refreshDesktopMonitor() } }
                        .font(appearance.bodyFont(12.5, weight: .semibold))
                        .foregroundColor(AppColors.primary)
                } else {
                    Button("去配对") { store.pcSheetOpen = true }
                        .font(appearance.bodyFont(12.5, weight: .semibold))
                        .foregroundColor(AppColors.warning)
                }
            }

            if let snap = store.desktopMonitor {
                VStack(alignment: .leading, spacing: 8) {
                    Text("桌面端状态：\(snap.stationSummary) · 订阅 \(snap.feeds.count) · 公众号 \(snap.wechatAccounts.count) · 网站 \(snap.websites.count)")
                        .font(appearance.bodyFont(12))
                        .foregroundColor(AppColors.textSecondary)
                    ForEach(snap.wechatAccounts.prefix(4)) { acc in
                        VStack(alignment: .leading, spacing: 2) {
                            Text("公众号 · \(acc.name)")
                                .font(appearance.bodyFont(12.5, weight: .semibold))
                                .foregroundColor(AppColors.primary)
                            if let t = acc.articleTitle {
                                Text(t)
                                    .font(appearance.bodyFont(12))
                                    .foregroundColor(AppColors.textPrimary)
                                    .lineLimit(2)
                            }
                        }
                    }
                    ForEach(snap.emailUpdates.prefix(3)) { mail in
                        VStack(alignment: .leading, spacing: 2) {
                            Text("邮件 · \(mail.subject)")
                                .font(appearance.bodyFont(12.5, weight: .semibold))
                                .foregroundColor(AppColors.warning)
                            if let sum = mail.digestSummary {
                                Text(sum)
                                    .font(appearance.bodyFont(12))
                                    .foregroundColor(AppColors.textSecondary)
                                    .lineLimit(2)
                            }
                        }
                    }
                }
                .padding(13)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(AppColors.cardSurface)
                .cornerRadius(15)
                .overlay(RoundedRectangle(cornerRadius: 15).stroke(AppColors.cardBorder, lineWidth: 1))
            } else {
                Text(store.relay.isConnected ? "已连接电脑，点击「同步」拉取桌面公众号、邮件与网站监听动态。" : "配对桌面端时屿后，可在此同步查看电脑监控站的公众号、邮件与校园网通知。")
                    .font(appearance.bodyFont(12.5))
                    .foregroundColor(AppColors.textSecondary)
                    .padding(13)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(AppColors.cardSurface)
                    .cornerRadius(15)
            }
        }
    }
}
