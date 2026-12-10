import Foundation

public struct PaperDustParticle: Sendable {
    public var x: Float
    public var y: Float
    public var z: Float
    public var vx: Float
    public var vy: Float
    public var vz: Float
    public var life: Float
    public var decay: Float
}

public struct MetalRenderVertex: Sendable {
    public var sx: Float
    public var sy: Float
    public var shadowX: Float
    public var shadowY: Float
    public var u: Float
    public var v: Float
    public var shade: Float
    public var avgZ: Float
}

public struct TearRenderFrame: Sendable {
    /// Flattened triangle vertices (count % 3 == 0), sorted back-to-front by avgZ.
    public var paperVerts: [MetalRenderVertex]
    /// Flattened shadow vertices (count % 3 == 0).
    public var shadowVerts: [MetalRenderVertex]
    /// Flattened white cellulose pulp rim triangles (count % 3 == 0).
    public var pulpVerts: [MetalRenderVertex]
    /// Dust quads (or points projected to screen)
    public var dustPoints: [(x: Float, y: Float, alpha: Float)]
    public var hasActiveTear: Bool
    public var isSplitComplete: Bool
    public var isFinished: Bool
    public var ripProgress: Float
    public var shadowAlpha: Float
    public var globalFade: Float
}

public struct TearStepFeedback: Sendable {
    public var snapIntensity: Float = 0
    public var splitCompleted: Bool = false
}

public final class PaperTearEngine {
    public private(set) var widthPt: Float
    public private(set) var heightPt: Float
    public private(set) var baseContour: [PolyPt]
    private var cachedStaticSubMesh: SubMesh2D

    public private(set) var isTearing: Bool = false
    private var tearStarted: Bool = false
    private var startLocalX: Float = 0
    private var startLocalY: Float = 0
    private var lastCursorX: Float = 0
    private var lastCursorY: Float = 0
    private var entryEdge: Int = -1
    private var entryU: Float = 0
    private var crackPts: [PolyPt] = []
    private var lastDirX: Float = 1
    private var lastDirY: Float = 0
    private var pullSide: Int = 1
    public private(set) var lockedSide: Int = 1
    private var peelStrength: Float = 0
    private var noisePhase: Float = 1.7
    private var randState: UInt64 = 0x9E3779B97F4A7C15

    public private(set) var isDetachedFalling: Bool = false
    public private(set) var isFinished: Bool = false
    private var heldPiece: [PolyPt]?
    private var pulledPiece: [PolyPt]?
    private var heldSubMesh: SubMesh2D?
    private var pulledSubMesh: SubMesh2D?
    private var pullCentroidX: Float = 0
    private var pullCentroidY: Float = 0
    private var airPosX: Float = 0
    private var airPosY: Float = 0
    private var airPosZ: Float = 0
    private var airVelX: Float = 0
    private var airVelY: Float = 0
    private var airVelZ: Float = 0
    private var airPitch: Float = 0
    private var airRoll: Float = 0
    private var airYaw: Float = 0
    private var flutterTime: Float = 0
    private var springRecoil: Float = 0
    private var recoilCenterX: Float = 0
    private var keepRemainderAfterFlutter: Bool = false

    private var dustParticles: [PaperDustParticle] = []

    public static func defaultRectContour(w: Float, h: Float) -> [PolyPt] {
        [
            PolyPt(x: 0, y: 0, torn: false),
            PolyPt(x: w, y: 0, torn: false),
            PolyPt(x: w, y: h, torn: false),
            PolyPt(x: 0, y: h, torn: false)
        ]
    }

    public init(widthPt: Float = 340, heightPt: Float = 440) {
        let w = max(120, widthPt)
        let h = max(120, heightPt)
        self.widthPt = w
        self.heightPt = h
        let rect = Self.defaultRectContour(w: w, h: h)
        self.baseContour = rect
        self.cachedStaticSubMesh = PaperTearGeom2D.subdivideMesh(
            rect,
            maxEdgeLen: max(20, w / 7.5),
            maxPasses: 2,
            maxTris: 420
        )
    }

    public var hasPartialSlit: Bool {
        !isDetachedFalling && !isFinished && baseContour.contains(where: \.torn)
    }

    public func resize(w: Float, h: Float) {
        let nw = max(120, w)
        let nh = max(120, h)
        if abs(nw - widthPt) < 1 && abs(nh - heightPt) < 1 { return }
        let sx = nw / widthPt
        let sy = nh / heightPt
        widthPt = nw
        heightPt = nh
        baseContour = PaperTearGeom2D.ensureCCW(
            baseContour.map { PolyPt(x: $0.x * sx, y: $0.y * sy, torn: $0.torn) }
        )
        cachedStaticSubMesh = PaperTearGeom2D.subdivideMesh(
            baseContour,
            maxEdgeLen: max(20, nw / 7.5),
            maxPasses: 2,
            maxTris: 420
        )
    }

