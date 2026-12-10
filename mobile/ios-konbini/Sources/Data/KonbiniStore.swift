import Foundation

public final class KonbiniStore {
    private let dir: URL

    public init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let folder = base.appendingPathComponent("KonbiniReceipt", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        self.dir = folder
    }

    private func url(for name: String) -> URL {
        dir.appendingPathComponent("\(name).json")
    }

    private func load<T: Decodable>(_ name: String, default value: T) -> T {
        guard let data = try? Data(contentsOf: url(for: name)),
              let decoded = try? JSONDecoder().decode(T.self, from: data) else {
            return value
        }
        return decoded
    }

    private func save<T: Encodable>(_ name: String, value: T) {
        guard let data = try? JSONEncoder().encode(value) else { return }
        try? data.write(to: url(for: name), options: .atomic)
    }

    public func loadPairing() -> PairingConfig { load("pairing_v1", default: PairingConfig()) }
    public func savePairing(_ config: PairingConfig) { save("pairing_v1", value: config) }
    public func clearPairing() { try? FileManager.default.removeItem(at: url(for: "pairing_v1")) }

    public func loadPrefs() -> KonbiniPreferences { load("prefs_v1", default: KonbiniPreferences()) }
    public func savePrefs(_ prefs: KonbiniPreferences) { save("prefs_v1", value: prefs) }

    public func loadReceipts() -> [ThermalReceipt] { load("receipts_v1", default: []) }
    public func saveReceipts(_ items: [ThermalReceipt]) { save("receipts_v1", value: Array(items.prefix(160))) }

    public func loadSnapshot() -> SnapshotDto { load("snapshot_v1", default: SnapshotDto()) }
    public func saveSnapshot(_ snap: SnapshotDto) { save("snapshot_v1", value: snap) }

    public func loadOutbox() -> [OutboxEntry] { load("outbox_v1", default: []) }
    public func saveOutbox(_ items: [OutboxEntry]) { save("outbox_v1", value: Array(items.suffix(40))) }

    public func loadLocalEvents() -> [ScheduleEventDto] { load("local_events_v1", default: []) }
    public func saveLocalEvents(_ items: [ScheduleEventDto]) { save("local_events_v1", value: Array(items.prefix(100))) }
}
