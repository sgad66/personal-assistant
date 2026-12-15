import Combine
import Foundation
import SwiftUI
import UIKit

public struct BlackHoleSession: Identifiable {
    public let id = UUID()
    public var previewImage: UIImage? = nil
    public var previewText: String? = nil
    public var mode: ShareMode = .local
    public var running: Bool = false
    public var results: [CaptureEntry]? = nil
    public var engine: String = ""
    public var recognizedText: String = ""
    public var error: String? = nil

    public var isText: Bool {
        previewImage == nil && !(previewText?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }
}

@MainActor
public final class ShiyuStore: ObservableObject {
    @Published public var activeTab: MainTab = .today
    @Published public var fullWeekOpen: Bool = false
    @Published public var weekViewMode: WeekViewMode = .clear
    @Published public var selectedDayOffset: Int = 0
    @Published public var cameraPreset: CameraPreset = .default
    @Published public var focusedEventId: String? = nil
    @Published public var beltOpen: Bool = false
    @Published public var demoSandbox: Bool = false
    @Published public var nebulaInputText: String = ""
    @Published public var toastText: String? = nil

    @Published public var events: [ScheduleItem] = []
    @Published public var todos: [TodoItem] = []
    @Published public var goals: [GoalItem] = []
    @Published public var satellites: [SatelliteItem] = []
    @Published public var asteroids: [AsteroidItem] = []
    @Published public var wanMessages: [WanChatMsg] = []
    @Published public var pairCode: String = ""
    @Published public var wanAutoConnect: Bool = false

    @Published public var appearance: AppAppearance = AppAppearance()
    @Published public var monitorSources: [MonitorSource] = []
    @Published public var desktopMonitor: DesktopMonitorSnapshot? = nil
    @Published public var monitorNotice: String? = nil
    @Published public var settingsNotice: String? = nil
    @Published public var captureBook: CaptureBook = CaptureBook()

    @Published public var pcSheetOpen: Bool = false
    @Published public var photoPickerRequested: Bool = false
    @Published public var blackHoleSession: BlackHoleSession? = nil
    @Published public var orbHint: String? = nil

    public let relay = WanRelayClient()
    private let localStore = LocalStore()
    private let captureEngine: CaptureAssistantEngine
    private let offlineParser = OfflineCaptureParser()
    private var cancellables: Set<AnyCancellable> = []
    private var captureTask: Task<Void, Never>? = nil

    public init() {
        self.captureEngine = CaptureAssistantEngine(desktopRelay: relay)
        reloadFromDisk()
        relay.onEvent = { [weak self] event in
            self?.handleWanEvent(event)
        }
        relay.objectWillChange
            .sink { [weak self] _ in self?.objectWillChange.send() }
            .store(in: &cancellables)
        if wanAutoConnect && WanCrypto.isValidWanPairCode(pairCode) {
            relay.connect(rawPairCode: pairCode)
        }
    }

    public func reloadFromDisk() {
        let state = localStore.loadState()
        appearance = localStore.loadAppearance()
        monitorSources = localStore.loadMonitorSources()
        captureBook = localStore.loadCaptureBook()
        todos = state.todos
        goals = state.goals
        satellites = state.satellites
        asteroids = state.asteroids
        wanMessages = state.wanMessages
        pairCode = state.pairCode
        wanAutoConnect = state.wanAutoConnect
        events = captureBook.merge(events: state.events)
    }

    private func persistState() {
        let persisted = PersistedScheduleState(
            events: events,
            todos: todos,
            goals: goals,
            wanMessages: wanMessages,
            pairCode: pairCode,
            deviceName: relay.deviceName,
            wanAutoConnect: wanAutoConnect,
            satellites: satellites,
            asteroids: asteroids,
            nebulaSeeded: true
        )
        localStore.saveState(persisted)
    }

    private func persistCaptureBook() {
        localStore.saveCaptureBook(captureBook)
        events = captureBook.merge(events: events)
    }

