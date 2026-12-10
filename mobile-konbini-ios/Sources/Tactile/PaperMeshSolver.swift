import Foundation

public struct PaperMeshVertex: Sendable {
    public var sx: Float
    public var sy: Float
    public var shadowX: Float
    public var shadowY: Float
    public var u: Float
    public var v: Float
    public var shade: Float

    public init(sx: Float, sy: Float, shadowX: Float, shadowY: Float, u: Float, v: Float, shade: Float) {
        self.sx = sx
        self.sy = sy
        self.shadowX = shadowX
        self.shadowY = shadowY
        self.u = u
        self.v = v
        self.shade = shade
    }
}

public struct PaperMeshResult: Sendable {
    public var cols: Int
    public var rows: Int
    public var vertices: [PaperMeshVertex]
    public var ripFraction: Double
    public var tearFromLeft: Bool
    public var bendEnergy: Double
    public var tearTipX: Double
}

public enum PaperMeshSolver {

    public static func computeRipFraction(
        dragX: Double,
        dragY: Double,
        grabV: Double,
        widthPt: Double,
        detached: Bool
    ) -> Double {
        if detached { return 1.0 }
        let safeW = max(widthPt, 140.0)
        let clampedV = min(1.0, max(0.0, grabV))
        let downwardContrib = max(0.0, dragY) * 0.72
        let effectivePull = hypot(dragX, downwardContrib)
        let slackPt = safeW * (0.04 + 0.14 * clampedV)
        let tearSpanPt = safeW * (0.36 + 0.12 * clampedV)
        return min(1.0, max(0.0, (effectivePull - slackPt) / tearSpanPt))
    }

    public static func resolveTearFromLeft(dragX: Double, grabU: Double) -> Bool {
        if dragX > 4.0 { return true }
        if dragX < -4.0 { return false }
        return grabU < 0.5
    }

