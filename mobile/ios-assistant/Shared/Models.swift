import Foundation
import SwiftUI

public enum EventStatus: String, Codable, Equatable {
    case ended = "ENDED"
    case active = "ACTIVE"
    case upcoming = "UPCOMING"
}

public struct ScheduleItem: Identifiable, Codable, Equatable {
    public var id: String
    public var title: String
    public var startMinute: Int
    public var endMinute: Int
    public var location: String
    public var tag: String
    public var status: EventStatus
    public var dayOffset: Int
    public var fromDesktop: Bool

    public init(
        id: String = UUID().uuidString,
        title: String,
        startMinute: Int,
        endMinute: Int,
        location: String = "",
        tag: String = "",
        status: EventStatus = .upcoming,
        dayOffset: Int = 0,
        fromDesktop: Bool = false
    ) {
        self.id = id
        self.title = title
        self.startMinute = startMinute
        self.endMinute = endMinute
        self.location = location
        self.tag = tag
        self.status = status
        self.dayOffset = dayOffset
        self.fromDesktop = fromDesktop
    }

    public var timeRangeText: String {
        "\(Self.formatMinute(startMinute))–\(Self.formatMinute(endMinute))"
    }

    public static func formatMinute(_ totalMinutes: Int) -> String {
        let clamped = max(0, min(23 * 60 + 59, totalMinutes))
        return String(format: "%02d:%02d", clamped / 60, clamped % 60)
    }
}

public struct TodoItem: Identifiable, Codable, Equatable {
    public var id: String
    public var title: String
    public var done: Bool
    public var priorityLabel: String
    public var isHighPriority: Bool
    public var dueLabel: String
    public var fromDesktop: Bool

    public init(
        id: String = UUID().uuidString,
        title: String,
        done: Bool = false,
        priorityLabel: String = "今日",
        isHighPriority: Bool = false,
        dueLabel: String = "",
        fromDesktop: Bool = false
    ) {
        self.id = id
        self.title = title
        self.done = done
        self.priorityLabel = priorityLabel
        self.isHighPriority = isHighPriority
        self.dueLabel = dueLabel
        self.fromDesktop = fromDesktop
    }
}

public struct GoalMilestone: Identifiable, Codable, Equatable {
    public var id: String
    public var title: String
    public var done: Bool

    public init(id: String = UUID().uuidString, title: String, done: Bool = false) {
        self.id = id
        self.title = title
        self.done = done
    }
}

public struct GoalItem: Identifiable, Codable, Equatable {
    public var id: String
    public var title: String
    public var categoryLabel: String
    public var cycleLabel: String
    public var milestones: [GoalMilestone]

    public init(
        id: String = UUID().uuidString,
        title: String,
        categoryLabel: String,
        cycleLabel: String,
        milestones: [GoalMilestone]
    ) {
        self.id = id
        self.title = title
        self.categoryLabel = categoryLabel
        self.cycleLabel = cycleLabel
        self.milestones = milestones
    }

    public var doneCount: Int { milestones.filter { $0.done }.count }
    public var progressPercent: Int {
        guard !milestones.isEmpty else { return 0 }
        return Int((Double(doneCount) * 100.0 / Double(milestones.count)).rounded())
    }
}

public struct WanChatMsg: Identifiable, Codable, Equatable {
    public var id: String { msgId }
    public var msgId: String
    public var fromId: String
    public var fromName: String
    public var fromRole: String
    public var text: String
    public var sentAt: Int64
    public var delivered: Bool

    public init(
        msgId: String,
        fromId: String,
        fromName: String,
        fromRole: String,
        text: String,
        sentAt: Int64,
        delivered: Bool = false
    ) {
        self.msgId = msgId
        self.fromId = fromId
        self.fromName = fromName
        self.fromRole = fromRole
        self.text = text
        self.sentAt = sentAt
        self.delivered = delivered
    }
}

public enum MainTab: Int, CaseIterable {
    case today = 0
    case goals = 1
    case monitor = 2
    case settings = 3

