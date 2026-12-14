import Foundation

public enum KonbiniApiError: LocalizedError {
    case unauthorized
    case server(String)
    case unreachable(String)

    public var errorDescription: String? {
        switch self {
        case .unauthorized: return "设备授权已失效，请重新配对"
        case .server(let msg): return msg
        case .unreachable(let msg): return msg
        }
    }
}

private struct ApiErrorBody: Decodable {
    var error: String?
    var errorCode: String?
}

public final class KonbiniApiClient {
    private let shortSession: URLSession
    private let agentSession: URLSession
    private var preferredHost: String?

    public init() {
        let shortCfg = URLSessionConfiguration.default
        shortCfg.timeoutIntervalForRequest = 12
        shortCfg.timeoutIntervalForResource = 18
        self.shortSession = URLSession(configuration: shortCfg)

        let agentCfg = URLSessionConfiguration.default
        agentCfg.timeoutIntervalForRequest = 90
        agentCfg.timeoutIntervalForResource = 95
        self.agentSession = URLSession(configuration: agentCfg)
    }

    private func orderedHosts(_ hosts: [String]) -> [String] {
        guard let pref = preferredHost, hosts.contains(pref) else { return hosts }
        return [pref] + hosts.filter { $0 != pref }
    }

    public func checkHealth(hosts: [String], port: Int) async throws -> (String, HealthResponseDto) {
        var lastError: Error?
        for host in orderedHosts(hosts) {
            do {
                let data = try await executeRaw(
                    session: shortSession,
                    urlString: "http://\(host):\(port)/sync/v1/health",
                    method: "GET",
                    body: nil,
                    deviceId: nil,
                    secret: nil
                )
                preferredHost = host
                return (host, try JSONDecoder().decode(HealthResponseDto.self, from: data))
            } catch let err as KonbiniApiError {
                throw err
            } catch {
                lastError = error
            }
        }
        throw KonbiniApiError.unreachable(lastError?.localizedDescription ?? "无法连接电脑端")
    }

    public func pairComplete(
        hosts: [String],
        port: Int,
        code: String,
        deviceId: String,
        deviceName: String
    ) async throws -> PairCompleteResponseDto {
        let payload: [String: Any] = [
            "pairingCode": code,
            "deviceId": deviceId,
            "deviceName": deviceName,
            "fingerprintConfirm": ""
        ]
        let body = try JSONSerialization.data(withJSONObject: payload)
        let data = try await requestWithFailover(
            hosts: hosts,
            port: port,
            path: "/sync/v1/pair/complete",
            method: "POST",
            body: body,
            deviceId: nil,
            secret: nil,
            session: shortSession
        )
        return try JSONDecoder().decode(PairCompleteResponseDto.self, from: data)
    }

    public func fetchRevision(config: PairingConfig) async throws -> RevisionResponseDto {
        let data = try await authedRequest(config: config, method: "GET", path: "/api/v1/revision", body: nil, session: shortSession)
        return try JSONDecoder().decode(RevisionResponseDto.self, from: data)
    }

    public func fetchSnapshot(config: PairingConfig) async throws -> SnapshotDto {
        let data = try await authedRequest(config: config, method: "GET", path: "/api/v1/snapshot", body: nil, session: shortSession)
        return try JSONDecoder().decode(SnapshotDto.self, from: data)
    }

    public func submitAgent(
        config: PairingConfig,
        clientMessageId: String,
        text: String?,
        attachments: [MobileAttachmentPayload] = []
    ) async throws -> ConversationTurnDto {
        struct SubmitReq: Encodable {
            var clientMessageId: String
            var text: String?
            var attachments: [MobileAttachmentPayload]?
        }
        let req = SubmitReq(
            clientMessageId: clientMessageId,
            text: (text?.isEmpty == false) ? text : nil,
            attachments: attachments.isEmpty ? nil : attachments
        )
        let body = try JSONEncoder().encode(req)
        let data = try await authedRequest(config: config, method: "POST", path: "/api/v1/agent/submit", body: body, session: agentSession)
        return try JSONDecoder().decode(ConversationTurnDto.self, from: data)
    }