    public func resetToFreshPaper() {
        isTearing = false
        tearStarted = false
        isDetachedFalling = false
        isFinished = false
        heldPiece = nil
        pulledPiece = nil
        heldSubMesh = nil
        pulledSubMesh = nil
        crackPts.removeAll()
        dustParticles.removeAll()
        springRecoil = 0
        peelStrength = 0
        baseContour = Self.defaultRectContour(w: widthPt, h: heightPt)
        cachedStaticSubMesh = PaperTearGeom2D.subdivideMesh(
            baseContour,
            maxEdgeLen: max(20, widthPt / 7.5),
            maxPasses: 2,
            maxTris: 420
        )
    }

    public func beginTear(localX: Float, localY: Float) {
        if isDetachedFalling || isFinished { return }
        isTearing = true
        tearStarted = false
        startLocalX = min(widthPt - 1, max(1, localX))
        startLocalY = min(heightPt - 1, max(1, localY))
        lastCursorX = startLocalX
        lastCursorY = startLocalY
        entryEdge = -1
        entryU = 0
        crackPts.removeAll(keepingCapacity: true)
        peelStrength = 0.08
    }

    public func updateTear(localX: Float, localY: Float, dtSec: Float) -> TearStepFeedback {
        let dt = min(0.05, max(0.004, dtSec))
        updateDust(dt: dt)
        guard isTearing, !isDetachedFalling else { return TearStepFeedback() }

        let curX = min(widthPt * 1.45, max(-widthPt * 0.45, localX))
        let curY = min(heightPt * 1.35, max(-heightPt * 0.25, localY))
        let cursorVelX = (curX - lastCursorX) / dt
        let cursorVelY = (curY - lastCursorY) / dt
        lastCursorX = curX
        lastCursorY = curY

        if !tearStarted {
            let moveDist = hypot(curX - startLocalX, curY - startLocalY)
            if moveDist < min(12, max(4, widthPt * 0.025)) {
                return TearStepFeedback()
            }
            let dirX = (curX - startLocalX) / moveDist
            let dirY = (curY - startLocalY) / moveDist

            let clampedX = min(widthPt - 2, max(2, curX))
            let clampedY = min(heightPt - 2, max(2, curY))
            let nearest = PaperTearGeom2D.closestPointOnBoundary(startLocalX, startLocalY, baseContour)
            var entryHit: PolyRayHit?

            if let nearest, nearest.dist < widthPt * 0.14 {
                entryHit = PolyRayHit(x: nearest.x, y: nearest.y, edgeIndex: nearest.edgeIndex, u: nearest.t, dist: nearest.dist)
            } else if let backHit = PaperTearGeom2D.rayIntersectPolygon(startLocalX, startLocalY, -dirX, -dirY, baseContour, ignoreEdgeIdx: -1, minDist: 0.5) {
                entryHit = backHit
            } else if let nearest {
                entryHit = PolyRayHit(x: nearest.x, y: nearest.y, edgeIndex: nearest.edgeIndex, u: nearest.t, dist: nearest.dist)
            }
            guard let entry = entryHit else { return TearStepFeedback() }

            var inX = clampedX - entry.x
            var inY = clampedY - entry.y
            var inLen = max(1e-3, hypot(inX, inY))
            inX /= inLen
            inY /= inLen

            let stepProbe = max(4, widthPt * 0.025)
            if !PaperTearGeom2D.pointInPolygon(entry.x + inX * stepProbe, entry.y + inY * stepProbe, baseContour) {
                let (cx, cy) = PaperTearGeom2D.areaCentroid(baseContour)
                inX = cx - entry.x
                inY = cy - entry.y
                inLen = max(1e-3, hypot(inX, inY))
                inX /= inLen
                inY /= inLen
            }

            tearStarted = true
            entryEdge = entry.edgeIndex
            entryU = entry.u
            crackPts = [
                PolyPt(x: entry.x, y: entry.y, torn: true),
                PolyPt(x: entry.x + inX * stepProbe, y: entry.y + inY * stepProbe, torn: true)
            ]
            lastDirX = inX
            lastDirY = inY

            let crossVal = inX * (curY - entry.y) - inY * (curX - entry.x)
            if abs(crossVal) > widthPt * 0.015 {
                pullSide = crossVal >= 0 ? 1 : -1
            } else if abs(inX) >= abs(inY) {
                pullSide = inX >= 0 ? 1 : -1
            } else {
                pullSide = curX >= entry.x ? -1 : 1
            }
            lockedSide = pullSide
        }

        let stepLen = min(10, max(5, widthPt * 0.032))
        let deadzone = min(18, max(9, widthPt * 0.052))
        let grainJagged = widthPt * 0.0095
        var advanced: Float = 0
        var completedExit: PolyRayHit?

        var maxSubSteps = 18
        while maxSubSteps > 0 {
            maxSubSteps -= 1
            let tip = crackPts.last!
            let dx = curX - tip.x
            let dy = curY - tip.y
            let distToCursor = hypot(dx, dy)
            if distToCursor < deadzone { break }

            var goalX = dx / distToCursor
            var goalY = dy / distToCursor

            let dot = goalX * lastDirX + goalY * lastDirY
            if dot < -0.22 {
                let perpX = -lastDirY
                let perpY = lastDirX
                let sgn: Float = (goalX * perpX + goalY * perpY) >= 0 ? 1 : -1
                goalX = lastDirX * 0.38 + perpX * sgn * 0.92
                goalY = lastDirY * 0.38 + perpY * sgn * 0.92
            } else {
                goalX = lastDirX * 0.36 + goalX * 0.64
                goalY = lastDirY * 0.36 + goalY * 0.64
            }
            let gl = max(1e-4, hypot(goalX, goalY))
            goalX /= gl
            goalY /= gl

            let crossGrain = 0.68 + abs(goalX) * 0.85
            noisePhase += 1.45
            let microNoise = (
                sin(noisePhase * 2.7) * 0.50 +
                    sin(noisePhase * 6.3 + 1.4) * 0.35 +
                    (nextRandFloat() - 0.5) * 0.80
            ) * grainJagged * crossGrain

            let perpX = -goalY
            let perpY = goalX
            var nextX = tip.x + goalX * stepLen + perpX * microNoise
            var nextY = tip.y + goalY * stepLen + perpY * microNoise

            if PaperTearGeom2D.crackSelfIntersects(tip.x, tip.y, nextX, nextY, crackPts: crackPts) {
                nextX = tip.x + lastDirX * stepLen
                nextY = tip.y + lastDirY * stepLen
                if PaperTearGeom2D.crackSelfIntersects(tip.x, tip.y, nextX, nextY, crackPts: crackPts) {
                    break
                }
            }

            let ignoreEdge = crackPts.count <= 3 ? entryEdge : -1
            if let exitHit = PaperTearGeom2D.segmentIntersectPolygon(tip.x, tip.y, nextX, nextY, baseContour, ignoreEdgeIdx: ignoreEdge) {
                crackPts.append(PolyPt(x: exitHit.x, y: exitHit.y, torn: true))
                completedExit = exitHit
                advanced += stepLen * exitHit.t
                break
            }

            if !PaperTearGeom2D.pointInPolygon(nextX, nextY, baseContour) {
                if let fallbackHit = PaperTearGeom2D.rayIntersectPolygon(tip.x, tip.y, goalX, goalY, baseContour, ignoreEdgeIdx: ignoreEdge, minDist: 0.4) {
                    crackPts.append(PolyPt(x: fallbackHit.x, y: fallbackHit.y, torn: true))
                    completedExit = fallbackHit
                }
                break
            }

            crackPts.append(PolyPt(x: nextX, y: nextY, torn: true))
            lastDirX = goalX
            lastDirY = goalY
            advanced += stepLen

            if nextRandFloat() > 0.35 {
                spawnDust(x: nextX, y: nextY, z: 8, count: 2)
            }
        }

        let tearLen = Float(crackPts.count) * stepLen
        let cursorOffset = crackPts.last.map { hypot(curX - $0.x, curY - $0.y) } ?? 0
        let targetPeel = min(1.0, 0.24 + (tearLen / widthPt) * 0.72 + (cursorOffset / widthPt) * 0.28)
        let smoothK = 1.0 - exp(-12.0 * dt)
        peelStrength += (targetPeel - peelStrength) * smoothK

        let speedNorm = min(1.0, max(0.0, (advanced / dt) / (widthPt * 2.2)))

        if let exitHit = completedExit {
            completeSplit(exitHit: exitHit, cursorVelX: cursorVelX, cursorVelY: cursorVelY)
            return TearStepFeedback(snapIntensity: 1.0, splitCompleted: true)
        }
        return TearStepFeedback(snapIntensity: speedNorm, splitCompleted: false)
    }

