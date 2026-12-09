import Foundation

public struct LocalParsedEvent: Equatable, Sendable {
    public var title: String
    public var startAt: Int64
    public var endAt: Int64

    public init(title: String, startAt: Int64, endAt: Int64) {
        self.title = title
        self.startAt = startAt
        self.endAt = endAt
    }
}

public struct QrPayload: Equatable, Sendable {
    public var hosts: [String]
    public var port: Int
    public var code: String
    public var desktopName: String

    public static func parse(_ raw: String) -> QrPayload? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("pa-sync://pair"),
              let comps = URLComponents(string: trimmed),
              let items = comps.queryItems else {
            return nil
        }
        var params: [String: String] = [:]
        for item in items {
            if let v = item.value {
                params[item.name] = v
            }
        }
        let hosts = (params["h"] ?? "")
            .split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        guard !hosts.isEmpty,
              let port = Int(params["p"] ?? ""), (1...65535).contains(port),
              let code = params["c"]?.trimmingCharacters(in: .whitespaces),
              code.count == 6,
              code.allSatisfy(\.isNumber) else {
            return nil
        }
        let rawName = (params["n"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return QrPayload(
            hosts: hosts,
            port: port,
            code: code,
            desktopName: rawName.isEmpty ? "电脑" : rawName
        )
    }
}

public enum ReceiptFormatter {
    private static let stopWords: Set<String> = [
        "今天", "明天", "昨天", "一下", "帮我", "这个", "那个", "需要", "可以", "就是",
        "然后", "已经", "安排", "提醒", "记录", "小时", "分钟", "上午", "下午", "晚上",
        "什么", "怎么", "我们", "自己", "应该", "觉得", "没有", "不要"
    ]

    public static func inferCategory(input: String, selected: ReceiptCategory) -> ReceiptCategory {
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return selected }
        if matches(text, pattern: #"(几点|什么时候|帮我查|搜索|怎么|为什么|\?|？)"#) &&
            !matches(text, pattern: #"(点开|点上|点去|安排|日程|提醒我)"#) {
            return .ask
        }
        if matches(text, pattern: #"(明天|后天|今晚|明早|下周|周[一二三四五六日天]|\d{1,2}\s*[点:：])"#) {
            return .schedule
        }
        if matches(text, pattern: #"(待办|记得|别忘|买|交|提交|整理|完成|打卡|复习)"#) {
            return .todo
        }
        return selected
    }