    public var title: String {
        switch self {
        case .today: return "星云日程"
        case .goals: return "目标"
        case .monitor: return "监控站"
        case .settings: return "设置"
        }
    }

    public var iconName: String {
        switch self {
        case .today: return "sparkles"
        case .goals: return "flag.fill"
        case .monitor: return "dot.radiowaves.left.and.right"
        case .settings: return "gearshape.fill"
        }
    }
}

public enum WeekViewMode: String, CaseIterable {
    case clear = "精简"
    case full = "完整"
}

public enum WanStatus: String, Equatable {
    case disabled
    case connecting
    case connected
    case reconnecting
    case error
}

public struct WanPeer: Identifiable, Equatable {
    public var id: String { deviceId }
    public var deviceId: String
    public var name: String
    public var role: String
    public var lastSeenAt: Int64

    public init(deviceId: String, name: String, role: String, lastSeenAt: Int64) {
        self.deviceId = deviceId
        self.name = name
        self.role = role
        self.lastSeenAt = lastSeenAt
    }
}

public enum PlanetCategory: String, Codable, CaseIterable {
    case work = "WORK"
    case study = "STUDY"
    case life = "LIFE"
    case play = "PLAY"
    case other = "OTHER"

    public var label: String {
        switch self {
        case .work: return "工作"
        case .study: return "学习"
        case .life: return "生活"
        case .play: return "娱乐"
        case .other: return "其他"
        }
    }

    public var color: Color {
        switch self {
        case .work: return Color(hex: 0x6EA8FF)
        case .study: return Color(hex: 0xB396FF)
        case .life: return Color(hex: 0xF5B971)
        case .play: return Color(hex: 0x5CE1B8)
        case .other: return Color(hex: 0x8DD7EA)
        }
    }

    public static func infer(title: String, tag: String) -> PlanetCategory {
        let s = "\(title) \(tag)".lowercased()
        if s.contains("课") || s.contains("学") || s.contains("实验") || s.contains("复习") || s.contains("单词") || s.contains("文献") { return .study }
        if s.contains("会") || s.contains("项目") || s.contains("汇报") || s.contains("代码") || s.contains("联调") || s.contains("核心") { return .work }
        if s.contains("跑") || s.contains("快递") || s.contains("水") || s.contains("采购") || s.contains("习惯") || s.contains("生活") { return .life }
        if s.contains("游戏") || s.contains("绝区零") || s.contains("电影") || s.contains("娱乐") { return .play }
        return .other
    }
}

public enum CameraPreset: String, CaseIterable {
    case `default` = "默认"
    case top = "俯视"
    case side = "侧视"

    public var tilt: CGFloat {
        switch self {
        case .default: return 0.62
        case .top: return 0.96
        case .side: return 0.34
        }
    }
}

public struct SatelliteItem: Identifiable, Codable, Equatable {
    public var id: String
    public var title: String
    public var planetKey: String
    public var createdAt: Int64
    public var doneAt: Int64?

    public init(id: String = UUID().uuidString, title: String, planetKey: String, createdAt: Int64, doneAt: Int64? = nil) {
        self.id = id
        self.title = title
        self.planetKey = planetKey
        self.createdAt = createdAt
        self.doneAt = doneAt
    }
}

public struct AsteroidItem: Identifiable, Codable, Equatable {
    public var id: String
    public var title: String
    public var createdAt: Int64
    public var doneAt: Int64?
    public var estimatedMinutes: Int?
    public var category: PlanetCategory

    public init(
        id: String = UUID().uuidString,
        title: String,
        createdAt: Int64,
        doneAt: Int64? = nil,
        estimatedMinutes: Int? = 20,
        category: PlanetCategory = .other
    ) {
        self.id = id
        self.title = title
        self.createdAt = createdAt
        self.doneAt = doneAt
        self.estimatedMinutes = estimatedMinutes
        self.category = category
    }
}

// MARK: - Monitor Station Models

public enum MonitorSourceKind: String, Codable, CaseIterable {
    case github = "GITHUB"
    case rss = "RSS"
    case webpage = "WEBPAGE"