    public var dataSummary: LocalDataSummary {
        LocalDataSummary(
            eventCount: events.count,
            todoCount: todos.count,
            goalCount: goals.count,
            satelliteCount: satellites.count,
            asteroidCount: asteroids.count,
            monitorSourceCount: monitorSources.count,
            wanMessageCount: wanMessages.count,
            hasPairCode: !pairCode.isEmpty
        )
    }

    public var monitorHasUnread: Bool {
        captureBook.unread || monitorSources.contains { $0.unreadCount > 0 }
    }

    public func showToast(_ text: String) {
        toastText = text
        Task {
            try? await Task.sleep(nanoseconds: 2_600_000_000)
            if toastText == text { toastText = nil }
        }
    }

    // MARK: - Nebula Quick Input & Schedule Management

    public func submitQuickInput() {
        let raw = nebulaInputText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return }
        nebulaInputText = ""

        if raw.hasPrefix("发给电脑") || raw.hasPrefix("告诉电脑") {
            let content = raw.replacingOccurrences(of: "^(?:发给电脑|告诉电脑)[：: ]*", with: "", options: .regularExpression)
            if !content.isEmpty {
                sendMessageToPc(content)
                showToast("已发送到电脑：\(content.prefix(18))")
                return
            }
        }

        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let parsed = offlineParser.parse(text: raw, isImage: false, referenceTimeMs: nowMs)
        if let first = parsed.drafts.first, let item = CaptureEntry(source: "快捷录入", engine: parsed.engine, received: nowMs, draft: first).toScheduleItem(nowMs: nowMs) {
            events.append(item)
            events.sort { $0.dayOffset == $1.dayOffset ? $0.startMinute < $1.startMinute : $0.dayOffset < $1.dayOffset }
            selectedDayOffset = item.dayOffset
            persistState()
            showToast("已添加日程：\(item.title)（\(item.timeRangeText)）")
        } else {
            let ast = AsteroidItem(
                title: String(raw.prefix(40)),
                createdAt: nowMs,
                estimatedMinutes: 20,
                category: PlanetCategory.infer(title: raw, tag: "")
            )
            asteroids.insert(ast, at: 0)
            persistState()
            showToast("已收入小行星带：\(ast.title)")
        }
    }

    public func toggleEventDone(_ id: String) {
        if let idx = events.firstIndex(where: { $0.id == id }) {
            events[idx].status = (events[idx].status == .ended) ? .upcoming : .ended
            persistState()
        }
    }

    public func deleteEvent(_ id: String) {
        events.removeAll { $0.id == id }
        if id.hasPrefix("capture-") {
            captureBook = captureBook.removing(id: id)
            localStore.saveCaptureBook(captureBook)
        }
        if focusedEventId == id { focusedEventId = nil }
        persistState()
    }

    public func delayEvent(_ id: String, byMinutes delta: Int) {
        guard let idx = events.firstIndex(where: { $0.id == id }) else { return }
        let dur = max(15, events[idx].endMinute - events[idx].startMinute)
        let newStart = min(23 * 60 + 45 - dur, events[idx].startMinute + delta)
        events[idx].startMinute = newStart
        events[idx].endMinute = newStart + dur
        persistState()
        showToast("已顺延 \(delta) 分钟至 \(events[idx].timeRangeText)")
    }

    public func completeAsteroid(_ id: String) {
        if let idx = asteroids.firstIndex(where: { $0.id == id }) {
            asteroids[idx].doneAt = Int64(Date().timeIntervalSince1970 * 1000)
            persistState()
            showToast("已完成碎片待办：\(asteroids[idx].title)")
        }
    }