    private func completeSplit(exitHit: PolyRayHit, cursorVelX: Float, cursorVelY: Float) {
        let tornFlags = [Bool](repeating: true, count: max(1, crackPts.count - 1))
        let split = PaperTearGeom2D.splitPolygonByCrack(
            poly: baseContour,
            entryEdge: entryEdge,
            entryU: entryU,
            exitEdge: exitHit.edgeIndex,
            exitU: exitHit.u,
            crackPts: crackPts,
            tornFlags: tornFlags
        )

        isTearing = false
        tearStarted = false

        guard let (polyA, polyB) = split else {
            crackPts.removeAll()
            return
        }

        let areaA = abs(PaperTearGeom2D.signedArea(polyA))
        let areaB = abs(PaperTearGeom2D.signedArea(polyB))
        let aIsPulled = choosePulledHalf(polyA: polyA, polyB: polyB)
        let hPoly = aIsPulled ? polyB : polyA
        let pPoly = aIsPulled ? polyA : polyB
        let hArea = aIsPulled ? areaB : areaA
        let pArea = aIsPulled ? areaA : areaB

        let minEdge = max(18, widthPt / 7.5)
        heldPiece = hPoly
        heldSubMesh = PaperTearGeom2D.subdivideMesh(hPoly, maxEdgeLen: minEdge, maxPasses: 2, maxTris: 320)
        pulledPiece = pPoly
        pulledSubMesh = PaperTearGeom2D.subdivideMesh(pPoly, maxEdgeLen: minEdge, maxPasses: 2, maxTris: 320)

        let (pcx, pcy) = PaperTearGeom2D.areaCentroid(pPoly)
        pullCentroidX = pcx
        pullCentroidY = pcy

        isDetachedFalling = true
        flutterTime = 0
        let sepX = -lastDirY * Float(pullSide) * widthPt * 0.45
        let sepY = lastDirX * Float(pullSide) * widthPt * 0.45
        airPosX = 0
        airPosY = 0
        airPosZ = widthPt * 0.14
        airVelX = min(widthPt * 1.4, max(-widthPt * 1.4, cursorVelX * 0.35)) + sepX
        airVelY = min(heightPt * 0.9, max(-heightPt * 0.8, cursorVelY * 0.35)) + heightPt * 0.12 + sepY * 0.35
        airVelZ = widthPt * 0.55
        airPitch = 0.25 * Float(pullSide)
        airRoll = -0.32 * Float(pullSide)
        airYaw = 0

        if let tip = crackPts.last {
            spawnDust(x: tip.x, y: tip.y, z: 12, count: 18)
        }
        keepRemainderAfterFlutter = (pArea < hArea * 0.15)
    }

