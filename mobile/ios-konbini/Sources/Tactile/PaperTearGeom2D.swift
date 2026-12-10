import Foundation

public struct PolyPt: Equatable, Sendable {
    public var x: Float
    public var y: Float
    public var torn: Bool

    public init(x: Float, y: Float, torn: Bool = false) {
        self.x = x
        self.y = y
        self.torn = torn
    }
}

public struct BoundaryHit: Sendable {
    public var x: Float
    public var y: Float
    public var edgeIndex: Int
    public var t: Float
    public var dist: Float
}

public struct SegIntersect: Sendable {
    public var t: Float
    public var u: Float
    public var x: Float
    public var y: Float
}

public struct PolyRayHit: Sendable {
    public var x: Float
    public var y: Float
    public var edgeIndex: Int
    public var u: Float
    public var dist: Float
    public var t: Float

    public init(x: Float, y: Float, edgeIndex: Int, u: Float, dist: Float, t: Float = 0) {
        self.x = x
        self.y = y
        self.edgeIndex = edgeIndex
        self.u = u
        self.dist = dist
        self.t = t
    }
}

public struct SubMesh2D: Sendable {
    public var verts: [PolyPt]
    public var tris: [(Int, Int, Int)]
}

public enum PaperTearGeom2D {

    @inline(__always)
    public static func dist(_ ax: Float, _ ay: Float, _ bx: Float, _ by: Float) -> Float {
        hypot(ax - bx, ay - by)
    }

    @inline(__always)
    public static func cross(_ ox: Float, _ oy: Float, _ ax: Float, _ ay: Float, _ bx: Float, _ by: Float) -> Float {
        (ax - ox) * (by - oy) - (ay - oy) * (bx - ox)
    }

    public static func signedArea(_ poly: [PolyPt]) -> Float {
        let n = poly.count
        guard n >= 3 else { return 0 }
        var area: Float = 0
        for i in 0..<n {
            let a = poly[i]
            let b = poly[(i + 1) % n]
            area += a.x * b.y - b.x * a.y
        }
        return area * 0.5
    }

    public static func areaCentroid(_ poly: [PolyPt]) -> (Float, Float) {
        let n = poly.count
        guard n > 0 else { return (0, 0) }
        var twiceArea: Float = 0
        var cx: Float = 0
        var cy: Float = 0
        for i in 0..<n {
            let a = poly[i]
            let b = poly[(i + 1) % n]
            let crossVal = a.x * b.y - b.x * a.y
            twiceArea += crossVal
            cx += (a.x + b.x) * crossVal
            cy += (a.y + b.y) * crossVal
        }
        if abs(twiceArea) < 1e-3 {
            let sx = poly.reduce(Float(0)) { $0 + $1.x }
            let sy = poly.reduce(Float(0)) { $0 + $1.y }
            return (sx / Float(n), sy / Float(n))
        }
        let factor = 1.0 / (3.0 * twiceArea)
        return (cx * factor, cy * factor)
    }

    public static func ensureCCW(_ poly: [PolyPt]) -> [PolyPt] {
        guard poly.count >= 3 else { return poly }
        if signedArea(poly) >= 0 { return poly }
        let n = poly.count
        var rev: [PolyPt] = []
        rev.reserveCapacity(n)
        for i in 0..<n {
            let idx = n - 1 - i
            let prevEdgeIdx = (idx - 1 + n) % n
            rev.append(PolyPt(x: poly[idx].x, y: poly[idx].y, torn: poly[prevEdgeIdx].torn))
        }
        return rev
    }

    public static func cleanPolygon(_ poly: [PolyPt], minSegPt: Float = 0.45) -> [PolyPt] {
        guard poly.count >= 3 else { return poly }
        var out: [PolyPt] = []
        out.reserveCapacity(poly.count)
        for p in poly {
            if let prev = out.last {
                if dist(p.x, p.y, prev.x, prev.y) > minSegPt {
                    out.append(p)
                }
            } else {
                out.append(p)
            }
        }
        while out.count > 2, let first = out.first, let last = out.last,
              dist(first.x, first.y, last.x, last.y) <= minSegPt {
            let dropped = out.removeLast()
            if !out.isEmpty && dropped.torn && !out[out.count - 1].torn {
                out[out.count - 1].torn = true
            }
        }
        return out
    }

