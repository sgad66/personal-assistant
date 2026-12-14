package com.personalassistant.konbini.tactile

import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * 2D vertex of a tearable paper polygon in receipt-local coordinates [0..W, 0..H].
 * [torn] indicates whether the outgoing edge (this vertex -> next vertex) is a freshly
 * torn fibrous paper edge (true) or an original machine-cut / un-torn edge (false).
 */
data class PolyPt(
    val x: Float,
    val y: Float,
    val torn: Boolean = false
)

data class BoundaryHit(
    val x: Float,
    val y: Float,
    val edgeIndex: Int,
    val t: Float,
    val dist: Float
)

data class SegIntersect(
    val t: Float,
    val u: Float,
    val x: Float,
    val y: Float
)

data class PolyRayHit(
    val x: Float,
    val y: Float,
    val edgeIndex: Int,
    val u: Float,
    val dist: Float,
    val t: Float = 0f
)

data class SubMesh2D(
    val verts: List<PolyPt>,
    val tris: List<IntArray>
)

object PaperTearGeom2D {

    fun dist(ax: Float, ay: Float, bx: Float, by: Float): Float = hypot(ax - bx, ay - by)

    fun cross(ox: Float, oy: Float, ax: Float, ay: Float, bx: Float, by: Float): Float =
        (ax - ox) * (by - oy) - (ay - oy) * (bx - ox)

    fun signedArea(poly: List<PolyPt>): Float {
        if (poly.size < 3) return 0f
        var area = 0f
        val n = poly.size
        for (i in 0 until n) {
            val a = poly[i]
            val b = poly[(i + 1) % n]
            area += a.x * b.y - b.x * a.y
        }
        return area * 0.5f
    }

    /** Exact Shoelace area-weighted centroid (immune to dense crack vertex clustering). */
    fun areaCentroid(poly: List<PolyPt>): Pair<Float, Float> {
        if (poly.isEmpty()) return 0f to 0f
        var twiceArea = 0f
        var cx = 0f
        var cy = 0f
        val n = poly.size
        for (i in 0 until n) {
            val a = poly[i]
            val b = poly[(i + 1) % n]
            val crossVal = a.x * b.y - b.x * a.y
            twiceArea += crossVal
            cx += (a.x + b.x) * crossVal
            cy += (a.y + b.y) * crossVal
        }
        if (abs(twiceArea) < 1e-3f) {
            var sx = 0f
            var sy = 0f
            for (p in poly) {
                sx += p.x
                sy += p.y
            }
            return (sx / n) to (sy / n)
        }
        val factor = 1f / (3f * twiceArea)
        return (cx * factor) to (cy * factor)
    }

    /**
     * Ensures positive signed area in screen Y-down coordinates (equivalently CCW in math XY),
     * while accurately preserving per-edge `torn` flags when reversing vertex order.
     */
    fun ensureCCW(poly: List<PolyPt>): List<PolyPt> {
        if (poly.size < 3) return poly
        if (signedArea(poly) >= 0f) return poly
        val n = poly.size
        val rev = ArrayList<PolyPt>(n)
        for (i in 0 until n) {
            val idx = n - 1 - i
            val prevEdgeIdx = (idx - 1 + n) % n
            rev.add(PolyPt(poly[idx].x, poly[idx].y, poly[prevEdgeIdx].torn))
        }
        return rev
    }

    fun cleanPolygon(poly: List<PolyPt>, minSegPx: Float = 0.75f): List<PolyPt> {
        if (poly.size < 3) return poly
        val out = ArrayList<PolyPt>(poly.size)
        for (p in poly) {
            val prev = out.lastOrNull()
            if (prev == null || dist(p.x, p.y, prev.x, prev.y) > minSegPx) {
                out.add(p)
            }
        }
        while (out.size > 2 && dist(out.first().x, out.first().y, out.last().x, out.last().y) <= minSegPx) {
            // Preserve outgoing torn flag from removed seam if needed
            val dropped = out.removeAt(out.lastIndex)
            if (out.isNotEmpty() && dropped.torn && !out.last().torn) {
                val last = out.last()
                out[out.lastIndex] = last.copy(torn = true)
            }
        }
        return out
    }

