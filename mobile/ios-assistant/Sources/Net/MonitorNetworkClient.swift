import CryptoKit
import Foundation

public struct WebpageSnapshot: Equatable {
    public let title: String
    public let normalizedText: String
    public let contentHash: String
    public let excerpt: String
}

public enum MonitorError: LocalizedError {
    case invalidInput(String)
    case httpFailure(String)

    public var errorDescription: String? {
        switch self {
        case .invalidInput(let msg), .httpFailure(let msg): return msg
        }
    }
}

public enum MonitorFeedParser {
    public static func parseGitHubRepoInput(_ raw: String, event: MonitorRepoEvent) throws -> (String, String) {
        var cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        cleaned = cleaned.replacingOccurrences(of: "^https?://(?:www\\.)?github\\.com/", with: "", options: [.regularExpression, .caseInsensitive])
        while cleaned.hasSuffix("/") { cleaned.removeLast() }
        cleaned = cleaned.replacingOccurrences(of: "\\.git$", with: "", options: [.regularExpression, .caseInsensitive])
        guard cleaned.range(of: "^[A-Za-z0-9_-]+/[A-Za-z0-9._-]+$", options: .regularExpression) != nil,
              !cleaned.contains(".."), !cleaned.hasSuffix("/.") else {
            throw MonitorError.invalidInput("请输入公开仓库全称（如 owner/repo）或 GitHub 链接")
        }
        let query: String
        switch event {
        case .commits: query = "?per_page=5"
        case .releases: query = "?per_page=10"
        case .pulls, .issues: query = "?state=open&per_page=20"
        }
        return ("\(cleaned) · \(event.label)", "https://api.github.com/repos/\(cleaned)/\(event.apiSegment)\(query)")
    }

