import SwiftUI

struct CaptureResultSheet: View {
    @ObservedObject var store: ShiyuStore
    let session: BlackHoleSession
    @Environment(\.appAppearance) private var appearance

    @State private var showOriginal = false
    @State private var editingEntry: CaptureEntry? = nil

    private var rows: [CaptureEntry] { session.results ?? [] }
    private var modes: [ShareMode] { session.isText ? [.local, .ocr] : ShareMode.allCases }

    var body: some View {
        NavigationStack {
            ZStack {
                AppColors.bgCanvas.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(session.error ?? (rows.isEmpty ? "没有待加入的日程" : "找到 \(rows.count) 项安排"))
                            .font(appearance.bodyFont(20, weight: .semibold))
                            .foregroundColor(AppColors.textPrimary)

                        if !session.engine.isEmpty {
                            Text(session.engine)
                                .font(appearance.bodyFont(12.5))
                                .foregroundColor(AppColors.textSecondary)
                        }

                        if store.relay.isConnected {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 8) {
                                    ForEach(modes) { option in
                                        let selected = session.mode == option
                                        Button {
                                            if session.mode != option {
                                                store.reanalyzeBlackHole(mode: option)
                                            }
                                        } label: {
                                            Text(option.label)
                                                .font(appearance.bodyFont(12, weight: selected ? .semibold : .regular))
                                                .foregroundColor(selected ? AppColors.primary : AppColors.textSecondary)
                                                .padding(.horizontal, 11)
                                                .padding(.vertical, 5)
                                                .background(selected ? AppColors.primarySoft : AppColors.cardSurface)
                                                .clipShape(Capsule())
                                                .overlay(Capsule().stroke(selected ? AppColors.primary : AppColors.cardBorder, lineWidth: 1))
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                if session.mode != .local {
                                    Text(session.mode == .image ? "压缩图发至电脑，可能调用第三方 API" : "脱敏文字发至电脑，可能调用第三方 API")
                                        .font(appearance.bodyFont(11))
                                        .foregroundColor(AppColors.textSecondary)
                                }
                            }
                        }

                        ForEach(rows) { entry in
                            captureRowCard(entry)
                        }

                        if !session.recognizedText.isEmpty {
                            Button(showOriginal ? "收起原文" : (session.isText ? "查看原文" : "查看手机识别的原文")) {
                                showOriginal.toggle()
                            }
                            .font(appearance.bodyFont(12.5, weight: .medium))
                            .foregroundColor(AppColors.primary)

                            if showOriginal {
                                Text(session.recognizedText)
                                    .font(appearance.bodyFont(13))
                                    .foregroundColor(AppColors.textSecondary)
                                    .padding(10)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(AppColors.cardSurface)
                                    .cornerRadius(12)
                            }
                        }

                        HStack(spacing: 10) {
                            if !session.isText {
                                Button("再选一张") {
                                    store.closeBlackHole()
                                    store.photoPickerRequested = true
                                }
                                .font(appearance.bodyFont(14, weight: .medium))
                                .foregroundColor(AppColors.primary)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 11)
                                .background(AppColors.cardSurface)
                                .cornerRadius(14)
                                .overlay(RoundedRectangle(cornerRadius: 14).stroke(AppColors.cardBorderStrong, lineWidth: 1))
                                .buttonStyle(.plain)
                            }
                            Button("完成") { store.closeBlackHole() }
                                .font(appearance.bodyFont(14, weight: .semibold))
                                .foregroundColor(AppColors.onPrimary)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 11)
                                .background(AppColors.primary)
                                .cornerRadius(14)
                                .buttonStyle(.plain)
                        }
                        .padding(.top, 6)
                    }
                    .padding(18)
                }
            }
            .navigationTitle("黑洞识别结果")
            .navigationBarTitleDisplayMode(.inline)
            .sheet(item: $editingEntry) { entry in
                CaptureEntryEditorSheet(entry: entry) { updated in
                    let result = store.confirmCaptureEntry(updated)
                    if result.state == .added {
                        editingEntry = nil
                    }
                    return result
                }
                .environment(\.appAppearance, appearance)
                .preferredColorScheme(.dark)
            }
        }
    }

    private func captureRowCard(_ entry: CaptureEntry) -> some View {
        let added = entry.state == .added
        return VStack(alignment: .leading, spacing: 5) {
            Text("\(entry.source) · \(entry.engine)")
                .font(appearance.bodyFont(11.5))
                .foregroundColor(AppColors.textSecondary)
            Text(entry.draft.title)
                .font(appearance.bodyFont(15.5, weight: .semibold))
                .foregroundColor(AppColors.textPrimary)
            Text(timeLine(entry))
                .font(appearance.bodyFont(12.5))
                .foregroundColor(AppColors.textSecondary)
            Text(added ? "已加入日程" : (entry.reason.isEmpty ? "待确认" : entry.reason))
                .font(appearance.bodyFont(12.5))
                .foregroundColor(added ? AppColors.success : AppColors.warning)
            HStack {
                Spacer()
                if !added {
                    Button("忽略") { store.dismissCaptureResult(entry.id) }
                        .font(appearance.bodyFont(13))
                        .foregroundColor(AppColors.textSecondary)
                }
                if added, let slot = entry.toScheduleItem() {
                    Button("查看日程") {
                        store.selectedDayOffset = slot.dayOffset
                        store.activeTab = .today
                        store.closeBlackHole()
                    }
                    .font(appearance.bodyFont(13, weight: .semibold))
                    .foregroundColor(AppColors.primary)
                }
                if entry.state == .review {
                    Button("核对并加入") { editingEntry = entry }
                        .font(appearance.bodyFont(13, weight: .semibold))
                        .foregroundColor(AppColors.primary)
                }
            }
            .padding(.top, 2)
        }
        .padding(14)
        .background(AppColors.cardSurface)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorder, lineWidth: 1))
    }

    private func timeLine(_ entry: CaptureEntry) -> String {
        var parts: [String] = []
        if let s = entry.draft.startAt {
            let sd = Date(timeIntervalSince1970: Double(s) / 1000.0)
            let df = DateFormatter()
            df.dateFormat = "MM月dd日 HH:mm"
            var range = df.string(from: sd)
            if let e = entry.draft.endAt {
                let ed = Date(timeIntervalSince1970: Double(e) / 1000.0)
                let tf = DateFormatter()
                tf.dateFormat = Calendar.current.isDate(sd, inSameDayAs: ed) ? "HH:mm" : "MM月dd日 HH:mm"
                range += " – " + tf.string(from: ed)
            }
            parts.append(range)
        }
        if !entry.draft.location.isEmpty { parts.append(entry.draft.location) }
        return parts.isEmpty ? "时间待定" : parts.joined(separator: " · ")
    }
}

