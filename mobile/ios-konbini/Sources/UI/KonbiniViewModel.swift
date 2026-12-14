import Foundation
import SwiftUI
import UIKit
import Speech
import AVFoundation

public enum KonbiniTab: String, CaseIterable {
    case counter = "收银台"
    case archive = "票据箱"
    case sync = "联机"
}

public enum ArchiveSubTab: String, CaseIterable {
    case receipts = "票据箱"
    case schedule = "日程卷"
}

@MainActor
public final class KonbiniViewModel: ObservableObject {
    @Published public var tab: KonbiniTab = .counter
    @Published public var archiveSubTab: ArchiveSubTab = .receipts
    @Published public var receipts: [ThermalReceipt] = []
    @Published public var animatingReceiptId: String? = nil
    @Published public var draft: String = ""
    @Published public var selectedCategory: ReceiptCategory = .idea
    @Published public var busy: Bool = false
    @Published public var scanFlashSignal: Int = 0
    @Published public var pendingImage: MobileAttachmentPayload? = nil
    @Published public var pairing: PairingConfig = PairingConfig()
    @Published public var isOnline: Bool = false
    @Published public var pcSnapshot: SnapshotDto = SnapshotDto()
    @Published public var localEvents: [ScheduleEventDto] = []
    @Published public var prefs: KonbiniPreferences = KonbiniPreferences()
    @Published public var archiveQuery: String = ""
    @Published public var lastTornReceiptId: String? = nil
    @Published public var statusBanner: String? = nil
    @Published public var outboxCount: Int = 0
    @Published public var lastSyncAt: Int64 = 0
    @Published public var isRecordingVoice: Bool = false

    public let feedback = KonbiniFeedbackEngine()

    private let store = KonbiniStore()
    private let api = KonbiniApiClient()
    private var outbox: [OutboxEntry] = []
    private var pollTask: Task<Void, Never>?
    private var bannerTask: Task<Void, Never>?
    private var undoTask: Task<Void, Never>?
    private var lastKnownRevision: Int64 = -1