    fun pointInPolygon(px: Float, py: Float, poly: List<PolyPt>): Boolean {
        var inside = false
        val n = poly.size
        var j = n - 1
        for (i in 0 until n) {
            val xi = poly[i].x
            val yi = poly[i].y
            val xj = poly[j].x
            val yj = poly[j].y
            val intersect = ((yi > py) != (yj > py)) &&
                (px < (xj - xi) * (py - yi) / (yj - yi + 1e-6f) + xi)
            if (intersect) inside = !inside
            j = i
        }
        return inside
    }

    fun closestPointOnBoundary(px: Float, py: Float, poly: List<PolyPt>): BoundaryHit? {
        if (poly.size < 2) return null
        var bestDist = Float.POSITIVE_INFINITY
        var best: BoundaryHit? = null
        val n = poly.size
        for (i in 0 until n) {
            val a = poly[i]
            val b = poly[(i + 1) % n]
            val dx = b.x - a.x
            val dy = b.y - a.y
            val lenSq = dx * dx + dy * dy
            var t = if (lenSq > 1e-6f) ((px - a.x) * dx + (py - a.y) * dy) / lenSq else 0f
            t = t.coerceIn(0.002f, 0.998f)
            val cx = a.x + dx * t
            val cy = a.y + dy * t
            val d = hypot(px - cx, py - cy)
            if (d < bestDist) {
                bestDist = d
                best = BoundaryHit(cx, cy, i, t, d)
            }
        }
        return best
    }

    fun segmentIntersect(
        ax: Float, ay: Float, bx: Float, by: Float,
        cx: Float, cy: Float, dx: Float, dy: Float
    ): SegIntersect? {
        val rX = bx - ax
        val rY = by - ay
        val sX = dx - cx
        val sY = dy - cy
        val denom = rX * sY - rY * sX
        if (abs(denom) < 1e-6f) return null
        val qpX = cx - ax
        val qpY = cy - ay
        val t = (qpX * sY - qpY * sX) / denom
        val u = (qpX * rY - qpY * rX) / denom
        if (t in -1e-4f..(1f + 1e-4f) && u in -1e-4f..(1f + 1e-4f)) {
            val ct = t.coerceIn(0f, 1f)
            val cu = u.coerceIn(0f, 1f)
            return SegIntersect(ct, cu, ax + rX * ct, ay + rY * ct)
        }
        return null
    }

    /** Checks if candidate segment (ax,ay)->(bx,by) hits any earlier crack segment [0 .. crackPts.size - 3]. */
    fun crackSelfIntersects(
        ax: Float, ay: Float, bx: Float, by: Float,
        crackPts: List<PolyPt>
    ): Boolean {
        if (crackPts.size < 3) return false
        val lastSegEnd = crackPts.size - 2
        for (i in 0 until lastSegEnd) {
            val p1 = crackPts[i]
            val p2 = crackPts[i + 1]
            if (segmentIntersect(ax, ay, bx, by, p1.x, p1.y, p2.x, p2.y) != null) {
                return true
            }
        }
        return false
    }

    fun rayIntersectPolygon(
        ox: Float, oy: Float, dx: Float, dy: Float,
        poly: List<PolyPt>,
        ignoreEdgeIdx: Int = -1,
        minDist: Float = 0.5f,
        rayLength: Float = 10000f
    ): PolyRayHit? {
        var bestDist = Float.POSITIVE_INFINITY
        var best: PolyRayHit? = null
        val fx = ox + dx * rayLength
        val fy = oy + dy * rayLength
        val n = poly.size
        for (i in 0 until n) {
            if (i == ignoreEdgeIdx) continue
            val a = poly[i]
            val b = poly[(i + 1) % n]
            val hit = segmentIntersect(ox, oy, fx, fy, a.x, a.y, b.x, b.y) ?: continue
            val dist = hit.t * rayLength
            if (dist > minDist && dist < bestDist) {
                bestDist = dist
                best = PolyRayHit(hit.x, hit.y, i, hit.u, dist, hit.t)
            }
        }
        return best
    }

