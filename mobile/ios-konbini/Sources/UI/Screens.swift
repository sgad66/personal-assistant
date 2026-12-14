import SwiftUI

public struct KonbiniRootView: View {
    @ObservedObject public var vm: KonbiniViewModel
    @State private var showQrScanner = false

    public var body: some View {
        ZStack {
            KonbiniBackdropView(weatherMood: vm.prefs.weatherMood)

            VStack(spacing: 0) {
                if let msg = vm.statusBanner {
                    HStack {
                        Text("▸ \(msg)")
                            .font(.system(size: 11, weight: .bold, design: .monospaced))
                            .foregroundColor(KonbiniColors.warmLamp)
                        Spacer()
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(KonbiniColors.lcdBg.opacity(0.96))
                    .overlay(Rectangle().stroke(KonbiniColors.shelfWarmGlow, lineWidth: 2))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                }

                Group {
                    switch vm.tab {
                    case .counter:
                        CounterScreenView(vm: vm)
                    case .archive:
                        ArchiveScreenView(vm: vm)
                    case .sync:
                        SyncConsoleScreenView(vm: vm, onScanQr: { showQrScanner = true })
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(.top, 4)

                // Chunky retro register bottom navigation bar
                HStack(spacing: 6) {
                    ForEach(KonbiniTab.allCases, id: \.self) { tab in
                        let active = vm.tab == tab
                        let badge: String? = {
                            switch tab {
                            case .counter: return vm.activeReceipts.isEmpty ? nil : "\(vm.activeReceipts.count)"
                            case .archive: return vm.archivedReceipts.isEmpty ? nil : "\(vm.archivedReceipts.count)"
                            case .sync: return nil
                            }
                        }()
                        Button {
                            vm.feedback.keyClick()
                            vm.tab = tab
                        } label: {
                            HStack(spacing: 5) {
                                if tab == .sync {
                                    Rectangle()
                                        .fill(vm.isOnline ? KonbiniColors.ledGreen : KonbiniColors.neonCyan)
                                        .frame(width: 7, height: 7)
                                        .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
                                }
                                Text(badge != nil ? "\(tab.rawValue)·\(badge!)" : tab.rawValue)
                                    .font(.system(size: 12, weight: .heavy, design: .monospaced))
                                    .foregroundColor(active ? KonbiniColors.inkCharcoal : KonbiniColors.textPrimary)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                            .pixelBevel(
                                background: active ? KonbiniColors.shelfWarmGlow : KonbiniColors.registerFace,
                                highlight: active ? KonbiniColors.warmLamp : KonbiniColors.registerHighlight,
                                borderWidth: 1.5
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(5)
                .pixelBevel(background: KonbiniColors.registerDark)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
            }
        }
        .fullScreenCover(isPresented: $showQrScanner) {
            QrScannerSheetView(
                onScanned: { code in
                    showQrScanner = false
                    vm.pairWithQr(code)
                },
                onCancel: {
                    showQrScanner = false
                }
            )
        }
    }
}

private struct CounterScreenView: View {
    @ObservedObject var vm: KonbiniViewModel

    var body: some View {
        VStack(spacing: 0) {
            PrinterHeadBezelView(
                isOnline: vm.isOnline,
                desktopName: vm.pairing.desktopName,
                isPrinting: vm.busy,
                weatherStamp: vm.weatherStamp,
                nextSerial: vm.prefs.nextSerial,
                pendingCount: vm.outboxCount,
                feedback: vm.feedback,
                onCycleWeather: { vm.cycleWeatherMood() },
                onOpenSync: { vm.tab = .sync }
            )
            .padding(.horizontal, 10)

            if vm.activeReceipts.isEmpty && !vm.busy {
                Spacer()
                VStack(spacing: 6) {
                    Text("★ 出纸口已清空 ★")
                        .font(.system(size: 14, weight: .heavy, design: .monospaced))
                        .foregroundColor(KonbiniColors.warmLamp)
                    Text("所有小票都已撕下归档。\n在下方输入灵感、待办或日程，嘀一声吐出新小票。")
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(KonbiniColors.textSub)
                        .multilineTextAlignment(.center)
                }
                .padding(18)
                .frame(maxWidth: .infinity)
                .pixelBevel(background: KonbiniColors.registerDark.opacity(0.86))
                .padding(.horizontal, 22)
                Spacer()
            } else {
                ScrollView {
                    LazyVStack(spacing: 12) {
                        if vm.busy {
                            HStack {
                                Text("▪ 热敏头加热中 · 正在接收 AI 回执...")
                                    .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                                    .foregroundColor(KonbiniColors.inkCharcoal)
                                Spacer()
                                Text("FEED")
                                    .font(.system(size: 10, weight: .heavy, design: .monospaced))
                                    .foregroundColor(KonbiniColors.stampCoral)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .background(KonbiniColors.paperCream)
                            .overlay(Rectangle().stroke(KonbiniColors.paperRule, lineWidth: 1))
                        }

                        ForEach(vm.activeReceipts) { receipt in
                            ThermalReceiptView(
                                receipt: receipt,
                                animatePrint: receipt.receiptId == vm.animatingReceiptId,
                                tearable: true,
                                feedback: vm.feedback,
                                onTearArchive: { vm.tearArchiveReceipt(receipt.receiptId) },
                                onTagClick: { vm.openTagFilter($0) }
                            )
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 0)
                    .padding(.bottom, 14)
                }
                .konbiniScrollClipDisabled()
            }

            if vm.lastTornReceiptId != nil {
                HStack {
                    Text("✂ 已撕下小票并归档至「票据箱」")
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundColor(KonbiniColors.warmLamp)
                    Spacer()
                    Button {
                        vm.undoLastTear()
                    } label: {
                        Text("撤销")
                            .font(.system(size: 11, weight: .heavy, design: .monospaced))
                            .foregroundColor(.white)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(KonbiniColors.stampCoral)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .background(KonbiniColors.lcdBg)
                .overlay(Rectangle().stroke(KonbiniColors.shelfWarmGlow, lineWidth: 2))
                .padding(.horizontal, 10)
                .padding(.bottom, 6)
            }

            RegisterInputDeckView(
                draft: $vm.draft,
                selectedCategory: vm.selectedCategory,
                busy: vm.busy,
                scanFlashSignal: vm.scanFlashSignal,
                pendingImageLabel: vm.pendingImage?.fileName,
                isRecordingVoice: vm.isRecordingVoice,
                feedback: vm.feedback,
                onCategoryChange: { vm.selectedCategory = $0 },
                onImageSelected: { vm.attachImageData($0) },
                onClearImage: { vm.pendingImage = nil },
                onToggleVoice: { vm.toggleVoiceInput() },
                onSubmit: { vm.submitInput() }
            )
            .padding(.horizontal, 10)
        }
    }
}

private struct ArchiveScreenView: View {
    @ObservedObject var vm: KonbiniViewModel
    @State private var showAddSchedule = false

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                ForEach(ArchiveSubTab.allCases, id: \.self) { sub in
                    let active = vm.archiveSubTab == sub
                    let count = sub == .receipts ? vm.archivedReceipts.count : vm.allEvents.count
                    Button {
                        vm.feedback.keyClick()
                        vm.archiveSubTab = sub
                    } label: {
                        Text("\(sub.rawValue) (\(count))")
                            .font(.system(size: 12, weight: .heavy, design: .monospaced))
                            .foregroundColor(active ? KonbiniColors.inkCharcoal : KonbiniColors.textPrimary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 7)
                            .pixelBevel(
                                background: active ? KonbiniColors.shelfWarmGlow : KonbiniColors.registerFace,
                                highlight: active ? KonbiniColors.warmLamp : KonbiniColors.registerHighlight,
                                borderWidth: 1.5
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(6)
            .pixelBevel(background: KonbiniColors.registerDark)

            if vm.archiveSubTab == .receipts {
                receiptArchiveBody
            } else {
                scheduleRollBody
            }
        }
        .padding(.horizontal, 10)
        .sheet(isPresented: $showAddSchedule) {
            QuickScheduleSheetView(
                onDismiss: { showAddSchedule = false },
                onConfirm: { title, startMs, endMs, loc in
                    showAddSchedule = false
                    vm.createQuickSchedule(title: title, startAt: startMs, endAt: endMs, location: loc)
                }
            )
        }
    }

    private var receiptArchiveBody: some View {
        let archived = vm.archivedReceipts
        let filtered = ReceiptFormatter.filterReceiptsByQuery(archived, query: vm.archiveQuery)
        let allTags = Array(NSOrderedSet(array: archived.flatMap(\.tags)).array.compactMap { $0 as? String }.prefix(12))

        return VStack(spacing: 8) {
            HStack(spacing: 8) {
                Text("|||")
                    .font(.system(size: 12, weight: .heavy, design: .monospaced))
                    .foregroundColor(KonbiniColors.shelfWarmGlow)
                TextField("按条码 KBN-... / #标签 / 关键词检索小票", text: $vm.archiveQuery)
                    .font(.system(size: 13, design: .monospaced))
                    .foregroundColor(KonbiniColors.lcdText)
                    .tint(KonbiniColors.shelfWarmGlow)
                if !vm.archiveQuery.isEmpty {
                    Button {
                        vm.feedback.keyClick()
                        vm.archiveQuery = ""
                    } label: {
                        Text("清空")
                            .font(.system(size: 11, weight: .bold, design: .monospaced))
                            .foregroundColor(KonbiniColors.stampCoral)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(KonbiniColors.lcdBg)
            .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 2))

            if !allTags.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(allTags, id: \.self) { tag in
                            let selected = vm.archiveQuery.caseInsensitiveCompare(tag) == .orderedSame
                            Button {
                                vm.feedback.keyClick()
                                vm.archiveQuery = selected ? "" : tag
                            } label: {
                                Text("#\(tag)")
                                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                                    .foregroundColor(selected ? KonbiniColors.inkCharcoal : KonbiniColors.warmLamp)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(selected ? KonbiniColors.shelfWarmGlow : KonbiniColors.registerFace)
                                    .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }

            if filtered.isEmpty {
                Spacer()
                VStack(spacing: 6) {
                    Text(archived.isEmpty ? "票据箱还是空的" : "没有匹配的小票")
                        .font(.system(size: 13.5, weight: .bold, design: .monospaced))
                        .foregroundColor(KonbiniColors.warmLamp)
                    Text(archived.isEmpty ? "回到「收银台」，左右滑撕任意小票，即可按条码和标签收纳到这里。" : "换一个条码、#标签或清空搜索框试试。")
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(KonbiniColors.textSub)
                        .multilineTextAlignment(.center)
                }
                .padding(18)
                .frame(maxWidth: .infinity)
                .pixelBevel(background: KonbiniColors.registerDark.opacity(0.88))
                .padding(.horizontal, 12)
                Spacer()
            } else {
                ScrollView {
                    LazyVStack(spacing: 12) {
                        ForEach(filtered) { receipt in
                            VStack(spacing: 0) {
                                ThermalReceiptView(
                                    receipt: receipt,
                                    animatePrint: false,
                                    tearable: false,
                                    feedback: vm.feedback,
                                    onTagClick: { vm.archiveQuery = $0 }
                                )
                                HStack {
                                    Text("已归档 · \(receipt.barcodeCode)")
                                        .font(.system(size: 10, design: .monospaced))
                                        .foregroundColor(KonbiniColors.textSub)
                                    Spacer()
                                    Button {
                                        vm.feedback.scanBeep()
                                        vm.reprintReceipt(receipt.receiptId)
                                    } label: {
                                        Text("↺ 重新出纸")
                                            .font(.system(size: 11, weight: .bold, design: .monospaced))
                                            .foregroundColor(KonbiniColors.lcdText)
                                            .padding(.horizontal, 7)
                                            .padding(.vertical, 2)
                                            .overlay(Rectangle().stroke(KonbiniColors.lcdText.opacity(0.5), lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)

                                    Button {
                                        vm.feedback.keyClick()
                                        vm.deleteReceipt(receipt.receiptId)
                                    } label: {
                                        Text("删除")
                                            .font(.system(size: 11, weight: .bold, design: .monospaced))
                                            .foregroundColor(KonbiniColors.stampCoral)
                                            .padding(.horizontal, 7)
                                            .padding(.vertical, 2)
                                            .overlay(Rectangle().stroke(KonbiniColors.stampCoral.opacity(0.6), lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(KonbiniColors.registerDark)
                                .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
                            }
                        }
                    }
                    .padding(.horizontal, 4)
                    .padding(.bottom, 14)
                }
            }
        }
    }

    private var scheduleRollBody: some View {
        let dayDf: DateFormatter = {
            let d = DateFormatter()
            d.locale = Locale(identifier: "zh_CN")
            d.dateFormat = "M月d日 EEEE"
            return d
        }()
        let hmDf: DateFormatter = {
            let d = DateFormatter()
            d.dateFormat = "HH:mm"
            return d
        }()
        let events = vm.allEvents

        return VStack(spacing: 8) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("热敏日程卷 · 24H 排班表")
                        .font(.system(size: 12.5, weight: .heavy, design: .monospaced))
                        .foregroundColor(KonbiniColors.warmLamp)
                    Text(vm.isOnline ? "已与电脑端日程双向联动" : "离线本机日程 · 联机后自动同步")
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundColor(KonbiniColors.textSub)
                }
                Spacer()
                Button {
                    vm.feedback.keyClick()
                    showAddSchedule = true
                } label: {
                    Text("+ 补记")
                        .font(.system(size: 11.5, weight: .heavy, design: .monospaced))
                        .foregroundColor(.white)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .pixelBevel(background: KonbiniColors.scanOrange, highlight: Color(hex: 0xFFB088), shadow: Color(hex: 0x9C3014), borderWidth: 1.5)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .pixelBevel(background: KonbiniColors.registerFace)

            if events.isEmpty {
                Spacer()
                VStack(spacing: 6) {
                    Text("=== 今日日程卷为空 ===")
                        .font(.system(size: 13, weight: .heavy, design: .monospaced))
                        .foregroundColor(KonbiniColors.inkCharcoal)
                    Text("在收银台输入「明天下午3点开会」或点击右上角「+ 补记」，即刻打印入卷。")
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(KonbiniColors.inkSub)
                        .multilineTextAlignment(.center)
                }
                .padding(18)
                .frame(maxWidth: .infinity)
                .background(KonbiniColors.paperCream)
                .overlay(Rectangle().stroke(KonbiniColors.paperRule, lineWidth: 2))
                .padding(.horizontal, 12)
                Spacer()
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 8) {
                        VStack {
                            Text("★ 24H 日程出货清单 ★")
                                .font(.system(size: 13.5, weight: .heavy, design: .monospaced))
                                .foregroundColor(KonbiniColors.inkCharcoal)
                            Text("--------------------------------")
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundColor(KonbiniColors.paperRule)
                        }
                        .frame(maxWidth: .infinity)

                        ForEach(events) { ev in
                            let dayStr = dayDf.string(from: Date(timeIntervalSince1970: TimeInterval(ev.startAt) / 1000.0))
                            let startStr = hmDf.string(from: Date(timeIntervalSince1970: TimeInterval(ev.startAt) / 1000.0))
                            let endStr = hmDf.string(from: Date(timeIntervalSince1970: TimeInterval(ev.endAt) / 1000.0))
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    HStack(spacing: 6) {
                                        Text("\(dayStr) \(startStr)-\(endStr)")
                                            .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                                            .foregroundColor(KonbiniColors.inkSub)
                                        if ev.hasConflict {
                                            Text("【冲突】")
                                                .font(.system(size: 10, weight: .heavy, design: .monospaced))
                                                .foregroundColor(KonbiniColors.stampCoral)
                                        }
                                    }
                                    Text(ev.title)
                                        .font(.system(size: 13, weight: .bold, design: .monospaced))
                                        .foregroundColor(KonbiniColors.inkCharcoal)
                                    if let loc = ev.location, !loc.isEmpty {
                                        Text("@ \(loc)")
                                            .font(.system(size: 10.5, design: .monospaced))
                                            .foregroundColor(KonbiniColors.inkSub)
                                    }
                                }
                                Spacer()
                                Button {
                                    vm.cancelScheduleEvent(ev)
                                } label: {
                                    Text("取消")
                                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                                        .foregroundColor(KonbiniColors.stampCoral)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 3)
                                        .overlay(Rectangle().stroke(KonbiniColors.stampCoral, lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(KonbiniColors.paperEdge.opacity(0.55))
                            .overlay(Rectangle().stroke(KonbiniColors.paperRule, lineWidth: 1))
                        }
                    }
                    .padding(14)
                }
                .background(KonbiniColors.paperCream)
                .overlay(Rectangle().stroke(KonbiniColors.paperRule, lineWidth: 2))
            }
        }
    }
}

private struct SyncConsoleScreenView: View {
    @ObservedObject var vm: KonbiniViewModel
    let onScanQr: () -> Void

    @State private var showManual = false
    @State private var hostInput = ""
    @State private var portInput = ""
    @State private var codeInput = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                // 1. Desktop LAN Pairing Card
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        HStack(spacing: 8) {
                            Rectangle()
                                .fill(vm.isOnline ? KonbiniColors.ledGreen : (vm.pairing.isPaired ? KonbiniColors.ledAmber : KonbiniColors.neonCyan))
                                .frame(width: 10, height: 10)
                                .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
                            Text(vm.isOnline ? "PC 已联机 · \(vm.pairing.desktopName.isEmpty ? "电脑端" : vm.pairing.desktopName)" : (vm.pairing.isPaired ? "已配对 · 等待电脑上线" : "独立离线收银模式"))
                                .font(.system(size: 13, weight: .heavy, design: .monospaced))
                                .foregroundColor(KonbiniColors.warmLamp)
                        }
                        Spacer()
                        Text(vm.lastSyncAt > 0 ? formatTime(vm.lastSyncAt) : "LOCAL")
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(KonbiniColors.lcdText)
                    }

                    VStack(alignment: .leading, spacing: 3) {
                        Text("累计出票: \(vm.receipts.count) 张  |  已归档: \(vm.archivedReceipts.count) 张")
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundColor(KonbiniColors.lcdText)
                        Text("同步日程: \(vm.allEvents.count) 条  |  待补传小票: \(vm.outboxCount) 张")
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundColor(KonbiniColors.lcdAmber)
                        if vm.pairing.isPaired {
                            Text("主机: \(vm.pairing.hosts.joined(separator: ", ")):\(vm.pairing.port)")
                                .font(.system(size: 10, design: .monospaced))
                                .foregroundColor(KonbiniColors.textSub)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(KonbiniColors.lcdBg)
                    .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1.5))

                    Button {
                        vm.feedback.keyClick()
                        onScanQr()
                    } label: {
                        Text(vm.pairing.isPaired ? "📷 重新扫码配对电脑端" : "📷 扫码连接电脑端")
                            .font(.system(size: 13.5, weight: .heavy, design: .monospaced))
                            .foregroundColor(.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 11)
                            .pixelBevel(background: KonbiniColors.scanOrange, highlight: Color(hex: 0xFFB088), shadow: Color(hex: 0x9C3014))
                    }
                    .buttonStyle(.plain)
                    .disabled(vm.busy)

                    HStack(spacing: 8) {
                        if vm.pairing.isPaired {
                            Button {
                                vm.feedback.keyClick()
                                Task { await vm.syncNow(silent: false) }
                            } label: {
                                Text("🔄 立即同步")
                                    .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                                    .foregroundColor(KonbiniColors.lcdText)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 8)
                                    .pixelBevel(background: KonbiniColors.registerRaised, borderWidth: 1.5)
                            }
                            .buttonStyle(.plain)
                        }

                        Button {
                            vm.feedback.keyClick()
                            showManual.toggle()
                        } label: {
                            Text(showManual ? "▲ 收起手动配对" : "⌨ 手动输入配对码")
                                .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                                .foregroundColor(KonbiniColors.textPrimary)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 8)
                                .pixelBevel(background: KonbiniColors.registerFace, borderWidth: 1.5)
                        }
                        .buttonStyle(.plain)

                        if vm.pairing.isPaired {
                            Button {
                                vm.unpair()
                            } label: {
                                Text("断开")
                                    .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                                    .foregroundColor(KonbiniColors.stampCoral)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 8)
                                    .pixelBevel(background: KonbiniColors.registerFace, borderWidth: 1.5)
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    if showManual {
                        VStack(spacing: 7) {
                            manualField("电脑局域网 IP", placeholder: "如 192.168.1.8", text: $hostInput)
                            HStack(spacing: 8) {
                                manualField("端口", placeholder: "如 45812", text: $portInput)
                                manualField("6 位配对码", placeholder: "123456", text: $codeInput)
                            }
                            Button {
                                vm.feedback.keyClick()
                                vm.pairManual(hostText: hostInput, portText: portInput, codeText: codeInput)
                            } label: {
                                Text("确认配对电脑")
                                    .font(.system(size: 12, weight: .heavy, design: .monospaced))
                                    .foregroundColor(KonbiniColors.inkCharcoal)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 8)
                                    .pixelBevel(background: KonbiniColors.shelfWarmGlow, borderWidth: 1.5)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(10)
                        .background(KonbiniColors.registerFace)
                        .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
                    }

                    Text("提示：在电脑端打开「设置 → 手机互通」展示二维码即可扫码配对；不连电脑也可独立出票记账。")
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundColor(KonbiniColors.textSub)
                }
                .padding(12)
                .pixelBevel(background: KonbiniColors.registerDark.opacity(0.94))

                // 2. Haptics & POS Audio Console
                VStack(alignment: .leading, spacing: 8) {
                    Text("★ 收银机手感与音效 ★")
                        .font(.system(size: 12.5, weight: .heavy, design: .monospaced))
                        .foregroundColor(KonbiniColors.warmLamp)

                    pixelSwitchRow(title: "震动触觉反馈 (CoreHaptics)", subtitle: "扫码双震 / 出纸步进 / 立体滑撕逐齿震动", checked: vm.prefs.hapticsEnabled) {
                        vm.toggleHaptics()
                    }
                    pixelSwitchRow(title: "收银机合成音效", subtitle: "2620Hz 扫码嘀声 / 纸卷撕裂声", checked: vm.prefs.soundEnabled) {
                        vm.toggleSound()
                    }

                    Text("手感试机按键：")
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundColor(KonbiniColors.textSub)

                    HStack(spacing: 6) {
                        testBtn("嘀 · 扫码") { vm.feedback.scanBeep() }
                        testBtn("▦ 出纸齿") { vm.feedback.printerStep() }
                        testBtn("✂ 撕小票") { vm.feedback.tearSnap() }
                    }
                }
                .padding(12)
                .pixelBevel(background: KonbiniColors.registerDark.opacity(0.94))

                // 3. Rainy Night Atmosphere Picker
                VStack(alignment: .leading, spacing: 8) {
                    Text("★ 窗外雨夜氛围 ★")
                        .font(.system(size: 12.5, weight: .heavy, design: .monospaced))
                        .foregroundColor(KonbiniColors.warmLamp)

                    HStack(spacing: 6) {
                        ForEach(NightWeatherMood.allCases, id: \.self) { mood in
                            let active = vm.prefs.weatherMood == mood
                            Button {
                                vm.feedback.keyClick()
                                vm.setWeatherMood(mood)
                            } label: {
                                Text(mood.label)
                                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                                    .foregroundColor(active ? KonbiniColors.inkCharcoal : KonbiniColors.textPrimary)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 7)
                                    .pixelBevel(
                                        background: active ? KonbiniColors.shelfWarmGlow : KonbiniColors.registerFace,
                                        highlight: active ? KonbiniColors.warmLamp : KonbiniColors.registerHighlight,
                                        borderWidth: 1.5
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(12)
                .pixelBevel(background: KonbiniColors.registerDark.opacity(0.94))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
        }
        .onAppear {
            if hostInput.isEmpty { hostInput = vm.pairing.hosts.first ?? "" }
            if portInput.isEmpty && vm.pairing.port > 0 { portInput = "\(vm.pairing.port)" }
        }
    }

    private func formatTime(_ ms: Int64) -> String {
        let df = DateFormatter()
        df.dateFormat = "HH:mm:ss"
        return df.string(from: Date(timeIntervalSince1970: TimeInterval(ms) / 1000.0))
    }

    private func pixelSwitchRow(title: String, subtitle: String, checked: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 12, weight: .bold, design: .monospaced))
                        .foregroundColor(KonbiniColors.textPrimary)
                    Text(subtitle)
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundColor(KonbiniColors.textSub)
                }
                Spacer()
                Text(checked ? "ON" : "OFF")
                    .font(.system(size: 11, weight: .heavy, design: .monospaced))
                    .foregroundColor(checked ? KonbiniColors.inkCharcoal : KonbiniColors.textSub)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(checked ? KonbiniColors.ledGreen : KonbiniColors.registerDark)
                    .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1.5))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(KonbiniColors.registerFace)
            .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    private func testBtn(_ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.system(size: 11, weight: .bold, design: .monospaced))
                .foregroundColor(KonbiniColors.warmLamp)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 7)
                .pixelBevel(background: KonbiniColors.registerRaised, borderWidth: 1.5)
        }
        .buttonStyle(.plain)
    }

    private func manualField(_ label: String, placeholder: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.system(size: 10, design: .monospaced))
                .foregroundColor(KonbiniColors.textSub)
            TextField(placeholder, text: text)
                .font(.system(size: 12.5, design: .monospaced))
                .foregroundColor(KonbiniColors.lcdText)
                .tint(KonbiniColors.shelfWarmGlow)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(KonbiniColors.lcdBg)
                .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 1))
        }
    }
}

private struct QuickScheduleSheetView: View {
    let onDismiss: () -> Void
    let onConfirm: (String, Int64, Int64, String?) -> Void

    @State private var title = ""
    @State private var date = Date().addingTimeInterval(3600)
    @State private var location = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("事项信息") {
                    TextField("事项标题（如：周五项目评审）", text: $title)
                    DatePicker("开始时间", selection: $date, displayedComponents: [.date, .hourAndMinute])
                    TextField("地点（可选）", text: $location)
                }
            }
            .navigationTitle("补记一条日程")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消", action: onDismiss)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("写入日程") {
                        let startMs = Int64(date.timeIntervalSince1970 * 1000)
                        onConfirm(title, startMs, startMs + 3_600_000, location)
                    }
                    .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .preferredColorScheme(.dark)
    }
}
