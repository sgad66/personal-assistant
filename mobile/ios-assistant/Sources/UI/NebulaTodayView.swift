import SwiftUI

struct NebulaTodayView: View {
    @ObservedObject var store: ShiyuStore
    @Environment(\.appAppearance) private var appearance

    private var dayEvents: [ScheduleItem] {
        if store.demoSandbox {
            return [
                ScheduleItem(id: "demo-1", title: "数据结构课", startMinute: 8 * 60 + 30, endMinute: 10 * 60 + 5, location: "教学楼 A203", tag: "学习", status: .ended, dayOffset: 0),
                ScheduleItem(id: "demo-2", title: "项目周会评审", startMinute: 11 * 60, endMinute: 12 * 60, location: "会议室 302", tag: "工作", status: .active, dayOffset: 0),
                ScheduleItem(id: "demo-3", title: "系统实验课", startMinute: 14 * 60, endMinute: 16 * 60 + 15, location: "实验楼 B 区", tag: "学习", status: .upcoming, dayOffset: 0),
                ScheduleItem(id: "demo-4", title: "傍晚跑步", startMinute: 18 * 60, endMinute: 18 * 60 + 45, location: "东操场", tag: "生活", status: .upcoming, dayOffset: 0),
                ScheduleItem(id: "demo-5", title: "睡前阅读复盘", startMinute: 22 * 60, endMinute: 22 * 60 + 45, location: "宿舍", tag: "学习", status: .upcoming, dayOffset: 0)
            ]
        }
        return store.events
            .filter { $0.dayOffset == store.selectedDayOffset }
            .sorted { $0.startMinute < $1.startMinute }
    }

    private var openAsteroids: [AsteroidItem] {
        store.asteroids.filter { $0.doneAt == nil }
    }

    private var focusedEvent: ScheduleItem? {
        guard let id = store.focusedEventId else { return nil }
        return dayEvents.first { $0.id == id }
    }

    private var dateLabel: String {
        let target = Calendar.current.date(byAdding: .day, value: store.selectedDayOffset, to: Date()) ?? Date()
        let f = DateFormatter()
        f.dateFormat = "M月d日"
        let prefix: String
        switch store.selectedDayOffset {
        case 0: prefix = "今天"
        case 1: prefix = "明天"
        case -1: prefix = "昨天"
        default:
            let wf = DateFormatter()
            wf.locale = Locale(identifier: "zh_CN")
            wf.dateFormat = "EEE"
            prefix = wf.string(from: target)
        }
        return "\(prefix) · \(f.string(from: target))"
    }