    public var label: String {
        switch self {
        case .github: return "GitHub"
        case .rss: return "RSS 订阅"
        case .webpage: return "网页变化"
        }
    }
}

public enum MonitorRepoEvent: String, Codable, CaseIterable {
    case commits = "COMMITS"
    case releases = "RELEASES"
    case pulls = "PULLS"
    case issues = "ISSUES"

    public var apiSegment: String {
        switch self {
        case .commits: return "commits"
        case .releases: return "releases"
        case .pulls: return "pulls"
        case .issues: return "issues"
        }
    }

    public var label: String {
        switch self {
        case .commits: return "提交"
        case .releases: return "版本发布"
        case .pulls: return "PR"
        case .issues: return "Issue"
        }
    }
}

public struct MonitorUpdateItem: Identifiable, Codable, Equatable {
    public var id: String
    public var title: String
    public var link: String
    public var summary: String
    public var publishedAt: Int64
    public var read: Bool

    public init(id: String, title: String, link: String = "", summary: String = "", publishedAt: Int64 = 0, read: Bool = false) {
        self.id = id
        self.title = title
        self.link = link
        self.summary = summary
        self.publishedAt = publishedAt
        self.read = read
    }
}

public struct MonitorSource: Identifiable, Codable, Equatable {
    public var id: String
    public var kind: MonitorSourceKind
    public var name: String
    public var url: String
    public var repoEvent: MonitorRepoEvent?
    public var keywords: [String]
    public var updates: [MonitorUpdateItem]
    public var seenIds: [String]
    public var lastContentHash: String?
    public var lastExcerpt: String?
    public var received: Int
    public var lastSyncAt: Int64?
    public var lastError: String?
    public var unreadCount: Int

    public init(
        id: String = UUID().uuidString,
        kind: MonitorSourceKind,
        name: String,
        url: String,
        repoEvent: MonitorRepoEvent? = nil,
        keywords: [String] = [],
        updates: [MonitorUpdateItem] = [],
        seenIds: [String] = [],
        lastContentHash: String? = nil,
        lastExcerpt: String? = nil,
        received: Int = 0,
        lastSyncAt: Int64? = nil,
        lastError: String? = nil,
        unreadCount: Int = 0
    ) {
        self.id = id
        self.kind = kind
        self.name = name
        self.url = url
        self.repoEvent = repoEvent
        self.keywords = keywords
        self.updates = updates
        self.seenIds = seenIds
        self.lastContentHash = lastContentHash
        self.lastExcerpt = lastExcerpt
        self.received = received
        self.lastSyncAt = lastSyncAt
        self.lastError = lastError
        self.unreadCount = unreadCount
    }
}

public struct DesktopMonitorFeed: Identifiable, Equatable {
    public var id: String
    public var name: String
    public var url: String
    public var repoEvent: String?
    public var lastError: String?
    public var updates: [MonitorUpdateItem]
}

public struct DesktopWechatAccount: Identifiable, Equatable {
    public var id: String
    public var name: String
    public var articleTitle: String?
    public var articleLink: String?
}

public struct DesktopEmailUpdate: Identifiable, Equatable {
    public var id: String { "\(subject)-\(time)" }
    public var subject: String
    public var sender: String
    public var time: Int64
    public var digestSummary: String?
}

public struct DesktopWebsiteItem: Identifiable, Equatable {
    public var id: String
    public var name: String
    public var url: String
    public var recentTitles: [String]
}

public struct DesktopMonitorSnapshot: Equatable {
    public var fetchedAt: Int64
    public var stationSummary: String
    public var feeds: [DesktopMonitorFeed]
    public var wechatAccounts: [DesktopWechatAccount]
    public var emailAccount: String?
    public var emailUpdates: [DesktopEmailUpdate]
    public var websites: [DesktopWebsiteItem]
}

// MARK: - Black Hole Capture Models

public enum ShareMode: String, Codable, CaseIterable, Identifiable {
    case local = "LOCAL"
    case ocr = "OCR"
    case image = "IMAGE"