    public func autoScheduleAsteroid(_ id: String) {
        guard let idx = asteroids.firstIndex(where: { $0.id == id }) else { return }
        let ast = asteroids[idx]
        let dur = ast.estimatedMinutes ?? 25
        let dayEvents = events.filter { $0.dayOffset == selectedDayOffset }.sorted { $0.startMinute < $1.startMinute }
        var candidate = max(9 * 60, currentMinuteOfDay() + 15)
        for ev in dayEvents {
            if candidate + dur <= ev.startMinute { break }
            if candidate < ev.endMinute + 10 { candidate = ev.endMinute + 10 }
        }
        guard candidate + dur <= 22 * 60 + 30 else {
            showToast("当日暂无足够空档")
            return
        }
        let item = ScheduleItem(
            title: ast.title,
            startMinute: candidate,
            endMinute: candidate + dur,
            tag: ast.category.label,
            status: .upcoming,
            dayOffset: selectedDayOffset
        )
        events.append(item)
        asteroids[idx].doneAt = Int64(Date().timeIntervalSince1970 * 1000)
        persistState()
        showToast("已见缝插针排入 \(item.timeRangeText)")
    }

    public func toggleMilestone(goalId: String, milestoneId: String) {
        guard let gIdx = goals.firstIndex(where: { $0.id == goalId }),
              let mIdx = goals[gIdx].milestones.firstIndex(where: { $0.id == milestoneId }) else { return }
        goals[gIdx].milestones[mIdx].done.toggle()
        persistState()
    }

    public func addGoal(title: String, category: String = "目标") {
        let cleaned = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else { return }
        let g = GoalItem(
            title: String(cleaned.prefix(40)),
            categoryLabel: category,
            cycleLabel: "进行中",
            milestones: [
                GoalMilestone(title: "拆解第一步行动", done: false),
                GoalMilestone(title: "完成核心推进", done: false),
                GoalMilestone(title: "复盘并收尾", done: false)
            ]
        )
        goals.insert(g, at: 0)
        persistState()
        showToast("已创建目标：\(g.title)")
    }

    // MARK: - Black Hole Capture (Images & Text)

    private func resolvedMode(forText: Bool, requested: ShareMode? = nil) -> ShareMode {
        guard relay.isConnected else { return .local }
        let base = requested ?? captureBook.shareMode
        return (forText && base == .image) ? .ocr : base
    }

    public func openBlackHole(image: UIImage) {
        captureTask?.cancel()
        orbHint = nil
        blackHoleSession = BlackHoleSession(previewImage: image, mode: resolvedMode(forText: false))
    }