    var body: some View {
        VStack(spacing: 8) {
            topBar
            clockHeader
            ZStack {
                orbitCanvas
                if store.beltOpen {
                    asteroidBeltOverlay
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if let event = focusedEvent {
                focusedEventDrawer(event)
            }

            cameraStrip
            quickCommandCapsule
        }
        .padding(.horizontal, 12)
        .padding(.top, 6)
        .padding(.bottom, 8)
    }

    private var topBar: some View {
        HStack {
            Button {
                store.fullWeekOpen = true
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "calendar")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(AppColors.primary)
                    Text("全周")
                        .font(appearance.bodyFont(12, weight: .medium))
                        .foregroundColor(AppColors.textPrimary)
                }
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .background(Color(hex: 0x101730, alpha: 0.82))
                .clipShape(Capsule())
                .overlay(Capsule().stroke(AppColors.cardBorderStrong, lineWidth: 1))
            }
            .buttonStyle(.plain)

            Spacer()

            HStack(spacing: 8) {
                Button {
                    withAnimation(.easeInOut(duration: 0.2)) { store.beltOpen.toggle() }
                } label: {
                    HStack(spacing: 5) {
                        Circle().fill(AppColors.success).frame(width: 6, height: 6)
                        Text("小行星带")
                            .font(appearance.bodyFont(11.5))
                            .foregroundColor(AppColors.textPrimary)
                        Text("\(openAsteroids.count)")
                            .font(appearance.bodyFont(11.5, weight: .semibold))
                            .foregroundColor(AppColors.success)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(store.beltOpen ? Color(hex: 0x1B2852, alpha: 0.94) : Color(hex: 0x101730, alpha: 0.82))
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(store.beltOpen ? AppColors.primary : AppColors.cardBorderStrong, lineWidth: 1))
                }
                .buttonStyle(.plain)

                Button {
                    store.pcSheetOpen = true
                } label: {
                    HStack(spacing: 5) {
                        Circle()
                            .fill(store.relay.isConnected ? AppColors.success : AppColors.textMuted)
                            .frame(width: 6, height: 6)
                        Image(systemName: "laptopcomputer")
                            .font(.system(size: 11.5))
                            .foregroundColor(store.relay.isConnected ? AppColors.primary : AppColors.textSecondary)
                        Text("电脑互联")
                            .font(appearance.bodyFont(11.5))
                            .foregroundColor(AppColors.textPrimary)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Color(hex: 0x101730, alpha: 0.82))
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(AppColors.cardBorderStrong, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var clockHeader: some View {
        VStack(spacing: 3) {
            HStack(spacing: 12) {
                TimelineView(.periodic(from: .now, by: 30)) { context in
                    Text(timeString(context.date))
                        .font(appearance.clockFont(28, weight: .light))
                        .foregroundColor(AppColors.textPrimary)
                }
                HStack(spacing: 8) {
                    Button { store.selectedDayOffset -= 1; store.focusedEventId = nil } label: {
                        Image(systemName: "chevron.left")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(AppColors.textSecondary)
                    }
                    Button { store.selectedDayOffset = 0; store.focusedEventId = nil } label: {
                        Text(dateLabel)
                            .font(appearance.bodyFont(13, weight: .medium))
                            .foregroundColor(AppColors.textPrimary)
                    }
                    Button { store.selectedDayOffset += 1; store.focusedEventId = nil } label: {
                        Image(systemName: "chevron.right")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(AppColors.textSecondary)
                    }
                }
                .buttonStyle(.plain)
            }
            Text("今日 · \(dayEvents.count) 颗行星 · \(openAsteroids.count) 颗小行星")
                .font(appearance.bodyFont(11))
                .foregroundColor(AppColors.textSecondary)
        }
    }

    private var orbitCanvas: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            let cx = w * 0.5
            let cy = h * 0.5
            let maxR = min(w, h) * 0.42
            let tilt = store.cameraPreset.tilt

            ZStack {
                // Concentric orbits + central black hole core
                Canvas { context, _ in
                    for ring in 1...3 {
                        let r = maxR * CGFloat(ring) / 3.0
                        let rect = CGRect(x: cx - r, y: cy - r * tilt, width: r * 2, height: r * 2 * tilt)
                        context.stroke(
                            Path(ellipseIn: rect),
                            with: .color(Color(hex: 0x7BA7FF, alpha: ring == 2 ? 0.22 : 0.13)),
                            lineWidth: 1.0
                        )
                    }
                }
                .allowsHitTesting(false)

                BlackHoleOrbView(agitation: 0.12)
                    .frame(width: 96, height: 76)
                    .position(x: cx, y: cy)
                    .allowsHitTesting(false)

                // Interactive planets
                ForEach(Array(dayEvents.enumerated()), id: \.element.id) { idx, item in
                    let angle = (Double(item.startMinute) / 1440.0) * Double.pi * 2.0 - Double.pi / 2.0
                    let ringFraction = 0.44 + CGFloat(idx % 3) * 0.24
                    let rx = maxR * ringFraction
                    let ry = rx * tilt
                    let px = cx + cos(angle) * rx
                    let py = cy + sin(angle) * ry
                    let cat = PlanetCategory.infer(title: item.title, tag: item.tag)
                    let focused = store.focusedEventId == item.id

                    Button {
                        withAnimation(.easeInOut(duration: 0.18)) {
                            store.focusedEventId = focused ? nil : item.id
                        }
                    } label: {
                        HStack(spacing: 6) {
                            Circle()
                                .fill(
                                    RadialGradient(
                                        colors: [.white, cat.color, cat.color.opacity(0.45)],
                                        center: .topLeading,
                                        startRadius: 1,
                                        endRadius: 12
                                    )
                                )
                                .frame(width: focused ? 16 : 12, height: focused ? 16 : 12)
                                .shadow(color: cat.color.opacity(0.7), radius: focused ? 8 : 4)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(ScheduleItem.formatMinute(item.startMinute))
                                    .font(appearance.monoFont(10, weight: .semibold))
                                    .foregroundColor(cat.color)
                                Text(item.title)
                                    .font(appearance.bodyFont(11.5, weight: .medium))
                                    .foregroundColor(item.status == .ended ? AppColors.textMuted : AppColors.textPrimary)
                                    .strikethrough(item.status == .ended)
                                    .lineLimit(1)
                            }
                        }
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                        .background(Color(hex: 0x0E1632, alpha: focused ? 0.96 : 0.84))
                        .clipShape(Capsule())
                        .overlay(
                            Capsule().stroke(focused ? cat.color : AppColors.cardBorderStrong, lineWidth: focused ? 1.4 : 0.9)
                        )
                    }
                    .buttonStyle(.plain)
                    .position(x: min(max(82, px), w - 82), y: min(max(30, py), h - 30))
                }

                if dayEvents.isEmpty {
                    Text("当日暂无排程 · 可下方输入或投入小黑洞")
                        .font(appearance.bodyFont(12))
                        .foregroundColor(AppColors.textSecondary)
                        .position(x: cx, y: cy + 56)
                }
            }
            .contentShape(Rectangle())
            .onTapGesture {
                store.focusedEventId = nil
                store.beltOpen = false
            }
        }
    }

    private var asteroidBeltOverlay: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("小行星带（碎片待办）")
                    .font(appearance.bodyFont(13.5, weight: .semibold))
                    .foregroundColor(AppColors.textPrimary)
                Spacer()
                Button("收起") { store.beltOpen = false }
                    .font(appearance.bodyFont(12))
                    .foregroundColor(AppColors.primary)
            }
            if openAsteroids.isEmpty {
                Text("暂无待安排碎片任务")
                    .font(appearance.bodyFont(12))
                    .foregroundColor(AppColors.textSecondary)
            } else {
                ScrollView {
                    VStack(spacing: 8) {
                        ForEach(openAsteroids) { ast in
                            HStack(spacing: 8) {
                                Circle().fill(ast.category.color).frame(width: 8, height: 8)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(ast.title)
                                        .font(appearance.bodyFont(13, weight: .medium))
                                        .foregroundColor(AppColors.textPrimary)
                                    if let mins = ast.estimatedMinutes {
                                        Text("约 \(mins) 分钟 · \(ast.category.label)")
                                            .font(appearance.bodyFont(11))
                                            .foregroundColor(AppColors.textSecondary)
                                    }
                                }
                                Spacer()
                                Button("塞入空档") { store.autoScheduleAsteroid(ast.id) }
                                    .font(appearance.bodyFont(11.5, weight: .semibold))
                                    .foregroundColor(AppColors.success)
                                Button {
                                    store.completeAsteroid(ast.id)
                                } label: {
                                    Image(systemName: "checkmark.circle")
                                        .foregroundColor(AppColors.primary)
                                }
                            }
                            .padding(10)
                            .background(AppColors.subtleSurface.opacity(0.75))
                            .cornerRadius(12)
                        }
                    }
                }
                .frame(maxHeight: 210)
            }
        }
        .padding(14)
        .background(AppColors.cardSurface.opacity(0.96))
        .cornerRadius(18)
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(AppColors.cardBorderStrong, lineWidth: 1))
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .padding(.top, 4)
    }

    private func focusedEventDrawer(_ event: ScheduleItem) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(event.title)
                        .font(appearance.bodyFont(15, weight: .semibold))
                        .foregroundColor(AppColors.textPrimary)
                    Text("\(event.timeRangeText)\(event.location.isEmpty ? "" : " · \(event.location)")")
                        .font(appearance.bodyFont(12))
                        .foregroundColor(AppColors.textSecondary)
                }
                Spacer()
                Button { store.focusedEventId = nil } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(AppColors.textSecondary)
                }
            }
            if !store.demoSandbox {
                HStack(spacing: 10) {
                    Button(event.status == .ended ? "标为未完" : "标记完成") {
                        store.toggleEventDone(event.id)
                    }
                    .font(appearance.bodyFont(12, weight: .semibold))
                    .foregroundColor(AppColors.success)

                    Button("顺延 30 分钟") {
                        store.delayEvent(event.id, byMinutes: 30)
                    }
                    .font(appearance.bodyFont(12, weight: .medium))
                    .foregroundColor(AppColors.primary)

                    Spacer()

                    Button("删除") {
                        store.deleteEvent(event.id)
                    }
                    .font(appearance.bodyFont(12))
                    .foregroundColor(AppColors.nowRose)
                }
            }
        }
        .padding(12)
        .background(AppColors.cardSurface.opacity(0.95))
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorderStrong, lineWidth: 1))
    }

    private var cameraStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(CameraPreset.allCases, id: \.rawValue) { preset in
                    let selected = store.cameraPreset == preset
                    Button {
                        withAnimation(.easeInOut(duration: 0.22)) { store.cameraPreset = preset }
                    } label: {
                        Text(preset.rawValue)
                            .font(appearance.bodyFont(11.5, weight: selected ? .semibold : .regular))
                            .foregroundColor(selected ? AppColors.primary : AppColors.textSecondary)
                            .padding(.horizontal, 11)
                            .padding(.vertical, 5)
                            .background(selected ? AppColors.primarySoft : Color(hex: 0x101730, alpha: 0.75))
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(selected ? AppColors.primary : AppColors.cardBorder, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
                Button {
                    withAnimation { store.demoSandbox.toggle() }
                } label: {
                    Text(store.demoSandbox ? "退出演示" : "演示星系")
                        .font(appearance.bodyFont(11.5, weight: store.demoSandbox ? .semibold : .regular))
                        .foregroundColor(store.demoSandbox ? AppColors.primaryAccent : AppColors.textSecondary)
                        .padding(.horizontal, 11)
                        .padding(.vertical, 5)
                        .background(store.demoSandbox ? AppColors.primaryAccent.opacity(0.18) : Color(hex: 0x101730, alpha: 0.75))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(store.demoSandbox ? AppColors.primaryAccent : AppColors.cardBorder, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var quickCommandCapsule: some View {
        HStack(spacing: 8) {
            TextField("记下日程、碎片待办或发给电脑…", text: $store.nebulaInputText)
                .font(appearance.bodyFont(13.5))
                .foregroundColor(AppColors.textPrimary)
                .submitLabel(.send)
                .onSubmit { store.submitQuickInput() }

            Button {
                store.photoPickerRequested = true
            } label: {
                Image(systemName: "photo.badge.plus")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundColor(AppColors.warning)
                    .frame(width: 34, height: 34)
                    .background(AppColors.warningSoft)
                    .clipShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("选择截图投入小黑洞")

            Button {
                store.submitQuickInput()
            } label: {
                Image(systemName: "arrow.up")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundColor(store.nebulaInputText.trimmingCharacters(in: .whitespaces).isEmpty ? AppColors.textMuted : AppColors.onPrimary)
                    .frame(width: 34, height: 34)
                    .background(store.nebulaInputText.trimmingCharacters(in: .whitespaces).isEmpty ? AppColors.subtleSurface : AppColors.primary)
                    .clipShape(Circle())
            }
            .buttonStyle(.plain)
            .disabled(store.nebulaInputText.trimmingCharacters(in: .whitespaces).isEmpty)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Color(hex: 0x0E152C, alpha: 0.92))
        .cornerRadius(22)
        .overlay(RoundedRectangle(cornerRadius: 22).stroke(AppColors.cardBorderStrong, lineWidth: 1))
    }

    private func timeString(_ date: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = "HH:mm"
        return f.string(from: date)
    }
}