    public static func validatePublicHttpUrl(_ raw: String, rejectWechatArticle: Bool = false) throws -> String {
        let normalized = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "^feed://", with: "https://", options: [.regularExpression, .caseInsensitive])
        guard let url = URL(string: normalized),
              let scheme = url.scheme?.lowercased(),
              (scheme == "http" || scheme == "https"),
              let host = url.host?.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: ".")) else {
            throw MonitorError.invalidInput("请输入有效的 http(s) 公开网址")
        }
        if isPrivateOrLocalHost(host) {
            throw MonitorError.invalidInput("请填写公开网络地址，不支持本机或内网地址")
        }
        if rejectWechatArticle && host == "mp.weixin.qq.com" {
            throw MonitorError.invalidInput("请使用公众号 RSS 桥地址，单篇文章链接无法持续跟踪")
        }
        return url.absoluteString
    }

    private static func isPrivateOrLocalHost(_ host: String) -> Bool {
        let bare = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        if bare == "localhost" || bare.hasSuffix(".local") || bare.hasSuffix(".internal") || bare == "::1" { return true }
        if bare.hasPrefix("fc") || bare.hasPrefix("fd") || bare.hasPrefix("fe80") { return true }
        let parts = bare.split(separator: ".").compactMap { Int($0) }
        if parts.count == 4 && parts.allSatisfy({ (0...255).contains($0) }) {
            let a = parts[0], b = parts[1]
            if a == 0 || a == 10 || a == 127 { return true }
            if a == 169 && b == 254 { return true }
            if a == 172 && (16...31).contains(b) { return true }
            if a == 192 && b == 168 { return true }
        }
        return false
    }

    public static func parseKeywords(_ raw: String) -> [String] {
        let parts = raw.components(separatedBy: CharacterSet(charactersIn: ",，;；\n"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        var seen = Set<String>()
        return parts.filter { seen.insert($0).inserted }.prefix(10).map { $0 }
    }

    public static func parseGitHubEntries(_ jsonText: String, event: MonitorRepoEvent) throws -> [MonitorUpdateItem] {
        guard let data = jsonText.data(using: .utf8),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            throw MonitorError.httpFailure("GitHub 返回格式异常")
        }
        return arr.compactMap { obj in
            guard let htmlUrl = obj["html_url"] as? String else { return nil }
            if event == .issues && obj["pull_request"] != nil { return nil }
            if event == .pulls && (obj["state"] as? String) == "closed" { return nil }
            let commitObj = obj["commit"] as? [String: Any]
            let msgLines = ((commitObj?["message"] as? String) ?? "").components(separatedBy: "\n")
            let title: String
            switch event {
            case .commits:
                title = msgLines.first?.isEmpty == false ? msgLines[0] : htmlUrl
            case .releases:
                let name = (obj["name"] as? String) ?? ""
                let tag = (obj["tag_name"] as? String) ?? ""
                title = !name.isEmpty ? name : (!tag.isEmpty ? tag : htmlUrl)
            case .pulls, .issues:
                let num = (obj["number"] as? NSNumber)?.intValue
                let t = (obj["title"] as? String) ?? ""
                title = num != nil ? "#\(num!) \(t)" : (!t.isEmpty ? t : htmlUrl)
            }
            let summary: String
            if event == .commits {
                summary = String(msgLines.dropFirst().joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines).prefix(400))
            } else {
                summary = String(cleanText((obj["body"] as? String) ?? "").prefix(400))
            }
            let id = (obj["sha"] as? String) ?? (obj["id"] as? NSNumber)?.stringValue ?? htmlUrl
            let dateStr: String
            switch event {
            case .commits:
                dateStr = ((commitObj?["committer"] as? [String: Any])?["date"] as? String) ?? ""
            case .releases:
                dateStr = (obj["published_at"] as? String) ?? (obj["created_at"] as? String) ?? ""
            case .pulls:
                dateStr = (obj["updated_at"] as? String) ?? (obj["created_at"] as? String) ?? ""
            case .issues:
                dateStr = (obj["created_at"] as? String) ?? ""
            }
            return MonitorUpdateItem(id: id, title: title, link: htmlUrl, summary: summary, publishedAt: parseDateMillis(dateStr) ?? 0)
        }
    }

    public static func parseFeedEntries(_ text: String) -> [MonitorUpdateItem] {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }
        if trimmed.hasPrefix("{") || trimmed.hasPrefix("[") {
            return parseJsonFeed(trimmed)
        }
        return parseXmlFeed(trimmed)
    }

    private static func parseJsonFeed(_ text: String) -> [MonitorUpdateItem] {
        guard let data = text.data(using: .utf8),
              let raw = try? JSONSerialization.jsonObject(with: data) else { return [] }
        let items: [[String: Any]]
        if let arr = raw as? [[String: Any]] {
            items = arr
        } else if let dict = raw as? [String: Any], let arr = dict["items"] as? [[String: Any]] {
            items = arr
        } else {
            return []
        }
        return items.compactMap { obj in
            let title = cleanText((obj["title"] as? String) ?? "")
            let link = (obj["url"] as? String) ?? (obj["external_url"] as? String) ?? (obj["id"] as? String) ?? ""
            guard !title.isEmpty || !link.isEmpty else { return nil }
            let rawSum = (obj["summary"] as? String) ?? (obj["content_text"] as? String) ?? (obj["content_html"] as? String) ?? ""
            let id = (obj["id"] as? String) ?? (!link.isEmpty ? link : title)
            let dateStr = (obj["date_published"] as? String) ?? (obj["date_modified"] as? String) ?? ""
            return MonitorUpdateItem(
                id: id,
                title: title.isEmpty ? link : title,
                link: link,
                summary: String(cleanText(rawSum).prefix(400)),
                publishedAt: parseDateMillis(dateStr) ?? 0
            )
        }
    }

    private static func parseXmlFeed(_ xml: String) -> [MonitorUpdateItem] {
        let items = matchTagBlocks(xml, tag: "item")
        let blocks = items.isEmpty ? matchTagBlocks(xml, tag: "entry") : items
        return blocks.compactMap { block in
            let title = cleanText(pickFirstTag(block, tags: ["title"]))
            let link = pickXmlLink(block)
            guard !title.isEmpty || !link.isEmpty else { return nil }
            let desc = pickFirstTag(block, tags: ["description", "summary", "content:encoded", "content"])
            let guid = cleanText(pickFirstTag(block, tags: ["guid", "id"]))
            let id = !guid.isEmpty ? guid : (!link.isEmpty ? link : title)
            let dateStr = pickFirstTag(block, tags: ["pubDate", "published", "updated", "dc:date"])
            return MonitorUpdateItem(
                id: id,
                title: title.isEmpty ? link : title,
                link: link,
                summary: String(cleanText(desc).prefix(400)),
                publishedAt: parseDateMillis(dateStr) ?? 0
            )
        }
    }

    public static func extractWebpageSnapshot(html: String, url: String) -> WebpageSnapshot {
        let rawTitle = pickFirstTag(html, tags: ["title"])
        let fallback = URL(string: url)?.host ?? url
        let cleanedTitle = cleanText(rawTitle)
        let title = String((cleanedTitle.isEmpty ? fallback : cleanedTitle).prefix(120))
        let stripped = html
            .replacingOccurrences(of: "<!--[\\s\\S]*?-->", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "<(script|style|noscript)\\b[\\s\\S]*?</\\1>", with: " ", options: [.regularExpression, .caseInsensitive])
        let normalized = String(cleanText(stripped).prefix(100_000))
        let digest = SHA256.hash(data: Data(normalized.utf8))
        let hex = WanCrypto.toHexLower(Data(digest))
        return WebpageSnapshot(title: title, normalizedText: normalized, contentHash: hex, excerpt: String(normalized.prefix(220)))
    }

    public static func applyFeedCheckResult(source: MonitorSource, fetched: [MonitorUpdateItem], nowMs: Int64) -> (MonitorSource, Int) {
        let skipKeywords = source.kind == .github && (source.repoEvent == .commits || source.repoEvent == .pulls)
        let filtered: [MonitorUpdateItem]
        if !skipKeywords && !source.keywords.isEmpty {
            filtered = fetched.filter { item in
                let hay = "\(item.title) \(item.summary)".lowercased()
                return source.keywords.contains { hay.contains($0.lowercased()) }
            }
        } else {
            filtered = fetched
        }
        let prevSeen = Set(source.seenIds)
        let isInitial = source.lastSyncAt == nil
        let nextUpdates: [MonitorUpdateItem]
        if source.kind == .github && source.repoEvent == .commits {
            nextUpdates = Array(filtered.prefix(1))
        } else if source.kind == .github && source.repoEvent == .pulls {
            let readIds = Set(source.updates.filter { $0.read }.map { $0.id })
            nextUpdates = filtered.prefix(30).map { item in
                var copy = item
                if readIds.contains(item.id) { copy.read = true }
                return copy
            }
        } else {
            nextUpdates = Array(filtered.prefix(20))
        }
        let newCount = isInitial ? 0 : nextUpdates.filter { !prevSeen.contains($0.id) }.count
        var seenOrder: [String] = []
        var seenUnique = Set<String>()
        for id in nextUpdates.map({ $0.id }) + source.seenIds {
            if seenUnique.insert(id).inserted { seenOrder.append(id) }
            if seenOrder.count >= 400 { break }
        }
        var updated = source
        updated.updates = nextUpdates
        updated.seenIds = seenOrder
        updated.received += newCount
        updated.lastSyncAt = nowMs
        updated.lastError = nil
        updated.unreadCount += newCount
        return (updated, newCount)
    }

    public static func applyWebpageCheckResult(source: MonitorSource, snapshot: WebpageSnapshot, nowMs: Int64) -> (MonitorSource, Int) {
        var updated = source
        updated.lastExcerpt = snapshot.excerpt
        updated.lastSyncAt = nowMs
        updated.lastError = nil
        guard let prevHash = source.lastContentHash else {
            updated.lastContentHash = snapshot.contentHash
            updated.updates = [
                MonitorUpdateItem(
                    id: "base_\(nowMs)",
                    title: "已建立基线：\(snapshot.title)",
                    link: source.url,
                    summary: snapshot.excerpt.isEmpty ? "页面暂无可读正文" : snapshot.excerpt,
                    publishedAt: nowMs
                )
            ]
            return (updated, 0)
        }
        if prevHash == snapshot.contentHash { return (updated, 0) }
        updated.lastContentHash = snapshot.contentHash
        let matches = source.keywords.isEmpty || source.keywords.contains { kw in
            let l = kw.lowercased()
            return snapshot.title.lowercased().contains(l) || snapshot.normalizedText.lowercased().contains(l)
        }
        guard matches else { return (updated, 0) }
        let change = MonitorUpdateItem(
            id: "chg_\(nowMs)_\(snapshot.contentHash.prefix(8))",
            title: "页面内容更新：\(snapshot.title)",
            link: source.url,
            summary: snapshot.excerpt.isEmpty ? "检测到页面文本内容发生变化" : snapshot.excerpt,
            publishedAt: nowMs
        )
        updated.updates = Array(([change] + source.updates).prefix(20))
        updated.received += 1
        updated.unreadCount += 1
        return (updated, 1)
    }

    public static func parseDesktopMonitorSnapshot(_ jsonBody: String, nowMs: Int64) -> DesktopMonitorSnapshot? {
        guard let data = jsonBody.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        let station = root["station"] as? [String: Any]
        let interval = (station?["intervalMinutes"] as? NSNumber)?.intValue
        let intervalLabel = interval == 15 ? "每 15 分钟" : (interval == 60 ? "每 1 小时" : (interval == 1440 ? "每 1 天" : "手动监测"))
        let feeds = ((root["feeds"] as? [[String: Any]]) ?? []).compactMap { obj -> DesktopMonitorFeed? in
            guard let id = obj["id"] as? String else { return nil }
            let ups = ((obj["updates"] as? [[String: Any]]) ?? []).enumerated().compactMap { idx, u -> MonitorUpdateItem? in
                guard let t = u["title"] as? String else { return nil }
                let link = (u["link"] as? String) ?? ""
                return MonitorUpdateItem(
                    id: link.isEmpty ? "\(id)-\(idx)" : link,
                    title: t,
                    link: link,
                    publishedAt: (u["time"] as? NSNumber)?.int64Value ?? 0,
                    read: (u["read"] as? Bool) ?? false
                )
            }
            return DesktopMonitorFeed(
                id: id,
                name: (obj["name"] as? String) ?? id,
                url: (obj["url"] as? String) ?? "",
                repoEvent: obj["repoEvent"] as? String,
                lastError: obj["lastError"] as? String,
                updates: ups
            )
        }
        let wechats = ((root["wechatAccounts"] as? [[String: Any]]) ?? []).compactMap { obj -> DesktopWechatAccount? in
            guard let id = obj["id"] as? String else { return nil }
            let art = obj["article"] as? [String: Any]
            return DesktopWechatAccount(
                id: id,
                name: (obj["name"] as? String) ?? id,
                articleTitle: art?["title"] as? String,
                articleLink: art?["link"] as? String
            )
        }
        let emailObj = root["email"] as? [String: Any]
        let emailUps = ((emailObj?["updates"] as? [[String: Any]]) ?? []).compactMap { obj -> DesktopEmailUpdate? in
            guard let sub = obj["subject"] as? String else { return nil }
            let digest = obj["digest"] as? [String: Any]
            return DesktopEmailUpdate(
                subject: sub,
                sender: (obj["sender"] as? String) ?? "",
                time: (obj["time"] as? NSNumber)?.int64Value ?? 0,
                digestSummary: digest?["summary"] as? String
            )
        }
        let sites = ((root["websites"] as? [[String: Any]]) ?? []).compactMap { obj -> DesktopWebsiteItem? in
            guard let id = obj["id"] as? String else { return nil }
            return DesktopWebsiteItem(
                id: id,
                name: (obj["name"] as? String) ?? id,
                url: (obj["url"] as? String) ?? "",
                recentTitles: (obj["recentTitles"] as? [String]) ?? []
            )
        }
        return DesktopMonitorSnapshot(
            fetchedAt: nowMs,
            stationSummary: intervalLabel,
            feeds: feeds,
            wechatAccounts: wechats,
            emailAccount: emailObj?["account"] as? String,
            emailUpdates: emailUps,
            websites: sites
        )
    }

    public static func fetchSource(_ source: MonitorSource) async throws -> (MonitorSource, Int) {
        guard let url = URL(string: source.url) else {
            throw MonitorError.invalidInput("监控地址无效")
        }
        var req = URLRequest(url: url)
        req.timeoutInterval = 15
        req.setValue("Shiyu-iOS/1.1", forHTTPHeaderField: "User-Agent")
        if source.kind == .github {
            req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        }
        let (data, resp) = try await URLSession.shared.data(for: req)
        if let http = resp as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw MonitorError.httpFailure("请求失败 (HTTP \(http.statusCode))")
        }
        let text = String(data: data.prefix(2_000_000), encoding: .utf8) ?? ""
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        switch source.kind {
        case .github:
            let items = try parseGitHubEntries(text, event: source.repoEvent ?? .commits)
            return applyFeedCheckResult(source: source, fetched: items, nowMs: nowMs)
        case .rss:
            let items = parseFeedEntries(text)
            return applyFeedCheckResult(source: source, fetched: items, nowMs: nowMs)
        case .webpage:
            let snap = extractWebpageSnapshot(html: text, url: source.url)
            return applyWebpageCheckResult(source: source, snapshot: snap, nowMs: nowMs)
        }
    }

    private static func matchTagBlocks(_ xml: String, tag: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: "<\(tag)(?:\\s[^>]*)?>([\\s\\S]*?)</\(tag)>", options: [.caseInsensitive]) else { return [] }
        let ns = xml as NSString
        return regex.matches(in: xml, range: NSRange(location: 0, length: ns.length)).compactMap { m in
            guard m.numberOfRanges > 1 else { return nil }
            let s = ns.substring(with: m.range(at: 1))
            return s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : s
        }
    }

    private static func pickFirstTag(_ block: String, tags: [String]) -> String {
        let ns = block as NSString
        for tag in tags {
            let escaped = NSRegularExpression.escapedPattern(for: tag)
            guard let regex = try? NSRegularExpression(pattern: "<\(escaped)(?:\\s[^>]*)?>([\\s\\S]*?)</\(escaped)>", options: [.caseInsensitive]),
                  let m = regex.firstMatch(in: block, range: NSRange(location: 0, length: ns.length)),
                  m.numberOfRanges > 1 else { continue }
            let val = ns.substring(with: m.range(at: 1))
            if !val.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return val }
        }
        return ""
    }

    private static func pickXmlLink(_ block: String) -> String {
        let ns = block as NSString
        if let regex = try? NSRegularExpression(pattern: "<link\\b([^>]*)/?>", options: [.caseInsensitive]),
           let hrefRegex = try? NSRegularExpression(pattern: "href\\s*=\\s*[\"']([^\"']+)[\"']", options: [.caseInsensitive]) {
            var fallback = ""
            for m in regex.matches(in: block, range: NSRange(location: 0, length: ns.length)) where m.numberOfRanges > 1 {
                let attrs = ns.substring(with: m.range(at: 1))
                let ans = attrs as NSString
                if let hm = hrefRegex.firstMatch(in: attrs, range: NSRange(location: 0, length: ans.length)), hm.numberOfRanges > 1 {
                    let href = ans.substring(with: hm.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
                    if attrs.lowercased().contains("alternate") { return decodeEntities(href) }
                    if fallback.isEmpty { fallback = href }
                }
            }
            if !fallback.isEmpty { return decodeEntities(fallback) }
        }
        return decodeEntities(stripCdata(pickFirstTag(block, tags: ["link"])).trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private static func stripCdata(_ s: String) -> String {
        s.replacingOccurrences(of: "<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>", with: "$1", options: .regularExpression)
    }

    private static func cleanText(_ value: String) -> String {
        let s = stripCdata(value)
            .replacingOccurrences(of: "<br\\s*/?>", with: " ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression)
        return decodeEntities(s)
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func decodeEntities(_ value: String) -> String {
        value
            .replacingOccurrences(of: "&nbsp;", with: " ", options: .caseInsensitive)
            .replacingOccurrences(of: "&quot;", with: "\"", options: .caseInsensitive)
            .replacingOccurrences(of: "&apos;", with: "'", options: .caseInsensitive)
            .replacingOccurrences(of: "&#39;", with: "'")
            .replacingOccurrences(of: "&lt;", with: "<", options: .caseInsensitive)
            .replacingOccurrences(of: "&gt;", with: ">", options: .caseInsensitive)
            .replacingOccurrences(of: "&amp;", with: "&", options: .caseInsensitive)
    }

    public static func parseDateMillis(_ raw: String) -> Int64? {
        let s = cleanText(raw)
        guard !s.isEmpty else { return nil }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = iso.date(from: s) { return Int64(d.timeIntervalSince1970 * 1000) }
        iso.formatOptions = [.withInternetDateTime]
        if let d = iso.date(from: s) { return Int64(d.timeIntervalSince1970 * 1000) }
        let rfc = DateFormatter()
        rfc.locale = Locale(identifier: "en_US_POSIX")
        rfc.dateFormat = "EEE, dd MMM yyyy HH:mm:ss Z"
        if let d = rfc.date(from: s) { return Int64(d.timeIntervalSince1970 * 1000) }
        return nil
    }
}