    public func openBlackHole(text: String) {
        let cleaned = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(8000))
        guard !cleaned.isEmpty else { return }
        captureTask?.cancel()
        orbHint = nil
        blackHoleSession = BlackHoleSession(previewText: cleaned, mode: resolvedMode(forText: true))
    }

    public func grabClipboardIntoBlackHole() {
        let pb = UIPasteboard.general
        if pb.hasImages, let img = pb.image {
            openBlackHole(image: img)
            return
        }
        if pb.hasStrings, let str = pb.string?.trimmingCharacters(in: .whitespacesAndNewlines), !str.isEmpty {
            openBlackHole(text: str)
            return
        }
        orbHint = "先复制文字或截图，长按可选图"
        Task {
            try? await Task.sleep(nanoseconds: 2_400_000_000)
            if orbHint == "先复制文字或截图，长按可选图" { orbHint = nil }
        }
    }

    public func handleIncomingURL(_ url: URL) {
        guard url.scheme?.lowercased() == "shiyu" else { return }
        reloadFromDisk()
        let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
        if let text = comps?.queryItems?.first(where: { $0.name == "text" })?.value, !text.isEmpty {
            openBlackHole(text: text)
        } else if url.host == "clipboard" {
            grabClipboardIntoBlackHole()
        }
    }

    public func handleShortcutAction(_ action: ShiyuShortcutAction) {
        switch action {
        case .grabClipboard:
            grabClipboardIntoBlackHole()
        case .openText(let txt):
            openBlackHole(text: txt)
        case .openPhotoPicker:
            photoPickerRequested = true
        }
    }

    public func closeBlackHole() {
        captureTask?.cancel()
        blackHoleSession = nil
    }

    public func acceptBlackHoleImage(_ image: UIImage, mode: ShareMode) {
        captureTask?.cancel()
        let effective = resolvedMode(forText: false, requested: mode)
        blackHoleSession = BlackHoleSession(previewImage: image, mode: effective, running: true)
        runCapture()
    }

    public func acceptBlackHoleText(_ text: String, mode: ShareMode) {
        captureTask?.cancel()
        let effective = resolvedMode(forText: true, requested: mode)
        blackHoleSession = BlackHoleSession(previewText: text, mode: effective, running: true)
        runCapture()
    }

    public func reanalyzeBlackHole(mode: ShareMode) {
        guard var current = blackHoleSession, !current.running else { return }
        current.mode = resolvedMode(forText: current.isText, requested: mode)
        current.results = nil
        current.error = nil
        current.running = true
        blackHoleSession = current
        runCapture()
    }

    private func runCapture() {
        guard let before = blackHoleSession else { return }
        let atMs = Int64(Date().timeIntervalSince1970 * 1000)
        captureTask = Task {
            if before.isText, let raw = before.previewText {
                let analysis = await captureEngine.analyze(
                    text: raw,
                    isImage: false,
                    atMs: atMs,
                    useDesktop: before.mode != .local,
                    jpegBase64: nil
                )
                guard !Task.isCancelled else { return }
                let rows = analysis.drafts.map { draft in
                    CaptureEntry(
                        source: "文字",
                        engine: analysis.engine,
                        received: atMs,
                        draft: draft,
                        reason: draft.deadline ? "仅有截止时间，请核对时段" : "请核对时间和地点"
                    )
                }
                var updated = before
                updated.running = false
                updated.results = rows
                updated.engine = analysis.engine
                updated.recognizedText = raw
                blackHoleSession = updated
                return
            }

            guard let img = before.previewImage else { return }
            let ocr = (try? await VisionTextReader.recognizeText(from: img)) ?? ""
            guard !Task.isCancelled else { return }
            let jpeg = (before.mode == .image) ? VisionTextReader.encodeJpegBase64(img) : nil
            if ocr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && jpeg == nil {
                var updated = before
                updated.running = false
                updated.results = []
                updated.error = "没读到清晰文字，请裁剪正文后再试"
                blackHoleSession = updated
                return
            }
            let analysis = await captureEngine.analyze(
                text: ocr,
                isImage: true,
                atMs: atMs,
                useDesktop: before.mode != .local,
                jpegBase64: jpeg
            )
            guard !Task.isCancelled else { return }
            let rows = analysis.drafts.map { draft in
                CaptureEntry(
                    source: "截图",
                    engine: analysis.engine,
                    received: atMs,
                    draft: draft,
                    reason: draft.deadline ? "仅有截止时间，请核对时段" : "请核对时间和地点"
                )
            }
            var updated = before
            updated.running = false
            updated.results = rows
            updated.engine = analysis.engine
            updated.recognizedText = ocr
            blackHoleSession = updated
        }
    }

    public func confirmCaptureEntry(_ entry: CaptureEntry) -> CaptureEntry {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let (nextBook, updated) = captureBook.place(entry: entry, events: events, nowMs: nowMs)
        if updated.state == .added {
            captureBook = nextBook
            persistCaptureBook()
            showToast("已加入日程：\(updated.draft.title)")
        }
        if var session = blackHoleSession {
            session.results = session.results?.map { $0.id == entry.id ? updated : $0 }
            blackHoleSession = session
        }
        return updated
    }

    public func dismissCaptureResult(_ id: String) {
        if var session = blackHoleSession {
            session.results?.removeAll { $0.id == id }
            blackHoleSession = session
        }
    }

    public func removeStoredCapture(_ id: String) {
        captureBook = captureBook.removing(id: id)
        persistCaptureBook()
    }

    public func updateBlackHolePreferences(shareMode: ShareMode? = nil, showFloatingOrb: Bool? = nil) {
        if let shareMode { captureBook.shareMode = shareMode }
        if let showFloatingOrb { captureBook.showFloatingOrb = showFloatingOrb }
        persistCaptureBook()
    }

    // MARK: - Monitor Station

    public func addMonitorSource(kind: MonitorSourceKind, rawInput: String, repoEvent: MonitorRepoEvent, keywordsRaw: String, customName: String) {
        do {
            let name: String
            let url: String
            switch kind {
            case .github:
                let (n, u) = try MonitorFeedParser.parseGitHubRepoInput(rawInput, event: repoEvent)
                name = customName.isEmpty ? n : customName
                url = u
            case .rss:
                url = try MonitorFeedParser.validatePublicHttpUrl(rawInput, rejectWechatArticle: true)
                name = customName.isEmpty ? (URL(string: url)?.host ?? "RSS 订阅") : customName
            case .webpage:
                url = try MonitorFeedParser.validatePublicHttpUrl(rawInput)
                name = customName.isEmpty ? (URL(string: url)?.host ?? "网页监测") : customName
            }
            let src = MonitorSource(
                kind: kind,
                name: name,
                url: url,
                repoEvent: kind == .github ? repoEvent : nil,
                keywords: MonitorFeedParser.parseKeywords(keywordsRaw)
            )
            monitorSources.insert(src, at: 0)
            localStore.saveMonitorSources(monitorSources)
            monitorNotice = "已添加监控源：\(name)"
            Task { await checkMonitorSource(src.id) }
        } catch {
            monitorNotice = error.localizedDescription
        }
    }

    public func removeMonitorSource(_ id: String) {
        monitorSources.removeAll { $0.id == id }
        localStore.saveMonitorSources(monitorSources)
    }

    public func checkMonitorSource(_ id: String) async {
        guard let idx = monitorSources.firstIndex(where: { $0.id == id }) else { return }
        let src = monitorSources[idx]
        do {
            let (updated, added) = try await MonitorFeedParser.fetchSource(src)
            if let cur = monitorSources.firstIndex(where: { $0.id == id }) {
                monitorSources[cur] = updated
                localStore.saveMonitorSources(monitorSources)
            }
            monitorNotice = added > 0 ? "\(src.name) 发现 \(added) 条新动态" : "\(src.name) 已同步"
        } catch {
            if let cur = monitorSources.firstIndex(where: { $0.id == id }) {
                monitorSources[cur].lastError = error.localizedDescription
                localStore.saveMonitorSources(monitorSources)
            }
            monitorNotice = "\(src.name) 检查失败：\(error.localizedDescription)"
        }
    }

    public func checkAllMonitors() async {
        for src in monitorSources {
            await checkMonitorSource(src.id)
        }
        if relay.isConnected {
            await refreshDesktopMonitor()
        }
    }

    public func refreshDesktopMonitor() async {
        guard relay.isConnected else { return }
        guard let (code, body) = await relay.requestRpc(method: "GET", path: "/api/v1/monitor/snapshot", timeoutSeconds: 12),
              code == 200,
              let snap = MonitorFeedParser.parseDesktopMonitorSnapshot(body, nowMs: Int64(Date().timeIntervalSince1970 * 1000)) else {
            monitorNotice = "未能获取电脑监控站数据"
            return
        }
        desktopMonitor = snap
        monitorNotice = "已同步电脑监控站"
    }

    // MARK: - Settings & PC WAN Bridge

    public func setFontPreset(_ preset: AppFontPreset) {
        appearance.preset = preset
        localStore.saveAppearance(appearance)
    }

    public func setFontScale(_ scale: AppFontScale) {
        appearance.scale = scale
        localStore.saveAppearance(appearance)
    }

    public func resetFonts() {
        appearance = AppAppearance()
        localStore.saveAppearance(appearance)
        settingsNotice = "已恢复默认字体设置"
    }

    public func connectWan(rawInput: String, autoConnect: Bool) {
        guard let code = WanCrypto.parsePairingInput(rawInput) else {
            settingsNotice = "配对码格式无效，请输入电脑端显示的跨网配对码"
            return
        }
        pairCode = code
        wanAutoConnect = autoConnect
        persistState()
        relay.connect(rawPairCode: code)
    }

    public func disconnectWan() {
        wanAutoConnect = false
        persistState()
        relay.disconnect()
    }

    public func sendMessageToPc(_ text: String) {
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else { return }
        let msg = relay.sendChat(cleaned)
        wanMessages.append(msg)
        persistState()
    }

    public func syncFromDesktop() async {
        guard relay.isConnected else {
            showToast("请先连接电脑端")
            return
        }
        guard let (code, body) = await relay.requestRpc(method: "GET", path: "/api/v1/snapshot", timeoutSeconds: 12),
              code == 200,
              let data = body.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            showToast("同步失败，请确认电脑端时屿正在运行")
            return
        }
        if let rawEvents = obj["events"] as? [[String: Any]] {
            let cal = Calendar.current
            let todayStart = cal.startOfDay(for: Date())
            var imported: [ScheduleItem] = []
            for e in rawEvents {
                guard let id = e["id"] as? String, let title = e["title"] as? String,
                      let startMs = (e["startAt"] as? NSNumber)?.doubleValue else { continue }
                let endMs = (e["endAt"] as? NSNumber)?.doubleValue ?? (startMs + 3600_000)
                let sd = Date(timeIntervalSince1970: startMs / 1000.0)
                let ed = Date(timeIntervalSince1970: endMs / 1000.0)
                let offset = cal.dateComponents([.day], from: todayStart, to: cal.startOfDay(for: sd)).day ?? 0
                let sc = cal.dateComponents([.hour, .minute], from: sd)
                let ec = cal.dateComponents([.hour, .minute], from: ed)
                let sm = (sc.hour ?? 0) * 60 + (sc.minute ?? 0)
                let em = max(sm + 15, (ec.hour ?? 0) * 60 + (ec.minute ?? 0))
                imported.append(ScheduleItem(
                    id: id,
                    title: title,
                    startMinute: sm,
                    endMinute: em,
                    location: (e["location"] as? String) ?? "",
                    tag: "电脑同步",
                    status: ed < Date() ? .ended : (sd <= Date() ? .active : .upcoming),
                    dayOffset: offset,
                    fromDesktop: true
                ))
            }
            if !imported.isEmpty {
                let localOnly = events.filter { !$0.fromDesktop && !$0.id.hasPrefix("capture-") }
                events = captureBook.merge(events: localOnly + imported)
                persistState()
            }
        }
        showToast("已与电脑端同步最新日程")
    }

    public func clearAllData(resetAppearance: Bool) {
        captureTask?.cancel()
        blackHoleSession = nil
        relay.disconnect()
        localStore.clearAllData(resetAppearance: resetAppearance)
        reloadFromDisk()
        desktopMonitor = nil
        focusedEventId = nil
        settingsNotice = resetAppearance ? "已清空所有本地数据并恢复默认字体" : "已清空所有本地数据（已保留字体设置）"
    }

    private func handleWanEvent(_ event: WanIncomingEvent) {
        switch event {
        case .chatReceived(let msg):
            if !wanMessages.contains(where: { $0.msgId == msg.msgId }) {
                wanMessages.append(msg)
                persistState()
            }
            showToast("\(msg.fromName)：\(msg.text)")
        case .chatAcked(let msgId):
            if let idx = wanMessages.firstIndex(where: { $0.msgId == msgId }) {
                wanMessages[idx].delivered = true
                persistState()
            }
        case .statePushed:
            Task { await syncFromDesktop() }
        }
    }

    private func currentMinuteOfDay() -> Int {
        let c = Calendar.current.dateComponents([.hour, .minute], from: Date())
        return (c.hour ?? 9) * 60 + (c.minute ?? 0)
    }
}