    @discardableResult
    public func releaseTear() -> Bool {
        guard isTearing else { return false }
        isTearing = false
        var didBake = false
        if tearStarted, crackPts.count >= 4, let entry = crackPts.first, let tip = crackPts.last {
            let reach = hypot(tip.x - entry.x, tip.y - entry.y)
            if reach >= widthPt * 0.10 {
                let stepLen = min(10, max(5, widthPt * 0.032))
                if let baked = PaperTearGeom2D.bakeSlitIntoPolygon(
                    poly: baseContour,
                    entryEdge: entryEdge,
                    crackPts: crackPts,
                    halfWidthPt: min(widthPt * 0.0085, stepLen * 0.36)
                ) {
                    baseContour = baked
                    cachedStaticSubMesh = PaperTearGeom2D.subdivideMesh(
                        baseContour,
                        maxEdgeLen: max(20, widthPt / 7.5),
                        maxPasses: 2,
                        maxTris: 420
                    )
                    springRecoil = widthPt * 0.045
                    recoilCenterX = tip.x
                    didBake = true
                } else {
                    springRecoil = widthPt * 0.035
                    recoilCenterX = tip.x
                }
            } else {
                springRecoil = widthPt * 0.03
                recoilCenterX = tip.x
            }
        }
        tearStarted = false
        crackPts.removeAll()
        return didBake
    }

    public func stepAnimation(dtSec: Float) {
        let dt = min(0.05, max(0.004, dtSec))
        updateDust(dt: dt)

        if abs(springRecoil) > 0.15 {
            springRecoil *= exp(-7.5 * dt)
        } else {
            springRecoil = 0
        }

        if isDetachedFalling {
            flutterTime += dt
            airVelY += heightPt * 1.15 * dt
            airVelZ -= widthPt * 1.45 * dt

            let flutter = sin(flutterTime * 8.5)
            airVelX += flutter * widthPt * 1.35 * dt
            airVelZ += cos(flutterTime * 6.8) * widthPt * 0.42 * dt

            let drag = exp(-1.8 * dt)
            airVelX *= drag
            airVelY *= exp(-0.9 * dt)
            airVelZ *= drag

            airPosX += airVelX * dt
            airPosY += airVelY * dt
            airPosZ = max(-widthPt * 0.2, airPosZ + airVelZ * dt)

            airPitch += cos(flutterTime * 7.2) * 1.6 * dt
            airRoll += sin(flutterTime * 6.4) * 1.8 * dt
            airYaw += 0.85 * Float(pullSide) * dt

            if flutterTime >= 0.44 {
                isDetachedFalling = false
                if keepRemainderAfterFlutter, let rem = heldPiece {
                    baseContour = rem
                    cachedStaticSubMesh = heldSubMesh ?? PaperTearGeom2D.subdivideMesh(
                        baseContour,
                        maxEdgeLen: max(20, widthPt / 7.5),
                        maxPasses: 2,
                        maxTris: 420
                    )
                    heldPiece = nil
                    pulledPiece = nil
                    springRecoil = widthPt * 0.04
                } else {
                    isFinished = true
                }
            }
        }
    }