    public var id: String { rawValue }
    public var label: String {
        switch self {
        case .local: return "仅手机"
        case .ocr: return "传文字"
        case .image: return "传图片"
        }
    }
}

public struct CaptureDraft: Codable, Equatable {
    public var title: String
    public var startAt: Int64?
    public var endAt: Int64?
    public var location: String
    public var certain: Bool
    public var deadline: Bool

    public init(
        title: String,
        startAt: Int64? = nil,
        endAt: Int64? = nil,
        location: String = "",
        certain: Bool = false,
        deadline: Bool = false
    ) {
        self.title = title
        self.startAt = startAt
        self.endAt = endAt
        self.location = location
        self.certain = certain
        self.deadline = deadline
    }

    enum CodingKeys: String, CodingKey {
        case title, startAt, endAt, location, certain, deadline
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        if let v = try? c.decodeIfPresent(Int64.self, forKey: .startAt) {
            startAt = v
        } else if let d = try? c.decodeIfPresent(Double.self, forKey: .startAt) {
            startAt = Int64(d)
        } else {
            startAt = nil
        }
        if let v = try? c.decodeIfPresent(Int64.self, forKey: .endAt) {
            endAt = v
        } else if let d = try? c.decodeIfPresent(Double.self, forKey: .endAt) {
            endAt = Int64(d)
        } else {
            endAt = nil
        }
        location = (try? c.decodeIfPresent(String.self, forKey: .location)) ?? ""
        certain = (try? c.decodeIfPresent(Bool.self, forKey: .certain)) ?? false
        deadline = (try? c.decodeIfPresent(Bool.self, forKey: .deadline)) ?? false
    }
}

public struct CaptureAnalysis: Codable, Equatable {
    public var engine: String
    public var drafts: [CaptureDraft]
    public var outbound: String

    public init(engine: String = "手机本地解析", drafts: [CaptureDraft] = [], outbound: String = "") {
        self.engine = engine
        self.drafts = drafts
        self.outbound = outbound
    }

    enum CodingKeys: String, CodingKey { case engine, drafts, outbound }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        engine = (try? c.decodeIfPresent(String.self, forKey: .engine)) ?? "手机本地解析"
        drafts = (try? c.decodeIfPresent([CaptureDraft].self, forKey: .drafts)) ?? []
        outbound = (try? c.decodeIfPresent(String.self, forKey: .outbound)) ?? ""
    }
}

public enum CaptureState: String, Codable, Equatable {
    case review = "REVIEW"
    case added = "ADDED"
    case duplicate = "DUPLICATE"
    case ignored = "IGNORED"
}

public struct CaptureEntry: Identifiable, Codable, Equatable {
    public var id: String
    public var source: String
    public var engine: String
    public var received: Int64
    public var draft: CaptureDraft
    public var state: CaptureState
    public var reason: String
    public var done: Bool

    public init(
        id: String = "capture-\(UUID().uuidString)",
        source: String,
        engine: String,
        received: Int64,
        draft: CaptureDraft,
        state: CaptureState = .review,
        reason: String = "",
        done: Bool = false
    ) {
        self.id = id
        self.source = source
        self.engine = engine
        self.received = received
        self.draft = draft
        self.state = state
        self.reason = reason
        self.done = done
    }