private struct CaptureEntryEditorSheet: View {
    let entry: CaptureEntry
    let onSave: (CaptureEntry) -> CaptureEntry

    @Environment(\.dismiss) private var dismiss
    @State private var title: String
    @State private var location: String
    @State private var startDate: Date
    @State private var endDate: Date
    @State private var hint: String

    init(entry: CaptureEntry, onSave: @escaping (CaptureEntry) -> CaptureEntry) {
        self.entry = entry
        self.onSave = onSave
        _title = State(initialValue: entry.draft.title)
        _location = State(initialValue: entry.draft.location)
        let s = entry.draft.startAt.map { Date(timeIntervalSince1970: Double($0) / 1000.0) } ?? Date().addingTimeInterval(3600)
        let e = entry.draft.endAt.map { Date(timeIntervalSince1970: Double($0) / 1000.0) } ?? s.addingTimeInterval(3600)
        _startDate = State(initialValue: s)
        _endDate = State(initialValue: max(s.addingTimeInterval(900), e))
        _hint = State(initialValue: entry.reason)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("日程信息") {
                    TextField("事项名称", text: $title)
                    TextField("地点（选填）", text: $location)
                    DatePicker("开始时间", selection: $startDate)
                        .onChange(of: startDate) { next in
                            if endDate <= next { endDate = next.addingTimeInterval(1800) }
                        }
                    DatePicker("结束时间", selection: $endDate, in: startDate.addingTimeInterval(300)...)
                }
                if !hint.isEmpty {
                    Section {
                        Text(hint).foregroundColor(AppColors.warning)
                    }
                }
            }
            .navigationTitle("核对日程")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("返回") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("加入日程") {
                        var updated = entry
                        updated.draft.title = title.trimmingCharacters(in: .whitespacesAndNewlines)
                        updated.draft.location = location.trimmingCharacters(in: .whitespacesAndNewlines)
                        updated.draft.startAt = Int64(startDate.timeIntervalSince1970 * 1000)
                        updated.draft.endAt = Int64(endDate.timeIntervalSince1970 * 1000)
                        let result = onSave(updated)
                        if result.state != .added {
                            hint = result.reason
                        }
                    }
                    .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }
}