    fun segmentIntersectPolygon(
        ax: Float, ay: Float, bx: Float, by: Float,
        poly: List<PolyPt>,
        ignoreEdgeIdx: Int = -1
    ): PolyRayHit? {
        var bestT = Float.POSITIVE_INFINITY
        var best: PolyRayHit? = null
        val segLen = dist(ax, ay, bx, by)
        val n = poly.size
        for (i in 0 until n) {
            if (i == ignoreEdgeIdx) continue
            val c = poly[i]
            val d = poly[(i + 1) % n]
            val hit = segmentIntersect(ax, ay, bx, by, c.x, c.y, d.x, d.y) ?: continue
            if (hit.t > 1e-4f && hit.t < bestT) {
                bestT = hit.t
                best = PolyRayHit(hit.x, hit.y, i, hit.u, hit.t * segLen, hit.t)
            }
        }
        return best
    }

    /**
     * Exact simple polygon splitting along crack polyline (entryEdge -> exitEdge).
     * Fixes HTML Bug #1: safely handles same-edge cuts, rejects degenerate zero-area halves,
     * and preserves exact edge `torn` flags cleanly on both halves.
     */
    fun splitPolygonByCrack(
        poly: List<PolyPt>,
        entryEdge: Int,
        entryU: Float,
        exitEdge: Int,
        exitU: Float,
        crackPts: List<PolyPt>,
        tornFlags: BooleanArray?
    ): Pair<List<PolyPt>, List<PolyPt>>? {
        if (poly.size < 3 || crackPts.size < 2) return null
        if (entryEdge == exitEdge && abs(entryU - exitU) < 1e-3f) return null

        val n = poly.size
        val startPt = crackPts.first()
        val endPt = crackPts.last()
        val totalArea = abs(signedArea(poly)).coerceAtLeast(1f)

        fun walkBoundary(fromEdge: Int, fromU: Float, toEdge: Int, toU: Float): List<PolyPt> {
            val pts = ArrayList<PolyPt>()
            if (fromEdge == toEdge) {
                if (fromU < toU) {
                    return pts
                } else {
                    for (step in 1..n) {
                        val idx = (fromEdge + step) % n
                        pts.add(PolyPt(poly[idx].x, poly[idx].y, poly[idx].torn))
                    }
                    return pts
                }
            }
            var idx = (fromEdge + 1) % n
            var guard = 0
            while (guard++ <= n) {
                pts.add(PolyPt(poly[idx].x, poly[idx].y, poly[idx].torn))
                if (idx == toEdge) break
                idx = (idx + 1) % n
            }
            return pts
        }

        // Poly A: startPt -> boundary to exitEdge -> endPt -> reverse crack -> startPt
        val polyA = ArrayList<PolyPt>()
        polyA.add(PolyPt(startPt.x, startPt.y, poly[entryEdge].torn))
        polyA.addAll(walkBoundary(entryEdge, entryU, exitEdge, exitU))
        for (i in crackPts.size - 1 downTo 1) {
            val isTorn = tornFlags?.getOrNull(i - 1) ?: true
            polyA.add(PolyPt(crackPts[i].x, crackPts[i].y, isTorn))
        }

        // Poly B: endPt -> boundary to entryEdge -> startPt -> forward crack -> endPt
        val polyB = ArrayList<PolyPt>()
        polyB.add(PolyPt(endPt.x, endPt.y, poly[exitEdge].torn))
        polyB.addAll(walkBoundary(exitEdge, exitU, entryEdge, entryU))
        for (i in 0 until crackPts.size - 1) {
            val isTorn = tornFlags?.getOrNull(i) ?: true
            polyB.add(PolyPt(crackPts[i].x, crackPts[i].y, isTorn))
        }

        val cleanA = ensureCCW(cleanPolygon(polyA))
        val cleanB = ensureCCW(cleanPolygon(polyB))
        if (cleanA.size < 3 || cleanB.size < 3) return null
        if (abs(signedArea(cleanA)) < totalArea * 0.012f || abs(signedArea(cleanB)) < totalArea * 0.012f) {
            return null
        }
        return cleanA to cleanB
    }