    public func toScheduleItem(nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> ScheduleItem? {
        guard let s = draft.startAt, let e = draft.endAt, e > s else { return nil }
        let cal = Calendar.current
        let startDate = Date(timeIntervalSince1970: Double(s) / 1000.0)
        let endDate = Date(timeIntervalSince1970: Double(e) / 1000.0)
        guard cal.isDate(startDate, inSameDayAs: endDate) else { return nil }
        let todayStart = cal.startOfDay(for: Date(timeIntervalSince1970: Double(nowMs) / 1000.0))
        let eventDayStart = cal.startOfDay(for: startDate)
        let offset = cal.dateComponents([.day], from: todayStart, to: eventDayStart).day ?? 0
        guard (-3650...3650).contains(offset) else { return nil }
        let sc = cal.dateComponents([.hour, .minute], from: startDate)
        let ec = cal.dateComponents([.hour, .minute], from: endDate)
        let startMin = (sc.hour ?? 0) * 60 + (sc.minute ?? 0)
        let endMin = (ec.hour ?? 0) * 60 + (ec.minute ?? 0)
        guard endMin > startMin else { return nil }
        let status: EventStatus
        if done || e <= nowMs { status = .ended }
        else if s <= nowMs { status = .active }
        else { status = .upcoming }
        return ScheduleItem(
            id: id,
            title: draft.title,
            startMinute: startMin,
            endMinute: endMin,
            location: draft.location,
            tag: source.components(separatedBy: " · ").first ?? source,
            status: status,
            dayOffset: offset
        )
    }
}

public struct CaptureBook: Codable, Equatable {
    public var entries: [CaptureEntry]
    public var unread: Bool
    public var shareMode: ShareMode
    public var showFloatingOrb: Bool

    public init(
        entries: [CaptureEntry] = [],
        unread: Bool = false,
        shareMode: ShareMode = .ocr,
        showFloatingOrb: Bool = true
    ) {
        self.entries = entries
        self.unread = unread
        self.shareMode = shareMode
        self.showFloatingOrb = showFloatingOrb
    }

    public func merge(events: [ScheduleItem], nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> [ScheduleItem] {
        let base = events.filter { !$0.id.hasPrefix("capture-") }
        let added = entries.compactMap { $0.state == .added ? $0.toScheduleItem(nowMs: nowMs) : nil }
        return (base + added).sorted {
            if $0.dayOffset != $1.dayOffset { return $0.dayOffset < $1.dayOffset }
            return $0.startMinute < $1.startMinute
        }
    }

    public func place(entry: CaptureEntry, events: [ScheduleItem], nowMs: Int64) -> (CaptureBook, CaptureEntry) {
        let slot = entry.toScheduleItem(nowMs: nowMs)
        let dayEvents = merge(events: events, nowMs: nowMs).filter { $0.dayOffset == slot?.dayOffset && $0.id != entry.id }
        let conflict = dayEvents.first { s in
            guard let slot else { return false }
            return s.startMinute < slot.endMinute && s.endMinute > slot.startMinute
        }
        let duplicate = dayEvents.contains { s in
            guard let slot else { return false }
            return s.startMinute == slot.startMinute && s.title.trimmingCharacters(in: .whitespaces) == slot.title.trimmingCharacters(in: .whitespaces)
        }
        let issue: String
        if entry.draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            issue = "请填写事项名称"
        } else if duplicate {
            issue = "日程中已有这一项"
        } else if entry.draft.startAt == nil || entry.draft.endAt == nil {
            issue = "请补全起止时间"
        } else if let s = entry.draft.startAt, s <= nowMs {
            issue = "开始时间已过，请核对日期"
        } else if slot == nil {
            issue = "请设置同一天内的起止时间"
        } else if let conflict {
            issue = "与「\(conflict.title.prefix(25))」冲突"
        } else {
            issue = ""
        }

        let state: CaptureState = duplicate ? .duplicate : (issue.isEmpty ? .added : .review)
        var nextEntry = entry
        nextEntry.state = state
        nextEntry.reason = issue

        var nextBook = self
        if state == .added {
            let filtered = entries.filter { $0.id != entry.id }
            let combined = [nextEntry] + filtered
            nextBook.entries = combined.enumerated().compactMap { idx, item in
                (idx < 80 || item.state == .added) ? item : nil
            }
        }
        return (nextBook, nextEntry)
    }

    public func removing(id: String) -> CaptureBook {
        var copy = self
        copy.entries = entries.filter { $0.id != id }
        return copy
    }
}

public struct PersistedScheduleState: Codable, Equatable {
    public var events: [ScheduleItem]
    public var todos: [TodoItem]
    public var goals: [GoalItem]
    public var wanMessages: [WanChatMsg]
    public var pairCode: String
    public var deviceName: String
    public var wanAutoConnect: Bool
    public var satellites: [SatelliteItem]
    public var asteroids: [AsteroidItem]
    public var nebulaSeeded: Bool

