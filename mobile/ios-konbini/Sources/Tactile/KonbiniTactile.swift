import Foundation
import CoreHaptics
import AVFoundation
import UIKit

public enum KonbiniHaptic: CaseIterable, Sendable {
    case keyClick
    case scanBeep
    case printerStep
    case tearFiber
    case tearSnap
    case printComplete
    case syncOk
    case warning
}

public struct PaperTearPose: Equatable, Sendable {
    public var progress: Double = 0
    public var direction: Double = 1
    public var hingePivotX: Double = 0.92
    public var translationX: Double = 0
    public var translationY: Double = 0
    public var rotationZ: Double = 0
    public var rotationY: Double = 0
    public var rotationX: Double = 0
    public var curlIntensity: Double = 0
    public var cornerCurlSize: Double = 0
    public var seamGap: Double = 0
    public var shadowElevation: Double = 0

    public init(
        progress: Double = 0,
        direction: Double = 1,
        hingePivotX: Double = 0.92,
        translationX: Double = 0,
        translationY: Double = 0,
        rotationZ: Double = 0,
        rotationY: Double = 0,
        rotationX: Double = 0,
        curlIntensity: Double = 0,
        cornerCurlSize: Double = 0,
        seamGap: Double = 0,
        shadowElevation: Double = 0
    ) {
        self.progress = progress
        self.direction = direction
        self.hingePivotX = hingePivotX
        self.translationX = translationX
        self.translationY = translationY
        self.rotationZ = rotationZ
        self.rotationY = rotationY
        self.rotationX = rotationX
        self.curlIntensity = curlIntensity
        self.cornerCurlSize = cornerCurlSize
        self.seamGap = seamGap
        self.shadowElevation = shadowElevation
    }
}

public enum PaperTearPhysics {
    public static func computePose(dragX: Double, snapThreshold: Double, detached: Bool = false) -> PaperTearPose {
        let safeThreshold = max(snapThreshold, 100.0)
        let absDrag = abs(dragX)
        if absDrag < 0.5 && !detached { return PaperTearPose() }

        let dir: Double = dragX >= 0 ? 1.0 : -1.0
        let rawProgress = min(1.8, max(0.0, absDrag / safeThreshold))
        let clampedProgress = min(1.0, max(0.0, rawProgress))
        let bendCurve = 1.0 - pow(1.0 - clampedProgress, 1.65)

        let hingeX: Double
        if dir > 0 {
            hingeX = min(0.96, max(0.75, 0.92 - clampedProgress * 0.08))
        } else {
            hingeX = min(0.25, max(0.04, 0.08 + clampedProgress * 0.08))
        }

        let tx = detached ? dragX : dragX * 0.62
        let ty = detached ? (16.0 + max(0.0, rawProgress - 0.6) * 86.0) : (bendCurve * 24.0)

        let rotZ = detached
            ? -dir * min(28.0, 11.0 + max(0.0, rawProgress - 1.0) * 18.0)
            : -dir * (bendCurve * 9.5)

        let rotY = detached
            ? dir * min(44.0, 23.0 + max(0.0, rawProgress - 1.0) * 26.0)
            : dir * (bendCurve * 22.0)

        let rotX = detached
            ? -min(26.0, 12.0 + max(0.0, rawProgress - 1.0) * 15.0)
            : -(bendCurve * 12.0)

        let curlIntensity = detached ? 0.95 : bendCurve
        let cornerCurl = detached ? 1.0 : min(1.0, max(0.0, clampedProgress * 1.1))
        let seamGap = detached ? 36.0 : (bendCurve * 22.0)
        let shadowElev = detached ? 26.0 : (bendCurve * 18.0)

        return PaperTearPose(
            progress: clampedProgress,
            direction: dir,
            hingePivotX: hingeX,
            translationX: tx,
            translationY: ty,
            rotationZ: rotZ,
            rotationY: rotY,
            rotationX: rotX,
            curlIntensity: curlIntensity,
            cornerCurlSize: cornerCurl,
            seamGap: seamGap,
            shadowElevation: shadowElev
        )
    }
}

public final class TearPerforationTracker {
    public enum Event: Equatable { case none, fiberTick, snapReady }

    private let stepPt: Double
    private let snapThresholdPt: Double
    private var lastNotch: Int = 0
    private var snapped: Bool = false

    public init(stepPt: Double = 20.0, snapThresholdPt: Double = 135.0) {
        self.stepPt = stepPt
        self.snapThresholdPt = snapThresholdPt
    }