    /**
     * Checks whether any non-adjacent polygon edges intersect each other.
     */
    fun hasSelfIntersection(poly: List<PolyPt>): Boolean {
        val n = poly.size
        if (n < 4) return false
        for (i in 0 until n) {
            val a = poly[i]
            val b = poly[(i + 1) % n]
            for (j in i + 2 until n) {
                if (i == 0 && j == n - 1) continue
                val c = poly[j]
                val d = poly[(j + 1) % n]
                val hit = segmentIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y)
                if (hit != null && hit.t > 1e-3f && hit.t < 0.999f && hit.u > 1e-3f && hit.u < 0.999f) {
                    return true
                }
            }
        }
        return false
    }

    /**
     * Bakes a partial tear slit into [poly] cleanly without creating exterior offsets or self-intersections
     * (fixes HTML Bug #5). Returns null if the slit would be too small or invalid.
     */
    fun bakeSlitIntoPolygon(
        poly: List<PolyPt>,
        entryEdge: Int,
        crackPts: List<PolyPt>,
        halfWidthPx: Float
    ): List<PolyPt>? {
        if (poly.size < 3 || entryEdge !in poly.indices || crackPts.size < 3) return null
        val n = poly.size
        val origArea = abs(signedArea(poly)).coerceAtLeast(1f)
        val halfW = halfWidthPx.coerceIn(1.2f, 6.0f)

        val leftSide = ArrayList<PolyPt>(crackPts.size)
        val rightSide = ArrayList<PolyPt>(crackPts.size - 1)

        for (i in crackPts.indices) {
            val p = crackPts[i]
            val prev = crackPts[max(0, i - 1)]
            val next = crackPts[min(crackPts.lastIndex, i + 1)]
            var dx = next.x - prev.x
            var dy = next.y - prev.y
            val len = hypot(dx, dy).coerceAtLeast(1e-3f)
            dx /= len
            dy /= len
            val nx = -dy
            val ny = dx
            val taper = 1f - i.toFloat() / (crackPts.size - 1)
            val off = halfW * max(0.08f, taper)

            if (i == crackPts.lastIndex) {
                leftSide.add(PolyPt(p.x, p.y, torn = true))
            } else {
                // Clamp each side point strictly inside polygon (shrink offset if near boundary)
                var lx = p.x + nx * off
                var ly = p.y + ny * off
                if (i > 0 && !pointInPolygon(lx, ly, poly)) {
                    lx = p.x + nx * off * 0.35f
                    ly = p.y + ny * off * 0.35f
                    if (!pointInPolygon(lx, ly, poly)) {
                        lx = p.x
                        ly = p.y
                    }
                }
                var rx = p.x - nx * off
                var ry = p.y - ny * off
                if (i > 0 && !pointInPolygon(rx, ry, poly)) {
                    rx = p.x - nx * off * 0.35f
                    ry = p.y - ny * off * 0.35f
                    if (!pointInPolygon(rx, ry, poly)) {
                        rx = p.x
                        ry = p.y
                    }
                }
                leftSide.add(PolyPt(lx, ly, torn = true))
                rightSide.add(PolyPt(rx, ry, torn = true))
            }
        }

        if (rightSide.isEmpty() || leftSide.size < 2) return null

        val eA = poly[entryEdge]
        val eB = poly[(entryEdge + 1) % n]
        val edgeDirX = eB.x - eA.x
        val edgeDirY = eB.y - eA.y
        val firstR = rightSide[0]
        val firstL = leftSide[0]
        val dotR = (firstR.x - eA.x) * edgeDirX + (firstR.y - eA.y) * edgeDirY
        val dotL = (firstL.x - eA.x) * edgeDirX + (firstL.y - eA.y) * edgeDirY

        val slitSeq = ArrayList<PolyPt>(leftSide.size + rightSide.size)
        if (dotR < dotL) {
            slitSeq.addAll(rightSide)
            slitSeq.add(leftSide.last())
            for (i in leftSide.size - 2 downTo 0) slitSeq.add(leftSide[i])
        } else {
            slitSeq.addAll(leftSide)
            for (i in rightSide.size - 1 downTo 0) slitSeq.add(rightSide[i])
        }
        if (slitSeq.isNotEmpty()) {
            slitSeq[slitSeq.lastIndex] = slitSeq.last().copy(torn = poly[entryEdge].torn)
        }

        val out = ArrayList<PolyPt>(n + slitSeq.size)
        for (i in 0 until n) {
            out.add(poly[i])
            if (i == entryEdge) {
                out.addAll(slitSeq)
            }
        }
        val cleaned = ensureCCW(cleanPolygon(out, minSegPx = 0.6f))
        if (cleaned.size < 4 || abs(signedArea(cleaned)) < origArea * 0.4f || hasSelfIntersection(cleaned)) {
            return null
        }
        return cleaned
    }

    private fun pointInTriangle(
        px: Float, py: Float,
        a: PolyPt, b: PolyPt, c: PolyPt
    ): Boolean {
        val c1 = cross(a.x, a.y, b.x, b.y, px, py)
        val c2 = cross(b.x, b.y, c.x, c.y, px, py)
        val c3 = cross(c.x, c.y, a.x, a.y, px, py)
        return c1 >= -1e-3f && c2 >= -1e-3f && c3 >= -1e-3f
    }

    /** Robust Ear Clipping triangulation for simple CCW polygons. */
    fun triangulate(poly: List<PolyPt>): List<IntArray> {
        val n = poly.size
        if (n < 3) return emptyList()
        if (n == 3) return listOf(intArrayOf(0, 1, 2))

        val indices = MutableList(n) { it }
        val tris = ArrayList<IntArray>(n - 2)
        var guard = n * n + 50

        while (indices.size > 3 && guard-- > 0) {
            var earFound = false
            val m = indices.size
            for (i in 0 until m) {
                val prevIdx = indices[(i - 1 + m) % m]
                val currIdx = indices[i]
                val nextIdx = indices[(i + 1) % m]
                val a = poly[prevIdx]
                val b = poly[currIdx]
                val c = poly[nextIdx]

                if (cross(a.x, a.y, b.x, b.y, c.x, c.y) <= 1e-4f) continue

                var hasInside = false
                for (j in 0 until m) {
                    val testIdx = indices[j]
                    if (testIdx == prevIdx || testIdx == currIdx || testIdx == nextIdx) continue
                    if (pointInTriangle(poly[testIdx].x, poly[testIdx].y, a, b, c)) {
                        hasInside = true
                        break
                    }
                }
                if (!hasInside) {
                    tris.add(intArrayOf(prevIdx, currIdx, nextIdx))
                    indices.removeAt(i)
                    earFound = true
                    break
                }
            }

            if (!earFound) {
                var bestI = 0
                var maxCr = Float.NEGATIVE_INFINITY
                for (i in 0 until m) {
                    val a = poly[indices[(i - 1 + m) % m]]
                    val b = poly[indices[i]]
                    val c = poly[indices[(i + 1) % m]]
                    val cr = cross(a.x, a.y, b.x, b.y, c.x, c.y)
                    if (cr > maxCr) {
                        maxCr = cr
                        bestI = i
                    }
                }
                val prevIdx = indices[(bestI - 1 + m) % m]
                val currIdx = indices[bestI]
                val nextIdx = indices[(bestI + 1) % m]
                tris.add(intArrayOf(prevIdx, currIdx, nextIdx))
                indices.removeAt(bestI)
            }
        }
        if (indices.size == 3) {
            tris.add(intArrayOf(indices[0], indices[1], indices[2]))
        }
        return tris
    }

    /**
     * Watertight edge-midpoint subdivision so curved 3D bending has zero T-junction cracks
     * and stays well within mobile frame budgets.
     */
    fun subdivideMesh(
        poly: List<PolyPt>,
        maxEdgeLen: Float,
        maxPasses: Int = 3,
        maxTris: Int = 640
    ): SubMesh2D {
        val verts = poly.mapTo(ArrayList(poly.size * 4)) { it.copy() }
        var tris = triangulate(poly)
        if (tris.isEmpty()) return SubMesh2D(verts, emptyList())

        for (pass in 0 until maxPasses) {
            if (tris.size >= maxTris) break
            val edgeMid = HashMap<Long, Int>()
            fun getMid(i: Int, j: Int): Int {
                val lo = min(i, j).toLong()
                val hi = max(i, j).toLong()
                val key = (lo shl 32) or hi
                edgeMid[key]?.let { return it }
                val a = verts[i]
                val b = verts[j]
                if (dist(a.x, a.y, b.x, b.y) <= maxEdgeLen) return -1
                val idx = verts.size
                verts.add(PolyPt((a.x + b.x) * 0.5f, (a.y + b.y) * 0.5f, false))
                edgeMid[key] = idx
                return idx
            }

            val nextTris = ArrayList<IntArray>(tris.size * 2)
            var anySplit = false
            for (t in tris) {
                val a = t[0]
                val b = t[1]
                val c = t[2]
                val mab = getMid(a, b)
                val mbc = getMid(b, c)
                val mca = getMid(c, a)
                val splitCount = (if (mab != -1) 1 else 0) +
                    (if (mbc != -1) 1 else 0) +
                    (if (mca != -1) 1 else 0)
                when (splitCount) {
                    0 -> nextTris.add(t)
                    3 -> {
                        anySplit = true
                        nextTris.add(intArrayOf(a, mab, mca))
                        nextTris.add(intArrayOf(mab, b, mbc))
                        nextTris.add(intArrayOf(mca, mbc, c))
                        nextTris.add(intArrayOf(mab, mbc, mca))
                    }
                    1 -> {
                        anySplit = true
                        when {
                            mab != -1 -> {
                                nextTris.add(intArrayOf(a, mab, c))
                                nextTris.add(intArrayOf(mab, b, c))
                            }
                            mbc != -1 -> {
                                nextTris.add(intArrayOf(a, b, mbc))
                                nextTris.add(intArrayOf(a, mbc, c))
                            }
                            else -> {
                                nextTris.add(intArrayOf(a, b, mca))
                                nextTris.add(intArrayOf(mca, b, c))
                            }
                        }
                    }
                    else -> {
                        anySplit = true
                        when {
                            mab == -1 -> {
                                nextTris.add(intArrayOf(a, b, mbc))
                                nextTris.add(intArrayOf(a, mbc, mca))
                                nextTris.add(intArrayOf(mca, mbc, c))
                            }
                            mbc == -1 -> {
                                nextTris.add(intArrayOf(a, mab, mca))
                                nextTris.add(intArrayOf(mab, b, c))
                                nextTris.add(intArrayOf(mab, c, mca))
                            }
                            else -> {
                                nextTris.add(intArrayOf(a, mab, c))
                                nextTris.add(intArrayOf(mab, b, mbc))
                                nextTris.add(intArrayOf(mab, mbc, c))
                            }
                        }
                    }
                }
            }
            tris = nextTris
            if (!anySplit) break
        }
        return SubMesh2D(verts, tris)
    }
}