    public init(
        events: [ScheduleItem],
        todos: [TodoItem],
        goals: [GoalItem],
        wanMessages: [WanChatMsg] = [],
        pairCode: String = "",
        deviceName: String = "我的 iPhone",
        wanAutoConnect: Bool = false,
        satellites: [SatelliteItem] = [],
        asteroids: [AsteroidItem] = [],
        nebulaSeeded: Bool = true
    ) {
        self.events = events
        self.todos = todos
        self.goals = goals
        self.wanMessages = wanMessages
        self.pairCode = pairCode
        self.deviceName = deviceName
        self.wanAutoConnect = wanAutoConnect
        self.satellites = satellites
        self.asteroids = asteroids
        self.nebulaSeeded = nebulaSeeded
    }
}

public struct LocalDataSummary: Equatable {
    public var eventCount: Int
    public var todoCount: Int
    public var goalCount: Int
    public var satelliteCount: Int
    public var asteroidCount: Int
    public var monitorSourceCount: Int
    public var wanMessageCount: Int
    public var hasPairCode: Bool

    public var hasAnyData: Bool {
        eventCount + todoCount + goalCount + satelliteCount + asteroidCount + monitorSourceCount + wanMessageCount > 0 || hasPairCode
    }

    public func formatParts() -> [String] {
        var parts: [String] = []
        if eventCount > 0 { parts.append("日程 \(eventCount) 条") }
        if todoCount > 0 { parts.append("待办 \(todoCount) 条") }
        if goalCount > 0 { parts.append("目标 \(goalCount) 个") }
        if satelliteCount > 0 { parts.append("卫星 \(satelliteCount) 颗") }
        if asteroidCount > 0 { parts.append("小行星 \(asteroidCount) 颗") }
        if monitorSourceCount > 0 { parts.append("监控源 \(monitorSourceCount) 个") }
        if wanMessageCount > 0 { parts.append("电脑消息 \(wanMessageCount) 条") }
        if hasPairCode { parts.append("电脑配对配置") }
        return parts
    }
}

public enum SampleScheduleData {
    public static func initialEvents() -> [ScheduleItem] {
        [
            ScheduleItem(id: "evt-1", title: "晨间课程导学与文献速览", startMinute: 9 * 60 + 30, endMinute: 10 * 60 + 15, location: "图书馆三层", tag: "课程", status: .ended, dayOffset: 0),
            ScheduleItem(id: "evt-2", title: "数据结构实验代码联调", startMinute: 13 * 60 + 30, endMinute: 14 * 60 + 10, location: "教三 402", tag: "核心", status: .active, dayOffset: 0),
            ScheduleItem(id: "evt-3", title: "产品体验评审会", startMinute: 15 * 60, endMinute: 16 * 60, location: "线上腾讯会议", tag: "弹性", status: .upcoming, dayOffset: 0),
            ScheduleItem(id: "evt-4", title: "操场 5 公里轻松跑", startMinute: 19 * 60 + 30, endMinute: 20 * 60 + 20, location: "西操场", tag: "习惯", status: .upcoming, dayOffset: 0),
            ScheduleItem(id: "evt-t1", title: "导师课题组进度汇报", startMinute: 10 * 60, endMinute: 11 * 60 + 30, location: "科研楼 312", tag: "核心", status: .upcoming, dayOffset: 1),
            ScheduleItem(id: "evt-t2", title: "算法设计与分析习题课", startMinute: 14 * 60, endMinute: 15 * 60 + 30, location: "教三 205", tag: "课程", status: .upcoming, dayOffset: 2)
        ]
    }

