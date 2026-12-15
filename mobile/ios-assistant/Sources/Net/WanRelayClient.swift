import Combine
import Foundation

public enum WanIncomingEvent {
    case chatReceived(WanChatMsg)
    case chatAcked(String)
    case statePushed(revision: Int, reason: String)
}

private struct RelayEndpoint {
    let label: String
    let isNtfy: Bool
    let url: String
}

/// Encrypted cross-network MQTT-over-WebSocket / Ntfy relay client matching desktop & Android protocols.
@MainActor
public final class WanRelayClient: ObservableObject, DesktopCaptureRelay {
    public let deviceId: String
    public var deviceName: String

    @Published public private(set) var status: WanStatus = .disabled
    @Published public private(set) var activeRelay: String? = nil
    @Published public private(set) var lastError: String? = nil
    @Published public private(set) var peers: [WanPeer] = []

    public var onEvent: ((WanIncomingEvent) -> Void)?

    public var isConnected: Bool { status == .connected }
    public var hasDesktopPeer: Bool { peers.contains { $0.role == "desktop" } }

    private let relays: [RelayEndpoint] = [
        RelayEndpoint(label: "EMQX 跨网中继", isNtfy: false, url: "wss://broker.emqx.io:8084/mqtt"),
        RelayEndpoint(label: "HiveMQ 备用中继", isNtfy: false, url: "wss://broker.hivemq.com:8884/mqtt"),
        RelayEndpoint(label: "Ntfy 443 穿透中继", isNtfy: true, url: "https://ntfy.sh")
    ]

    private let session: URLSession
    private var enabled = false
    private var keys: WanKeys? = nil
    private var wsTask: URLSessionWebSocketTask? = nil
    private var generation = 0
    private var relayIndex = 0
    private var packetIdSeq = 1

    private var readTask: Task<Void, Never>? = nil
    private var pingTask: Task<Void, Never>? = nil
    private var presenceTask: Task<Void, Never>? = nil
    private var reconnectTask: Task<Void, Never>? = nil

    private var peerMap: [String: WanPeer] = [:]
    private var seenIds: [String] = []
    private var seenSet: Set<String> = []
    private var pendingRpc: [String: CheckedContinuation<(Int, String)?, Never>] = [:]

    public init(
        deviceId: String = "ios_\(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12))",
        deviceName: String = "我的 iPhone"
    ) {
        self.deviceId = deviceId
        self.deviceName = deviceName
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 15
        self.session = URLSession(configuration: cfg)
    }

    public func connect(rawPairCode: String) {
        guard let derived = WanCrypto.deriveWanKeys(rawPairCode) else {
            lastError = "配对码格式无效（需 6–32 位字母或数字）"
            status = .error
            return
        }
        keys = derived
        enabled = true
        lastError = nil
        relayIndex = 0
        peerMap.removeAll()
        peers = []
        teardownSocket()
        connectCurrentRelay()
    }

    public func disconnect() {
        enabled = false
        generation += 1
        teardownSocket()
        for (_, cont) in pendingRpc { cont.resume(returning: nil) }
        pendingRpc.removeAll()
        peerMap.removeAll()
        peers = []
        status = .disabled
        activeRelay = nil
        lastError = nil
    }

    public func sendChat(_ text: String) -> WanChatMsg {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let msgId = UUID().uuidString
        let msg = WanChatMsg(
            msgId: msgId,
            fromId: deviceId,
            fromName: deviceName,
            fromRole: "ios",
            text: text,
            sentAt: now,
            delivered: false
        )
        let dict: [String: Any] = [
            "kind": "chat",
            "msgId": msgId,
            "fromId": deviceId,
            "fromName": deviceName,
            "fromRole": "ios",
            "text": text,
            "sentAt": now
        ]
        if let json = jsonString(dict) {
            Task { await self.publishPlainJson(json) }
        }
        return msg
    }

