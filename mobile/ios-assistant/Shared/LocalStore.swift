import Foundation

public final class LocalStore {
    public static let appGroupId = "group.com.personalassistant.shiyu"

    private let defaults: UserDefaults
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    private let stateKey = "shiyu_persisted_state_v1"
    private let fontPresetKey = "shiyu_font_preset_v1"
    private let fontScaleKey = "shiyu_font_scale_v1"
    private let monitorKey = "shiyu_monitor_sources_v1"
    private let captureKey = "shiyu_capture_book_v1"

    public init(defaults: UserDefaults? = nil) {
        if let defaults {
            self.defaults = defaults
        } else if let group = UserDefaults(suiteName: Self.appGroupId) {
            self.defaults = group
        } else {
            self.defaults = .standard
        }
    }

    public func loadState() -> PersistedScheduleState {
        guard let data = defaults.data(forKey: stateKey),
              let decoded = try? decoder.decode(PersistedScheduleState.self, from: data) else {
            return SampleScheduleData.initialSeededState()
        }
        return decoded
    }

    public func saveState(_ state: PersistedScheduleState) {
        var clean = state
        clean.events = state.events.filter { !$0.id.hasPrefix("capture-") }
        if let data = try? encoder.encode(clean) {
            defaults.set(data, forKey: stateKey)
        }
    }

    public func loadAppearance() -> AppAppearance {
        let preset = defaults.string(forKey: fontPresetKey).flatMap(AppFontPreset.init(rawValue:)) ?? .default
        let scale = defaults.string(forKey: fontScaleKey).flatMap(AppFontScale.init(rawValue:)) ?? .standard
        return AppAppearance(preset: preset, scale: scale)
    }

    public func saveAppearance(_ appearance: AppAppearance) {
        defaults.set(appearance.preset.rawValue, forKey: fontPresetKey)
        defaults.set(appearance.scale.rawValue, forKey: fontScaleKey)
    }

    public func loadMonitorSources() -> [MonitorSource] {
        guard let data = defaults.data(forKey: monitorKey),
              let list = try? decoder.decode([MonitorSource].self, from: data) else {
            return []
        }
        return list
    }

    public func saveMonitorSources(_ sources: [MonitorSource]) {
        if let data = try? encoder.encode(sources) {
            defaults.set(data, forKey: monitorKey)
        }
    }

    public func loadCaptureBook() -> CaptureBook {
        guard let data = defaults.data(forKey: captureKey),
              let book = try? decoder.decode(CaptureBook.self, from: data) else {
            return CaptureBook()
        }
        return book
    }

    public func saveCaptureBook(_ book: CaptureBook) {
        if let data = try? encoder.encode(book) {
            defaults.set(data, forKey: captureKey)
        }
    }

    public func clearAllData(resetAppearance: Bool) {
        saveState(SampleScheduleData.emptyClearedState())
        saveMonitorSources([])
        defaults.removeObject(forKey: captureKey)
        if resetAppearance {
            defaults.removeObject(forKey: fontPresetKey)
            defaults.removeObject(forKey: fontScaleKey)
        }
    }
}