    public static func pointInPolygon(_ px: Float, _ py: Float, _ poly: [PolyPt]) -> Bool {
        var inside = false
        let n = poly.count
        var j = n - 1
        for i in 0..<n {
            let xi = poly[i].x, yi = poly[i].y
            let xj = poly[j].x, yj = poly[j].y
            let intersect = ((yi > py) != (yj > py)) &&
                (px < (xj - xi) * (py - yi) / (yj - yi + 1e-6) + xi)
            if intersect { inside.toggle() }
            j = i
        }
        return inside
    }

    public static func closestPointOnBoundary(_ px: Float, _ py: Float, _ poly: [PolyPt]) -> BoundaryHit? {
        guard poly.count >= 2 else { return nil }
        var bestDist = Float.infinity
        var best: BoundaryHit?
        let n = poly.count
        for i in 0..<n {
            let a = poly[i]
            let b = poly[(i + 1) % n]
            let dx = b.x - a.x
            let dy = b.y - a.y
            let lenSq = dx * dx + dy * dy
            var t: Float = lenSq > 1e-6 ? ((px - a.x) * dx + (py - a.y) * dy) / lenSq : 0
            t = min(0.998, max(0.002, t))
            let cx = a.x + dx * t
            let cy = a.y + dy * t
            let d = hypot(px - cx, py - cy)
            if d < bestDist {
                bestDist = d
                best = BoundaryHit(x: cx, y: cy, edgeIndex: i, t: t, dist: d)
            }
        }
        return best
    }

    public static func segmentIntersect(
        _ ax: Float, _ ay: Float, _ bx: Float, _ by: Float,
        _ cx: Float, _ cy: Float, _ dx: Float, _ dy: Float
    ) -> SegIntersect? {
        let rX = bx - ax
        let rY = by - ay
        let sX = dx - cx
        let sY = dy - cy
        let denom = rX * sY - rY * sX
        if abs(denom) < 1e-6 { return nil }
        let qpX = cx - ax
        let qpY = cy - ay
        let t = (qpX * sY - qpY * sX) / denom
        let u = (qpX * rY - qpY * rX) / denom
        if t >= -1e-4 && t <= 1.0 + 1e-4 && u >= -1e-4 && u <= 1.0 + 1e-4 {
            let ct = min(1, max(0, t))
            let cu = min(1, max(0, u))
            return SegIntersect(t: ct, u: cu, x: ax + rX * ct, y: ay + rY * ct)
        }
        return nil
    }

    public static func crackSelfIntersects(
        _ ax: Float, _ ay: Float, _ bx: Float, _ by: Float,
        crackPts: [PolyPt]
    ) -> Bool {
        guard crackPts.count >= 3 else { return false }
        let lastSegEnd = crackPts.count - 2
        for i in 0..<lastSegEnd {
            let p1 = crackPts[i]
            let p2 = crackPts[i + 1]
            if segmentIntersect(ax, ay, bx, by, p1.x, p1.y, p2.x, p2.y) != nil {
                return true
            }
        }
        return false
    }

    public static func rayIntersectPolygon(
        _ ox: Float, _ oy: Float, _ dx: Float, _ dy: Float,
        _ poly: [PolyPt],
        ignoreEdgeIdx: Int = -1,
        minDist: Float = 0.4,
        rayLength: Float = 6000
    ) -> PolyRayHit? {
        var bestDist = Float.infinity
        var best: PolyRayHit?
        let fx = ox + dx * rayLength
        let fy = oy + dy * rayLength
        let n = poly.count
        for i in 0..<n {
            if i == ignoreEdgeIdx { continue }
            let a = poly[i]
            let b = poly[(i + 1) % n]
            guard let hit = segmentIntersect(ox, oy, fx, fy, a.x, a.y, b.x, b.y) else { continue }
            let d = hit.t * rayLength
            if d > minDist && d < bestDist {
                bestDist = d
                best = PolyRayHit(x: hit.x, y: hit.y, edgeIndex: i, u: hit.u, dist: d, t: hit.t)
            }
        }
        return best
    }

    public static func segmentIntersectPolygon(
        _ ax: Float, _ ay: Float, _ bx: Float, _ by: Float,
        _ poly: [PolyPt],
        ignoreEdgeIdx: Int = -1
    ) -> PolyRayHit? {
        var bestT = Float.infinity
        var best: PolyRayHit?
        let segLen = dist(ax, ay, bx, by)
        let n = poly.count
        for i in 0..<n {
            if i == ignoreEdgeIdx { continue }
            let c = poly[i]
            let d = poly[(i + 1) % n]
            guard let hit = segmentIntersect(ax, ay, bx, by, c.x, c.y, d.x, d.y) else { continue }
            if hit.t > 1e-4 && hit.t < bestT {
                bestT = hit.t
                best = PolyRayHit(x: hit.x, y: hit.y, edgeIndex: i, u: hit.u, dist: hit.t * segLen, t: hit.t)
            }
        }
        return best
    }

