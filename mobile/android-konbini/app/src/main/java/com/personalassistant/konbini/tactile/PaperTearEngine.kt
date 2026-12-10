package com.personalassistant.konbini.tactile

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

data class PaperDustParticle(
    var x: Float,
    var y: Float,
    var z: Float,
    var vx: Float,
    var vy: Float,
    var vz: Float,
    var life: Float,
    val decay: Float
)

data class RenderTriangle(
    val x0: Float, val y0: Float, val u0: Float, val v0: Float, val c0: Int,
    val x1: Float, val y1: Float, val u1: Float, val v1: Float, val c1: Int,
    val x2: Float, val y2: Float, val u2: Float, val v2: Float, val c2: Int,
    val sx0: Float, val sy0: Float,
    val sx1: Float, val sy1: Float,
    val sx2: Float, val sy2: Float,
    val avgZ: Float,
    val isFront: Boolean
)

data class PulpTriangle(
    val x0: Float, val y0: Float, val c0: Int,
    val x1: Float, val y1: Float, val c1: Int,
    val x2: Float, val y2: Float, val c2: Int,
    val avgZ: Float
)

data class TearRenderFrame(
    val paperTris: List<RenderTriangle>,
    val pulpTris: List<PulpTriangle>,
    val dustParticles: List<PaperDustParticle>,
    val hasActiveTear: Boolean,
    val isSplitComplete: Boolean,
    val isFinished: Boolean,
    val ripProgress: Float,
    val shadowAlpha: Float,
    val globalFade: Float
)

/**
 * Real-world 3D polygon-fracture and inextensible cylindrical-peel paper engine.
 * Fixes HTML reference bugs:
 *  #1 Safe crack-step self-intersection prevention & same-edge splitting.
 *  #2 Zero phantom separation gap ahead of crackTip along the un-torn continuation ray.
 *  #3 Area-weighted Shoelace centroid + chord-stable side locking (never flips halves mid-tear).
 *  #4 Front/back two-sided sorting without Z-fighting + normal-offset pulp rim along steep curls.
 *  #5 Interior-clamped self-intersection-free partial slit baking.
 *  #6 Curving-back ray intersection fallback without ignoring entryEdge indefinitely.
 *  #7 Real monotonic dt frame-rate-independent smoothing.
 *  #8 Bounded watertight subdivision for 60-120fps mobile rendering.
 */
