package com.personalassistant.konbini.tactile

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Real-world 3D curved paper tearing & bending mesh solver.
 *
 * Models a thermal receipt hanging from a horizontal serrated cutter bar at y = 0:
 * - Un-torn top vertices (v == 0, s >= ripFraction) stay strictly pinned at (u*W, 0, 0) with zero gap.
 * - Already-torn top vertices (v == 0, s < ripFraction) peel smoothly off the cutter along a natural curve.
 * - Interior & bottom vertices deform continuously based on:
 *   1. Exact finger grab position (grabU, grabV)
 *   2. Full 2D drag vector (dragX, dragY) — sideways, downward, or upward curl
 *   3. Conical bend lines radiating from the active tear vertex (ripFraction, 0)
 *   4. Paper inextensibility foreshortening so it bends like crisp paper, never stretches like rubber
 *   5. True 3D perspective projection & physically computed surface normal lighting
 */
data class PaperMeshResult(
    val cols: Int,
    val rows: Int,
    /** Screen-space (x, y) pairs for drawBitmapMesh: length = (cols+1)*(rows+1)*2 */
    val verts: FloatArray,
    /** ARGB per-vertex lighting tint for drawBitmapMesh: length = (cols+1)*(rows+1) */
    val colors: IntArray,
    /** Projected shadow (x, y) pairs displaced downward/sideways by vertex Z height */
    val shadowVerts: FloatArray,
    /** Normalized rip progress along the top cutter bar [0f, 1f] */
    val ripFraction: Float,
    /** True when tearing left -> right; false when tearing right -> left */
    val tearFromLeft: Boolean,
    /** Overall bend energy [0f, 1f] used for shadow opacity & dust intensity */
    val bendEnergy: Float,
    /** Screen X of the active tear tip along y = 0 */
    val tearTipX: Float
)

object PaperMeshSolver {

    /**
     * Resolves tear progress [0, 1] given 2D finger drag and grab height [0..1].
     * Grabbing high near the cutter rips with minimal slack; grabbing low curls the paper first
     * before tension reaches the top perforation.
     */
    fun computeRipFraction(
        dragX: Float,
        dragY: Float,
        grabV: Float,
        widthPx: Float,
        detached: Boolean
    ): Float {
        if (detached) return 1f
        val safeW = max(widthPx, 200f)
        val clampedV = grabV.coerceIn(0f, 1f)
        // Sideways + downward drag drives perforation tearing; upward drag mostly curls the paper
        val downwardContrib = max(0f, dragY) * 0.72f
        val effectivePull = hypot(dragX, downwardContrib)
        // Lower grab means more paper slack bends before the top seam begins unzipping
        val slackPx = safeW * (0.04f + 0.14f * clampedV)
        val tearSpanPx = safeW * (0.36f + 0.12f * clampedV)
        return ((effectivePull - slackPx) / tearSpanPx).coerceIn(0f, 1f)
    }

    /**
     * Determines whether the tear unzips from left->right (true) or right->left (false).
     */
    fun resolveTearFromLeft(dragX: Float, grabU: Float): Boolean {
        return when {
            dragX > 6f -> true
            dragX < -6f -> false
            else -> grabU < 0.5f
        }
    }