    public static func splitPolygonByCrack(
        poly: [PolyPt],
        entryEdge: Int,
        entryU: Float,
        exitEdge: Int,
        exitU: Float,
        crackPts: [PolyPt],
        tornFlags: [Bool]?
    ) -> ([PolyPt], [PolyPt])? {
        guard poly.count >= 3, crackPts.count >= 2 else { return nil }
        if entryEdge == exitEdge && abs(entryU - exitU) < 1e-3 { return nil }

        let n = poly.count
        let startPt = crackPts.first!
        let endPt = crackPts.last!
        let totalArea = max(1.0, abs(signedArea(poly)))

        func walkBoundary(fromEdge: Int, fromU: Float, toEdge: Int, toU: Float) -> [PolyPt] {
            var pts: [PolyPt] = []
            if fromEdge == toEdge {
                if fromU < toU {
                    return pts
                } else {
                    for step in 1...n {
                        let idx = (fromEdge + step) % n
                        pts.append(PolyPt(x: poly[idx].x, y: poly[idx].y, torn: poly[idx].torn))
                    }
                    return pts
                }
            }
            var idx = (fromEdge + 1) % n
            var guardCount = 0
            while guardCount <= n {
                guardCount += 1
                pts.append(PolyPt(x: poly[idx].x, y: poly[idx].y, torn: poly[idx].torn))
                if idx == toEdge { break }
                idx = (idx + 1) % n
            }
            return pts
        }

        var polyA: [PolyPt] = [PolyPt(x: startPt.x, y: startPt.y, torn: poly[entryEdge].torn)]
        polyA.append(contentsOf: walkBoundary(fromEdge: entryEdge, fromU: entryU, toEdge: exitEdge, toU: exitU))
        for i in stride(from: crackPts.count - 1, through: 1, by: -1) {
            let isTorn = tornFlags.flatMap { i - 1 < $0.count ? $0[i - 1] : true } ?? true
            polyA.append(PolyPt(x: crackPts[i].x, y: crackPts[i].y, torn: isTorn))
        }

        var polyB: [PolyPt] = [PolyPt(x: endPt.x, y: endPt.y, torn: poly[exitEdge].torn)]
        polyB.append(contentsOf: walkBoundary(fromEdge: exitEdge, fromU: exitU, toEdge: entryEdge, toU: entryU))
        for i in 0..<(crackPts.count - 1) {
            let isTorn = tornFlags.flatMap { i < $0.count ? $0[i] : true } ?? true
            polyB.append(PolyPt(x: crackPts[i].x, y: crackPts[i].y, torn: isTorn))
        }

        let cleanA = ensureCCW(cleanPolygon(polyA))
        let cleanB = ensureCCW(cleanPolygon(polyB))
        guard cleanA.count >= 3, cleanB.count >= 3 else { return nil }
        if abs(signedArea(cleanA)) < totalArea * 0.012 || abs(signedArea(cleanB)) < totalArea * 0.012 {
            return nil
        }
        return (cleanA, cleanB)
    }