class PaperTearEngine(
    widthPx: Float,
    heightPx: Float
) {
    var widthPx: Float = widthPx.coerceAtLeast(160f)
        private set
    var heightPx: Float = heightPx.coerceAtLeast(160f)
        private set

    var baseContour: List<PolyPt> = defaultRectContour(this.widthPx, this.heightPx)
        private set

    private var cachedStaticSubMesh: SubMesh2D =
        PaperTearGeom2D.subdivideMesh(baseContour, maxEdgeLen = (this.widthPx / 7.5f).coerceAtLeast(36f), maxPasses = 2, maxTris = 420)

    // Active fracture state
    var isTearing: Boolean = false
        private set
    private var tearStarted: Boolean = false
    private var startLocalX: Float = 0f
    private var startLocalY: Float = 0f
    private var lastCursorX: Float = 0f
    private var lastCursorY: Float = 0f
    private var entryEdge: Int = -1
    private var entryU: Float = 0f
    private val crackPts = ArrayList<PolyPt>(64)
    private var lastDirX: Float = 1f
    private var lastDirY: Float = 0f
    private var pullSide: Int = 1 // +1 or -1 relative to crack chord
    var lockedSide: Int = 1
        private set
    private var peelStrength: Float = 0f
    private var noisePhase: Float = 1.7f
    private val rng = Random(20261210L)

    // Detachment / aerodynamic flutter state (post complete tear split)
    var isDetachedFalling: Boolean = false
        private set
    var isFinished: Boolean = false
        private set
    private var heldPiece: List<PolyPt>? = null
    private var pulledPiece: List<PolyPt>? = null
    private var pulledSubMesh: SubMesh2D? = null
    private var heldSubMesh: SubMesh2D? = null
    private var pullCentroidX: Float = 0f
    private var pullCentroidY: Float = 0f
    private var airPosX: Float = 0f
    private var airPosY: Float = 0f
    private var airPosZ: Float = 0f
    private var airVelX: Float = 0f
    private var airVelY: Float = 0f
    private var airVelZ: Float = 0f
    private var airPitch: Float = 0f
    private var airRoll: Float = 0f
    private var airYaw: Float = 0f
    private var flutterTime: Float = 0f
    private var springRecoil: Float = 0f
    private var recoilCenterX: Float = 0f
    private var lastCrackSpeedNorm: Float = 0f

    private val dustParticles = ArrayList<PaperDustParticle>(96)

    companion object {
        fun defaultRectContour(w: Float, h: Float): List<PolyPt> = listOf(
            PolyPt(0f, 0f, torn = false),
            PolyPt(w, 0f, torn = false),
            PolyPt(w, h, torn = false),
            PolyPt(0f, h, torn = false)
        )
    }

    fun resize(w: Float, h: Float) {
        val nw = w.coerceAtLeast(160f)
        val nh = h.coerceAtLeast(160f)
        if (abs(nw - widthPx) < 1f && abs(nh - heightPx) < 1f) return
        val sx = nw / widthPx
        val sy = nh / heightPx
        widthPx = nw
        heightPx = nh
        baseContour = PaperTearGeom2D.ensureCCW(baseContour.map { it.copy(x = it.x * sx, y = it.y * sy) })
        cachedStaticSubMesh = PaperTearGeom2D.subdivideMesh(
            baseContour,
            maxEdgeLen = (widthPx / 7.5f).coerceAtLeast(36f),
            maxPasses = 2,
            maxTris = 420
        )
    }

    fun resetToFreshPaper() {
        isTearing = false
        tearStarted = false
        isDetachedFalling = false
        isFinished = false
        heldPiece = null
        pulledPiece = null
        heldSubMesh = null
        pulledSubMesh = null
        crackPts.clear()
        dustParticles.clear()
        springRecoil = 0f
        peelStrength = 0f
        baseContour = defaultRectContour(widthPx, heightPx)
        cachedStaticSubMesh = PaperTearGeom2D.subdivideMesh(
            baseContour,
            maxEdgeLen = (widthPx / 7.5f).coerceAtLeast(36f),
            maxPasses = 2,
            maxTris = 420
        )
    }

    val hasPartialSlit: Boolean
        get() = !isDetachedFalling && !isFinished && baseContour.any { it.torn }

    fun beginTear(localX: Float, localY: Float) {
        if (isDetachedFalling || isFinished) return
        isTearing = true
        tearStarted = false
        startLocalX = localX.coerceIn(2f, widthPx - 2f)
        startLocalY = localY.coerceIn(2f, heightPx - 2f)
        lastCursorX = startLocalX
        lastCursorY = startLocalY
        entryEdge = -1
        entryU = 0f
        crackPts.clear()
        peelStrength = 0.08f
        lastCrackSpeedNorm = 0f
    }

    data class TearStepFeedback(
        val snapIntensity: Float = 0f,
        val splitCompleted: Boolean = false
    )

    fun updateTear(localX: Float, localY: Float, dtSec: Float): TearStepFeedback {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)
        if (!isTearing || isDetachedFalling) return TearStepFeedback()

        val curX = localX.coerceIn(-widthPx * 0.45f, widthPx * 1.45f)
        val curY = localY.coerceIn(-heightPx * 0.25f, heightPx * 1.35f)
        val cursorVelX = (curX - lastCursorX) / dt
        val cursorVelY = (curY - lastCursorY) / dt
        lastCursorX = curX
        lastCursorY = curY

        // 1. Initiate fracture entry point cleanly once pointer moves past tiny slop
        if (!tearStarted) {
            val moveDist = hypot(curX - startLocalX, curY - startLocalY)
            if (moveDist < (widthPx * 0.025f).coerceIn(6f, 16f)) {
                return TearStepFeedback()
            }
            val dirX = (curX - startLocalX) / moveDist
            val dirY = (curY - startLocalY) / moveDist

            val clampedCursorX = curX.coerceIn(4f, widthPx - 4f)
            val clampedCursorY = curY.coerceIn(4f, heightPx - 4f)

            val nearest = PaperTearGeom2D.closestPointOnBoundary(startLocalX, startLocalY, baseContour)
            var entryHit: PolyRayHit? = null

            // Prefer shooting backward from drag start to find real sheet entry boundary
            if (nearest != null && nearest.dist < widthPx * 0.14f) {
                entryHit = PolyRayHit(nearest.x, nearest.y, nearest.edgeIndex, nearest.t, nearest.dist)
            } else {
                val backHit = PaperTearGeom2D.rayIntersectPolygon(
                    startLocalX, startLocalY, -dirX, -dirY, baseContour, ignoreEdgeIdx = -1, minDist = 1f
                )
                if (backHit != null) {
                    entryHit = backHit
                } else if (nearest != null) {
                    entryHit = PolyRayHit(nearest.x, nearest.y, nearest.edgeIndex, nearest.t, nearest.dist)
                }
            }
            if (entryHit == null) return TearStepFeedback()

            var inX = clampedCursorX - entryHit.x
            var inY = clampedCursorY - entryHit.y
            var inLen = hypot(inX, inY).coerceAtLeast(1e-3f)
            inX /= inLen
            inY /= inLen

            val stepProbe = (widthPx * 0.025f).coerceAtLeast(6f)
            if (!PaperTearGeom2D.pointInPolygon(entryHit.x + inX * stepProbe, entryHit.y + inY * stepProbe, baseContour)) {
                val (cx, cy) = PaperTearGeom2D.areaCentroid(baseContour)
                inX = cx - entryHit.x
                inY = cy - entryHit.y
                inLen = hypot(inX, inY).coerceAtLeast(1e-3f)
                inX /= inLen
                inY /= inLen
            }

            tearStarted = true
            entryEdge = entryHit.edgeIndex
            entryU = entryHit.u
            crackPts.clear()
            crackPts.add(PolyPt(entryHit.x, entryHit.y, torn = true))
            crackPts.add(PolyPt(entryHit.x + inX * stepProbe, entryHit.y + inY * stepProbe, torn = true))
            lastDirX = inX
            lastDirY = inY

            // Bug #3 Fix: Lock pullSide cleanly using pull vector relative to entry crack axis,
            // falling back to lower/hanging side when pulling along top perforation.
            val crossVal = inX * (curY - entryHit.y) - inY * (curX - entryHit.x)
            pullSide = when {
                abs(crossVal) > widthPx * 0.015f -> if (crossVal >= 0f) 1 else -1
                abs(inX) >= abs(inY) -> {
                    // Horizontal tear near top -> hanging bottom side (y > entryY -> crossVal with dirX > 0 is +1)
                    if (inX >= 0f) 1 else -1
                }
                else -> {
                    // Vertical tear -> pull right side if dragging right/left-of-center
                    if (curX >= entryHit.x) -1 else 1
                }
            }
            lockedSide = pullSide
        }

        // 2. Propagate jagged fibrous crack toward cursor
        val stepLen = (widthPx * 0.032f).coerceIn(8f, 16f)
        val deadzone = (widthPx * 0.052f).coerceIn(14f, 26f)
        val grainJagged = widthPx * 0.0095f
        var advanced = 0f
        var completedExit: PolyRayHit? = null

        var maxSubSteps = 18
        while (maxSubSteps-- > 0) {
            val tip = crackPts.last()
            val dx = curX - tip.x
            val dy = curY - tip.y
            val distToCursor = hypot(dx, dy)
            if (distToCursor < deadzone) break

            var goalX = dx / distToCursor
            var goalY = dy / distToCursor

            val dot = goalX * lastDirX + goalY * lastDirY
            if (dot < -0.22f) {
                val perpX = -lastDirY
                val perpY = lastDirX
                val sgn = if (goalX * perpX + goalY * perpY >= 0f) 1f else -1f
                goalX = lastDirX * 0.38f + perpX * sgn * 0.92f
                goalY = lastDirY * 0.38f + perpY * sgn * 0.92f
            } else {
                goalX = lastDirX * 0.36f + goalX * 0.64f
                goalY = lastDirY * 0.36f + goalY * 0.64f
            }
            val gl = hypot(goalX, goalY).coerceAtLeast(1e-4f)
            goalX /= gl
            goalY /= gl

            // Paper grain anisotropy: vertical receipt feed tears smoother; cross-grain horizontal tears rougher!
            val crossGrain = 0.68f + abs(goalX) * 0.85f
            noisePhase += 1.45f
            val microNoise = (
                sin(noisePhase * 2.7f) * 0.50f +
                    sin(noisePhase * 6.3f + 1.4f) * 0.35f +
                    (rng.nextFloat() - 0.5f) * 0.80f
                ) * grainJagged * crossGrain

            val perpX = -goalY
            val perpY = goalX
            var nextX = tip.x + goalX * stepLen + perpX * microNoise
            var nextY = tip.y + goalY * stepLen + perpY * microNoise

            // Bug #1 Fix: prevent crack polyline self-intersection
            if (PaperTearGeom2D.crackSelfIntersects(tip.x, tip.y, nextX, nextY, crackPts)) {
                nextX = tip.x + lastDirX * stepLen
                nextY = tip.y + lastDirY * stepLen
                if (PaperTearGeom2D.crackSelfIntersects(tip.x, tip.y, nextX, nextY, crackPts)) {
                    break
                }
            }

            // Bug #6 Fix: only ignore entryEdge on first 3 points near entry seam
            val ignoreEdge = if (crackPts.size <= 3) entryEdge else -1
            val exitHit = PaperTearGeom2D.segmentIntersectPolygon(
                tip.x, tip.y, nextX, nextY, baseContour, ignoreEdgeIdx = ignoreEdge
            )
            if (exitHit != null) {
                crackPts.add(PolyPt(exitHit.x, exitHit.y, torn = true))
                completedExit = exitHit
                advanced += stepLen * exitHit.t
                break
            }

            if (!PaperTearGeom2D.pointInPolygon(nextX, nextY, baseContour)) {
                val fallbackHit = PaperTearGeom2D.rayIntersectPolygon(
                    tip.x, tip.y, goalX, goalY, baseContour, ignoreEdgeIdx = ignoreEdge, minDist = 0.5f
                )
                if (fallbackHit != null) {
                    crackPts.add(PolyPt(fallbackHit.x, fallbackHit.y, torn = true))
                    completedExit = fallbackHit
                }
                break
            }

            crackPts.add(PolyPt(nextX, nextY, torn = true))
            lastDirX = goalX
            lastDirY = goalY
            advanced += stepLen

            if (rng.nextFloat() > 0.35f) {
                spawnDust(nextX, nextY, z = 14f, count = 2)
            }
        }

        // Smooth frame-rate-independent peel strength growth (Bug #7 fix)
        val tearLen = crackPts.size * stepLen
        val cursorOffsetFromTip = if (crackPts.isNotEmpty()) {
            hypot(curX - crackPts.last().x, curY - crackPts.last().y)
        } else {
            0f
        }
        val targetPeel = min(1.0f, 0.24f + (tearLen / widthPx) * 0.72f + (cursorOffsetFromTip / widthPx) * 0.28f)
        val smoothK = 1f - exp(-12f * dt)
        peelStrength += (targetPeel - peelStrength) * smoothK

        val speedNorm = ((advanced / dt) / (widthPx * 2.2f)).coerceIn(0f, 1f)
        lastCrackSpeedNorm = speedNorm

        if (completedExit != null) {
            completeSplit(completedExit, cursorVelX, cursorVelY)
            return TearStepFeedback(snapIntensity = 1f, splitCompleted = true)
        }
        return TearStepFeedback(snapIntensity = speedNorm, splitCompleted = false)
    }

    private fun completeSplit(exitHit: PolyRayHit, cursorVelX: Float, cursorVelY: Float) {
        val tornFlags = BooleanArray((crackPts.size - 1).coerceAtLeast(1)) { true }
        val split = PaperTearGeom2D.splitPolygonByCrack(
            poly = baseContour,
            entryEdge = entryEdge,
            entryU = entryU,
            exitEdge = exitHit.edgeIndex,
            exitU = exitHit.u,
            crackPts = crackPts,
            tornFlags = tornFlags
        )

        isTearing = false
        tearStarted = false

        if (split == null) {
            // Micro corner snip cleanly resets or finishes
            crackPts.clear()
            return
        }

        val (polyA, polyB) = split
        val areaA = abs(PaperTearGeom2D.signedArea(polyA))
        val areaB = abs(PaperTearGeom2D.signedArea(polyB))
        val aIsPulled = choosePulledHalf(polyA, polyB)

        val hPoly = if (aIsPulled) polyB else polyA
        val pPoly = if (aIsPulled) polyA else polyB
        val hArea = if (aIsPulled) areaB else areaA
        val pArea = if (aIsPulled) areaA else areaB

        val minEdge = (widthPx / 7.5f).coerceAtLeast(36f)
        heldPiece = hPoly
        heldSubMesh = PaperTearGeom2D.subdivideMesh(hPoly, maxEdgeLen = minEdge, maxPasses = 2, maxTris = 320)

        pulledPiece = pPoly
        pulledSubMesh = PaperTearGeom2D.subdivideMesh(pPoly, maxEdgeLen = minEdge, maxPasses = 2, maxTris = 320)

        val (pcx, pcy) = PaperTearGeom2D.areaCentroid(pPoly)
        pullCentroidX = pcx
        pullCentroidY = pcy

        // Aerodynamic flutter detachment (matching HTML completeTearSplit)
        isDetachedFalling = true
        flutterTime = 0f
        val sepX = -lastDirY * pullSide * widthPx * 0.45f
        val sepY = lastDirX * pullSide * widthPx * 0.45f
        airPosX = 0f
        airPosY = 0f
        airPosZ = widthPx * 0.14f
        airVelX = (cursorVelX * 0.35f).coerceIn(-widthPx * 1.4f, widthPx * 1.4f) + sepX
        airVelY = (cursorVelY * 0.35f).coerceIn(-heightPx * 0.8f, heightPx * 0.9f) + heightPx * 0.12f + sepY * 0.35f
        airVelZ = widthPx * 0.55f
        airPitch = 0.25f * pullSide
        airRoll = -0.32f * pullSide
        airYaw = 0f

        val tip = crackPts.last()
        spawnDust(tip.x, tip.y, z = 22f, count = 18)

        // If pulled piece was tiny compared to held (< 18% area), don't force archive yet unless > 22%
        // Actually for thermal receipt, tearing off the main body triggers archive at end of flutter!
        if (pArea < hArea * 0.15f) {
            // Small corner torn off -> user keeps the rest! Commit heldPiece as new contour after flutter!
            keepRemainderAfterFlutter = true
        } else {
            keepRemainderAfterFlutter = false
        }
    }

    private var keepRemainderAfterFlutter: Boolean = false

    /**
     * Releases finger mid-tear:
     * - If slit < 10% of width: cleanly snaps back intact with elastic flex.
     * - If slit >= 10%: bakes real physical V-slit into [baseContour] with pulp edge + spring recoil!
     */
    fun releaseTear(): Boolean {
        if (!isTearing) return false
        isTearing = false
        val didBake: Boolean
        if (tearStarted && crackPts.size >= 4) {
            val tip = crackPts.last()
            val entry = crackPts.first()
            val reach = hypot(tip.x - entry.x, tip.y - entry.y)
            if (reach >= widthPx * 0.10f) {
                val stepLen = (widthPx * 0.032f).coerceIn(8f, 16f)
                val baked = PaperTearGeom2D.bakeSlitIntoPolygon(
                    poly = baseContour,
                    entryEdge = entryEdge,
                    crackPts = crackPts,
                    halfWidthPx = min(widthPx * 0.0085f, stepLen * 0.36f)
                )
                if (baked != null) {
                    baseContour = baked
                    cachedStaticSubMesh = PaperTearGeom2D.subdivideMesh(
                        baseContour,
                        maxEdgeLen = (widthPx / 7.5f).coerceAtLeast(36f),
                        maxPasses = 2,
                        maxTris = 420
                    )
                    springRecoil = widthPx * 0.045f
                    recoilCenterX = tip.x
                    didBake = true
                } else {
                    springRecoil = widthPx * 0.035f
                    recoilCenterX = tip.x
                    didBake = false
                }
            } else {
                springRecoil = widthPx * 0.03f
                recoilCenterX = tip.x
                didBake = false
            }
        } else {
            didBake = false
        }
        tearStarted = false
        crackPts.clear()
        return didBake
    }

    fun stepAnimation(dtSec: Float) {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)

        if (abs(springRecoil) > 0.25f) {
            springRecoil *= exp(-7.5f * dt)
        } else {
            springRecoil = 0f
        }

        if (isDetachedFalling) {
            flutterTime += dt
            // Gravity pulls down in screen +Y and lets paper drop/settle toward Z = 0
            airVelY += heightPx * 1.15f * dt
            airVelZ -= widthPx * 1.45f * dt

            // Karman vortex aerodynamic glide & flutter sway
            val flutter = sin(flutterTime * 8.5f)
            airVelX += flutter * widthPx * 1.35f * dt
            airVelZ += cos(flutterTime * 6.8f) * widthPx * 0.42f * dt

            // Air damping
            val drag = exp(-1.8f * dt)
            airVelX *= drag
            airVelY *= exp(-0.9f * dt)
            airVelZ *= drag

            airPosX += airVelX * dt
            airPosY += airVelY * dt
            airPosZ = (airPosZ + airVelZ * dt).coerceAtLeast(-widthPx * 0.2f)

            airPitch += (cos(flutterTime * 7.2f) * 1.6f * dt)
            airRoll += (sin(flutterTime * 6.4f) * 1.8f * dt)
            airYaw += (0.85f * pullSide * dt)

            if (flutterTime >= 0.44f) {
                isDetachedFalling = false
                if (keepRemainderAfterFlutter && heldPiece != null) {
                    // User only tore off a small corner sliver -> keep the remainder sheet interactive!
                    baseContour = heldPiece!!
                    cachedStaticSubMesh = heldSubMesh ?: PaperTearGeom2D.subdivideMesh(
                        baseContour,
                        maxEdgeLen = (widthPx / 7.5f).coerceAtLeast(36f),
                        maxPasses = 2,
                        maxTris = 420
                    )
                    heldPiece = null
                    pulledPiece = null
                    springRecoil = widthPx * 0.04f
                } else {
                    isFinished = true
                }
            }
        }
    }

    /**
     * Evaluates the full 3D curved geometry for both halves, computes smooth per-vertex normals,
     * Z-sorts front & back triangles back-to-front, and builds crisp 3D white cellulose pulp rims.
     */
    fun buildRenderFrame(): TearRenderFrame {
        if (isDetachedFalling && heldPiece != null && pulledPiece != null && heldSubMesh != null && pulledSubMesh != null) {
            val hTris = buildStaticHalfTris(
                poly = heldPiece!!,
                sub = heldSubMesh!!,
                offsetX = 0f,
                offsetY = 0f,
                offsetZ = 0f,
                recoilAmp = springRecoil,
                isHeldFade = if (!keepRemainderAfterFlutter) max(0.15f, 1f - flutterTime * 2.1f) else 1f
            )
            val pTris = buildFlutterHalfTris(
                poly = pulledPiece!!,
                sub = pulledSubMesh!!
            )
            val allPaper = (hTris.first + pTris.first).sortedBy { it.avgZ }
            val allPulp = (hTris.second + pTris.second).sortedBy { it.avgZ }
            val fade = if (keepRemainderAfterFlutter) 1f else (1f - (flutterTime / 0.44f).coerceIn(0f, 1f) * 0.85f)
            return TearRenderFrame(
                paperTris = allPaper,
                pulpTris = allPulp,
                dustParticles = dustParticles.toList(),
                hasActiveTear = true,
                isSplitComplete = true,
                isFinished = isFinished,
                ripProgress = 1f,
                shadowAlpha = 0.34f * fade,
                globalFade = fade
            )
        }

        if (isTearing && tearStarted && crackPts.size >= 2) {
            val tip = crackPts.last()
            val ignoreEdge = if (crackPts.size <= 3) entryEdge else -1
            var exitVirtual = PaperTearGeom2D.rayIntersectPolygon(
                tip.x, tip.y, lastDirX, lastDirY, baseContour, ignoreEdgeIdx = ignoreEdge, minDist = 1.5f
            )
            if (exitVirtual == null && entryEdge != -1) {
                // Bug #6 fallback: allow any edge if curving back near entry seam
                exitVirtual = PaperTearGeom2D.rayIntersectPolygon(
                    tip.x, tip.y, lastDirX, lastDirY, baseContour, ignoreEdgeIdx = -1, minDist = 1.5f
                )
            }

            if (exitVirtual != null) {
                val fullCrack = ArrayList<PolyPt>(crackPts.size + 1)
                for (i in 0 until crackPts.size - 1) fullCrack.add(crackPts[i])
                fullCrack.add(tip)
                fullCrack.add(PolyPt(exitVirtual.x, exitVirtual.y, torn = false))

                val tornFlags = BooleanArray(fullCrack.size - 1) { idx -> idx < crackPts.size - 1 }
                val split = PaperTearGeom2D.splitPolygonByCrack(
                    poly = baseContour,
                    entryEdge = entryEdge,
                    entryU = entryU,
                    exitEdge = exitVirtual.edgeIndex,
                    exitU = exitVirtual.u,
                    crackPts = fullCrack,
                    tornFlags = tornFlags
                )

                if (split != null) {
                    val (polyA, polyB) = split
                    val aIsPulled = choosePulledHalf(polyA, polyB)
                    val hPoly = if (aIsPulled) polyB else polyA
                    val pPoly = if (aIsPulled) polyA else polyB

                    val sideX = -lastDirY * pullSide
                    val sideY = lastDirX * pullSide

                    // Hinge normal tilts diagonally toward the pulled side while strictly keeping
                    // dot(lastDir, hingeNormal) <= -0.55 so nothing ahead of crackTip curls open (Bug #2 fix!)
                    var hnX = -lastDirX * 0.78f + sideX * 0.62f
                    var hnY = -lastDirY * 0.78f + sideY * 0.62f
                    val hnl = hypot(hnX, hnY).coerceAtLeast(1e-4f)
                    hnX /= hnl
                    hnY /= hnl

                    val maxEdge = (widthPx / 7.5f).coerceAtLeast(36f)
                    val hSub = PaperTearGeom2D.subdivideMesh(hPoly, maxEdgeLen = maxEdge, maxPasses = 2, maxTris = 260)
                    val pSub = PaperTearGeom2D.subdivideMesh(pPoly, maxEdgeLen = maxEdge, maxPasses = 3, maxTris = 380)

                    val hTris = buildHeldLiveTris(hPoly, hSub, tip.x, tip.y, peelStrength)
                    val pTris = buildPulledLiveTris(
                        poly = pPoly,
                        sub = pSub,
                        tipX = tip.x,
                        tipY = tip.y,
                        virtExitX = exitVirtual.x,
                        virtExitY = exitVirtual.y,
                        hnX = hnX,
                        hnY = hnY,
                        sideX = sideX,
                        sideY = sideY,
                        peel = peelStrength
                    )

                    val totalCrackDist = hypot(exitVirtual.x - crackPts.first().x, exitVirtual.y - crackPts.first().y)
                        .coerceAtLeast(1f)
                    val tornDist = hypot(tip.x - crackPts.first().x, tip.y - crackPts.first().y)
                    val prog = (tornDist / totalCrackDist).coerceIn(0f, 1f)

                    return TearRenderFrame(
                        paperTris = (hTris.first + pTris.first).sortedBy { it.avgZ },
                        pulpTris = (hTris.second + pTris.second).sortedBy { it.avgZ },
                        dustParticles = dustParticles.toList(),
                        hasActiveTear = true,
                        isSplitComplete = false,
                        isFinished = false,
                        ripProgress = prog,
                        shadowAlpha = (0.18f + 0.24f * peelStrength).coerceIn(0f, 0.44f),
                        globalFade = 1f
                    )
                }
            }
        }

        // Resting / Partial-Slit / Elastic-Recoil state
        val staticTris = buildStaticHalfTris(
            poly = baseContour,
            sub = cachedStaticSubMesh,
            offsetX = 0f,
            offsetY = 0f,
            offsetZ = 0f,
            recoilAmp = springRecoil,
            isHeldFade = 1f
        )
        return TearRenderFrame(
            paperTris = staticTris.first.sortedBy { it.avgZ },
            pulpTris = staticTris.second.sortedBy { it.avgZ },
            dustParticles = dustParticles.toList(),
            hasActiveTear = hasPartialSlit || abs(springRecoil) > 0.25f || dustParticles.isNotEmpty(),
            isSplitComplete = false,
            isFinished = false,
            ripProgress = 0f,
            shadowAlpha = if (hasPartialSlit || abs(springRecoil) > 0.25f) 0.18f else 0f,
            globalFade = 1f
        )
    }

    /**
     * Bug #3 Fix: Uses true Shoelace area-weighted centroids relative to the entry-to-exit chord.
     */
    private fun choosePulledHalf(polyA: List<PolyPt>, polyB: List<PolyPt>): Boolean {
        val entry = crackPts.first()
        val tip = crackPts.last()
        var chordX = tip.x - entry.x
        var chordY = tip.y - entry.y
        if (hypot(chordX, chordY) < 4f) {
            chordX = lastDirX
            chordY = lastDirY
        }
        val (ax, ay) = PaperTearGeom2D.areaCentroid(polyA)
        val (bx, by) = PaperTearGeom2D.areaCentroid(polyB)
        val sideA = chordX * (ay - entry.y) - chordY * (ax - entry.x)
        val sideB = chordX * (by - entry.y) - chordY * (bx - entry.x)
        return (sideA * pullSide) >= (sideB * pullSide)
    }

    private fun spawnDust(x: Float, y: Float, z: Float, count: Int) {
        for (i in 0 until count) {
            if (dustParticles.size >= 80) dustParticles.removeAt(0)
            dustParticles.add(
                PaperDustParticle(
                    x = x + (rng.nextFloat() - 0.5f) * 14f,
                    y = y + (rng.nextFloat() - 0.5f) * 14f,
                    z = z + rng.nextFloat() * 10f,
                    vx = (rng.nextFloat() - 0.5f) * widthPx * 0.45f,
                    vy = (rng.nextFloat() - 0.25f) * widthPx * 0.45f,
                    vz = widthPx * (0.18f + rng.nextFloat() * 0.42f),
                    life = 1f,
                    decay = 1.1f + rng.nextFloat() * 0.9f
                )
            )
        }
    }

    private fun updateDust(dt: Float) {
        val damping = exp(-2.2f * dt)
        var i = dustParticles.size - 1
        while (i >= 0) {
            val p = dustParticles[i]
            p.life -= p.decay * dt
            if (p.life <= 0f) {
                dustParticles.removeAt(i)
            } else {
                p.vz -= widthPx * 0.65f * dt
                p.vx *= damping
                p.vy *= damping
                p.x += p.vx * dt
                p.y += p.vy * dt
                p.z = (p.z + p.vz * dt).coerceAtLeast(1f)
            }
            i--
        }
    }

    // ==================== 3D Surface Deformation & Lighting Projection ====================

    private fun buildHeldLiveTris(
        poly: List<PolyPt>,
        sub: SubMesh2D,
        tipX: Float,
        tipY: Float,
        peel: Float
    ): Pair<List<RenderTriangle>, List<PulpTriangle>> {
        val verts = sub.verts
        val n = verts.size
        val px = FloatArray(n)
        val py = FloatArray(n)
        val pz = FloatArray(n)
        val radius = widthPx * 0.22f
        val maxTinyLift = widthPx * 0.015f * peel

        for (i in 0 until n) {
            val v = verts[i]
            val d = hypot(v.x - tipX, v.y - tipY)
            val lift = if (d < radius) (1f - d / radius) * maxTinyLift else 0f
            px[i] = v.x
            py[i] = v.y
            pz[i] = lift
        }
        return projectMeshAndPulp(poly, sub, px, py, pz) { pt ->
            val d = hypot(pt.x - tipX, pt.y - tipY)
            val lift = if (d < radius) (1f - d / radius) * maxTinyLift else 0f
            Triple(pt.x, pt.y, lift)
        }
    }

    private fun buildPulledLiveTris(
        poly: List<PolyPt>,
        sub: SubMesh2D,
        tipX: Float,
        tipY: Float,
        virtExitX: Float,
        virtExitY: Float,
        hnX: Float,
        hnY: Float,
        sideX: Float,
        sideY: Float,
        peel: Float
    ): Pair<List<RenderTriangle>, List<PulpTriangle>> {
        // Strict inextensible cylindrical arc-length deformation matching HTML line 1729 + Bug #2 fix
        val r = max(widthPx * 0.14f, widthPx * (0.34f - 0.16f * peel))
        val maxTheta = min(PI.toFloat() * 0.84f, 0.55f + peel * 1.65f)
        val arcMax = r * maxTheta
        val openScale = widthPx * 0.065f * peel
        val openRamp = widthPx * 0.24f
        val tipRadius = widthPx * 0.22f
        val maxTinyLift = widthPx * 0.015f * peel

        val segVx = virtExitX - tipX
        val segVy = virtExitY - tipY
        val segLenSq = (segVx * segVx + segVy * segVy).coerceAtLeast(1f)

        fun deform(vx: Float, vy: Float): Triple<Float, Float, Float> {
            val rx = vx - tipX
            val ry = vy - tipY
            val s = rx * hnX + ry * hnY
            if (s <= 0.01f) {
                val d = hypot(rx, ry)
                val lift = if (d < tipRadius) (1f - d / tipRadius) * maxTinyLift else 0f
                return Triple(vx, vy, lift)
            }

            // Distance to un-torn virtual seam segment (tip -> exitVirtual): smoothly suppress openFactor right at seam
            val proj = ((rx * segVx + ry * segVy) / segLenSq).coerceIn(0f, 1f)
            val nearVirtDist = hypot(rx - segVx * proj, ry - segVy * proj)
            val seamMask = (nearVirtDist / (widthPx * 0.05f)).coerceIn(0f, 1f)

            val u: Float
            val h: Float
            if (s <= arcMax) {
                val theta = s / r
                u = r * sin(theta)
                h = r * (1f - cos(theta))
            } else {
                val rem = s - arcMax
                u = r * sin(maxTheta) + rem * cos(maxTheta)
                h = r * (1f - cos(maxTheta)) + rem * sin(maxTheta)
            }

            val deltaAlongNormal = u - s
            val ot = (s / openRamp).coerceIn(0f, 1f)
            val smoothOpen = ot * ot * (3f - 2f * ot) * openScale * seamMask

            val outX = vx + hnX * deltaAlongNormal + sideX * smoothOpen
            val outY = vy + hnY * deltaAlongNormal + sideY * smoothOpen
            return Triple(outX, outY, maxTinyLift * 0.4f + h)
        }

        val verts = sub.verts
        val n = verts.size
        val px = FloatArray(n)
        val py = FloatArray(n)
        val pz = FloatArray(n)
        for (i in 0 until n) {
            val d = deform(verts[i].x, verts[i].y)
            px[i] = d.first
            py[i] = d.second
            pz[i] = d.third
        }
        return projectMeshAndPulp(poly, sub, px, py, pz) { pt -> deform(pt.x, pt.y) }
    }

    private fun buildStaticHalfTris(
        poly: List<PolyPt>,
        sub: SubMesh2D,
        offsetX: Float,
        offsetY: Float,
        offsetZ: Float,
        recoilAmp: Float,
        isHeldFade: Float
    ): Pair<List<RenderTriangle>, List<PulpTriangle>> {
        val verts = sub.verts
        val n = verts.size
        val px = FloatArray(n)
        val py = FloatArray(n)
        val pz = FloatArray(n)

        fun deform(vx: Float, vy: Float): Triple<Float, Float, Float> {
            val zRecoil = if (abs(recoilAmp) > 0.1f) {
                val dist = abs(vx - recoilCenterX) / max(widthPx * 0.4f, 1f)
                max(0f, (1f - dist) * recoilAmp * (1f - (vy / heightPx) * 0.5f))
            } else {
                0f
            }
            return Triple(vx + offsetX, vy + offsetY, offsetZ + zRecoil)
        }

        for (i in 0 until n) {
            val d = deform(verts[i].x, verts[i].y)
            px[i] = d.first
            py[i] = d.second
            pz[i] = d.third
        }
        return projectMeshAndPulp(poly, sub, px, py, pz, globalBright = isHeldFade) { pt -> deform(pt.x, pt.y) }
    }

    private fun buildFlutterHalfTris(
        poly: List<PolyPt>,
        sub: SubMesh2D
    ): Pair<List<RenderTriangle>, List<PulpTriangle>> {
        val cosP = cos(airPitch)
        val sinP = sin(airPitch)
        val cosR = cos(airRoll)
        val sinR = sin(airRoll)
        val cosY = cos(airYaw)
        val sinY = sin(airYaw)

        fun deform(vx: Float, vy: Float): Triple<Float, Float, Float> {
            val lx = vx - pullCentroidX
            val ly = vy - pullCentroidY
            // Subtle aerodynamic cambered wind arch across falling piece
            val rSq = (lx * lx + ly * ly * 0.6f) / (widthPx * widthPx)
            val lz = rSq * widthPx * 0.16f

            // Rotate by Roll (Z), Pitch (X), Yaw (Y)
            val y1 = ly * cosP - lz * sinP
            val z1 = ly * sinP + lz * cosP
            val x2 = lx * cosR + z1 * sinR
            val z2 = -lx * sinR + z1 * cosR
            val x3 = x2 * cosY - y1 * sinY
            val y3 = x2 * sinY + y1 * cosY

            return Triple(
                pullCentroidX + x3 + airPosX,
                pullCentroidY + y3 + airPosY,
                z2 + airPosZ
            )
        }

        val verts = sub.verts
        val n = verts.size
        val px = FloatArray(n)
        val py = FloatArray(n)
        val pz = FloatArray(n)
        for (i in 0 until n) {
            val d = deform(verts[i].x, verts[i].y)
            px[i] = d.first
            py[i] = d.second
            pz[i] = d.third
        }
        return projectMeshAndPulp(poly, sub, px, py, pz) { pt -> deform(pt.x, pt.y) }
    }

    private fun projectMeshAndPulp(
        poly: List<PolyPt>,
        sub: SubMesh2D,
        px: FloatArray,
        py: FloatArray,
        pz: FloatArray,
        globalBright: Float = 1f,
        deformBoundary: (PolyPt) -> Triple<Float, Float, Float>
    ): Pair<List<RenderTriangle>, List<PulpTriangle>> {
        val verts = sub.verts
        val tris = sub.tris
        val vCount = verts.size

        // 1. Accumulate smooth area-weighted per-vertex 3D normals
        val nx = FloatArray(vCount)
        val ny = FloatArray(vCount)
        val nz = FloatArray(vCount)
        for (t in tris) {
            val a = t[0]
            val b = t[1]
            val c = t[2]
            val abx = px[b] - px[a]
            val aby = py[b] - py[a]
            val abz = pz[b] - pz[a]
            val acx = px[c] - px[a]
            val acy = py[c] - py[a]
            val acz = pz[c] - pz[a]
            val fnx = aby * acz - abz * acy
            val fny = abz * acx - abx * acz
            val fnz = abx * acy - aby * acx
            nx[a] += fnx; ny[a] += fny; nz[a] += fnz
            nx[b] += fnx; ny[b] += fny; nz[b] += fnz
            nx[c] += fnx; ny[c] += fny; nz[c] += fnz
        }

        // Warm konbini overhead lamp direction + subtle rim
        val lx = -0.28f
        val ly = -0.45f
        val lz = 0.85f
        val sx = FloatArray(vCount)
        val sy = FloatArray(vCount)
        val shx = FloatArray(vCount)
        val shy = FloatArray(vCount)
        val colFront = IntArray(vCount)
        val colBack = IntArray(vCount)

        val focal = widthPx * 2.65f
        val camCx = widthPx * 0.5f
        val camCy = heightPx * 0.42f

        for (i in 0 until vCount) {
            val z = pz[i]
            val scale = focal / max(focal * 0.35f, focal - z)
            val vx = camCx + (px[i] - camCx) * scale
            val vy = camCy + (py[i] - camCy) * scale
            sx[i] = vx
            sy[i] = vy

            val zElev = max(0f, z)
            shx[i] = vx + zElev * 0.16f + 2f
            shy[i] = vy + zElev * 0.28f + 4f

            val nLen = sqrt(nx[i] * nx[i] + ny[i] * ny[i] + nz[i] * nz[i]).coerceAtLeast(1e-4f)
            val unx = nx[i] / nLen
            val uny = ny[i] / nLen
            val unz = nz[i] / nLen

            val dotFront = (unx * lx + uny * ly + unz * lz).coerceIn(0f, 1f)
            val dotBack = ((-unx) * lx + (-uny) * ly + (-unz) * lz).coerceIn(0f, 1f)

            val fBright = ((0.58f + 0.44f * dotFront) * globalBright).coerceIn(0.45f, 1.04f)
            val bBright = ((0.55f + 0.45f * dotBack) * globalBright).coerceIn(0.42f, 1.02f)

            colFront[i] = packWarmTint(fBright)
            colBack[i] = packWarmTint(bBright)
        }

        val outTris = ArrayList<RenderTriangle>(tris.size)
        for (t in tris) {
            val a = t[0]
            val b = t[1]
            val c = t[2]
            val ax = sx[a]; val ay = sy[a]
            val bx = sx[b]; val by = sy[b]
            val cx = sx[c]; val cy = sy[c]
            val screenCross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
            val isFront = screenCross >= 0f
            val cols = if (isFront) colFront else colBack
            val avgZ = (pz[a] + pz[b] + pz[c]) / 3f

            outTris.add(
                RenderTriangle(
                    x0 = ax, y0 = ay, u0 = verts[a].x, v0 = verts[a].y, c0 = cols[a],
                    x1 = bx, y1 = by, u1 = verts[b].x, v1 = verts[b].y, c1 = cols[b],
                    x2 = cx, y2 = cy, u2 = verts[c].x, v2 = verts[c].y, c2 = cols[c],
                    sx0 = shx[a], sy0 = shy[a],
                    sx1 = shx[b], sy1 = shy[b],
                    sx2 = shx[c], sy2 = shy[c],
                    avgZ = avgZ,
                    isFront = isFront
                )
            )
        }

        // 2. Build 3D White Cellulose Pulp Rim along all edges marked torn = true (Bug #4 fix)
        val outPulp = ArrayList<PulpTriangle>()
        val basePulpW = (widthPx * 0.012f).coerceIn(3f, 7f)
        val m = poly.size
        for (i in 0 until m) {
            val a = poly[i]
            if (!a.torn) continue
            val b = poly[(i + 1) % m]
            val dx = b.x - a.x
            val dy = b.y - a.y
            val segLen = hypot(dx, dy)
            if (segLen < 0.8f) continue

            // Outward boundary normal in CCW Y-down polygon
            val onx = dy / segLen
            val ony = -dx / segLen
            val h1 = abs(sin(a.x * 0.11f + a.y * 0.17f))
            val h2 = abs(sin(b.x * 0.11f + b.y * 0.17f))
            val wA = basePulpW * (0.35f + h1 * 0.90f)
            val wB = basePulpW * (0.35f + h2 * 0.90f)

            val pAIn = deformBoundary(PolyPt(a.x - onx * wA * 0.35f, a.y - ony * wA * 0.35f))
            val pBIn = deformBoundary(PolyPt(b.x - onx * wB * 0.35f, b.y - ony * wB * 0.35f))
            val pAOut = deformBoundary(PolyPt(a.x + onx * wA * 0.75f, a.y + ony * wA * 0.75f))
            val pBOut = deformBoundary(PolyPt(b.x + onx * wB * 0.75f, b.y + ony * wB * 0.75f))

            fun projPt(p: Triple<Float, Float, Float>): Pair<Float, Float> {
                val scale = focal / max(focal * 0.35f, focal - p.third)
                return (camCx + (p.first - camCx) * scale) to (camCy + (p.second - camCy) * scale)
            }

            val sAIn = projPt(pAIn)
            val sBIn = projPt(pBIn)
            val sAOut = projPt(pAOut)
            val sBOut = projPt(pBOut)
            val avgZ = (pAIn.third + pBIn.third + pAOut.third + pBOut.third) * 0.25f + 0.8f
            val pulpCol = packPulpColor(globalBright)

            outPulp.add(
                PulpTriangle(
                    sAIn.first, sAIn.second, pulpCol,
                    sBOut.first, sBOut.second, pulpCol,
                    sBIn.first, sBIn.second, pulpCol,
                    avgZ
                )
            )
            outPulp.add(
                PulpTriangle(
                    sAIn.first, sAIn.second, pulpCol,
                    sAOut.first, sAOut.second, pulpCol,
                    sBOut.first, sBOut.second, pulpCol,
                    avgZ
                )
            )
        }

        return outTris to outPulp
    }

    private fun packWarmTint(factor: Float): Int {
        val r = (factor * 255f).toInt().coerceIn(110, 255)
        val g = ((factor * 0.992f) * 255f).toInt().coerceIn(108, 255)
        val b = ((factor * 0.975f) * 255f).toInt().coerceIn(104, 255)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packPulpColor(globalBright: Float): Int {
        val r = (255 * globalBright).toInt().coerceIn(180, 255)
        val g = (252 * globalBright).toInt().coerceIn(176, 255)
        val b = (244 * globalBright).toInt().coerceIn(168, 255)
        return (0xF2 shl 24) or (r shl 16) or (g shl 8) or b
    }
}