    /**
     * Solves a full (cols+1) x (rows+1) 3D curved paper mesh with perspective projection
     * and physically computed Lambertian + warm-lamp specular per-vertex shading.
     */
    fun solveMesh(
        widthPx: Float,
        heightPx: Float,
        grabU: Float,
        grabV: Float,
        dragX: Float,
        dragY: Float,
        tearFromLeft: Boolean,
        detached: Boolean,
        detachProgress: Float = 0f,
        cols: Int = 20,
        rows: Int = 28
    ): PaperMeshResult {
        val w = max(widthPx, 120f)
        val h = max(heightPx, 160f)
        val gU = grabU.coerceIn(0.05f, 0.95f)
        val gV = grabV.coerceIn(0.05f, 0.95f)
        val dir = if (tearFromLeft) 1f else -1f

        val rip = computeRipFraction(dragX, dragY, gV, w, detached)
        val dProg = detachProgress.coerceIn(0f, 1f)
        val clampedFactor = if (detached) (1f - (dProg * 3.5f).coerceIn(0f, 1f)) else 1f

        val pullMag = hypot(dragX, dragY)
        val pullNorm = (pullMag / (w * 0.62f)).coerceIn(0f, 1.6f)
        val bendEnergy = if (detached) {
            (0.95f - dProg * 0.25f).coerceIn(0.2f, 1f)
        } else {
            (1f - (1f - pullNorm.coerceIn(0f, 1f)).pow(1.45f))
        }

        // Upward drag (dragY < 0) strongly curls the lower paper up toward viewer;
        // Downward drag (dragY > 0) pulls the torn lobe into a taut diagonal ribbon arch.
        val upwardNorm = (-dragY / (h * 0.45f)).coerceIn(0f, 1.3f)
        val downwardNorm = (dragY / (h * 0.55f)).coerceIn(0f, 1.3f)
        val sidewaysNorm = (abs(dragX) / (w * 0.52f)).coerceIn(0f, 1.5f)
        // Corner/edge grab creates tighter localized curl; middle grab creates broad gentle arch
        val edgeProximity = max(abs(gU - 0.5f) * 2f, abs(gV - 0.5f) * 2f).coerceIn(0f, 1f)

        val countX = cols + 1
        val countY = rows + 1
        val totalVerts = countX * countY
        val px3 = FloatArray(totalVerts)
        val py3 = FloatArray(totalVerts)
        val pz3 = FloatArray(totalVerts)

        val aspect = w / h

        // Step 1: Compute 3D paper surface P(u, v) = (X, Y, Z)
        for (j in 0..rows) {
            val v = j.toFloat() / rows
            for (i in 0..cols) {
                val u = i.toFloat() / cols
                val idx = j * countX + i

                // s = horizontal distance from the ripping edge (0 = ripping edge, 1 = hinge edge)
                val s = if (tearFromLeft) u else (1f - u)

                // Exact distance to the still-clamped top cutter bar segment [rip .. 1] at v = 0
                val clampedDist = if (s >= rip) {
                    v
                } else {
                    val ds = (rip - s) * aspect
                    hypot(ds, v)
                }

                // Smooth mobility: strictly 0.0 along the un-torn top cutter segment!
                val rawMob = (clampedDist / 0.88f).coerceIn(0f, 1f)
                val attachedMob = rawMob * rawMob * (3f - 2f * rawMob) // cubic smoothstep
                // When detached, entire sheet smoothly transitions to full freedom
                val mob = attachedMob * clampedFactor + (1f - clampedFactor)

                // Smooth Gaussian influence centered on user's exact grab point (gU, gV)
                val duGrab = (u - gU) * aspect
                val dvGrab = (v - gV)
                val grabGauss = exp(-(duGrab * duGrab + dvGrab * dvGrab) / (0.28f + 0.18f * (1f - edgeProximity)))

                // How far this vertex is inside the already-ripped lobe (0 in un-torn zone, >0 in ripped zone)
                val tornDepth = max(0f, rip - s)
                val tornMask = if (rip > 0.001f) (tornDepth / max(0.22f, rip)).coerceIn(0f, 1f) else 0f

                // Diagonal conical bend coordinate radiating from active tear tip (rip, 0)
                val coneAngle = if (clampedDist > 0.001f) {
                    val dxTip = (rip - s) * aspect
                    ((dxTip / clampedDist) * 0.5f + 0.5f).coerceIn(0f, 1f)
                } else {
                    0f
                }

                // ---- OUT-OF-PLANE 3D CURL (Z > 0 lifts toward viewer) ----
                // 1) Conical tear-lobe arch: torn section curls smoothly out from the diagonal crease
                val coneArch = sin(coneAngle * PI.toFloat()).coerceAtLeast(0f).pow(1.1f) *
                    (0.32f + 0.68f * tornMask) * sidewaysNorm * w * 0.24f

                // 2) Finger-grab localized cup/curl (tighter near corners, softer near center)
                val grabLift = grabGauss * (0.55f + 0.65f * edgeProximity) * pullNorm * w * 0.21f

                // 3) Upward-pull page curl: lifting bottom curls the lower edge up & forward toward viewer
                val upCurl = upwardNorm * v.pow(1.45f) * (0.45f + 0.75f * grabGauss) * w * 0.42f

                // 4) Thermal roll subtle bottom curl + edge flutter wave
                val rollMemory = bendEnergy * v.pow(2.1f) * (1f - s * 0.45f) * w * 0.085f

                // 5) Traveling flutter ripple once detached and falling free
                val detachWave = if (detached) {
                    sin((v * 4.2f + s * 2.5f - dProg * 7.5f)) * w * 0.09f * (1f - dProg * 0.4f)
                } else {
                    0f
                }

                val rawZ = (coneArch + grabLift + upCurl + rollMemory + detachWave) * mob
                // Clamp Z safely below camera plane so perspective stays organic
                val z = rawZ.coerceIn(-w * 0.18f, w * 0.56f)

                // ---- INEXTENSIBLE FORESHORTENING ----
                // Paper doesn't stretch: curving out by Z pulls the outer edge slightly inward toward the hinge
                val localBendRatio = (z / max(w * 0.65f, 1f)).coerceIn(0f, 0.85f)
                val foreshortenX = -dir * (1f - cos(localBendRatio * 1.15f)) * w * 0.18f * (1f - s) * mob
                val foreshortenY = -(1f - cos(upwardNorm.coerceIn(0f, 1f) * v * 1.1f)) * h * 0.22f * mob

                // ---- HORIZONTAL & VERTICAL DISPLACEMENT ----
                // Sideways swing increases with distance from hinge and is strongest near grabV
                val verticalLeverage = 0.35f + 0.65f * (1f - abs(v - gV) * 0.72f)
                val swingWeight = (0.34f + 0.44f * (1f - s) + 0.22f * v) * verticalLeverage
                val dx = dragX * mob * (swingWeight * 0.68f + grabGauss * 0.28f) + foreshortenX

                // Natural V-shaped tear peel gap along the ripped top seam + diagonal gravity swing + 2D dragY
                val peelCrackDrop = tornDepth.pow(1.22f) * w * (0.44f + 0.28f * downwardNorm) * (1f - 0.28f * v)
                val swingArcDrop = sidewaysNorm * (1f - s).pow(1.22f) * h * (0.08f + 0.09f * gV) * mob
                val dragYOffset = if (dragY >= 0f) {
                    dragY * mob * (0.40f + 0.42f * grabGauss + 0.18f * (1f - s))
                } else {
                    // Pulling upward lifts the bottom/grabbed region smoothly while curving it forward
                    dragY * mob * (0.18f + 0.68f * v * (0.35f + 0.65f * grabGauss))
                }
                val detachFall = if (detached) {
                    dProg * dProg * h * 0.34f + dProg * dir * (1f - s) * h * 0.08f
                } else {
                    0f
                }

                val dy = (peelCrackDrop + swingArcDrop + dragYOffset + foreshortenY + detachFall) *
                    (if (detached) 1f else if (clampedDist <= 0.0001f) 0f else 1f)

                // Guarantee exact zero displacement on the un-torn cutter segment
                if (!detached && j == 0 && s >= rip) {
                    px3[idx] = u * w
                    py3[idx] = 0f
                    pz3[idx] = 0f
                } else {
                    px3[idx] = u * w + dx
                    py3[idx] = v * h + dy
                    pz3[idx] = z
                }
            }
        }

        // Step 2: Perspective projection + per-vertex 3D surface normal lighting + projected drop shadow
        val verts = FloatArray(totalVerts * 2)
        val shadowVerts = FloatArray(totalVerts * 2)
        val colors = IntArray(totalVerts)

        val focal = w * 2.45f
        val cx = w * 0.5f
        val cy = h * 0.12f

        // Warm convenience-store overhead lamp vector (angled so curved bends show rich 3D shading)
        val lx = -0.34f * dir
        val ly = -0.52f
        val lz = 0.78f
        val lLen = sqrt(lx * lx + ly * ly + lz * lz)
        val nLx = lx / lLen
        val nLy = ly / lLen
        val nLz = lz / lLen

        // Halfway vector for subtle thermal-paper satin specular highlight (V = (0, 0, 1))
        val hx = nLx
        val hy = nLy
        val hz = nLz + 1f
        val hLen = sqrt(hx * hx + hy * hy + hz * hz)
        val nHx = hx / hLen
        val nHy = hy / hLen
        val nHz = hz / hLen

        for (j in 0..rows) {
            val jPrev = max(0, j - 1)
            val jNext = min(rows, j + 1)
            for (i in 0..cols) {
                val iPrev = max(0, i - 1)
                val iNext = min(cols, i + 1)
                val idx = j * countX + i

                val x = px3[idx]
                val y = py3[idx]
                val z = pz3[idx]

                // Perspective projection
                val scale = focal / max(focal * 0.38f, focal - z)
                val sx = cx + (x - cx) * scale
                var sy = cy + (y - cy) * scale
                // Keep torn top edge from clipping upward into the solid metal cutter bar during normal pull
                if (!detached && j == 0 && dragY >= 0f && sy < 0f) {
                    sy = 0f
                }
                verts[idx * 2] = sx
                verts[idx * 2 + 1] = sy

                // Projected soft drop shadow offset proportional to local Z elevation above counter
                val zElev = max(0f, z)
                shadowVerts[idx * 2] = sx + dir * (zElev * 0.22f + 2f * bendEnergy)
                shadowVerts[idx * 2 + 1] = sy + zElev * 0.34f + 5f * bendEnergy

                // Surface tangents for true 3D normal
                val idxL = j * countX + iPrev
                val idxR = j * countX + iNext
                val idxU = jPrev * countX + i
                val idxD = jNext * countX + i

                val tux = px3[idxR] - px3[idxL]
                val tuy = py3[idxR] - py3[idxL]
                val tuz = pz3[idxR] - pz3[idxL]

                val tvx = px3[idxD] - px3[idxU]
                val tvy = py3[idxD] - py3[idxU]
                val tvz = pz3[idxD] - pz3[idxU]

                // Cross product Tu x Tv (flip sign so flat screen-space normal points +Z toward viewer)
                // In screen coords: Tu = (+dx, 0, 0), Tv = (0, +dy, 0) => Tu x Tv = (0, 0, +dx*dy) -> +Z!
                var nx = tuy * tvz - tuz * tvy
                var ny = tuz * tvx - tux * tvz
                var nz = tux * tvy - tuy * tvx
                val nLen = sqrt(nx * nx + ny * ny + nz * nz).coerceAtLeast(0.0001f)
                nx /= nLen
                ny /= nLen
                nz /= nLen

                val dotNL = (nx * nLx + ny * nLy + nz * nLz).coerceIn(0f, 1f)
                val dotNH = (nx * nHx + ny * nHy + nz * nHz).coerceIn(0f, 1f)
                val spec = dotNH.pow(10f) * 0.20f * bendEnergy

                // Subtle darkening right inside the high-tension concave bend valley near tear tip
                val u = i.toFloat() / cols
                val v = j.toFloat() / rows
                val s = if (tearFromLeft) u else (1f - u)
                val tipDist = hypot((s - rip) * aspect, v)
                val creaseShadow = exp(-(tipDist * tipDist) / 0.055f) * 0.16f * bendEnergy

                // Sculptural warm paper shading multiplied onto bitmap texture by drawBitmapMesh
                val shaded = (0.56f + 0.48f * dotNL - creaseShadow + spec).coerceIn(0.48f, 1.08f)
                val finalFactor = 1f * (1f - bendEnergy) + shaded * bendEnergy

                val rCh = (finalFactor * 255f).toInt().coerceIn(118, 255)
                val gCh = ((finalFactor * 0.990f) * 255f).toInt().coerceIn(115, 255)
                val bCh = ((finalFactor * 0.970f) * 255f).toInt().coerceIn(110, 255)
                colors[idx] = (0xFF shl 24) or (rCh shl 16) or (gCh shl 8) or bCh
            }
        }

        val tearTipX = if (tearFromLeft) (rip * w) else ((1f - rip) * w)
        return PaperMeshResult(
            cols = cols,
            rows = rows,
            verts = verts,
            colors = colors,
            shadowVerts = shadowVerts,
            ripFraction = rip,
            tearFromLeft = tearFromLeft,
            bendEnergy = bendEnergy,
            tearTipX = tearTipX
        )
    }
}