    public static func hasSelfIntersection(_ poly: [PolyPt]) -> Bool {
        let n = poly.count
        guard n >= 4 else { return false }
        for i in 0..<n {
            let a = poly[i]
            let b = poly[(i + 1) % n]
            if i + 2 >= n { continue }
            for j in (i + 2)..<n {
                if i == 0 && j == n - 1 { continue }
                let c = poly[j]
                let d = poly[(j + 1) % n]
                if let hit = segmentIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y),
                   hit.t > 1e-3 && hit.t < 0.999 && hit.u > 1e-3 && hit.u < 0.999 {
                    return true
                }
            }
        }
        return false
    }

    public static func bakeSlitIntoPolygon(
        poly: [PolyPt],
        entryEdge: Int,
        crackPts: [PolyPt],
        halfWidthPt: Float
    ) -> [PolyPt]? {
        let n = poly.count
        guard n >= 3, entryEdge >= 0, entryEdge < n, crackPts.count >= 3 else { return nil }
        let origArea = max(1.0, abs(signedArea(poly)))
        let halfW = min(3.2, max(0.7, halfWidthPt))

        var leftSide: [PolyPt] = []
        var rightSide: [PolyPt] = []
        leftSide.reserveCapacity(crackPts.count)
        rightSide.reserveCapacity(crackPts.count - 1)

        for i in 0..<crackPts.count {
            let p = crackPts[i]
            let prev = crackPts[max(0, i - 1)]
            let next = crackPts[min(crackPts.count - 1, i + 1)]
            var dx = next.x - prev.x
            var dy = next.y - prev.y
            let len = max(1e-3, hypot(dx, dy))
            dx /= len
            dy /= len
            let nx = -dy
            let ny = dx
            let taper = 1.0 - Float(i) / Float(crackPts.count - 1)
            let off = halfW * max(0.08, taper)

            if i == crackPts.count - 1 {
                leftSide.append(PolyPt(x: p.x, y: p.y, torn: true))
            } else {
                var lx = p.x + nx * off
                var ly = p.y + ny * off
                if i > 0 && !pointInPolygon(lx, ly, poly) {
                    lx = p.x + nx * off * 0.35
                    ly = p.y + ny * off * 0.35
                    if !pointInPolygon(lx, ly, poly) {
                        lx = p.x
                        ly = p.y
                    }
                }
                var rx = p.x - nx * off
                var ry = p.y - ny * off
                if i > 0 && !pointInPolygon(rx, ry, poly) {
                    rx = p.x - nx * off * 0.35
                    ry = p.y - ny * off * 0.35
                    if !pointInPolygon(rx, ry, poly) {
                        rx = p.x
                        ry = p.y
                    }
                }
                leftSide.append(PolyPt(x: lx, y: ly, torn: true))
                rightSide.append(PolyPt(x: rx, y: ry, torn: true))
            }
        }

        guard !rightSide.isEmpty, leftSide.count >= 2 else { return nil }
        let eA = poly[entryEdge]
        let eB = poly[(entryEdge + 1) % n]
        let edgeDirX = eB.x - eA.x
        let edgeDirY = eB.y - eA.y
        let dotR = (rightSide[0].x - eA.x) * edgeDirX + (rightSide[0].y - eA.y) * edgeDirY
        let dotL = (leftSide[0].x - eA.x) * edgeDirX + (leftSide[0].y - eA.y) * edgeDirY

        var slitSeq: [PolyPt] = []
        if dotR < dotL {
            slitSeq.append(contentsOf: rightSide)
            slitSeq.append(leftSide.last!)
            for i in stride(from: leftSide.count - 2, through: 0, by: -1) {
                slitSeq.append(leftSide[i])
            }
        } else {
            slitSeq.append(contentsOf: leftSide)
            for i in stride(from: rightSide.count - 1, through: 0, by: -1) {
                slitSeq.append(rightSide[i])
            }
        }
        if !slitSeq.isEmpty {
            slitSeq[slitSeq.count - 1].torn = poly[entryEdge].torn
        }

        var out: [PolyPt] = []
        for i in 0..<n {
            out.append(poly[i])
            if i == entryEdge {
                out.append(contentsOf: slitSeq)
            }
        }
        let cleaned = ensureCCW(cleanPolygon(out, minSegPt: 0.35))
        if cleaned.count < 4 || abs(signedArea(cleaned)) < origArea * 0.4 || hasSelfIntersection(cleaned) {
            return nil
        }
        return cleaned
    }

    private static func pointInTriangle(_ px: Float, _ py: Float, _ a: PolyPt, _ b: PolyPt, _ c: PolyPt) -> Bool {
        let c1 = cross(a.x, a.y, b.x, b.y, px, py)
        let c2 = cross(b.x, b.y, c.x, c.y, px, py)
        let c3 = cross(c.x, c.y, a.x, a.y, px, py)
        return c1 >= -1e-3 && c2 >= -1e-3 && c3 >= -1e-3
    }

    public static func triangulate(_ poly: [PolyPt]) -> [(Int, Int, Int)] {
        let n = poly.count
        if n < 3 { return [] }
        if n == 3 { return [(0, 1, 2)] }

        var indices = Array(0..<n)
        var tris: [(Int, Int, Int)] = []
        tris.reserveCapacity(n - 2)
        var guardCount = n * n + 50

        while indices.count > 3 && guardCount > 0 {
            guardCount -= 1
            var earFound = false
            let m = indices.count
            for i in 0..<m {
                let prevIdx = indices[(i - 1 + m) % m]
                let currIdx = indices[i]
                let nextIdx = indices[(i + 1) % m]
                let a = poly[prevIdx]
                let b = poly[currIdx]
                let c = poly[nextIdx]

                if cross(a.x, a.y, b.x, b.y, c.x, c.y) <= 1e-4 { continue }

                var hasInside = false
                for j in 0..<m {
                    let testIdx = indices[j]
                    if testIdx == prevIdx || testIdx == currIdx || testIdx == nextIdx { continue }
                    if pointInTriangle(poly[testIdx].x, poly[testIdx].y, a, b, c) {
                        hasInside = true
                        break
                    }
                }
                if !hasInside {
                    tris.append((prevIdx, currIdx, nextIdx))
                    indices.remove(at: i)
                    earFound = true
                    break
                }
            }
            if !earFound {
                var bestI = 0
                var maxCr: Float = -.infinity
                for i in 0..<m {
                    let a = poly[indices[(i - 1 + m) % m]]
                    let b = poly[indices[i]]
                    let c = poly[indices[(i + 1) % m]]
                    let cr = cross(a.x, a.y, b.x, b.y, c.x, c.y)
                    if cr > maxCr {
                        maxCr = cr
                        bestI = i
                    }
                }
                let prevIdx = indices[(bestI - 1 + m) % m]
                let currIdx = indices[bestI]
                let nextIdx = indices[(bestI + 1) % m]
                tris.append((prevIdx, currIdx, nextIdx))
                indices.remove(at: bestI)
            }
        }
        if indices.count == 3 {
            tris.append((indices[0], indices[1], indices[2]))
        }
        return tris
    }

    public static func subdivideMesh(
        _ poly: [PolyPt],
        maxEdgeLen: Float,
        maxPasses: Int = 3,
        maxTris: Int = 640
    ) -> SubMesh2D {
        var verts = poly
        var tris = triangulate(poly)
        if tris.isEmpty { return SubMesh2D(verts: verts, tris: []) }

        for _ in 0..<maxPasses {
            if tris.count >= maxTris { break }
            var edgeMid: [UInt64: Int] = [:]
            func getMid(_ i: Int, _ j: Int) -> Int {
                let lo = UInt64(min(i, j))
                let hi = UInt64(max(i, j))
                let key = (lo << 32) | hi
                if let cached = edgeMid[key] { return cached }
                let a = verts[i]
                let b = verts[j]
                if dist(a.x, a.y, b.x, b.y) <= maxEdgeLen { return -1 }
                let idx = verts.count
                verts.append(PolyPt(x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, torn: false))
                edgeMid[key] = idx
                return idx
            }

            var nextTris: [(Int, Int, Int)] = []
            nextTris.reserveCapacity(tris.count * 2)
            var anySplit = false
            for (a, b, c) in tris {
                let mab = getMid(a, b)
                let mbc = getMid(b, c)
                let mca = getMid(c, a)
                let count = (mab != -1 ? 1 : 0) + (mbc != -1 ? 1 : 0) + (mca != -1 ? 1 : 0)
                switch count {
                case 0:
                    nextTris.append((a, b, c))
                case 3:
                    anySplit = true
                    nextTris.append((a, mab, mca))
                    nextTris.append((mab, b, mbc))
                    nextTris.append((mca, mbc, c))
                    nextTris.append((mab, mbc, mca))
                case 1:
                    anySplit = true
                    if mab != -1 {
                        nextTris.append((a, mab, c))
                        nextTris.append((mab, b, c))
                    } else if mbc != -1 {
                        nextTris.append((a, b, mbc))
                        nextTris.append((a, mbc, c))
                    } else {
                        nextTris.append((a, b, mca))
                        nextTris.append((mca, b, c))
                    }
                default:
                    anySplit = true
                    if mab == -1 {
                        nextTris.append((a, b, mbc))
                        nextTris.append((a, mbc, mca))
                        nextTris.append((mca, mbc, c))
                    } else if mbc == -1 {
                        nextTris.append((a, mab, mca))
                        nextTris.append((mab, b, c))
                        nextTris.append((mab, c, mca))
                    } else {
                        nextTris.append((a, mab, c))
                        nextTris.append((mab, b, mbc))
                        nextTris.append((mab, mbc, c))
                    }
                }
            }
            tris = nextTris
            if !anySplit { break }
        }
        return SubMesh2D(verts: verts, tris: tris)
    }
}