    public func createEvent(
        config: PairingConfig,
        title: String,
        startAt: Int64,
        endAt: Int64,
        location: String? = nil,
        note: String? = nil
    ) async throws -> EventMutationOutcomeDto {
        struct CreateReq: Encodable {
            var title: String
            var startAt: Int64
            var endAt: Int64
            var location: String?
            var note: String?
        }
        let body = try JSONEncoder().encode(CreateReq(title: title, startAt: startAt, endAt: endAt, location: location, note: note))
        let data = try await authedRequest(config: config, method: "POST", path: "/api/v1/events/create", body: body, session: shortSession)
        return try JSONDecoder().decode(EventMutationOutcomeDto.self, from: data)
    }

    public func cancelEvent(config: PairingConfig, eventId: String) async throws {
        let body = try JSONSerialization.data(withJSONObject: ["eventId": eventId])
        _ = try await authedRequest(config: config, method: "POST", path: "/api/v1/events/cancel", body: body, session: shortSession)
    }

    public func fetchLiveWeatherStamp() async -> String? {
        guard let url = URL(string: "https://wttr.in/?format=%25C+%25t&lang=zh-cn") else { return nil }
        var req = URLRequest(url: url)
        req.setValue("KonbiniReceipt/1.0", forHTTPHeaderField: "User-Agent")
        req.timeoutInterval = 6
        guard let (data, resp) = try? await shortSession.data(for: req),
              let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
              let raw = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !raw.isEmpty, raw.count <= 36, !raw.contains("<") else {
            return nil
        }
        return raw.replacingOccurrences(of: "+", with: "")
    }

    private func authedRequest(
        config: PairingConfig,
        method: String,
        path: String,
        body: Data?,
        session: URLSession
    ) async throws -> Data {
        try await requestWithFailover(
            hosts: config.hosts,
            port: config.port,
            path: path,
            method: method,
            body: body,
            deviceId: config.deviceId,
            secret: config.deviceSecret,
            session: session
        )
    }

    private func requestWithFailover(
        hosts: [String],
        port: Int,
        path: String,
        method: String,
        body: Data?,
        deviceId: String?,
        secret: String?,
        session: URLSession
    ) async throws -> Data {
        var lastErr: Error?
        for host in orderedHosts(hosts) {
            do {
                let data = try await executeRaw(
                    session: session,
                    urlString: "http://\(host):\(port)\(path)",
                    method: method,
                    body: body,
                    deviceId: deviceId,
                    secret: secret
                )
                preferredHost = host
                return data
            } catch let err as KonbiniApiError {
                throw err
            } catch {
                lastErr = error
            }
        }
        throw KonbiniApiError.unreachable(lastErr?.localizedDescription ?? "连不上电脑端，请确认手机与电脑在同一 Wi-Fi")
    }

    private func executeRaw(
        session: URLSession,
        urlString: String,
        method: String,
        body: Data?,
        deviceId: String?,
        secret: String?
    ) async throws -> Data {
        guard let url = URL(string: urlString) else {
            throw KonbiniApiError.unreachable("无效的服务器地址")
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        if let deviceId, !deviceId.isEmpty {
            req.setValue(deviceId, forHTTPHeaderField: "x-pa-device")
        }
        if let secret, !secret.isEmpty {
            req.setValue("Bearer \(secret)", forHTTPHeaderField: "authorization")
        }
        if method == "POST" {
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
            req.httpBody = body ?? Data("{}".utf8)
        }
        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else {
            throw KonbiniApiError.unreachable("无有效响应")
        }
        if http.statusCode == 401 {
            throw KonbiniApiError.unauthorized
        }
        guard (200...299).contains(http.statusCode) else {
            let parsed = try? JSONDecoder().decode(ApiErrorBody.self, from: data)
            let msg = parsed?.error ?? mapErrorCode(parsed?.errorCode) ?? "请求失败 (\(http.statusCode))"
            throw KonbiniApiError.server(msg)
        }
        return data
    }

    private func mapErrorCode(_ code: String?) -> String? {
        switch code {
        case "E_M_PAIR_CODE_INVALID": return "配对码不正确，请核对后再试"
        case "E_M_PAIR_CODE_EXPIRED": return "配对码已过期，请在电脑端刷新"
        case "E_M_PAIR_LOCKED": return "错误次数过多，请 10 分钟后再试"
        case "E_M_DEVICE_LIMIT": return "电脑端已达 3 台设备上限，请先移除旧设备"
        case "E_M_NOT_ENABLED": return "电脑端尚未开启「手机互通」"
        case "E_M_REVOKED": return "该设备已被电脑端移除"
        default: return nil
        }
    }
}