    public static func parseReplyToReceiptLines(rawReply: String, fallbackInput: String) -> [ReceiptLineItem] {
        let cleaned = rawReply
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "**", with: "")
            .replacingOccurrences(of: "`", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.isEmpty {
            let text = fallbackInput.trimmingCharacters(in: .whitespacesAndNewlines)
            return [ReceiptLineItem(index: 1, text: text.isEmpty ? "已入账" : text, badge: "收录")]
        }

        let rawLines = cleaned
            .split(separator: "\n")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { line in
                !line.isEmpty && !line.allSatisfy { $0 == "-" || $0 == "=" || $0 == "─" }
            }

        var expanded: [String] = []
        for line in rawLines {
            let stripped = replaceRegex(line, pattern: #"^\s*(?:[-•*▪▫▶◆]|\d+[.)、:：])\s*"#, with: "")
                .trimmingCharacters(in: .whitespaces)
            if stripped.isEmpty { continue }
            if stripped.count > 72 && (stripped.contains("；") || stripped.contains("。")) {
                let parts = stripped
                    .components(separatedBy: CharacterSet(charactersIn: "；。"))
                    .map { $0.trimmingCharacters(in: .whitespaces) }
                    .filter { $0.count >= 3 }
                if (2...5).contains(parts.count) {
                    expanded.append(contentsOf: parts)
                } else {
                    expanded.append(stripped)
                }
            } else {
                expanded.append(stripped)
            }
        }

        let capped = Array(expanded.prefix(8))
        if capped.isEmpty {
            return [ReceiptLineItem(index: 1, text: String(cleaned.prefix(120)), badge: "回复")]
        }
        return capped.enumerated().map { idx, line in
            ReceiptLineItem(index: idx + 1, text: String(line.prefix(140)), badge: inferLineBadge(line, idx: idx))
        }
    }

    private static func inferLineBadge(_ line: String, idx: Int) -> String {
        if matches(line, pattern: #"(已安排|已修改|已写入|日程|开会|上课|考试|截止)"#) { return "日程" }
        if matches(line, pattern: #"(冲突|重叠|注意|警告|失败)"#) { return "注意" }
        if matches(line, pattern: #"(第一步|下一步|建议|先|准备|可以)"#) { return "行动" }
        if matches(line, pattern: #"(链接|网址|http|检索|联网)"#) { return "情报" }
        return idx == 0 ? "摘要" : "条目"
    }

    public static func extractReceiptTags(inputText: String, replyText: String, category: ReceiptCategory) -> [String] {
        var tags: [String] = [category.tag]
        func addTag(_ t: String) {
            guard tags.count < 4, !t.isEmpty, !tags.contains(t) else { return }
            tags.append(t)
        }

        let combined = "\(inputText) \(replyText)"
        for group in regexCaptureGroup1(combined, pattern: #"#([\u4e00-\u9fffA-Za-z0-9_-]{2,12})"#) {
            addTag(group)
        }

        let domainMap: [(String, String)] = [
            ("会议", "会议"), ("周会", "会议"), ("上课", "课程"), ("考试", "考试"),
            ("作业", "作业"), ("问卷", "待办"), ("复盘", "复盘"), ("设计", "设计"),
            ("灵感", "灵感"), ("代码", "开发"), ("bug", "排障"), ("报错", "排障"),
            ("购物", "采购"), ("快递", "生活"), ("运动", "健康"), ("健身", "健康")
        ]
        let lower = combined.lowercased()
        for (needle, tag) in domainMap where lower.contains(needle) {
            addTag(tag)
        }

        if tags.count < 3 {
            for word in regexMatches(inputText, pattern: #"[\u4e00-\u9fff]{2,5}"#) {
                if !stopWords.contains(word) && !word.hasPrefix("明天") && !word.hasPrefix("今天") {
                    addTag(String(word.prefix(4)))
                }
            }
        }
        return tags
    }

    public static func generateBarcodeCode(serialNo: Int, createdAtMs: Int64, category: ReceiptCategory) -> String {
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        df.dateFormat = "MMdd"
        let datePart = df.string(from: Date(timeIntervalSince1970: TimeInterval(createdAtMs) / 1000.0))
        let seq = String(format: "%04d", max(1, serialNo))
        return "KBN-\(category.shortCode)-\(datePart)-\(seq)"
    }

    public static func encodeBarcodeModules(_ code: String) -> [Int] {
        var bars: [Int] = [2, 1, 1, 2, 1, 1]
        var checksum = 17
        for (i, scalar) in code.unicodeScalars.enumerated() {
            let v = Int(scalar.value)
            checksum = (checksum * 31 + v + i) & 0x7FFF
            let b1 = min(3, max(1, v & 0x03))
            let s1 = ((v >> 2) & 0x01) + 1
            let b2 = max(1, (v >> 3) & 0x02)
            let s2 = ((v >> 5) & 0x01) + 1
            bars.append(contentsOf: [b1, s1, b2, s2])
        }
        bars.append((checksum % 3) + 1)
        bars.append(1)
        bars.append(contentsOf: [2, 1, 2, 1, 2])
        return bars
    }

    public static func tryParseLocalSchedule(input: String, nowMs: Int64) -> LocalParsedEvent? {
        let pattern = #"(今天|明天|后天|大后天|今晚|明早|明晚|下周[一二三四五六日天]|周[一二三四五六日天])?\s*(上午|早上|中午|下午|晚上|凌晨)?\s*(\d{1,2})\s*(?:[:：点.]\s*(\d{1,2}|半))?"#
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: input, range: NSRange(input.startIndex..., in: input)) else {
            return nil
        }
        func group(_ idx: Int) -> String {
            let r = match.range(at: idx)
            guard r.location != NSNotFound, let range = Range(r, in: input) else { return "" }
            return String(input[range])
        }
        let dayWord = group(1)
        let periodWord = group(2)
        guard let rawHour = Int(group(3)) else { return nil }
        let minToken = group(4)
        let minute: Int
        if minToken == "半" {
            minute = 30
        } else if minToken.isEmpty {
            minute = 0
        } else {
            minute = min(59, max(0, Int(minToken) ?? 0))
        }

        var hour = min(23, max(0, rawHour))
        if (periodWord == "下午" || periodWord == "晚上" || dayWord == "今晚" || dayWord == "明晚") && (1...11).contains(hour) {
            hour += 12
        } else if periodWord == "中午" && (1...10).contains(hour) {
            hour += 12
        }

        var cal = Calendar.current
        cal.timeZone = TimeZone.current
        let baseDate = Date(timeIntervalSince1970: TimeInterval(nowMs) / 1000.0)
        var targetDate = baseDate

        if dayWord == "明天" || dayWord == "明早" || dayWord == "明晚" {
            targetDate = cal.date(byAdding: .day, value: 1, to: targetDate) ?? targetDate
        } else if dayWord == "后天" {
            targetDate = cal.date(byAdding: .day, value: 2, to: targetDate) ?? targetDate
        } else if dayWord == "大后天" {
            targetDate = cal.date(byAdding: .day, value: 3, to: targetDate) ?? targetDate
        } else if dayWord.hasPrefix("下周") || dayWord.hasPrefix("周"),
                  let lastChar = dayWord.last,
                  let targetDow = weekdayOf(lastChar) {
            let currentDow = cal.component(.weekday, from: targetDate)
            var diff = (targetDow - currentDow + 7) % 7
            if dayWord.hasPrefix("下周") { diff += 7 }
            if diff == 0 { diff = 7 }
            targetDate = cal.date(byAdding: .day, value: diff, to: targetDate) ?? targetDate
        }

        var comps = cal.dateComponents([.year, .month, .day], from: targetDate)
        comps.hour = hour
        comps.minute = minute
        comps.second = 0
        var resolved = cal.date(from: comps) ?? targetDate
        if Int64(resolved.timeIntervalSince1970 * 1000) <= nowMs && dayWord.isEmpty {
            resolved = cal.date(byAdding: .day, value: 1, to: resolved) ?? resolved
        }

        let matchText = Range(match.range, in: input).map { String(input[$0]) } ?? ""
        var title = input.replacingOccurrences(of: matchText, with: " ")
        title = replaceRegex(title, pattern: #"^(帮我|提醒我|安排|记一下|记录)"#, with: "")
        title = replaceRegex(title, pattern: #"\s+"#, with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if title.isEmpty { title = "日程事项" }

        let startMs = Int64(resolved.timeIntervalSince1970 * 1000)
        return LocalParsedEvent(title: String(title.prefix(40)), startAt: startMs, endAt: startMs + 3_600_000)
    }

    private static func weekdayOf(_ ch: Character) -> Int? {
        switch ch {
        case "日", "天": return 1
        case "一": return 2
        case "二": return 3
        case "三": return 4
        case "四": return 5
        case "五": return 6
        case "六": return 7
        default: return nil
        }
    }

    public static func buildOfflineReply(input: String, category: ReceiptCategory, parsedEvent: LocalParsedEvent?) -> String {
        if let ev = parsedEvent {
            let df = DateFormatter()
            df.locale = Locale(identifier: "zh_CN")
            df.dateFormat = "M月d日 HH:mm"
            let endDf = DateFormatter()
            endDf.dateFormat = "HH:mm"
            let startStr = df.string(from: Date(timeIntervalSince1970: TimeInterval(ev.startAt) / 1000.0))
            let endStr = endDf.string(from: Date(timeIntervalSince1970: TimeInterval(ev.endAt) / 1000.0))
            return """
            已离线收录日程：\(ev.title)
            时间：\(startStr) - \(endStr)
            连上电脑端后将自动同步并触发提前 10 分钟提醒。
            """
        }
        switch category {
        case .idea:
            return """
            灵感已打印入账，趁热留存原始念头：
            \(input.trimmingCharacters(in: .whitespacesAndNewlines))
            下一步建议：滑撕本张小票归档，连上电脑后自动并入 AI 对话与思维暗房。
            """
        case .todo:
            return """
            待办已扫码入账：\(input.trimmingCharacters(in: .whitespacesAndNewlines))
            拆分建议：先抽出 15 分钟完成最小起手动作。
            已加入待同步队列，联网配对电脑后自动同步。
            """
        case .schedule, .ask:
            return """
            当前处于离线收银模式，已为你先打印记录：
            \(input.trimmingCharacters(in: .whitespacesAndNewlines))
            在「联机」页扫码连接电脑端后，即可调用电脑端 AI 模型与联网检索。
            """
        }
    }

    public static func filterReceiptsByQuery(_ receipts: [ThermalReceipt], query: String) -> [ThermalReceipt] {
        var q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if q.hasPrefix("#") { q.removeFirst() }
        if q.isEmpty { return receipts }
        return receipts.filter { r in
            r.barcodeCode.lowercased().contains(q) ||
            r.inputText.lowercased().contains(q) ||
            r.tags.contains { $0.lowercased().contains(q) } ||
            r.lines.contains { $0.text.lowercased().contains(q) }
        }
    }

    // MARK: - Regex helpers

    private static func matches(_ text: String, pattern: String) -> Bool {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return false }
        return regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
    }

    private static func replaceRegex(_ text: String, pattern: String, with replacement: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return text }
        return regex.stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text), withTemplate: replacement)
    }

    private static func regexMatches(_ text: String, pattern: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        return regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap {
            Range($0.range, in: text).map { String(text[$0]) }
        }
    }

    private static func regexCaptureGroup1(_ text: String, pattern: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        return regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap { m in
            guard m.numberOfRanges > 1, let range = Range(m.range(at: 1), in: text) else { return nil }
            return String(text[range])
        }
    }
}