    public func buildRenderFrame() -> TearRenderFrame {
        let focal = widthPt * 2.65
        let camCx = widthPt * 0.5
        let camCy = heightPt * 0.42

        func projectDust() -> [(x: Float, y: Float, alpha: Float)] {
            dustParticles.compactMap { p in
                guard p.life > 0.02 else { return nil }
                let scale = focal / max(widthPt * 0.9, focal - p.z)
                let sx = camCx + (p.x - camCx) * scale
                let sy = camCy + (p.y - camCy) * scale
                return (sx, sy, min(1, max(0, p.life * 0.88)))
            }
        }

        if isDetachedFalling,
           let hPoly = heldPiece, let pPoly = pulledPiece,
           let hSub = heldSubMesh, let pSub = pulledSubMesh {
            let fade = keepRemainderAfterFlutter ? 1.0 : Float(max(0.15, 1.0 - (flutterTime / 0.44) * 0.85))
            let (hp, hpulp) = buildStaticHalf(poly: hPoly, sub: hSub, recoil: springRecoil, bright: fade)
            let (pp, ppulp) = buildFlutterHalf(poly: pPoly, sub: pSub)
            let sortedPaper = sortTrisByAvgZ(hp + pp)
            let sortedPulp = sortTrisByAvgZ(hpulp + ppulp)
            return TearRenderFrame(
                paperVerts: sortedPaper,
                shadowVerts: sortedPaper,
                pulpVerts: sortedPulp,
                dustPoints: projectDust(),
                hasActiveTear: true,
                isSplitComplete: true,
                isFinished: isFinished,
                ripProgress: 1.0,
                shadowAlpha: 0.34 * fade,
                globalFade: fade
            )
        }

        if isTearing && tearStarted && crackPts.count >= 2, let tip = crackPts.last {
            let ignoreEdge = crackPts.count <= 3 ? entryEdge : -1
            var exitVirtual = PaperTearGeom2D.rayIntersectPolygon(tip.x, tip.y, lastDirX, lastDirY, baseContour, ignoreEdgeIdx: ignoreEdge, minDist: 0.8)
            if exitVirtual == nil && entryEdge != -1 {
                exitVirtual = PaperTearGeom2D.rayIntersectPolygon(tip.x, tip.y, lastDirX, lastDirY, baseContour, ignoreEdgeIdx: -1, minDist: 0.8)
            }

            if let exitV = exitVirtual {
                var fullCrack = crackPts
                fullCrack.append(PolyPt(x: exitV.x, y: exitV.y, torn: false))
                let tornFlags = (0..<(fullCrack.count - 1)).map { $0 < crackPts.count - 1 }
                if let (polyA, polyB) = PaperTearGeom2D.splitPolygonByCrack(
                    poly: baseContour,
                    entryEdge: entryEdge,
                    entryU: entryU,
                    exitEdge: exitV.edgeIndex,
                    exitU: exitV.u,
                    crackPts: fullCrack,
                    tornFlags: tornFlags
                ) {
                    let aIsPulled = choosePulledHalf(polyA: polyA, polyB: polyB)
                    let hPoly = aIsPulled ? polyB : polyA
                    let pPoly = aIsPulled ? polyA : polyB

                    let sideX = -lastDirY * Float(pullSide)
                    let sideY = lastDirX * Float(pullSide)
                    var hnX = -lastDirX * 0.78 + sideX * 0.62
                    var hnY = -lastDirY * 0.78 + sideY * 0.62
                    let hnl = max(1e-4, hypot(hnX, hnY))
                    hnX /= hnl
                    hnY /= hnl

                    let maxEdge = max(20, widthPt / 7.5)
                    let hSub = PaperTearGeom2D.subdivideMesh(hPoly, maxEdgeLen: maxEdge, maxPasses: 2, maxTris: 260)
                    let pSub = PaperTearGeom2D.subdivideMesh(pPoly, maxEdgeLen: maxEdge, maxPasses: 3, maxTris: 380)

                    let (hp, hpulp) = buildHeldLive(poly: hPoly, sub: hSub, tipX: tip.x, tipY: tip.y, peel: peelStrength)
                    let (pp, ppulp) = buildPulledLive(
                        poly: pPoly, sub: pSub,
                        tipX: tip.x, tipY: tip.y,
                        virtX: exitV.x, virtY: exitV.y,
                        hnX: hnX, hnY: hnY,
                        sideX: sideX, sideY: sideY,
                        peel: peelStrength
                    )

                    let totalDist = max(1.0, hypot(exitV.x - crackPts[0].x, exitV.y - crackPts[0].y))
                    let tornDist = hypot(tip.x - crackPts[0].x, tip.y - crackPts[0].y)
                    let prog = min(1.0, max(0.0, tornDist / totalDist))

                    let sortedPaper = sortTrisByAvgZ(hp + pp)
                    let sortedPulp = sortTrisByAvgZ(hpulp + ppulp)
                    return TearRenderFrame(
                        paperVerts: sortedPaper,
                        shadowVerts: sortedPaper,
                        pulpVerts: sortedPulp,
                        dustPoints: projectDust(),
                        hasActiveTear: true,
                        isSplitComplete: false,
                        isFinished: false,
                        ripProgress: prog,
                        shadowAlpha: min(0.44, 0.18 + 0.24 * peelStrength),
                        globalFade: 1.0
                    )
                }
            }
        }

        let (sp, spulp) = buildStaticHalf(poly: baseContour, sub: cachedStaticSubMesh, recoil: springRecoil, bright: 1.0)
        let active = hasPartialSlit || abs(springRecoil) > 0.15 || !dustParticles.isEmpty
        return TearRenderFrame(
            paperVerts: sp,
            shadowVerts: sp,
            pulpVerts: spulp,
            dustPoints: projectDust(),
            hasActiveTear: active,
            isSplitComplete: false,
            isFinished: false,
            ripProgress: 0,
            shadowAlpha: active ? 0.18 : 0,
            globalFade: 1.0
        )
    }