    public static func initialTodos() -> [TodoItem] {
        [
            TodoItem(id: "todo-1", title: "回复导师邮件并确认周报提纲", done: true, priorityLabel: "已完成"),
            TodoItem(id: "todo-2", title: "提交通信原理实验报告 PDF", done: false, priorityLabel: "高优", isHighPriority: true, dueLabel: "18:00前"),
            TodoItem(id: "todo-3", title: "去南门驿站取专业书快递", done: false, priorityLabel: "顺路", dueLabel: "南门驿站")
        ]
    }

    public static func initialGoals() -> [GoalItem] {
        [
            GoalItem(
                id: "goal-1",
                title: "期末核心专业课冲刺复习",
                categoryLabel: "学业",
                cycleLabel: "距考试 12 天",
                milestones: [
                    GoalMilestone(id: "g1-m1", title: "梳理第 1–4 章公式与高频错题", done: true),
                    GoalMilestone(id: "g1-m2", title: "完成首套历年真题限时自测", done: true),
                    GoalMilestone(id: "g1-m3", title: "复盘信号卷积与傅里叶变换专题", done: false),
                    GoalMilestone(id: "g1-m4", title: "汇总实验报告易错检查清单", done: false)
                ]
            ),
            GoalItem(
                id: "goal-2",
                title: "时屿 iOS / 桌面跨网协同打磨",
                categoryLabel: "项目",
                cycleLabel: "本周冲刺",
                milestones: [
                    GoalMilestone(id: "g2-m1", title: "接入无卡片纯小黑洞图片与文字吞噬", done: true),
                    GoalMilestone(id: "g2-m2", title: "打通手机与电脑端到端加密互通", done: true),
                    GoalMilestone(id: "g2-m3", title: "配置敲击背面快捷指令一键吞入", done: false)
                ]
            ),
            GoalItem(
                id: "goal-3",
                title: "每周三次 5 公里夜跑",
                categoryLabel: "健康",
                cycleLabel: "第 4 周",
                milestones: [
                    GoalMilestone(id: "g3-m1", title: "周二晚间 5km 匀速跑打卡", done: true),
                    GoalMilestone(id: "g3-m2", title: "周四室内核心训练替代打卡", done: true),
                    GoalMilestone(id: "g3-m3", title: "本周第 3 次 5km 放松慢跑", done: false)
                ]
            )
        ]
    }

    public static func initialSatellites(nowMs: Int64) -> [SatelliteItem] {
        [
            SatelliteItem(id: "sat-1", title: "检查测试用例", planetKey: "evt-2", createdAt: nowMs),
            SatelliteItem(id: "sat-2", title: "同步需求进度", planetKey: "evt-3", createdAt: nowMs),
            SatelliteItem(id: "sat-3", title: "换跑鞋带水", planetKey: "evt-4", createdAt: nowMs)
        ]
    }

    public static func initialAsteroids(nowMs: Int64) -> [AsteroidItem] {
        [
            AsteroidItem(id: "ast-1", title: "取楼下快递", createdAt: nowMs, estimatedMinutes: 15, category: .life),
            AsteroidItem(id: "ast-2", title: "喝够 8 杯水", createdAt: nowMs, estimatedMinutes: 10, category: .life),
            AsteroidItem(id: "ast-3", title: "回复群里消息", createdAt: nowMs, estimatedMinutes: 15, category: .work),
            AsteroidItem(id: "ast-4", title: "背 20 个单词", createdAt: nowMs, estimatedMinutes: 25, category: .study)
        ]
    }

    public static func emptyClearedState() -> PersistedScheduleState {
        PersistedScheduleState(
            events: [],
            todos: [],
            goals: [],
            wanMessages: [],
            pairCode: "",
            deviceName: "我的 iPhone",
            wanAutoConnect: false,
            satellites: [],
            asteroids: [],
            nebulaSeeded: true
        )
    }

    public static func initialSeededState(nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> PersistedScheduleState {
        PersistedScheduleState(
            events: initialEvents(),
            todos: initialTodos(),
            goals: initialGoals(),
            satellites: initialSatellites(nowMs: nowMs),
            asteroids: initialAsteroids(nowMs: nowMs),
            nebulaSeeded: true
        )
    }
}
