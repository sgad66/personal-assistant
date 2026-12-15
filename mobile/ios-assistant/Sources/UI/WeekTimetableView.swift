import SwiftUI

struct WeekTimetableView: View {
    @ObservedObject var store: ShiyuStore
    @Environment(\.appAppearance) private var appearance

    private var weekOffsets: [Int] {
        Array(-1...5)
    }

    private func dateInfo(offset: Int) -> (dayName: String, dayNum: String) {
        let date = Calendar.current.date(byAdding: .day, value: offset, to: Date()) ?? Date()
        let wf = DateFormatter()
        wf.locale = Locale(identifier: "zh_CN")
        wf.dateFormat = "EEE"
        let df = DateFormatter()
        df.dateFormat = "d"
        return (offset == 0 ? "今天" : wf.string(from: date), df.string(from: date))
    }

    var body: some View {
        ZStack {
            NebulaBackdropView().ignoresSafeArea()
            VStack(spacing: 12) {
                HStack {
                    Button {
                        store.fullWeekOpen = false
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "chevron.left")
                            Text("星云")
                        }
                        .font(appearance.bodyFont(14, weight: .medium))
                        .foregroundColor(AppColors.primary)
                    }
                    Spacer()
                    Text("全周日程表")
                        .font(appearance.bodyFont(17, weight: .semibold))
                        .foregroundColor(AppColors.textPrimary)
                    Spacer()
                    Picker("", selection: $store.weekViewMode) {
                        ForEach(WeekViewMode.allCases, id: \.rawValue) { m in
                            Text(m.rawValue).tag(m)
                        }
                    }
                    .pickerStyle(.segmented)
                    .frame(width: 112)
                }
                .padding(.horizontal, 16)
                .padding(.top, 10)

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(weekOffsets, id: \.self) { offset in
                            let info = dateInfo(offset: offset)
                            let selected = store.selectedDayOffset == offset
                            let count = store.events.filter { $0.dayOffset == offset }.count
                            Button {
                                store.selectedDayOffset = offset
                            } label: {
                                VStack(spacing: 4) {
                                    Text(info.dayName)
                                        .font(appearance.bodyFont(11))
                                        .foregroundColor(selected ? AppColors.primary : AppColors.textSecondary)
                                    Text(info.dayNum)
                                        .font(appearance.monoFont(15, weight: .semibold))
                                        .foregroundColor(selected ? AppColors.textPrimary : AppColors.textSecondary)
                                    Circle()
                                        .fill(count > 0 ? AppColors.primary : Color.clear)
                                        .frame(width: 5, height: 5)
                                }
                                .frame(width: 48, height: 60)
                                .background(selected ? AppColors.primarySoft : AppColors.cardSurface)
                                .cornerRadius(14)
                                .overlay(RoundedRectangle(cornerRadius: 14).stroke(selected ? AppColors.primary : AppColors.cardBorder, lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 16)
                }

                let items = store.events
                    .filter { $0.dayOffset == store.selectedDayOffset }
                    .sorted { $0.startMinute < $1.startMinute }

                ScrollView {
                    if items.isEmpty {
                        Text("这一天暂无日程安排")
                            .font(appearance.bodyFont(14))
                            .foregroundColor(AppColors.textSecondary)
                            .padding(.top, 48)
                    } else {
                        VStack(spacing: 10) {
                            ForEach(items) { item in
                                let cat = PlanetCategory.infer(title: item.title, tag: item.tag)
                                HStack(spacing: 12) {
                                    RoundedRectangle(cornerRadius: 3)
                                        .fill(cat.color)
                                        .frame(width: 4)
                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack {
                                            Text(item.title)
                                                .font(appearance.bodyFont(15, weight: .semibold))
                                                .foregroundColor(item.status == .ended ? AppColors.textMuted : AppColors.textPrimary)
                                                .strikethrough(item.status == .ended)
                                            Spacer()
                                            if !item.tag.isEmpty {
                                                Text(item.tag)
                                                    .font(appearance.bodyFont(10.5))
                                                    .foregroundColor(cat.color)
                                                    .padding(.horizontal, 7)
                                                    .padding(.vertical, 2)
                                                    .background(cat.color.opacity(0.16))
                                                    .clipShape(Capsule())
                                            }
                                        }
                                        Text("\(item.timeRangeText)\(item.location.isEmpty ? "" : " · \(item.location)")")
                                            .font(appearance.monoFont(12))
                                            .foregroundColor(AppColors.textSecondary)
                                    }
                                    Button {
                                        store.toggleEventDone(item.id)
                                    } label: {
                                        Image(systemName: item.status == .ended ? "checkmark.circle.fill" : "circle")
                                            .font(.system(size: 20))
                                            .foregroundColor(item.status == .ended ? AppColors.success : AppColors.textMuted)
                                    }
                                    .buttonStyle(.plain)
                                }
                                .padding(13)
                                .background(AppColors.cardSurface)
                                .cornerRadius(16)
                                .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorder, lineWidth: 1))
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.bottom, 24)
                    }
                }
            }
        }
    }
}