    private func choosePulledHalf(polyA: [PolyPt], polyB: [PolyPt]) -> Bool {
        let entry = crackPts[0]
        let tip = crackPts.last!
        var chordX = tip.x - entry.x
        var chordY = tip.y - entry.y
        if hypot(chordX, chordY) < 2.0 {
            chordX = lastDirX
            chordY = lastDirY
        }
        let (ax, ay) = PaperTearGeom2D.areaCentroid(polyA)
        let (bx, by) = PaperTearGeom2D.areaCentroid(polyB)
        let sideA = chordX * (ay - entry.y) - chordY * (ax - entry.x)
        let sideB = chordX * (by - entry.y) - chordY * (bx - entry.x)
        return (sideA * Float(pullSide)) >= (sideB * Float(pullSide))
    }

    private func sortTrisByAvgZ(_ flatVerts: [MetalRenderVertex]) -> [MetalRenderVertex] {
        let triCount = flatVerts.count / 3
        guard triCount > 1 else { return flatVerts }
        var order = Array(0..<triCount)
        order.sort { flatVerts[$0 * 3].avgZ < flatVerts[$1 * 3].avgZ }
        var out: [MetalRenderVertex] = []
        out.reserveCapacity(flatVerts.count)
        for idx in order {
            let base = idx * 3
            out.append(flatVerts[base])
            out.append(flatVerts[base + 1])
            out.append(flatVerts[base + 2])
        }
        return out
    }

    // MARK: - 3D Deformation & Projection

    private func buildHeldLive(poly: [PolyPt], sub: SubMesh2D, tipX: Float, tipY: Float, peel: Float) -> ([MetalRenderVertex], [MetalRenderVertex]) {
        let radius = widthPt * 0.22
        let maxTinyLift = widthPt * 0.015 * peel
        func deform(_ x: Float, _ y: Float) -> (Float, Float, Float) {
            let d = hypot(x - tipX, y - tipY)
            let lift = d < radius ? (1.0 - d / radius) * maxTinyLift : 0
            return (x, y, lift)
        }
        return projectMesh(poly: poly, sub: sub, deform: deform, globalBright: 1.0)
    }

    private func buildPulledLive(
        poly: [PolyPt], sub: SubMesh2D,
        tipX: Float, tipY: Float,
        virtX: Float, virtY: Float,
        hnX: Float, hnY: Float,
        sideX: Float, sideY: Float,
        peel: Float
    ) -> ([MetalRenderVertex], [MetalRenderVertex]) {
        let r = max(widthPt * 0.14, widthPt * (0.34 - 0.16 * peel))
        let maxTheta = min(Float.pi * 0.84, 0.55 + peel * 1.65)
        let arcMax = r * maxTheta
        let openScale = widthPt * 0.065 * peel
        let openRamp = widthPt * 0.24
        let tipRadius = widthPt * 0.22
        let maxTinyLift = widthPt * 0.015 * peel

        let segVx = virtX - tipX
        let segVy = virtY - tipY
        let segLenSq = max(1.0, segVx * segVx + segVy * segVy)

        func deform(_ vx: Float, _ vy: Float) -> (Float, Float, Float) {
            let rx = vx - tipX
            let ry = vy - tipY
            let s = rx * hnX + ry * hnY
            if s <= 0.01 {
                let d = hypot(rx, ry)
                let lift = d < tipRadius ? (1.0 - d / tipRadius) * maxTinyLift : 0
                return (vx, vy, lift)
            }

            let proj = min(1, max(0, (rx * segVx + ry * segVy) / segLenSq))
            let nearVirt = hypot(rx - segVx * proj, ry - segVy * proj)
            let seamMask = min(1, max(0, nearVirt / (widthPt * 0.05)))

            let u: Float
            let h: Float
            if s <= arcMax {
                let theta = s / r
                u = r * sin(theta)
                h = r * (1.0 - cos(theta))
            } else {
                let rem = s - arcMax
                u = r * sin(maxTheta) + rem * cos(maxTheta)
                h = r * (1.0 - cos(maxTheta)) + rem * sin(maxTheta)
            }

            let delta = u - s
            let ot = min(1, max(0, s / openRamp))
            let smoothOpen = ot * ot * (3.0 - 2.0 * ot) * openScale * seamMask
            return (
                vx + hnX * delta + sideX * smoothOpen,
                vy + hnY * delta + sideY * smoothOpen,
                maxTinyLift * 0.4 + h
            )
        }
        return projectMesh(poly: poly, sub: sub, deform: deform, globalBright: 1.0)
    }

