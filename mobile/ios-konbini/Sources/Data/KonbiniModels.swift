import Foundation

public enum ReceiptCategory: String, Codable, CaseIterable, Sendable {
    case idea = "IDEA"
    case todo = "TODO"
    case schedule = "SCHEDULE"
    case ask = "ASK"

    public var label: String {
        switch self {
        case .idea: return "灵感"
        case .todo: return "待办"
        case .schedule: return "日程"
        case .ask: return "问答"
        }
    }

    public var shortCode: String {
        switch self {
        case .idea: return "IDEA"
        case .todo: return "TODO"
        case .schedule: return "PLAN"
        case .ask: return "ASK"
        }
    }

    public var tag: String { label }
}

public enum NightWeatherMood: String, Codable, CaseIterable, Sendable {
    case lightRain = "LIGHT_RAIN"
    case drizzle = "DRIZZLE"
    case clearNight = "CLEAR_NIGHT"
    case mistyDawn = "MISTY_DAWN"

    public var label: String {
        switch self {
        case .lightRain: return "微雨夜"
        case .drizzle: return "细雨风"
        case .clearNight: return "晴朗夜"
        case .mistyDawn: return "暖雾夜"
        }
    }

    public var defaultTemp: String {
        switch self {
        case .lightRain: return "14°C"
        case .drizzle: return "16°C"
        case .clearNight: return "12°C"
        case .mistyDawn: return "11°C"
        }
    }
}

public struct ReceiptLineItem: Codable, Equatable, Identifiable, Sendable {
    public var index: Int
    public var text: String
    public var badge: String

    public var id: Int { index }

    public init(index: Int = 1, text: String = "", badge: String = "") {
        self.index = index
        self.text = text
        self.badge = badge
    }
}

public struct ThermalReceipt: Codable, Equatable, Identifiable, Sendable {
    public var receiptId: String
    public var serialNo: Int
    public var inputText: String
    public var category: ReceiptCategory
    public var lines: [ReceiptLineItem]
    public var tags: [String]
    public var barcodeCode: String
    public var weatherStamp: String
    public var createdAt: Int64
    public var syncedToPc: Bool
    public var archived: Bool
    public var archivedAt: Int64?
    public var relatedEventId: String?
    public var sourceLabel: String
    public var pendingSync: Bool

    public var id: String { receiptId }

    public init(
        receiptId: String = "",
        serialNo: Int = 1,
        inputText: String = "",
        category: ReceiptCategory = .idea,
        lines: [ReceiptLineItem] = [],
        tags: [String] = [],
        barcodeCode: String = "",
        weatherStamp: String = "微雨夜 14°C",
        createdAt: Int64 = 0,
        syncedToPc: Bool = false,
        archived: Bool = false,
        archivedAt: Int64? = nil,
        relatedEventId: String? = nil,
        sourceLabel: String = "深夜收银台",
        pendingSync: Bool = false
    ) {
        self.receiptId = receiptId
        self.serialNo = serialNo
        self.inputText = inputText
        self.category = category
        self.lines = lines
        self.tags = tags
        self.barcodeCode = barcodeCode
        self.weatherStamp = weatherStamp
        self.createdAt = createdAt
        self.syncedToPc = syncedToPc
        self.archived = archived
        self.archivedAt = archivedAt
        self.relatedEventId = relatedEventId
        self.sourceLabel = sourceLabel
        self.pendingSync = pendingSync
    }
}

public struct KonbiniPreferences: Codable, Equatable, Sendable {
    public var hapticsEnabled: Bool
    public var soundEnabled: Bool
    public var weatherMood: NightWeatherMood
    public var liveWeatherText: String
    public var nextSerial: Int

    public init(
        hapticsEnabled: Bool = true,
        soundEnabled: Bool = true,
        weatherMood: NightWeatherMood = .lightRain,
        liveWeatherText: String = "",
        nextSerial: Int = 1
    ) {
        self.hapticsEnabled = hapticsEnabled
        self.soundEnabled = soundEnabled
        self.weatherMood = weatherMood
        self.liveWeatherText = liveWeatherText
        self.nextSerial = nextSerial
    }
}

public struct PairingConfig: Codable, Equatable, Sendable {
    public var hosts: [String]
    public var port: Int
    public var deviceId: String
    public var deviceSecret: String
    public var desktopName: String

    public var isPaired: Bool {
        !hosts.isEmpty && (1...65535).contains(port) && !deviceId.isEmpty && !deviceSecret.isEmpty
    }