    public func onDrag(absOffsetPt: Double) -> Event {
        let distance = abs(absOffsetPt)
        if distance >= snapThresholdPt {
            if !snapped {
                snapped = true
                return .snapReady
            }
            return .none
        }
        if snapped && distance < snapThresholdPt * 0.78 {
            snapped = false
        }
        let notch = Int(distance / stepPt)
        if notch > lastNotch {
            lastNotch = notch
            return .fiberTick
        }
        if notch < lastNotch {
            lastNotch = notch
        }
        return .none
    }

    public func reset() {
        lastNotch = 0
        snapped = false
    }
}

@MainActor
public final class KonbiniFeedbackEngine {
    public var hapticsEnabled: @MainActor () -> Bool = { true }
    public var soundEnabled: @MainActor () -> Bool = { true }

    private var hapticEngine: CHHapticEngine?
    private let audioEngine = AVAudioEngine()
    private let playerNode = AVAudioPlayerNode()
    private let audioFormat = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 1)!
    private var audioStarted = false
    private var lastFiberAudioAt: TimeInterval = 0

    public init() {
        prepareHaptics()
    }

    private func prepareHaptics() {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
        do {
            let engine = try CHHapticEngine()
            engine.resetHandler = { [weak self] in
                Task { @MainActor in
                    try? self?.hapticEngine?.start()
                }
            }
            try engine.start()
            self.hapticEngine = engine
        } catch {
            self.hapticEngine = nil
        }
    }

    public func haptic(_ pattern: KonbiniHaptic) {
        guard hapticsEnabled() else { return }
        if playCoreHaptic(pattern) { return }
        // Fallback for simulator or older hardware
        switch pattern {
        case .keyClick, .printerStep, .tearFiber:
            UIImpactFeedbackGenerator(style: .light).impactOccurred(intensity: pattern == .printerStep ? 0.55 : 0.75)
        case .scanBeep, .printComplete:
            UIImpactFeedbackGenerator(style: .medium).impactOccurred(intensity: 0.9)
        case .tearSnap:
            UIImpactFeedbackGenerator(style: .heavy).impactOccurred(intensity: 1.0)
        case .syncOk:
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        case .warning:
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
        }
    }

    public func keyClick() {
        haptic(.keyClick)
        playTone(freq: 1180, durationMs: 14, volume: 0.14)
    }

    public func scanBeep() {
        haptic(.scanBeep)
        playTone(freq: 2620, durationMs: 72, volume: 0.24)
    }

    public func printerStep() {
        haptic(.printerStep)
        playTone(freq: 820, durationMs: 10, volume: 0.09)
    }

    public func tearFiber() {
        haptic(.tearFiber)
    }

    public func tearFiberAudio(intensity: Float = 0.6) {
        let now = CACurrentMediaTime()
        guard now - lastFiberAudioAt >= 0.036 else { return }
        lastFiberAudioAt = now
        playFiberSnap(intensity: intensity)
    }

    public func paperFlex(strength: Float = 0.5) {
        playPaperFlex(strength: strength)
    }

    public func tearSnap() {
        haptic(.tearSnap)
        playPaperTear()
    }

    private func playCoreHaptic(_ pattern: KonbiniHaptic) -> Bool {
        guard let engine = hapticEngine else { return false }
        let events: [CHHapticEvent]
        switch pattern {
        case .keyClick:
            events = [transient(intensity: 0.55, sharpness: 0.72, at: 0)]
        case .printerStep:
            events = [transient(intensity: 0.34, sharpness: 0.85, at: 0)]
        case .tearFiber:
            events = [transient(intensity: 0.48, sharpness: 0.90, at: 0)]
        case .scanBeep:
            events = [
                transient(intensity: 0.72, sharpness: 0.80, at: 0),
                transient(intensity: 0.95, sharpness: 0.92, at: 0.032)
            ]
        case .tearSnap:
            events = [
                CHHapticEvent(
                    eventType: .hapticContinuous,
                    parameters: [
                        CHHapticEventParameter(parameterID: .hapticIntensity, value: 0.52),
                        CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.88)
                    ],
                    relativeTime: 0,
                    duration: 0.065
                ),
                transient(intensity: 1.0, sharpness: 0.96, at: 0.068)
            ]
        case .printComplete, .syncOk:
            events = [
                transient(intensity: 0.50, sharpness: 0.65, at: 0),
                transient(intensity: 0.82, sharpness: 0.80, at: 0.052)
            ]
        case .warning:
            events = [
                transient(intensity: 0.82, sharpness: 0.45, at: 0),
                transient(intensity: 0.95, sharpness: 0.45, at: 0.065)
            ]
        }

        do {
            try engine.start()
            let chPattern = try CHHapticPattern(events: events, parameters: [])
            let player = try engine.makePlayer(with: chPattern)
            try player.start(atTime: 0)
            return true
        } catch {
            return false
        }
    }

    private func transient(intensity: Float, sharpness: Float, at time: TimeInterval) -> CHHapticEvent {
        CHHapticEvent(
            eventType: .hapticTransient,
            parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness)
            ],
            relativeTime: time
        )
    }

    // MARK: - Procedural POS Audio Synthesis

    private func ensureAudioReady() -> Bool {
        guard soundEnabled() else { return false }
        if !audioStarted {
            do {
                try AVAudioSession.sharedInstance().setCategory(.ambient, options: [.mixWithOthers])
                try AVAudioSession.sharedInstance().setActive(true)
                audioEngine.attach(playerNode)
                audioEngine.connect(playerNode, to: audioEngine.mainMixerNode, format: audioFormat)
                try audioEngine.start()
                playerNode.play()
                audioStarted = true
            } catch {
                return false
            }
        }
        return true
    }

    private func playTone(freq: Double, durationMs: Int, volume: Float) {
        guard ensureAudioReady() else { return }
        let sr = 44100.0
        let count = max(1, Int(sr * Double(durationMs) / 1000.0))
        guard let buffer = AVAudioPCMBuffer(pcmFormat: audioFormat, frameCapacity: AVAudioFrameCount(count)),
              let ch = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(count)
        let attack = max(1, count / 10)
        let release = max(1, count / 4)
        for i in 0..<count {
            var env: Float = 1.0
            if i < attack {
                env = Float(i) / Float(attack)
            } else if i > count - release {
                env = Float(count - i) / Float(release)
            }
            let sample = sin(2.0 * .pi * freq * Double(i) / sr)
            ch[i] = Float(sample) * volume * env
        }
        playerNode.scheduleBuffer(buffer, completionHandler: nil)
    }

    private func playPaperTear() {
        guard ensureAudioReady() else { return }
        let sr = 44100.0
        let count = Int(sr * 0.155)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: audioFormat, frameCapacity: AVAudioFrameCount(count)),
              let ch = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(count)
        var prev: Float = 0
        var seed: UInt64 = 0x9E3779B97F4A7C15
        for i in 0..<count {
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            let white = Float(Int64(bitPattern: seed) >> 33) / Float(1 << 30)
            let highPassed = white - 0.62 * prev
            prev = white
            let t = Float(i) / Float(count)
            let flutter = 0.65 + 0.35 * sin(Float(i) * 0.045)
            let env = (t < 0.72) ? (0.45 + 0.55 * t) : max(0, (1.0 - t) / 0.28)
            ch[i] = max(-0.45, min(0.45, highPassed * 0.28 * env * flutter))
        }
        playerNode.scheduleBuffer(buffer, completionHandler: nil)
    }

    private func playFiberSnap(intensity: Float) {
        guard ensureAudioReady() else { return }
        let sr = 44100.0
        let count = Int(sr * 0.045)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: audioFormat, frameCapacity: AVAudioFrameCount(count)),
              let ch = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(count)
        var prev: Float = 0
        var seed: UInt64 = UInt64(CACurrentMediaTime() * 1_000_000) &+ 0x517cc1b727220a95
        let amp = Float(0.11 + min(1.0, max(0.0, intensity)) * 0.22)
        for i in 0..<count {
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            let white = Float(Int64(bitPattern: seed) >> 33) / Float(1 << 30)
            let bp = white - 0.72 * prev
            prev = white
            let t = Float(i) / Float(count)
            let env = exp(-t * 4.2)
            ch[i] = max(-0.42, min(0.42, bp * amp * env))
        }
        playerNode.scheduleBuffer(buffer, completionHandler: nil)
    }

    private func playPaperFlex(strength: Float) {
        guard ensureAudioReady() else { return }
        let sr = 44100.0
        let count = Int(sr * 0.095)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: audioFormat, frameCapacity: AVAudioFrameCount(count)),
              let ch = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(count)
        var lp: Float = 0
        var seed: UInt64 = UInt64(CACurrentMediaTime() * 1_000_000) &+ 0x94d049bb133111eb
        let amp = Float(0.12 * min(1.0, max(0.2, strength)))
        for i in 0..<count {
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            let white = Float(Int64(bitPattern: seed) >> 33) / Float(1 << 30)
            lp = lp * 0.65 + white * 0.35
            let t = Float(i) / Float(count)
            let env = sin(Float.pi * t)
            ch[i] = max(-0.35, min(0.35, lp * amp * env))
        }
        playerNode.scheduleBuffer(buffer, completionHandler: nil)
    }
}