    private func buildStaticHalf(poly: [PolyPt], sub: SubMesh2D, recoil: Float, bright: Float) -> ([MetalRenderVertex], [MetalRenderVertex]) {
        func deform(_ vx: Float, _ vy: Float) -> (Float, Float, Float) {
            let zRecoil: Float
            if abs(recoil) > 0.1 {
                let dist = abs(vx - recoilCenterX) / max(widthPt * 0.4, 1.0)
                zRecoil = max(0, (1.0 - dist) * recoil * (1.0 - (vy / heightPt) * 0.5))
            } else {
                zRecoil = 0
            }
            return (vx, vy, zRecoil)
        }
        return projectMesh(poly: poly, sub: sub, deform: deform, globalBright: bright)
    }

    private func buildFlutterHalf(poly: [PolyPt], sub: SubMesh2D) -> ([MetalRenderVertex], [MetalRenderVertex]) {
        let cosP = cos(airPitch), sinP = sin(airPitch)
        let cosR = cos(airRoll), sinR = sin(airRoll)
        let cosY = cos(airYaw), sinY = sin(airYaw)

        func deform(_ vx: Float, _ vy: Float) -> (Float, Float, Float) {
            let lx = vx - pullCentroidX
            let ly = vy - pullCentroidY
            let rSq = (lx * lx + ly * ly * 0.6) / (widthPt * widthPt)
            let lz = rSq * widthPt * 0.16

            let y1 = ly * cosP - lz * sinP
            let z1 = ly * sinP + lz * cosP
            let x2 = lx * cosR + z1 * sinR
            let z2 = -lx * sinR + z1 * cosR
            let x3 = x2 * cosY - y1 * sinY
            let y3 = x2 * sinY + y1 * cosY

            return (pullCentroidX + x3 + airPosX, pullCentroidY + y3 + airPosY, z2 + airPosZ)
        }
        return projectMesh(poly: poly, sub: sub, deform: deform, globalBright: 1.0)
    }