    public init(
        hosts: [String] = [],
        port: Int = 0,
        deviceId: String = "",
        deviceSecret: String = "",
        desktopName: String = ""
    ) {
        self.hosts = hosts
        self.port = port
        self.deviceId = deviceId
        self.deviceSecret = deviceSecret
        self.desktopName = desktopName
    }
}

public struct OutboxEntry: Codable, Equatable, Sendable {
    public var receiptId: String
    public var clientMessageId: String
    public var text: String
    public var createdAt: Int64

    public init(receiptId: String, clientMessageId: String, text: String, createdAt: Int64) {
        self.receiptId = receiptId
        self.clientMessageId = clientMessageId
        self.text = text
        self.createdAt = createdAt
    }
}

// MARK: - Desktop LAN Sync Protocol DTOs

public struct MobileAttachmentPayload: Codable, Equatable, Sendable {
    public var kind: String
    public var mimeType: String
    public var fileName: String
    public var base64: String
    public var durationMs: Int?

    public init(kind: String, mimeType: String, fileName: String, base64: String, durationMs: Int? = nil) {
        self.kind = kind
        self.mimeType = mimeType
        self.fileName = fileName
        self.base64 = base64
        self.durationMs = durationMs
    }
}

public struct ScheduleEventDto: Codable, Equatable, Identifiable, Sendable {
    public var eventId: String
    public var title: String
    public var startAt: Int64
    public var endAt: Int64
    public var location: String?
    public var note: String?
    public var hasConflict: Bool

    public var id: String { eventId }

    public init(
        eventId: String = "",
        title: String = "",
        startAt: Int64 = 0,
        endAt: Int64 = 0,
        location: String? = nil,
        note: String? = nil,
        hasConflict: Bool = false
    ) {
        self.eventId = eventId
        self.title = title
        self.startAt = startAt
        self.endAt = endAt
        self.location = location
        self.note = note
        self.hasConflict = hasConflict
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        eventId = try c.decodeIfPresent(String.self, forKey: .eventId) ?? ""
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        startAt = try c.decodeIfPresent(Int64.self, forKey: .startAt) ?? 0
        endAt = try c.decodeIfPresent(Int64.self, forKey: .endAt) ?? 0
        location = try c.decodeIfPresent(String.self, forKey: .location)
        note = try c.decodeIfPresent(String.self, forKey: .note)
        hasConflict = try c.decodeIfPresent(Bool.self, forKey: .hasConflict) ?? false
    }
}

public struct ConversationMessageDto: Codable, Equatable, Sendable {
    public var messageId: String
    public var role: String
    public var content: String
    public var modality: String
    public var createdAt: Int64
    public var status: String
    public var relatedEventId: String?
    public var relatedGoalId: String?
    public var sourceLabel: String?

    public init(
        messageId: String = "",
        role: String = "assistant",
        content: String = "",
        modality: String = "text",
        createdAt: Int64 = 0,
        status: String = "parsed",
        relatedEventId: String? = nil,
        relatedGoalId: String? = nil,
        sourceLabel: String? = nil
    ) {
        self.messageId = messageId
        self.role = role
        self.content = content
        self.modality = modality
        self.createdAt = createdAt
        self.status = status
        self.relatedEventId = relatedEventId
        self.relatedGoalId = relatedGoalId
        self.sourceLabel = sourceLabel
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        messageId = try c.decodeIfPresent(String.self, forKey: .messageId) ?? ""
        role = try c.decodeIfPresent(String.self, forKey: .role) ?? "assistant"
        content = try c.decodeIfPresent(String.self, forKey: .content) ?? ""
        modality = try c.decodeIfPresent(String.self, forKey: .modality) ?? "text"
        createdAt = try c.decodeIfPresent(Int64.self, forKey: .createdAt) ?? 0
        status = try c.decodeIfPresent(String.self, forKey: .status) ?? "parsed"
        relatedEventId = try c.decodeIfPresent(String.self, forKey: .relatedEventId)
        relatedGoalId = try c.decodeIfPresent(String.self, forKey: .relatedGoalId)
        sourceLabel = try c.decodeIfPresent(String.self, forKey: .sourceLabel)
    }
}

public struct GoalViewDto: Codable, Equatable, Sendable {
    public var goalId: String
    public var title: String
    public var progress: Int
    public var status: String
    public var nextStep: String?

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        goalId = try c.decodeIfPresent(String.self, forKey: .goalId) ?? ""
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        progress = try c.decodeIfPresent(Int.self, forKey: .progress) ?? 0
        status = try c.decodeIfPresent(String.self, forKey: .status) ?? "active"
        nextStep = try c.decodeIfPresent(String.self, forKey: .nextStep)
    }
}