    public func requestRpc(method: String, path: String, body: String? = nil, timeoutSeconds: Double = 10.0) async -> (Int, String)? {
        guard enabled, keys != nil else { return nil }
        let reqId = UUID().uuidString
        var frame: [String: Any] = [
            "kind": "rpc_req",
            "reqId": reqId,
            "fromId": deviceId,
            "method": method,
            "path": path
        ]
        if let body { frame["body"] = body }
        guard let plain = jsonString(frame) else { return nil }

        return await withCheckedContinuation { cont in
            pendingRpc[reqId] = cont
            Task {
                await self.publishPlainJson(plain)
            }
            Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(timeoutSeconds * 1_000_000_000))
                if let waiting = self?.pendingRpc.removeValue(forKey: reqId) {
                    waiting.resume(returning: nil)
                }
            }
        }
    }

    public func requestCaptureRpc(jsonBody: String, timeoutSeconds: Double) async -> (Int, String)? {
        await requestRpc(method: "POST", path: "/api/v1/agent/capture", body: jsonBody, timeoutSeconds: timeoutSeconds)
    }

    private func connectCurrentRelay() {
        guard enabled, let currentKeys = keys else { return }
        generation += 1
        let gen = generation
        let relay = relays[relayIndex % relays.count]
        status = (status == .connected || status == .reconnecting) ? .reconnecting : .connecting
        activeRelay = relay.label

        let wsUrlString = relay.isNtfy ? "wss://ntfy.sh/\(currentKeys.topic)/ws" : relay.url
        guard let url = URL(string: wsUrlString) else { return }
        var request = URLRequest(url: url)
        if !relay.isNtfy {
            request.setValue("mqtt", forHTTPHeaderField: "Sec-WebSocket-Protocol")
        }
        let task = session.webSocketTask(with: request)
        wsTask = task
        task.resume()

        if !relay.isNtfy {
            let clientId = "pai_\(deviceId.suffix(8))_\(UUID().uuidString.prefix(4))"
            let connectData = MqttWsCodec.encodeConnect(clientId: clientId, keepAliveSec: 25)
            task.send(.data(connectData)) { [weak self] err in
                if let err {
                    Task { @MainActor in
                        guard let self, gen == self.generation, self.enabled else { return }
                        self.lastError = "\(relay.label): \(err.localizedDescription)"
                        self.scheduleFailover(gen: gen)
                    }
                }
            }
        } else {
            onRelayReady(gen: gen, label: relay.label, isNtfy: true)
        }

        readTask?.cancel()
        readTask = Task { [weak self] in
            while let self, gen == self.generation, self.enabled {
                do {
                    let message = try await task.receive()
                    guard gen == self.generation else { break }
                    switch message {
                    case .data(let data):
                        if relay.isNtfy {
                            if let txt = String(data: data, encoding: .utf8) {
                                self.handleNtfyText(txt)
                            }
                        } else {
                            self.handleMqttData(data, gen: gen, relay: relay, keys: currentKeys)
                        }
                    case .string(let txt):
                        if relay.isNtfy {
                            self.handleNtfyText(txt)
                        } else {
                            self.handleEncryptedPayload(txt)
                        }
                    @unknown default:
                        break
                    }
                } catch {
                    guard gen == self.generation, self.enabled else { break }
                    self.lastError = "\(relay.label): 连接中断"
                    self.scheduleFailover(gen: gen)
                    break
                }
            }
        }
    }

    private func handleMqttData(_ data: Data, gen: Int, relay: RelayEndpoint, keys: WanKeys) {
        for pkt in MqttWsCodec.decodePackets(data) {
            switch pkt {
            case .connAck(_, let code):
                if code == 0 {
                    packetIdSeq = (packetIdSeq % 65534) + 1
                    let sub = MqttWsCodec.encodeSubscribe(packetId: packetIdSeq, topic: keys.topic, qos: 0)
                    wsTask?.send(.data(sub)) { _ in }
                    onRelayReady(gen: gen, label: relay.label, isNtfy: false)
                } else {
                    lastError = "中继拒绝连接 (\(code))"
                    scheduleFailover(gen: gen)
                }
            case .publish(_, _, _, let payload):
                if let str = String(data: payload, encoding: .utf8) {
                    handleEncryptedPayload(str)
                }
            default:
                break
            }
        }
    }

    private func onRelayReady(gen: Int, label: String, isNtfy: Bool) {
        guard gen == generation else { return }
        status = .connected
        activeRelay = label
        lastError = nil

        pingTask?.cancel()
        if !isNtfy {
            pingTask = Task { [weak self] in
                while let self, self.enabled, gen == self.generation {
                    try? await Task.sleep(nanoseconds: 25_000_000_000)
                    guard self.enabled, gen == self.generation else { break }
                    self.wsTask?.send(.data(MqttWsCodec.encodePingReq())) { _ in }
                }
            }
        }

        presenceTask?.cancel()
        presenceTask = Task { [weak self] in
            while let self, self.enabled, gen == self.generation {
                self.prunePeers()
                await self.sendPresence()
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
    }

    private func scheduleFailover(gen: Int) {
        guard gen == generation, enabled else { return }
        teardownSocket()
        status = .reconnecting
        relayIndex = (relayIndex + 1) % relays.count
        reconnectTask?.cancel()
        reconnectTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            guard let self, self.enabled else { return }
            self.connectCurrentRelay()
        }
    }

    private func teardownSocket() {
        readTask?.cancel(); readTask = nil
        pingTask?.cancel(); pingTask = nil
        presenceTask?.cancel(); presenceTask = nil
        reconnectTask?.cancel(); reconnectTask = nil
        wsTask?.cancel(with: .normalClosure, reason: nil)
        wsTask = nil
    }

    private func handleNtfyText(_ raw: String) {
        guard let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (obj["event"] as? String) == "message",
              let msg = obj["message"] as? String else { return }
        handleEncryptedPayload(msg)
    }

    private func handleEncryptedPayload(_ rawEnvelope: String) {
        guard let currentKeys = keys,
              let (env, ptJson) = WanCrypto.decryptEnvelope(rawEnvelope, keys: currentKeys),
              rememberSeen(env.id),
              let ptData = ptJson.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: ptData) as? [String: Any] else { return }

        let fromId = obj["fromId"] as? String
        if fromId == deviceId { return }

        switch obj["kind"] as? String {
        case "presence":
            guard let id = fromId else { return }
            let name = (obj["fromName"] as? String) ?? "电脑端"
            let role = (obj["role"] as? String) ?? "desktop"
            peerMap[id] = WanPeer(deviceId: id, name: name, role: role, lastSeenAt: Int64(Date().timeIntervalSince1970 * 1000))
            peers = peerMap.values.sorted { $0.lastSeenAt > $1.lastSeenAt }
        case "chat":
            guard let msgId = obj["msgId"] as? String,
                  let id = fromId,
                  let text = obj["text"] as? String else { return }
            let name = (obj["fromName"] as? String) ?? "电脑端"
            let role = (obj["fromRole"] as? String) ?? "desktop"
            let sentAt = (obj["sentAt"] as? NSNumber)?.int64Value ?? Int64(Date().timeIntervalSince1970 * 1000)
            peerMap[id] = WanPeer(deviceId: id, name: name, role: role, lastSeenAt: Int64(Date().timeIntervalSince1970 * 1000))
            peers = peerMap.values.sorted { $0.lastSeenAt > $1.lastSeenAt }
            let chatMsg = WanChatMsg(msgId: msgId, fromId: id, fromName: name, fromRole: role, text: text, sentAt: sentAt, delivered: true)
            onEvent?(.chatReceived(chatMsg))
            if let ack = jsonString([
                "kind": "chat_ack",
                "msgId": msgId,
                "fromId": deviceId,
                "ackAt": Int64(Date().timeIntervalSince1970 * 1000)
            ]) {
                Task { await self.publishPlainJson(ack) }
            }
        case "chat_ack":
            if let msgId = obj["msgId"] as? String {
                onEvent?(.chatAcked(msgId))
            }
        case "rpc_res":
            guard let reqId = obj["reqId"] as? String else { return }
            let code = (obj["status"] as? NSNumber)?.intValue ?? 500
            let body = (obj["body"] as? String) ?? "{}"
            if let waiting = pendingRpc.removeValue(forKey: reqId) {
                waiting.resume(returning: (code, body))
            }
        case "state_push":
            let rev = (obj["revision"] as? NSNumber)?.intValue ?? 0
            let reason = (obj["reason"] as? String) ?? "update"
            onEvent?(.statePushed(revision: rev, reason: reason))
        default:
            break
        }
    }

    private func sendPresence() async {
        guard let json = jsonString([
            "kind": "presence",
            "fromId": deviceId,
            "fromName": deviceName,
            "role": "ios",
            "revision": 0,
            "sentAt": Int64(Date().timeIntervalSince1970 * 1000)
        ]) else { return }
        await publishPlainJson(json)
    }

    private func publishPlainJson(_ plainJson: String) async {
        guard let currentKeys = keys else { return }
        let env = WanCrypto.encryptEnvelope(plaintextJson: plainJson, keys: currentKeys)
        _ = rememberSeen(env.id)
        guard let encoded = WanCrypto.encodeEnvelopeJson(env) else { return }
        let relay = relays[relayIndex % relays.count]
        if relay.isNtfy {
            guard let url = URL(string: "https://ntfy.sh/\(currentKeys.topic)") else { return }
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue("text/plain; charset=utf-8", forHTTPHeaderField: "Content-Type")
            req.httpBody = Data(encoded.utf8)
            _ = try? await session.data(for: req)
            return
        }
        let pub = MqttWsCodec.encodePublish(topic: currentKeys.topic, payload: Data(encoded.utf8), qos: 0)
        wsTask?.send(.data(pub)) { _ in }
    }

    private func prunePeers() {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let before = peerMap.count
        peerMap = peerMap.filter { now - $0.value.lastSeenAt <= 45_000 }
        if peerMap.count != before {
            peers = peerMap.values.sorted { $0.lastSeenAt > $1.lastSeenAt }
        }
    }

    private func rememberSeen(_ id: String) -> Bool {
        if !seenSet.insert(id).inserted { return false }
        seenIds.append(id)
        if seenIds.count > 300 {
            let old = seenIds.removeFirst()
            seenSet.remove(old)
        }
        return true
    }

    private func jsonString(_ dict: [String: Any]) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: dict) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}