    private func projectMesh(
        poly: [PolyPt],
        sub: SubMesh2D,
        deform: (Float, Float) -> (Float, Float, Float),
        globalBright: Float
    ) -> ([MetalRenderVertex], [MetalRenderVertex]) {
        let verts = sub.verts
        let tris = sub.tris
        let n = verts.count
        var px = [Float](repeating: 0, count: n)
        var py = [Float](repeating: 0, count: n)
        var pz = [Float](repeating: 0, count: n)

        for i in 0..<n {
            let d = deform(verts[i].x, verts[i].y)
            px[i] = d.0; py[i] = d.1; pz[i] = d.2
        }

        var nx = [Float](repeating: 0, count: n)
        var ny = [Float](repeating: 0, count: n)
        var nz = [Float](repeating: 0, count: n)
        for (a, b, c) in tris {
            let abx = px[b] - px[a], aby = py[b] - py[a], abz = pz[b] - pz[a]
            let acx = px[c] - px[a], acy = py[c] - py[a], acz = pz[c] - pz[a]
            let fnx = aby * acz - abz * acy
            let fny = abz * acx - abx * acz
            let fnz = abx * acy - aby * acx
            nx[a] += fnx; ny[a] += fny; nz[a] += fnz
            nx[b] += fnx; ny[b] += fny; nz[b] += fnz
            nx[c] += fnx; ny[c] += fny; nz[c] += fnz
        }

        let lx: Float = -0.28, ly: Float = -0.45, lz: Float = 0.85
        let focal = widthPt * 2.65
        let camCx = widthPt * 0.5
        let camCy = heightPt * 0.42

        var rendered: [MetalRenderVertex] = []
        rendered.reserveCapacity(n)
        for i in 0..<n {
            let z = pz[i]
            let scale = focal / max(focal * 0.35, focal - z)
            let sx = camCx + (px[i] - camCx) * scale
            let sy = camCy + (py[i] - camCy) * scale

            let zElev = max(0, z)
            let shX = sx + zElev * 0.16 + 1.5
            let shY = sy + zElev * 0.28 + 3.0

            let nLen = max(1e-4, sqrt(nx[i] * nx[i] + ny[i] * ny[i] + nz[i] * nz[i]))
            let unx = nx[i] / nLen, uny = ny[i] / nLen, unz = nz[i] / nLen
            let twoSidedDot = abs(unx * lx + uny * ly + unz * lz)
            let shade = min(1.05, max(0.46, (0.58 + 0.44 * twoSidedDot) * globalBright))

            rendered.append(MetalRenderVertex(
                sx: sx,
                sy: sy,
                shadowX: shX,
                shadowY: shY,
                u: verts[i].x / widthPt,
                v: verts[i].y / heightPt,
                shade: shade,
                avgZ: z
            ))
        }

        var flatPaper: [MetalRenderVertex] = []
        flatPaper.reserveCapacity(tris.count * 3)
        for (a, b, c) in tris {
            let avg = (pz[a] + pz[b] + pz[c]) / 3.0
            var va = rendered[a]; va.avgZ = avg
            var vb = rendered[b]; vb.avgZ = avg
            var vc = rendered[c]; vc.avgZ = avg
            flatPaper.append(va)
            flatPaper.append(vb)
            flatPaper.append(vc)
        }

        // White cellulose pulp rim along all torn edges
        var flatPulp: [MetalRenderVertex] = []
        let basePulpW = min(4.2, max(1.8, widthPt * 0.012))
        let m = poly.count
        for i in 0..<m {
            let a = poly[i]
            if !a.torn { continue }
            let b = poly[(i + 1) % m]
            let dx = b.x - a.x
            let dy = b.y - a.y
            let segLen = hypot(dx, dy)
            if segLen < 0.6 { continue }

            let onx = dy / segLen
            let ony = -dx / segLen
            let h1 = abs(sin(a.x * 0.22 + a.y * 0.34))
            let h2 = abs(sin(b.x * 0.22 + b.y * 0.34))
            let wA = basePulpW * (0.35 + h1 * 0.90)
            let wB = basePulpW * (0.35 + h2 * 0.90)

            let pAIn = deform(a.x - onx * wA * 0.35, a.y - ony * wA * 0.35)
            let pBIn = deform(b.x - onx * wB * 0.35, b.y - ony * wB * 0.35)
            let pAOut = deform(a.x + onx * wA * 0.75, a.y + ony * wA * 0.75)
            let pBOut = deform(b.x + onx * wB * 0.75, b.y + ony * wB * 0.75)

            func makePulpVert(_ p: (Float, Float, Float), avgZ: Float) -> MetalRenderVertex {
                let sc = focal / max(focal * 0.35, focal - p.2)
                return MetalRenderVertex(
                    sx: camCx + (p.0 - camCx) * sc,
                    sy: camCy + (p.1 - camCy) * sc,
                    shadowX: 0,
                    shadowY: 0,
                    u: 0,
                    v: 0,
                    shade: globalBright,
                    avgZ: avgZ
                )
            }

            let avgZ = (pAIn.2 + pBIn.2 + pAOut.2 + pBOut.2) * 0.25 + 0.6
            let vAI = makePulpVert(pAIn, avgZ: avgZ)
            let vBI = makePulpVert(pBIn, avgZ: avgZ)
            let vAO = makePulpVert(pAOut, avgZ: avgZ)
            let vBO = makePulpVert(pBOut, avgZ: avgZ)

            flatPulp.append(contentsOf: [vAI, vBO, vBI, vAI, vAO, vBO])
        }

        return (flatPaper, flatPulp)
    }

    // MARK: - Dust & PRNG

    private func spawnDust(x: Float, y: Float, z: Float, count: Int) {
        for _ in 0..<count {
            if dustParticles.count >= 80 { dustParticles.removeFirst() }
            dustParticles.append(PaperDustParticle(
                x: x + (nextRandFloat() - 0.5) * 9,
                y: y + (nextRandFloat() - 0.5) * 9,
                z: z + nextRandFloat() * 6,
                vx: (nextRandFloat() - 0.5) * widthPt * 0.45,
                vy: (nextRandFloat() - 0.25) * widthPt * 0.45,
                vz: widthPt * (0.18 + nextRandFloat() * 0.42),
                life: 1.0,
                decay: 1.1 + nextRandFloat() * 0.9
            ))
        }
    }

    private func updateDust(dt: Float) {
        let damping = exp(-2.2 * dt)
        var i = dustParticles.count - 1
        while i >= 0 {
            dustParticles[i].life -= dustParticles[i].decay * dt
            if dustParticles[i].life <= 0 {
                dustParticles.remove(at: i)
            } else {
                dustParticles[i].vz -= widthPt * 0.65 * dt
                dustParticles[i].vx *= damping
                dustParticles[i].vy *= damping
                dustParticles[i].x += dustParticles[i].vx * dt
                dustParticles[i].y += dustParticles[i].vy * dt
                dustParticles[i].z = max(1, dustParticles[i].z + dustParticles[i].vz * dt)
            }
            i -= 1
        }
    }

    private func nextRandFloat() -> Float {
        randState = randState &* 6364136223846793005 &+ 1442695040888963407
        return Float((randState >> 33) & 0x7FFFFFFF) / Float(0x7FFFFFFF)
    }
}