public struct MemoryViewDto: Codable, Equatable, Sendable {
    public var memoryId: String
    public var content: String
    public var kind: String
    public var pinned: Bool

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        memoryId = try c.decodeIfPresent(String.self, forKey: .memoryId) ?? ""
        content = try c.decodeIfPresent(String.self, forKey: .content) ?? ""
        kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? "fact"
        pinned = try c.decodeIfPresent(Bool.self, forKey: .pinned) ?? false
    }
}

public struct ConflictItemDto: Codable, Equatable, Sendable {
    public var eventId: String
    public var title: String
    public var startAt: Int64
    public var endAt: Int64

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        eventId = try c.decodeIfPresent(String.self, forKey: .eventId) ?? ""
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        startAt = try c.decodeIfPresent(Int64.self, forKey: .startAt) ?? 0
        endAt = try c.decodeIfPresent(Int64.self, forKey: .endAt) ?? 0
    }
}

public struct ConversationTurnDto: Codable, Equatable, Sendable {
    public var userMessage: ConversationMessageDto
    public var assistantMessage: ConversationMessageDto
    public var state: String
    public var conflicts: [ConflictItemDto]?
    public var createdEventId: String?
    public var errorText: String?

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        userMessage = try c.decodeIfPresent(ConversationMessageDto.self, forKey: .userMessage) ?? ConversationMessageDto()
        assistantMessage = try c.decodeIfPresent(ConversationMessageDto.self, forKey: .assistantMessage) ?? ConversationMessageDto()
        state = try c.decodeIfPresent(String.self, forKey: .state) ?? "idle"
        conflicts = try c.decodeIfPresent([ConflictItemDto].self, forKey: .conflicts)
        createdEventId = try c.decodeIfPresent(String.self, forKey: .createdEventId)
        errorText = try c.decodeIfPresent(String.self, forKey: .errorText)
    }
}

public struct SnapshotDto: Codable, Equatable, Sendable {
    public var revision: Int64
    public var serverTime: Int64
    public var timeZone: String
    public var aiStatus: String
    public var desktopName: String
    public var events: [ScheduleEventDto]
    public var messages: [ConversationMessageDto]
    public var goals: [GoalViewDto]
    public var memories: [MemoryViewDto]

    public init(
        revision: Int64 = 0,
        serverTime: Int64 = 0,
        timeZone: String = "Asia/Shanghai",
        aiStatus: String = "local",
        desktopName: String = "",
        events: [ScheduleEventDto] = [],
        messages: [ConversationMessageDto] = [],
        goals: [GoalViewDto] = [],
        memories: [MemoryViewDto] = []
    ) {
        self.revision = revision
        self.serverTime = serverTime
        self.timeZone = timeZone
        self.aiStatus = aiStatus
        self.desktopName = desktopName
        self.events = events
        self.messages = messages
        self.goals = goals
        self.memories = memories
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        revision = try c.decodeIfPresent(Int64.self, forKey: .revision) ?? 0
        serverTime = try c.decodeIfPresent(Int64.self, forKey: .serverTime) ?? 0
        timeZone = try c.decodeIfPresent(String.self, forKey: .timeZone) ?? "Asia/Shanghai"
        aiStatus = try c.decodeIfPresent(String.self, forKey: .aiStatus) ?? "local"
        desktopName = try c.decodeIfPresent(String.self, forKey: .desktopName) ?? ""
        events = try c.decodeIfPresent([ScheduleEventDto].self, forKey: .events) ?? []
        messages = try c.decodeIfPresent([ConversationMessageDto].self, forKey: .messages) ?? []
        goals = try c.decodeIfPresent([GoalViewDto].self, forKey: .goals) ?? []
        memories = try c.decodeIfPresent([MemoryViewDto].self, forKey: .memories) ?? []
    }
}

public struct RevisionResponseDto: Codable, Sendable {
    public var revision: Int64
    public var serverTime: Int64
}

public struct HealthResponseDto: Codable, Sendable {
    public var service: String
    public var protocolVersion: Int
    public var pairingAvailable: Bool
    public var deviceCount: Int
    public var maxDevices: Int
}

public struct PairCompleteResponseDto: Codable, Sendable {
    public var deviceSecret: String
    public var deviceId: String
    public var serverTime: Int64
}

public struct EventMutationOutcomeDto: Codable, Sendable {
    public var eventId: String
    public var conflicts: [ConflictItemDto]

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        eventId = try c.decodeIfPresent(String.self, forKey: .eventId) ?? ""
        conflicts = try c.decodeIfPresent([ConflictItemDto].self, forKey: .conflicts) ?? []
    }
}