    public static func solveMesh(
        widthPt: Double,
        heightPt: Double,
        grabU: Double,
        grabV: Double,
        dragX: Double,
        dragY: Double,
        tearFromLeft: Bool,
        detached: Bool,
        detachProgress: Double = 0.0,
        cols: Int = 20,
        rows: Int = 28
    ) -> PaperMeshResult {
        let w = max(widthPt, 100.0)
        let h = max(heightPt, 140.0)
        let gU = min(0.95, max(0.05, grabU))
        let gV = min(0.95, max(0.05, grabV))
        let dir: Double = tearFromLeft ? 1.0 : -1.0

        let rip = computeRipFraction(dragX: dragX, dragY: dragY, grabV: gV, widthPt: w, detached: detached)
        let dProg = min(1.0, max(0.0, detachProgress))
        let clampedFactor = detached ? (1.0 - min(1.0, max(0.0, dProg * 3.5))) : 1.0

        let pullMag = hypot(dragX, dragY)
        let pullNorm = min(1.6, max(0.0, pullMag / (w * 0.62)))
        let bendEnergy = detached
            ? min(1.0, max(0.2, 0.95 - dProg * 0.25))
            : (1.0 - pow(1.0 - min(1.0, pullNorm), 1.45))

        let upwardNorm = min(1.3, max(0.0, -dragY / (h * 0.45)))
        let downwardNorm = min(1.3, max(0.0, dragY / (h * 0.55)))
        let sidewaysNorm = min(1.5, max(0.0, abs(dragX) / (w * 0.52)))
        let edgeProximity = min(1.0, max(abs(gU - 0.5) * 2.0, abs(gV - 0.5) * 2.0))

        let countX = cols + 1
        let countY = rows + 1
        let total = countX * countY
        var px3 = [Double](repeating: 0, count: total)
        var py3 = [Double](repeating: 0, count: total)
        var pz3 = [Double](repeating: 0, count: total)
        let aspect = w / h

        // Step 1: 3D paper deformation P(u, v) = (X, Y, Z)
        for j in 0...rows {
            let v = Double(j) / Double(rows)
            for i in 0...cols {
                let u = Double(i) / Double(cols)
                let idx = j * countX + i
                let s = tearFromLeft ? u : (1.0 - u)

                let clampedDist: Double
                if s >= rip {
                    clampedDist = v
                } else {
                    clampedDist = hypot((rip - s) * aspect, v)
                }

                let rawMob = min(1.0, max(0.0, clampedDist / 0.88))
                let attachedMob = rawMob * rawMob * (3.0 - 2.0 * rawMob)
                let mob = attachedMob * clampedFactor + (1.0 - clampedFactor)

                let duGrab = (u - gU) * aspect
                let dvGrab = v - gV
                let grabGauss = exp(-(duGrab * duGrab + dvGrab * dvGrab) / (0.28 + 0.18 * (1.0 - edgeProximity)))

                let tornDepth = max(0.0, rip - s)
                let tornMask = rip > 0.001 ? min(1.0, max(0.0, tornDepth / max(0.22, rip))) : 0.0

                let coneAngle: Double
                if clampedDist > 0.001 {
                    let dxTip = (rip - s) * aspect
                    coneAngle = min(1.0, max(0.0, (dxTip / clampedDist) * 0.5 + 0.5))
                } else {
                    coneAngle = 0.0
                }

                let coneArch = pow(max(0.0, sin(coneAngle * .pi)), 1.1) *
                    (0.32 + 0.68 * tornMask) * sidewaysNorm * w * 0.24
                let grabLift = grabGauss * (0.55 + 0.65 * edgeProximity) * pullNorm * w * 0.21
                let upCurl = upwardNorm * pow(v, 1.45) * (0.45 + 0.75 * grabGauss) * w * 0.42
                let rollMemory = bendEnergy * pow(v, 2.1) * (1.0 - s * 0.45) * w * 0.085
                let detachWave = detached
                    ? sin(v * 4.2 + s * 2.5 - dProg * 7.5) * w * 0.09 * (1.0 - dProg * 0.4)
                    : 0.0

                let z = min(w * 0.56, max(-w * 0.18, (coneArch + grabLift + upCurl + rollMemory + detachWave) * mob))

                let localBendRatio = min(0.85, max(0.0, z / max(w * 0.65, 1.0)))
                let foreshortenX = -dir * (1.0 - cos(localBendRatio * 1.15)) * w * 0.18 * (1.0 - s) * mob
                let foreshortenY = -(1.0 - cos(min(1.0, upwardNorm) * v * 1.1)) * h * 0.22 * mob

                let verticalLeverage = 0.35 + 0.65 * (1.0 - abs(v - gV) * 0.72)
                let swingWeight = (0.34 + 0.44 * (1.0 - s) + 0.22 * v) * verticalLeverage
                let dx = dragX * mob * (swingWeight * 0.68 + grabGauss * 0.28) + foreshortenX

                let peelCrackDrop = pow(tornDepth, 1.22) * w * (0.44 + 0.28 * downwardNorm) * (1.0 - 0.28 * v)
                let swingArcDrop = sidewaysNorm * pow(1.0 - s, 1.22) * h * (0.08 + 0.09 * gV) * mob
                let dragYOffset: Double
                if dragY >= 0 {
                    dragYOffset = dragY * mob * (0.40 + 0.42 * grabGauss + 0.18 * (1.0 - s))
                } else {
                    dragYOffset = dragY * mob * (0.18 + 0.68 * v * (0.35 + 0.65 * grabGauss))
                }
                let detachFall = detached ? (dProg * dProg * h * 0.34 + dProg * dir * (1.0 - s) * h * 0.08) : 0.0
                let dy = (peelCrackDrop + swingArcDrop + dragYOffset + foreshortenY + detachFall) *
                    (detached ? 1.0 : (clampedDist <= 0.0001 ? 0.0 : 1.0))

                if !detached && j == 0 && s >= rip {
                    px3[idx] = u * w
                    py3[idx] = 0.0
                    pz3[idx] = 0.0
                } else {
                    px3[idx] = u * w + dx
                    py3[idx] = v * h + dy
                    pz3[idx] = z
                }
            }
        }

        // Step 2: Perspective projection + per-vertex 3D normal lighting
        var vertices: [PaperMeshVertex] = []
        vertices.reserveCapacity(total)

        let focal = w * 2.45
        let cx = w * 0.5
        let cy = h * 0.12

        let lx = -0.34 * dir
        let ly = -0.52
        let lz = 0.78
        let lLen = sqrt(lx * lx + ly * ly + lz * lz)
        let nLx = lx / lLen
        let nLy = ly / lLen
        let nLz = lz / lLen

        let hx = nLx
        let hy = nLy
        let hz = nLz + 1.0
        let hLen = sqrt(hx * hx + hy * hy + hz * hz)
        let nHx = hx / hLen
        let nHy = hy / hLen
        let nHz = hz / hLen

        for j in 0...rows {
            let jPrev = max(0, j - 1)
            let jNext = min(rows, j + 1)
            let v = Double(j) / Double(rows)
            for i in 0...cols {
                let iPrev = max(0, i - 1)
                let iNext = min(cols, i + 1)
                let u = Double(i) / Double(cols)
                let idx = j * countX + i

                let x = px3[idx]
                let y = py3[idx]
                let z = pz3[idx]

                let scale = focal / max(focal * 0.38, focal - z)
                let sx = cx + (x - cx) * scale
                var sy = cy + (y - cy) * scale
                if !detached && j == 0 && dragY >= 0 && sy < 0 {
                    sy = 0
                }

                let zElev = max(0.0, z)
                let shX = sx + dir * (zElev * 0.22 + 2.0 * bendEnergy)
                let shY = sy + zElev * 0.34 + 5.0 * bendEnergy

                let idxL = j * countX + iPrev
                let idxR = j * countX + iNext
                let idxU = jPrev * countX + i
                let idxD = jNext * countX + i

                let tux = px3[idxR] - px3[idxL]
                let tuy = py3[idxR] - py3[idxL]
                let tuz = pz3[idxR] - pz3[idxL]

                let tvx = px3[idxD] - px3[idxU]
                let tvy = py3[idxD] - py3[idxU]
                let tvz = pz3[idxD] - pz3[idxU]

                var nx = tuy * tvz - tuz * tvy
                var ny = tuz * tvx - tux * tvz
                var nz = tux * tvy - tuy * tvx
                let nLen = max(0.0001, sqrt(nx * nx + ny * ny + nz * nz))
                nx /= nLen
                ny /= nLen
                nz /= nLen

                let dotNL = min(1.0, max(0.0, nx * nLx + ny * nLy + nz * nLz))
                let dotNH = min(1.0, max(0.0, nx * nHx + ny * nHy + nz * nHz))
                let spec = pow(dotNH, 10.0) * 0.20 * bendEnergy

                let s = tearFromLeft ? u : (1.0 - u)
                let tipDist = hypot((s - rip) * aspect, v)
                let creaseShadow = exp(-(tipDist * tipDist) / 0.055) * 0.16 * bendEnergy

                let shaded = min(1.10, max(0.48, 0.56 + 0.48 * dotNL - creaseShadow + spec))
                let finalShade = 1.0 * (1.0 - bendEnergy) + shaded * bendEnergy

                vertices.append(PaperMeshVertex(
                    sx: Float(sx),
                    sy: Float(sy),
                    shadowX: Float(shX),
                    shadowY: Float(shY),
                    u: Float(u),
                    v: Float(v),
                    shade: Float(finalShade)
                ))
            }
        }

        let tearTipX = tearFromLeft ? (rip * w) : ((1.0 - rip) * w)
        return PaperMeshResult(
            cols: cols,
            rows: rows,
            vertices: vertices,
            ripFraction: rip,
            tearFromLeft: tearFromLeft,
            bendEnergy: bendEnergy,
            tearTipX: tearTipX
        )
    }
}