    // Native iOS Speech Dictation
    private let speechAudioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private let speechRecognizer = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))

    public var activeReceipts: [ThermalReceipt] { receipts.filter { !$0.archived } }
    public var archivedReceipts: [ThermalReceipt] { receipts.filter { $0.archived } }

    public var allEvents: [ScheduleEventDto] {
        var map: [String: ScheduleEventDto] = [:]
        var order: [String] = []
        for ev in pcSnapshot.events {
            if map[ev.eventId] == nil { order.append(ev.eventId) }
            map[ev.eventId] = ev
        }
        for ev in localEvents where map[ev.eventId] == nil {
            order.append(ev.eventId)
            map[ev.eventId] = ev
        }
        return order.compactMap { map[$0] }.sorted { $0.startAt < $1.startAt }
    }

    public var weatherStamp: String {
        let live = prefs.liveWeatherText.trimmingCharacters(in: .whitespacesAndNewlines)
        if !live.isEmpty {
            return "\(prefs.weatherMood.label) · \(live)"
        }
        return "\(prefs.weatherMood.label) \(prefs.weatherMood.defaultTemp)"
    }

    public init() {
        feedback.hapticsEnabled = { [weak self] in self?.prefs.hapticsEnabled ?? true }
        feedback.soundEnabled = { [weak self] in self?.prefs.soundEnabled ?? true }

        var loadedPrefs = store.loadPrefs()
        var loadedReceipts = store.loadReceipts()
        let loadedPairing = store.loadPairing()
        let loadedSnap = store.loadSnapshot()
        let loadedLocal = store.loadLocalEvents()
        outbox = store.loadOutbox()
        lastKnownRevision = loadedSnap.revision

        if loadedReceipts.isEmpty {
            let welcome = buildWelcomeReceipt(prefs: loadedPrefs)
            loadedReceipts = [welcome]
            loadedPrefs.nextSerial = max(loadedPrefs.nextSerial, 2)
            store.saveReceipts(loadedReceipts)
            store.savePrefs(loadedPrefs)
        }

        self.pairing = loadedPairing
        self.prefs = loadedPrefs
        self.receipts = loadedReceipts
        self.pcSnapshot = loadedSnap
        self.localEvents = loadedLocal
        self.outboxCount = outbox.count

        Task { [weak self] in
            guard let self else { return }
            if let live = await self.api.fetchLiveWeatherStamp(), !live.isEmpty {
                self.prefs.liveWeatherText = live
                self.store.savePrefs(self.prefs)
            }
        }

        if loadedPairing.isPaired {
            startPolling()
        }
    }

    public func toggleHaptics() {
        prefs.hapticsEnabled.toggle()
        store.savePrefs(prefs)
        if prefs.hapticsEnabled { feedback.keyClick() }
    }

    public func toggleSound() {
        prefs.soundEnabled.toggle()
        store.savePrefs(prefs)
        if prefs.soundEnabled { feedback.keyClick() }
    }

    public func setWeatherMood(_ mood: NightWeatherMood) {
        prefs.weatherMood = mood
        store.savePrefs(prefs)
    }

    public func cycleWeatherMood() {
        let all = NightWeatherMood.allCases
        let idx = all.firstIndex(of: prefs.weatherMood) ?? 0
        setWeatherMood(all[(idx + 1) % all.count])
    }

    public func openTagFilter(_ tag: String) {
        tab = .archive
        archiveSubTab = .receipts
        archiveQuery = tag.hasPrefix("#") ? String(tag.dropFirst()) : tag
    }

    public func attachImageData(_ rawData: Data) {
        Task.detached(priority: .userInitiated) { [weak self] in
            guard let img = UIImage(data: rawData) else { return }
            let maxSide: CGFloat = 1024
            let size = img.size
            let targetSize: CGSize
            if size.width > maxSide || size.height > maxSide {
                let ratio = min(maxSide / size.width, maxSide / size.height)
                targetSize = CGSize(width: max(1, size.width * ratio), height: max(1, size.height * ratio))
            } else {
                targetSize = size
            }
            let renderer = UIGraphicsImageRenderer(size: targetSize)
            let resized = renderer.image { _ in img.draw(in: CGRect(origin: .zero, size: targetSize)) }
            guard let jpeg = resized.jpegData(compressionQuality: 0.82) else { return }
            let payload = MobileAttachmentPayload(
                kind: "image",
                mimeType: "image/jpeg",
                fileName: "receipt_\(Int(Date().timeIntervalSince1970) % 10000).jpg",
                base64: jpeg.base64EncodedString()
            )
            await MainActor.run {
                self?.pendingImage = payload
                self?.feedback.keyClick()
            }
        }
    }

    public func toggleVoiceInput() {
        if isRecordingVoice {
            stopVoiceInput()
            return
        }
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            Task { @MainActor in
                guard let self else { return }
                guard status == .authorized else {
                    self.feedback.haptic(.warning)
                    self.showBanner("请在系统设置中允许「深夜小票机」使用语音识别")
                    return
                }
                self.startVoiceRecording()
            }
        }
    }

    private func startVoiceRecording() {
        stopVoiceInput()
        guard let recognizer = speechRecognizer, recognizer.isAvailable else {
            showBanner("当前设备暂不支持语音识别")
            return
        }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker])
            try session.setActive(true, options: .notifyOthersOnDeactivation)

            let req = SFSpeechAudioBufferRecognitionRequest()
            req.shouldReportPartialResults = true
            self.recognitionRequest = req

            let inputNode = speechAudioEngine.inputNode
            let fmt = inputNode.outputFormat(forBus: 0)
            inputNode.removeTap(onBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: fmt) { [weak req] buffer, _ in
                req?.append(buffer)
            }
            speechAudioEngine.prepare()
            try speechAudioEngine.start()
            isRecordingVoice = true
            showBanner("正在聆听语音…说完再点麦克风停止")

            let prefix = draft.trimmingCharacters(in: .whitespacesAndNewlines)
            recognitionTask = recognizer.recognitionTask(with: req) { [weak self] result, error in
                Task { @MainActor in
                    guard let self else { return }
                    if let result {
                        let spoken = result.bestTranscription.formattedString
                        self.draft = prefix.isEmpty ? spoken : "\(prefix) \(spoken)"
                    }
                    if error != nil || (result?.isFinal == true) {
                        self.stopVoiceInput()
                    }
                }
            }
        } catch {
            stopVoiceInput()
            showBanner("无法启动麦克风录音")
        }
    }

    private func stopVoiceInput() {
        if speechAudioEngine.isRunning {
            speechAudioEngine.stop()
            speechAudioEngine.inputNode.removeTap(onBus: 0)
        }
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        recognitionTask?.cancel()
        recognitionTask = nil
        isRecordingVoice = false
    }

    public func submitInput() {
        if busy { return }
        if isRecordingVoice { stopVoiceInput() }
        let rawInput = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let image = pendingImage
        if rawInput.isEmpty && image == nil { return }

        let effectiveInput = rawInput.isEmpty ? "[图片扫码] \(image?.fileName ?? "附件")" : rawInput
        let category = ReceiptFormatter.inferCategory(input: effectiveInput, selected: selectedCategory)
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let serialNo = max(1, prefs.nextSerial)
        let receiptId = "rcpt_\(UUID().uuidString.prefix(10))"
        let clientMessageId = "kbn_\(UUID().uuidString.prefix(12))"

        feedback.scanBeep()
        prefs.nextSerial = serialNo + 1
        store.savePrefs(prefs)

        busy = true
        draft = ""
        pendingImage = nil
        selectedCategory = category
        scanFlashSignal += 1

        let currentPairing = pairing
        let currentWeather = weatherStamp

        Task { [weak self] in
            guard let self else { return }
            let receipt: ThermalReceipt
            if currentPairing.isPaired {
                do {
                    let turn = try await self.api.submitAgent(
                        config: currentPairing,
                        clientMessageId: clientMessageId,
                        text: rawInput.isEmpty ? nil : rawInput,
                        attachments: image.map { [$0] } ?? []
                    )
                    let replyText = turn.assistantMessage.content.isEmpty
                        ? (turn.errorText ?? "电脑端已收录此条目。")
                        : turn.assistantMessage.content
                    let lines = ReceiptFormatter.parseReplyToReceiptLines(rawReply: replyText, fallbackInput: effectiveInput)
                    let tags = ReceiptFormatter.extractReceiptTags(inputText: effectiveInput, replyText: replyText, category: category)
                    let barcode = ReceiptFormatter.generateBarcodeCode(serialNo: serialNo, createdAtMs: nowMs, category: category)
                    let src = (turn.assistantMessage.sourceLabel?.isEmpty == false)
                        ? turn.assistantMessage.sourceLabel!
                        : "电脑端 · \(currentPairing.desktopName.isEmpty ? "AI" : currentPairing.desktopName)"
                    receipt = ThermalReceipt(
                        receiptId: receiptId,
                        serialNo: serialNo,
                        inputText: effectiveInput,
                        category: category,
                        lines: lines,
                        tags: tags,
                        barcodeCode: barcode,
                        weatherStamp: currentWeather,
                        createdAt: nowMs,
                        syncedToPc: true,
                        archived: false,
                        relatedEventId: turn.createdEventId ?? turn.assistantMessage.relatedEventId,
                        sourceLabel: src,
                        pendingSync: false
                    )
                    self.isOnline = true
                    Task { await self.syncNow(silent: true) }
                } catch KonbiniApiError.unauthorized {
                    self.handleUnauthorized()
                    receipt = self.buildOfflineReceiptAndQueue(
                        receiptId: receiptId,
                        clientMessageId: clientMessageId,
                        serialNo: serialNo,
                        inputText: effectiveInput,
                        category: category,
                        weatherStamp: currentWeather,
                        nowMs: nowMs,
                        queueForSync: false,
                        offlineReason: nil
                    )
                } catch {
                    self.isOnline = false
                    let reason: String? = (error as? KonbiniApiError)?.errorDescription
                    receipt = self.buildOfflineReceiptAndQueue(
                        receiptId: receiptId,
                        clientMessageId: clientMessageId,
                        serialNo: serialNo,
                        inputText: effectiveInput,
                        category: category,
                        weatherStamp: currentWeather,
                        nowMs: nowMs,
                        queueForSync: true,
                        offlineReason: reason
                    )
                }
            } else {
                receipt = self.buildOfflineReceiptAndQueue(
                    receiptId: receiptId,
                    clientMessageId: clientMessageId,
                    serialNo: serialNo,
                    inputText: effectiveInput,
                    category: category,
                    weatherStamp: currentWeather,
                    nowMs: nowMs,
                    queueForSync: true,
                    offlineReason: nil
                )
            }

            self.receipts.insert(receipt, at: 0)
            self.animatingReceiptId = receipt.receiptId
            self.busy = false
            self.outboxCount = self.outbox.count
            self.store.saveReceipts(self.receipts)
        }
    }

    private func buildOfflineReceiptAndQueue(
        receiptId: String,
        clientMessageId: String,
        serialNo: Int,
        inputText: String,
        category: ReceiptCategory,
        weatherStamp: String,
        nowMs: Int64,
        queueForSync: Bool,
        offlineReason: String?
    ) -> ThermalReceipt {
        let parsedEvent = ReceiptFormatter.tryParseLocalSchedule(input: inputText, nowMs: nowMs)
        var relatedEventId: String? = nil
        if let ev = parsedEvent {
            let localId = "local_\(UUID().uuidString.prefix(8))"
            relatedEventId = localId
            let dto = ScheduleEventDto(
                eventId: localId,
                title: ev.title,
                startAt: ev.startAt,
                endAt: ev.endAt,
                note: "由深夜小票机离线入账"
            )
            localEvents = (localEvents + [dto]).sorted { $0.startAt < $1.startAt }
            store.saveLocalEvents(localEvents)
        }

        var body = ""
        if let reason = offlineReason, !reason.isEmpty {
            body += "电脑端暂不可用（\(reason)），已转本机出纸。\n"
        }
        body += ReceiptFormatter.buildOfflineReply(input: inputText, category: category, parsedEvent: parsedEvent)

        let lines = ReceiptFormatter.parseReplyToReceiptLines(rawReply: body, fallbackInput: inputText)
        let tags = ReceiptFormatter.extractReceiptTags(inputText: inputText, replyText: body, category: category)
        let barcode = ReceiptFormatter.generateBarcodeCode(serialNo: serialNo, createdAtMs: nowMs, category: category)

        if queueForSync {
            outbox.append(OutboxEntry(receiptId: receiptId, clientMessageId: clientMessageId, text: inputText, createdAt: nowMs))
            outbox = Array(outbox.suffix(40))
            store.saveOutbox(outbox)
        }

        return ThermalReceipt(
            receiptId: receiptId,
            serialNo: serialNo,
            inputText: inputText,
            category: category,
            lines: lines,
            tags: tags,
            barcodeCode: barcode,
            weatherStamp: weatherStamp,
            createdAt: nowMs,
            syncedToPc: false,
            archived: false,
            relatedEventId: relatedEventId,
            sourceLabel: "本机离线收银",
            pendingSync: queueForSync
        )
    }

    public func tearArchiveReceipt(_ receiptId: String) {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        receipts = receipts.map { r in
            guard r.receiptId == receiptId else { return r }
            var copy = r
            copy.archived = true
            copy.archivedAt = nowMs
            return copy
        }
        if animatingReceiptId == receiptId { animatingReceiptId = nil }
        lastTornReceiptId = receiptId
        store.saveReceipts(receipts)

        undoTask?.cancel()
        undoTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 5_200_000_000)
            guard let self, !Task.isCancelled else { return }
            if self.lastTornReceiptId == receiptId {
                self.lastTornReceiptId = nil
            }
        }
    }

    public func undoLastTear() {
        guard let targetId = lastTornReceiptId else { return }
        undoTask?.cancel()
        receipts = receipts.map { r in
            guard r.receiptId == targetId else { return r }
            var copy = r
            copy.archived = false
            copy.archivedAt = nil
            return copy
        }
        lastTornReceiptId = nil
        animatingReceiptId = nil
        feedback.keyClick()
        store.saveReceipts(receipts)
    }

    public func reprintReceipt(_ receiptId: String) {
        receipts = receipts.map { r in
            guard r.receiptId == receiptId else { return r }
            var copy = r
            copy.archived = false
            copy.archivedAt = nil
            return copy
        }
        tab = .counter
        animatingReceiptId = receiptId
        store.saveReceipts(receipts)
    }

    public func deleteReceipt(_ receiptId: String) {
        receipts.removeAll { $0.receiptId == receiptId }
        outbox.removeAll { $0.receiptId == receiptId }
        outboxCount = outbox.count
        store.saveReceipts(receipts)
        store.saveOutbox(outbox)
    }

    public func pairWithQr(_ raw: String) {
        guard let parsed = QrPayload.parse(raw) else {
            feedback.haptic(.warning)
            showBanner("二维码格式不匹配，请扫描电脑端「手机互通」二维码")
            return
        }
        pairInternal(hosts: parsed.hosts, port: parsed.port, code: parsed.code, desktopName: parsed.desktopName)
    }

    public func pairManual(hostText: String, portText: String, codeText: String) {
        let hosts = hostText
            .components(separatedBy: CharacterSet(charactersIn: ", \n"))
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        let port = Int(portText.trimmingCharacters(in: .whitespaces)) ?? 0
        let code = codeText.trimmingCharacters(in: .whitespaces)
        guard !hosts.isEmpty, (1...65535).contains(port), code.count == 6, code.allSatisfy(\.isNumber) else {
            feedback.haptic(.warning)
            showBanner("请填好电脑局域网 IP、端口和 6 位数字配对码")
            return
        }
        pairInternal(hosts: hosts, port: port, code: code, desktopName: "电脑端")
    }

    private func pairInternal(hosts: [String], port: Int, code: String, desktopName: String) {
        busy = true
        Task { [weak self] in
            guard let self else { return }
            do {
                _ = try await self.api.checkHealth(hosts: hosts, port: port)
                let devId = self.pairing.deviceId.isEmpty
                    ? "kbn_\(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12))"
                    : self.pairing.deviceId
                let devName = "深夜小票机 (\(UIDevice.current.model))"
                let resp = try await self.api.pairComplete(hosts: hosts, port: port, code: code, deviceId: devId, deviceName: devName)
                let cfg = PairingConfig(
                    hosts: hosts,
                    port: port,
                    deviceId: resp.deviceId.isEmpty ? devId : resp.deviceId,
                    deviceSecret: resp.deviceSecret,
                    desktopName: desktopName
                )
                self.pairing = cfg
                self.isOnline = true
                self.busy = false
                self.store.savePairing(cfg)
                self.feedback.haptic(.syncOk)
                self.showBanner("已联机电脑端「\(cfg.desktopName)」，开始双向同步")
                self.startPolling()
                await self.syncNow(silent: true)
            } catch {
                self.busy = false
                self.feedback.haptic(.warning)
                self.showBanner(error.localizedDescription)
            }
        }
    }

    public func unpair() {
        pollTask?.cancel()
        pollTask = nil
        lastKnownRevision = -1
        store.clearPairing()
        pairing = PairingConfig()
        isOnline = false
        feedback.keyClick()
        showBanner("已断开电脑联机，切换为离线收银模式")
    }

    public func syncNow(silent: Bool = false) async {
        guard pairing.isPaired else {
            if !silent { showBanner("尚未配对电脑端，请先扫码或输入配对码") }
            return
        }
        let cfg = pairing
        do {
            try await flushOutboxIfNeeded(cfg: cfg)
            let snap = try await api.fetchSnapshot(config: cfg)
            lastKnownRevision = snap.revision
            if !snap.desktopName.isEmpty && snap.desktopName != pairing.desktopName {
                pairing.desktopName = snap.desktopName
                store.savePairing(pairing)
            }
            pcSnapshot = snap
            store.saveSnapshot(snap)
            isOnline = true
            lastSyncAt = Int64(Date().timeIntervalSince1970 * 1000)
            outboxCount = outbox.count
            if !silent {
                feedback.haptic(.syncOk)
                showBanner("同步完成 · 已更新 \(snap.events.count) 条日程")
            }
        } catch KonbiniApiError.unauthorized {
            handleUnauthorized()
        } catch {
            isOnline = false
            if !silent {
                feedback.haptic(.warning)
                showBanner(error.localizedDescription)
            }
        }
    }

    private func flushOutboxIfNeeded(cfg: PairingConfig) async throws {
        guard !outbox.isEmpty else { return }
        var remaining: [OutboxEntry] = []
        var updated = receipts
        var flushed = false

        for entry in outbox {
            do {
                let turn = try await api.submitAgent(config: cfg, clientMessageId: entry.clientMessageId, text: entry.text)
                flushed = true
                updated = updated.map { r in
                    guard r.receiptId == entry.receiptId else { return r }
                    var copy = r
                    if !turn.assistantMessage.content.isEmpty {
                        copy.lines = ReceiptFormatter.parseReplyToReceiptLines(rawReply: turn.assistantMessage.content, fallbackInput: r.inputText)
                    }
                    copy.syncedToPc = true
                    copy.pendingSync = false
                    copy.relatedEventId = turn.createdEventId ?? r.relatedEventId
                    copy.sourceLabel = (turn.assistantMessage.sourceLabel?.isEmpty == false)
                        ? turn.assistantMessage.sourceLabel!
                        : "电脑端已补同步"
                    return copy
                }
            } catch KonbiniApiError.unauthorized {
                throw KonbiniApiError.unauthorized
            } catch {
                remaining.append(entry)
            }
        }

        outbox = remaining
        store.saveOutbox(outbox)
        if flushed {
            receipts = updated
            outboxCount = outbox.count
            store.saveReceipts(receipts)
        }
    }

    public func createQuickSchedule(title: String, startAt: Int64, endAt: Int64, location: String?) {
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanTitle.isEmpty else { return }
        let loc = location?.trimmingCharacters(in: .whitespacesAndNewlines)
        let cfg = pairing
        Task { [weak self] in
            guard let self else { return }
            var synced = false
            if cfg.isPaired,
               (try? await self.api.createEvent(config: cfg, title: cleanTitle, startAt: startAt, endAt: endAt, location: loc?.isEmpty == true ? nil : loc)) != nil {
                synced = true
                await self.syncNow(silent: true)
            }
            if !synced {
                let dto = ScheduleEventDto(
                    eventId: "local_\(UUID().uuidString.prefix(8))",
                    title: cleanTitle,
                    startAt: startAt,
                    endAt: endAt,
                    location: loc?.isEmpty == true ? nil : loc
                )
                self.localEvents = (self.localEvents + [dto]).sorted { $0.startAt < $1.startAt }
                self.store.saveLocalEvents(self.localEvents)
            }
            self.feedback.scanBeep()
            self.showBanner(synced ? "日程已同步写入电脑端：\(cleanTitle)" : "日程已写入本机日程卷：\(cleanTitle)")
        }
    }

    public func cancelScheduleEvent(_ ev: ScheduleEventDto) {
        if localEvents.contains(where: { $0.eventId == ev.eventId }) {
            localEvents.removeAll { $0.eventId == ev.eventId }
            store.saveLocalEvents(localEvents)
            feedback.tearSnap()
            showBanner("已取消本机日程：\(ev.title)")
            return
        }
        guard pairing.isPaired else { return }
        let cfg = pairing
        Task { [weak self] in
            guard let self else { return }
            do {
                try await self.api.cancelEvent(config: cfg, eventId: ev.eventId)
                self.feedback.tearSnap()
                self.showBanner("已同步取消电脑端日程：\(ev.title)")
                await self.syncNow(silent: true)
            } catch {
                self.feedback.haptic(.warning)
                self.showBanner(error.localizedDescription)
            }
        }
    }

    private func startPolling() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                let cfg = self.pairing
                if !cfg.isPaired { return }
                do {
                    let rev = try await self.api.fetchRevision(config: cfg)
                    self.isOnline = true
                    if rev.revision != self.lastKnownRevision || !self.outbox.isEmpty {
                        await self.syncNow(silent: true)
                    }
                } catch KonbiniApiError.unauthorized {
                    self.handleUnauthorized()
                    return
                } catch {
                    self.isOnline = false
                }
                try? await Task.sleep(nanoseconds: 6_000_000_000)
            }
        }
    }

    private func handleUnauthorized() {
        pollTask?.cancel()
        pollTask = nil
        store.clearPairing()
        pairing = PairingConfig()
        isOnline = false
        feedback.haptic(.warning)
        showBanner("电脑端授权已失效，请在「联机」页重新扫码配对")
    }

    public func showBanner(_ message: String) {
        statusBanner = message
        bannerTask?.cancel()
        bannerTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_600_000_000)
            guard let self, !Task.isCancelled else { return }
            if self.statusBanner == message { self.statusBanner = nil }
        }
    }

    private func buildWelcomeReceipt(prefs: KonbiniPreferences) -> ThermalReceipt {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        return ThermalReceipt(
            receiptId: "rcpt_welcome_0001",
            serialNo: 1,
            inputText: "深夜便利店热敏小票机 · 开机自检",
            category: .idea,
            lines: [
                ReceiptLineItem(index: 1, text: "欢迎光临 24H 深夜便利店！雨夜货架已点亮。", badge: "营业"),
                ReceiptLineItem(index: 2, text: "在下方输入灵感、待办或日程，点「嘀 · 扫码入账」即实时出纸。", badge: "指南"),
                ReceiptLineItem(index: 3, text: "左右立体滑撕本张小票，纸张弯曲撕裂并归档至「票据箱」。", badge: "手势"),
                ReceiptLineItem(index: 4, text: "在「联机」页扫码连接电脑端，即可调用 PC 端 AI 并同步日程。", badge: "联机")
            ],
            tags: ["灵感", "欢迎", "深夜小票机"],
            barcodeCode: ReceiptFormatter.generateBarcodeCode(serialNo: 1, createdAtMs: nowMs, category: .idea),
            weatherStamp: "\(prefs.weatherMood.label) \(prefs.weatherMood.defaultTemp)",
            createdAt: nowMs,
            syncedToPc: false,
            archived: false,
            sourceLabel: "深夜收银台 · 24H"
        )
    }
}
