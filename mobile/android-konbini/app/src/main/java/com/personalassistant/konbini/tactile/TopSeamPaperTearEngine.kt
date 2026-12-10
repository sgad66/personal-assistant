package com.personalassistant.konbini.tactile

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

/**
 * Soft, elastic top-perforation paper tear & 3D curl engine for thermal receipts:
 * - Tearing occurs strictly along the top serrated cutter line (y = 0); receipt body never splits.
 * - Un-torn top vertices in [attachLeft, attachRight] remain pinned to y = 0 at all times.
 * - Damped Verlet + Position-Based Dynamics (PBD) soft-body cloth mesh gives natural supple paper flex,
 *   elastic release settle, and zero trembling/jitter while tearing.
 * - Generates deterministic multi-octave jagged fracture pulp rim, matching cutter stub,
 *   tip micro-fibers, and extruded 3D perimeter thickness walls.
 */
class TopSeamPaperTearEngine(
    widthPx: Float,
    heightPx: Float
) {
    enum class TearSide { LEFT, RIGHT }

    data class TopTearStepFeedback(
        val snapIntensity: Float = 0f,
        val toothTicks: Int = 0,
        val detachedNow: Boolean = false
    )

    data class FiberStrand(
        val x0: Float,
        val y0: Float,
        val x1: Float,
        val y1: Float,
        val alpha: Float
    )

    data class TopTearRenderFrame(
        val frontTris: List<RenderTriangle>,
        val backTris: List<RenderTriangle>,
        val paperTris: List<RenderTriangle>,
        val edgeWallTris: List<PulpTriangle>,
        val pulpTris: List<PulpTriangle>,
        val stubTris: List<PulpTriangle>,
        val fiberStrands: List<FiberStrand>,
        val dustParticles: List<PaperDustParticle>,
        val hasActiveRender: Boolean,
        val isDetached: Boolean,
        val isFinished: Boolean,
        val ripProgress: Float,
        val attachLeft: Float,
        val attachRight: Float,
        val shadowAlpha: Float,
        val globalFade: Float,
        val needsAnimation: Boolean
    )

    companion object {
        const val COLS = 18
        const val ROWS = 24
        private const val CUTTER_TEETH = 26

        private const val SUBSTEP_H = 1f / 120f
        private const val MAX_SUBSTEPS_PER_CALL = 6
        private const val PBD_ITERATIONS = 14
        private const val K_STRUCT = 1.0f
        private const val K_SHEAR = 0.95f
        private const val K_BEND = 0.55f
        private const val K_BEND_LONG = 0.35f
        private const val K_MEM = 380f
    }

    var widthPx: Float = widthPx.coerceAtLeast(160f)
        private set
    var heightPx: Float = heightPx.coerceAtLeast(160f)
        private set

    // Monotonic attachment interval along top cutter bar y = 0 in normalized [0..1]
    var attachLeft: Float = 0f
        private set
    var attachRight: Float = 1f
        private set

    var isTearing: Boolean = false
        private set
    var activeSide: TearSide = TearSide.LEFT
        private set
    var isDetachedFalling: Boolean = false
        private set
    var isFinished: Boolean = false
        private set

    val tornFraction: Float
        get() = (attachLeft + (1f - attachRight)).coerceIn(0f, 1f)

    val attachedSpan: Float
        get() = (attachRight - attachLeft).coerceAtLeast(0f)

    val isPartiallyTorn: Boolean
        get() = !isDetachedFalling && !isFinished && tornFraction >= 0.04f

    // Gesture & low-pass pointer state
    private var sideLocked: Boolean = false
    private var gestureStartAttachLeft: Float = 0f
    private var gestureStartAttachRight: Float = 1f
    private var grabX: Float = 0f
    private var grabY: Float = 0f
    private var grabU: Float = 0f
    private var grabV: Float = 0f
    private var rawCurX: Float = 0f
    private var rawCurY: Float = 0f
    private var fingerX: Float = 0f
    private var fingerY: Float = 0f
    private var curVelX: Float = 0f
    private var curVelY: Float = 0f
    private var lastToothCount: Int = 0

    // Detachment timer
    private var flutterTime: Float = 0f

    // Fixed-step simulation accumulator & settle tracking
    private var simAccum: Float = 0f
    private var settled: Boolean = true
    private var settleSteps: Int = 0
    private var simAsleep: Boolean = false
    private var calmSteps: Int = 0
    private var stillTime: Float = 0f
    private var lastWakeCurX: Float = 0f
    private var lastWakeCurY: Float = 0f
    private var lastWakeAttachL: Float = 0f
    private var lastWakeAttachR: Float = 1f

    private val rng = Random(20261210L)
    private val dustParticles = ArrayList<PaperDustParticle>(96)

    private val countX = COLS + 1
    private val countY = ROWS + 1
    private val totalVerts = countX * countY

    private val restU = FloatArray(totalVerts) { idx -> (idx % countX).toFloat() / COLS }
    private val restV = FloatArray(totalVerts) { idx -> (idx / countX).toFloat() / ROWS }
    private val triIndices = IntArray(COLS * ROWS * 6)

    // PBD soft-body vertex buffers
    private val x = FloatArray(totalVerts)
    private val y = FloatArray(totalVerts)
    private val z = FloatArray(totalVerts)
    private val ox = FloatArray(totalVerts)
    private val oy = FloatArray(totalVerts)
    private val oz = FloatArray(totalVerts)
    private val fixedMask = BooleanArray(totalVerts)
    private val grippedMask = BooleanArray(totalVerts)

    // Prebuilt distance constraints (structural + shear + bending)
    private val cIdxA: IntArray
    private val cIdxB: IntArray
    private val cStiff: FloatArray
    private val cRest: FloatArray
    private val constraintCount: Int

    init {
        var p = 0
        for (j in 0 until ROWS) {
            for (i in 0 until COLS) {
                val a = j * countX + i
                val b = a + 1
                val c = (j + 1) * countX + i
                val d = c + 1
                // Right-handed (+Z out-of-screen in Y-down coords): screenCross > 0 for front-facing triangles
                triIndices[p++] = a; triIndices[p++] = b; triIndices[p++] = d
                triIndices[p++] = a; triIndices[p++] = d; triIndices[p++] = c
            }
        }

        val maxConstraints =
            COLS * (ROWS + 1) + // horizontal structural
                (COLS + 1) * ROWS + // vertical structural
                COLS * ROWS * 2 + // shear diagonals
                (COLS - 1) * (ROWS + 1) + // horizontal bend (skip 1)
                (COLS + 1) * (ROWS - 1) + // vertical bend (skip 1)
                (COLS - 2) * (ROWS + 1) + // horizontal bend (skip 2)
                (COLS + 1) * (ROWS - 2) + // vertical bend (skip 2)
                (COLS - 1) * (ROWS - 1) * 2 // diagonal bend (skip 2)

        cIdxA = IntArray(maxConstraints)
        cIdxB = IntArray(maxConstraints)
        cStiff = FloatArray(maxConstraints)
        cRest = FloatArray(maxConstraints)

        var ci = 0
        fun addConstraint(a: Int, b: Int, stiff: Float) {
            cIdxA[ci] = a
            cIdxB[ci] = b
            cStiff[ci] = stiff
            ci++
        }

        // Structural horizontal
        for (j in 0..ROWS) {
            for (i in 0 until COLS) {
                val a = j * countX + i
                addConstraint(a, a + 1, K_STRUCT)
            }
        }
        // Structural vertical
        for (j in 0 until ROWS) {
            for (i in 0..COLS) {
                val a = j * countX + i
                addConstraint(a, a + countX, K_STRUCT)
            }
        }
        // Shear diagonals
        for (j in 0 until ROWS) {
            for (i in 0 until COLS) {
                val a = j * countX + i
                val b = a + 1
                val c = a + countX
                val d = c + 1
                addConstraint(a, d, K_SHEAR)
                addConstraint(b, c, K_SHEAR)
            }
        }
        // Bending horizontal (i, j) - (i + 2, j)
        for (j in 0..ROWS) {
            for (i in 0 until COLS - 1) {
                val a = j * countX + i
                addConstraint(a, a + 2, K_BEND)
            }
        }
        // Bending vertical (i, j) - (i, j + 2)
        for (j in 0 until ROWS - 1) {
            for (i in 0..COLS) {
                val a = j * countX + i
                addConstraint(a, a + countX * 2, K_BEND)
            }
        }
        // Long-range horizontal bend (i, j) - (i + 3, j)
        for (j in 0..ROWS) {
            for (i in 0 until COLS - 2) {
                val a = j * countX + i
                addConstraint(a, a + 3, K_BEND_LONG)
            }
        }
        // Long-range vertical bend (i, j) - (i, j + 3)
        for (j in 0 until ROWS - 2) {
            for (i in 0..COLS) {
                val a = j * countX + i
                addConstraint(a, a + countX * 3, K_BEND_LONG)
            }
        }
        // Diagonal skip-2 bend
        for (j in 0 until ROWS - 1) {
            for (i in 0 until COLS - 1) {
                val a = j * countX + i
                val b = a + 2
                val c = (j + 2) * countX + i
                val d = c + 2
                addConstraint(a, d, K_BEND_LONG)
                addConstraint(b, c, K_BEND_LONG)
            }
        }

        constraintCount = ci
        recomputeRestLengths()
        resetMeshToRest()
    }

    private fun recomputeRestLengths() {
        val w = widthPx
        val h = heightPx
        for (c in 0 until constraintCount) {
            val a = cIdxA[c]
            val b = cIdxB[c]
            val dx = (restU[b] - restU[a]) * w
            val dy = (restV[b] - restV[a]) * h
            cRest[c] = hypot(dx, dy)
        }
    }

    private fun resetMeshToRest() {
        val w = widthPx
        val h = heightPx
        for (idx in 0 until totalVerts) {
            val rx = restU[idx] * w
            val ry = restV[idx] * h
            x[idx] = rx
            y[idx] = ry
            z[idx] = 0f
            ox[idx] = rx
            oy[idx] = ry
            oz[idx] = 0f
        }
        settled = true
        settleSteps = 0
        simAccum = 0f
    }

    fun resize(w: Float, h: Float) {
        val nw = w.coerceAtLeast(160f)
        val nh = h.coerceAtLeast(160f)
        if (abs(nw - widthPx) < 1f && abs(nh - heightPx) < 1f) return
        val sx = nw / widthPx
        val sy = nh / heightPx
        widthPx = nw
        heightPx = nh
        grabX *= sx; grabY *= sy
        rawCurX *= sx; rawCurY *= sy
        fingerX *= sx; fingerY *= sy
        for (idx in 0 until totalVerts) {
            x[idx] *= sx; ox[idx] *= sx
            y[idx] *= sy; oy[idx] *= sy
            z[idx] *= sx; oz[idx] *= sx
        }
        recomputeRestLengths()
        for (d in dustParticles) {
            d.x *= sx; d.y *= sy; d.z *= sx
        }
    }

    fun resetToFreshPaper() {
        isTearing = false
        sideLocked = false
        isDetachedFalling = false
        isFinished = false
        attachLeft = 0f
        attachRight = 1f
        gestureStartAttachLeft = 0f
        gestureStartAttachRight = 1f
        flutterTime = 0f
        lastToothCount = 0
        curVelX = 0f
        curVelY = 0f
        simAsleep = false
        calmSteps = 0
        stillTime = 0f
        dustParticles.clear()
        resetMeshToRest()
    }

    fun beginTear(localX: Float, localY: Float) {
        if (isDetachedFalling || isFinished) return
        isTearing = true
        sideLocked = false
        settled = false
        settleSteps = 0
        simAsleep = false
        calmSteps = 0
        stillTime = 0f
        gestureStartAttachLeft = attachLeft
        gestureStartAttachRight = attachRight
        grabX = localX.coerceIn(2f, widthPx - 2f)
        grabY = localY.coerceIn(2f, heightPx - 2f)
        grabU = (grabX / widthPx).coerceIn(0f, 1f)
        grabV = (grabY / heightPx).coerceIn(0f, 1f)
        rawCurX = grabX
        rawCurY = grabY
        fingerX = grabX
        fingerY = grabY
        lastWakeCurX = rawCurX
        lastWakeCurY = rawCurY
        lastWakeAttachL = attachLeft
        lastWakeAttachR = attachRight
        curVelX = 0f
        curVelY = 0f
        lastToothCount = (tornFraction * CUTTER_TEETH).toInt()
    }

    fun updateTear(localX: Float, localY: Float, dtSec: Float): TopTearStepFeedback {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        if (!isTearing || isDetachedFalling) return TopTearStepFeedback()

        val curX = localX.coerceIn(-widthPx * 0.65f, widthPx * 1.65f)
        val curY = localY.coerceIn(-heightPx * 0.45f, heightPx * 1.45f)
        curVelX = ((curX - rawCurX) / dt).coerceIn(-widthPx * 5f, widthPx * 5f)
        curVelY = ((curY - rawCurY) / dt).coerceIn(-heightPx * 5f, heightPx * 5f)
        rawCurX = curX
        rawCurY = curY

        val dx = curX - grabX
        val dy = curY - grabY
        val dragDist = hypot(dx, dy)

        if (!sideLocked) {
            val slop = (widthPx * 0.018f).coerceIn(5f, 13f)
            if (dragDist < slop) {
                return TopTearStepFeedback()
            }
            val span = max(0.05f, attachRight - attachLeft)
            val uRel = ((grabU - attachLeft) / span).coerceIn(0f, 1f)
            activeSide = when {
                uRel < 0.34f -> TearSide.LEFT
                uRel > 0.66f -> TearSide.RIGHT
                dx > 4f -> TearSide.LEFT
                dx < -4f -> TearSide.RIGHT
                uRel <= 0.5f -> TearSide.LEFT
                else -> TearSide.RIGHT
            }
            sideLocked = true
        }

        val dir = if (activeSide == TearSide.LEFT) 1f else -1f
        val crossPull = dx * dir
        val outwardPull = max(0f, -crossPull)
        val downPull = max(0f, dy)
        val upPull = max(0f, -dy)

        val spanAtStart = max(0.05f, gestureStartAttachRight - gestureStartAttachLeft)
        val uRel = ((grabU - gestureStartAttachLeft) / spanAtStart).coerceIn(0f, 1f)
        val centerExtra = 1f - abs(uRel - 0.5f) * 2f

        val slackPx = widthPx * (0.04f + 0.11f * grabV + 0.04f * centerExtra.coerceIn(0f, 1f))
        val tearSpanPx = widthPx * (0.86f + 0.14f * grabV)

        val lateralPull = max(max(0f, crossPull), outwardPull * 0.82f)
        val verticalPull = downPull * 0.65f + upPull * 0.22f
        val effectivePull = hypot(lateralPull, verticalPull)

        val baseTorn = if (activeSide == TearSide.LEFT) gestureStartAttachLeft else (1f - gestureStartAttachRight)
        val rawTarget = ((effectivePull - slackPx) / tearSpanPx).coerceIn(0f, 1f)
        val effectiveTorn = if (baseTorn > 0.02f) {
            (baseTorn + rawTarget * (1f - baseTorn * 0.15f)).coerceIn(0f, 1f)
        } else {
            rawTarget
        }

        val prevTorn = tornFraction
        if (activeSide == TearSide.LEFT) {
            attachLeft = max(attachLeft, effectiveTorn).coerceIn(0f, attachRight)
        } else {
            attachRight = min(attachRight, 1f - effectiveTorn).coerceIn(attachLeft, 1f)
        }

        val newTorn = tornFraction
        val tearDelta = (newTorn - prevTorn).coerceAtLeast(0f)
        val toothIndexNow = (newTorn * CUTTER_TEETH).toInt()
        val toothTicks = (toothIndexNow - lastToothCount).coerceAtLeast(0)
        if (toothTicks > 0) {
            lastToothCount = toothIndexNow
            val tipX = if (activeSide == TearSide.LEFT) attachLeft * widthPx else attachRight * widthPx
            spawnDust(tipX, 4f, z = 10f, count = min(2, toothTicks))
        }

        val snapSpeed = ((tearDelta / dt) / 1.35f).coerceIn(0f, 1f)
        val feedbackIntensity = max(snapSpeed, if (toothTicks > 0) 0.42f else 0f)

        if (attachRight - attachLeft <= 0.03f) {
            triggerFullDetachment()
            return TopTearStepFeedback(snapIntensity = 1f, toothTicks = toothTicks.coerceAtLeast(1), detachedNow = true)
        }

        return TopTearStepFeedback(
            snapIntensity = feedbackIntensity,
            toothTicks = toothTicks,
            detachedNow = false
        )
    }

    /**
     * Advances soft-body physics, filtered pointer, and dust at steady VSync cadence
     * without mutating [attachLeft] or [attachRight].
     */
    fun stepWhileTearing(dtSec: Float) {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)
        if (!isTearing || isDetachedFalling) return
        simulate(dt)
    }

    /**
     * Releases finger mid-tear:
     * - If tornFraction < 0.06f: springs intact back onto cutter bar (returns false).
     * - If >= 0.92f (or >= 0.82f with strong release velocity): snaps free and flutters away.
     * - Otherwise: permanently retains torn top gap and critically-damps to calm hanging droop.
     */
    fun releaseTear(): Boolean {
        if (!isTearing || isDetachedFalling) return false
        isTearing = false
        sideLocked = false
        settled = false
        settleSteps = 0
        simAsleep = false
        calmSteps = 0
        stillTime = 0f

        val releaseSpeed = hypot(curVelX, curVelY)
        if (tornFraction >= 0.92f || (tornFraction >= 0.82f && releaseSpeed > widthPx * 0.95f)) {
            if (activeSide == TearSide.LEFT) attachLeft = attachRight else attachRight = attachLeft
            triggerFullDetachment()
            return false
        }

        if (tornFraction < 0.06f) {
            attachLeft = 0f
            attachRight = 1f
            return false
        }

        return true
    }

    fun stepAnimation(dtSec: Float) {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)

        if (isDetachedFalling) {
            flutterTime += dt
            simulate(dt)
            if (flutterTime >= 0.55f) {
                isDetachedFalling = false
                isFinished = true
                settled = true
            }
            return
        }

        if (!isTearing && !settled) {
            simulate(dt)
        }
    }

    private fun triggerFullDetachment() {
        isTearing = false
        sideLocked = false
        isDetachedFalling = true
        settled = false
        settleSteps = 0
        simAsleep = false
        calmSteps = 0
        stillTime = 0f
        flutterTime = 0f

        val dir = if (activeSide == TearSide.LEFT) 1f else -1f
        val endX = if (activeSide == TearSide.LEFT) attachLeft * widthPx else attachRight * widthPx
        spawnDust(endX, 4f, z = 18f, count = 8)

        val vx0 = (curVelX * 0.30f).coerceIn(-widthPx * 1.3f, widthPx * 1.3f) + dir * widthPx * 0.35f
        val vy0 = (curVelY * 0.30f).coerceIn(-heightPx * 0.55f, heightPx * 0.85f) + heightPx * 0.15f
        val vz0 = widthPx * 0.50f
        for (idx in 0 until totalVerts) {
            ox[idx] = x[idx] - vx0 * SUBSTEP_H
            oy[idx] = y[idx] - vy0 * SUBSTEP_H
            oz[idx] = z[idx] - vz0 * SUBSTEP_H
        }
    }

    // ==================== Damped Verlet + PBD Soft-Body Simulation ====================

    private fun isVertexPinned(idx: Int): Boolean {
        if (isDetachedFalling) return false
        val j = idx / countX
        if (j != 0) return false
        val u = restU[idx]
        return u >= attachLeft - 1e-4f && u <= attachRight + 1e-4f
    }

    private fun simulate(dt: Float) {
        if (isTearing) {
            if (abs(rawCurX - lastWakeCurX) > 0.5f ||
                abs(rawCurY - lastWakeCurY) > 0.5f ||
                attachLeft != lastWakeAttachL ||
                attachRight != lastWakeAttachR
            ) {
                simAsleep = false
                calmSteps = 0
                stillTime = 0f
                lastWakeCurX = rawCurX
                lastWakeCurY = rawCurY
                lastWakeAttachL = attachLeft
                lastWakeAttachR = attachRight
            } else {
                stillTime += dt
                if (stillTime >= 0.30f) {
                    simAsleep = true
                }
            }
            if (simAsleep) {
                simAccum = 0f
                return
            }
        }
        simAccum += dt.coerceAtMost(0.05f)
        var steps = 0
        while (simAccum >= SUBSTEP_H && steps < MAX_SUBSTEPS_PER_CALL) {
            substep(SUBSTEP_H)
            simAccum -= SUBSTEP_H
            steps++
        }
        if (steps == MAX_SUBSTEPS_PER_CALL && simAccum >= SUBSTEP_H) {
            simAccum = 0f
        }
    }

    private fun substep(h: Float) {
        val w = widthPx
        val height = heightPx

        // 5. Low-pass finger position smoothly at fixed substep
        val fingerK = 1f - exp(-40f * h)
        fingerX += (rawCurX - fingerX) * fingerK
        fingerY += (rawCurY - fingerY) * fingerK

        // Precompute kinematic grip parameters if actively tearing
        val hasGrab = isTearing && sideLocked && !isDetachedFalling
        var grabTx = 0f
        var grabTy = 0f
        var grabTz = 0f
        var grabCosT = 1f
        var grabSinT = 0f
        val gripR = w * 0.11f
        val gripRSq = gripR * gripR

        if (hasGrab) {
            val dir = if (activeSide == TearSide.LEFT) 1f else -1f
            val gdx = fingerX - grabX
            val gdy = fingerY - grabY
            val dragDist = hypot(gdx, gdy)
            val crossPull = gdx * dir
            val outwardPull = max(0f, -crossPull)
            val upPull = max(0f, -gdy)
            val curlDrive = max(0f, crossPull) + upPull + outwardPull * 0.15f
            val zLift = min(w * 0.26f, max(dragDist * 0.20f, curlDrive * 0.55f))

            val pinX = grabX.coerceIn(attachLeft * w, attachRight * w)
            val pivotDist = hypot(grabX - pinX, grabY)
            val maxReach = pivotDist * 1.02f

            var tx = fingerX
            var ty = fingerY
            var tz = zLift

            val rx = tx - pinX
            val ry = ty
            val rz = tz
            val reachLen = sqrt(rx * rx + ry * ry + rz * rz)
            if (reachLen > maxReach && reachLen > 1e-4f) {
                val s = maxReach / reachLen
                tx = pinX + rx * s
                ty = ry * s
                tz = rz * s
            }

            val theta = if (pivotDist < w * 0.03f) {
                0f
            } else {
                val a0 = atan2(grabY, grabX - pinX)
                val a1 = atan2(ty, tx - pinX)
                var diff = a1 - a0
                val twoPi = 2f * PI.toFloat()
                while (diff > PI.toFloat()) diff -= twoPi
                while (diff < -PI.toFloat()) diff += twoPi
                diff.coerceIn(-1.2f, 1.2f)
            }
            grabCosT = cos(theta)
            grabSinT = sin(theta)
            grabTx = tx
            grabTy = ty
            grabTz = tz
        }

        // Rebuild fixedMask (pinned || gripped) once per substep
        for (idx in 0 until totalVerts) {
            val pinned = isVertexPinned(idx)
            var gripped = false
            if (hasGrab && !pinned) {
                val dxr = restU[idx] * w - grabX
                val dyr = restV[idx] * height - grabY
                if (dxr * dxr + dyr * dyr <= gripRSq) {
                    gripped = true
                }
            }
            grippedMask[idx] = gripped
            fixedMask[idx] = pinned || gripped
        }

        // 1. Pins on top row [attachLeft .. attachRight]
        for (i in 0..COLS) {
            val u = restU[i]
            val pinned = !isDetachedFalling && u >= attachLeft - 1e-4f && u <= attachRight + 1e-4f
            if (pinned) {
                val rx = u * w
                val dxr = rx - x[i]
                val dyr = 0f - y[i]
                val dzr = 0f - z[i]
                val distSq = dxr * dxr + dyr * dyr + dzr * dzr
                if (distSq < 0.0001f) {
                    x[i] = rx; y[i] = 0f; z[i] = 0f
                    ox[i] = rx; oy[i] = 0f; oz[i] = 0f
                } else {
                    x[i] += dxr * 0.35f
                    y[i] += dyr * 0.35f
                    z[i] += dzr * 0.35f
                    ox[i] = x[i]
                    oy[i] = y[i]
                    oz[i] = z[i]
                }
            }
        }

        // 2. Verlet integrate free vertices
        val damp = when {
            isDetachedFalling -> 1.2f
            isTearing -> 36f
            else -> 15f
        }
        val velDecay = exp(-damp * h)
        val h2 = h * h
        val gravY = if (isDetachedFalling) height * 2.2f else 0f
        val memKBase = if (isDetachedFalling) 0f else K_MEM
        val fallScale = w * 0.22f
        val droopAmp = w * 0.015f
        val curlAmp = w * 0.055f
        val domeS = w * 0.22f
        val domeDenom = 2f * domeS * domeS

        for (idx in 0 until totalVerts) {
            if (fixedMask[idx]) continue

            val px = x[idx]
            val py = y[idx]
            val pz = z[idx]

            val vx = (px - ox[idx]) * velDecay
            val vy = (py - oy[idx]) * velDecay
            val vz = (pz - oz[idx]) * velDecay

            ox[idx] = px
            oy[idx] = py
            oz[idx] = pz

            var ax = 0f
            var ay = gravY
            var az = 0f

            if (memKBase > 0f) {
                val u = restU[idx]
                val v = restV[idx]
                val rx = u * w
                val ry = v * height

                val tornMaskL = smoothstep(0f, 0.10f, attachLeft - u)
                val tornMaskR = smoothstep(0f, 0.10f, u - attachRight)
                val tm = max(tornMaskL, tornMaskR)
                val fall = exp(-(v * height) / fallScale)
                val tx = rx
                val ty = ry + droopAmp * tm * fall
                var tz = curlAmp * tm * fall
                var kMem = memKBase

                if (hasGrab) {
                    val dxg = rx - grabX
                    val dyg = ry - grabY
                    val d2 = dxg * dxg + dyg * dyg
                    val g = exp(-d2 / domeDenom)
                    kMem = memKBase * (1f - 0.55f * g)
                    tz = max(tz, grabTz * g * 0.85f)
                }

                ax += kMem * (tx - px)
                ay += kMem * (ty - py)
                az += kMem * (tz - pz)
            }

            x[idx] = px + vx + ax * h2
            y[idx] = py + vy + ay * h2
            z[idx] = pz + vz + az * h2
        }

        fun applyKinematicGrip() {
            if (!hasGrab) return
            for (idx in 0 until totalVerts) {
                if (!grippedMask[idx]) continue
                val dxr = restU[idx] * w - grabX
                val dyr = restV[idx] * height - grabY
                val gx = grabTx + dxr * grabCosT - dyr * grabSinT
                val gy = grabTy + dxr * grabSinT + dyr * grabCosT
                x[idx] = gx
                y[idx] = gy
                z[idx] = grabTz
                ox[idx] = gx
                oy[idx] = gy
                oz[idx] = grabTz
            }
        }

        // 3. Place kinematic grip before constraint iterations
        applyKinematicGrip()

        // 4. PBD constraint iterations (symmetric Gauss-Seidel sweep)
        for (iter in 0 until PBD_ITERATIONS) {
            applyKinematicGrip()

            val forward = (iter and 1) == 0
            var c = if (forward) 0 else (constraintCount - 1)
            val step = if (forward) 1 else -1
            for (k in 0 until constraintCount) {
                val a = cIdxA[c]
                val b = cIdxB[c]
                val fixA = fixedMask[a]
                val fixB = fixedMask[b]
                if (!fixA || !fixB) {
                    val dx = x[b] - x[a]
                    val dy = y[b] - y[a]
                    val dz = z[b] - z[a]
                    val dist = sqrt(dx * dx + dy * dy + dz * dz)
                    if (dist >= 1e-5f) {
                        val diff = (dist - cRest[c]) / dist
                        val corr = diff * cStiff[c]

                        if (fixA) {
                            x[b] -= dx * corr
                            y[b] -= dy * corr
                            z[b] -= dz * corr
                        } else if (fixB) {
                            x[a] += dx * corr
                            y[a] += dy * corr
                            z[a] += dz * corr
                        } else {
                            val half = corr * 0.5f
                            x[a] += dx * half
                            y[a] += dy * half
                            z[a] += dz * half
                            x[b] -= dx * half
                            y[b] -= dy * half
                            z[b] -= dz * half
                        }
                    }
                }
                c += step
            }

            // Printer plane constraint: paper cannot penetrate behind z = 0
            for (idx in 0 until totalVerts) {
                if (z[idx] < 0f) z[idx] = 0f
            }
        }

        // Track settle convergence when released, or sleep when held steady
        if (!isTearing && !isDetachedFalling) {
            var maxStepSq = 0f
            for (idx in 0 until totalVerts) {
                val sx = x[idx] - ox[idx]
                val sy = y[idx] - oy[idx]
                val sz = z[idx] - oz[idx]
                val stepSq = sx * sx + sy * sy + sz * sz
                if (stepSq > maxStepSq) maxStepSq = stepSq
            }
            if (maxStepSq < 0.0001f) { // < 0.01f
                settleSteps++
                if (settleSteps >= 10) {
                    settled = true
                    if (!isPartiallyTorn) {
                        resetMeshToRest()
                    }
                }
            } else {
                settleSteps = 0
                settled = false
            }
        } else if (isTearing && !isDetachedFalling) {
            var maxStepSq = 0f
            for (idx in 0 until totalVerts) {
                val sx = x[idx] - ox[idx]
                val sy = y[idx] - oy[idx]
                val sz = z[idx] - oz[idx]
                val stepSq = sx * sx + sy * sy + sz * sz
                if (stepSq > maxStepSq) maxStepSq = stepSq
            }
            if (maxStepSq < 0.04f * 0.04f) {
                calmSteps++
                if (calmSteps >= 10) {
                    simAsleep = true
                    lastWakeCurX = rawCurX
                    lastWakeCurY = rawCurY
                    lastWakeAttachL = attachLeft
                    lastWakeAttachR = attachRight
                }
            } else {
                calmSteps = 0
            }
        }
    }

    // ==================== Unified Thick-Paper 3D Surface Deformation ====================

    fun buildRenderFrame(): TopTearRenderFrame {
        if (isFinished) {
            return TopTearRenderFrame(
                frontTris = emptyList(),
                backTris = emptyList(),
                paperTris = emptyList(),
                edgeWallTris = emptyList(),
                pulpTris = emptyList(),
                stubTris = buildTopStubTris(0f, 1f),
                fiberStrands = emptyList(),
                dustParticles = dustParticles.toList(),
                hasActiveRender = false,
                isDetached = true,
                isFinished = true,
                ripProgress = 1f,
                attachLeft = attachLeft,
                attachRight = attachRight,
                shadowAlpha = 0f,
                globalFade = 0f,
                needsAnimation = false
            )
        }

        val needMesh = isTearing || isDetachedFalling || isPartiallyTorn ||
            !settled || dustParticles.isNotEmpty()

        if (!needMesh) {
            return TopTearRenderFrame(
                frontTris = emptyList(),
                backTris = emptyList(),
                paperTris = emptyList(),
                edgeWallTris = emptyList(),
                pulpTris = emptyList(),
                stubTris = emptyList(),
                fiberStrands = emptyList(),
                dustParticles = emptyList(),
                hasActiveRender = false,
                isDetached = false,
                isFinished = false,
                ripProgress = tornFraction,
                attachLeft = attachLeft,
                attachRight = attachRight,
                shadowAlpha = 0f,
                globalFade = 1f,
                needsAnimation = false
            )
        }

        val w = widthPx
        val h = heightPx
        val px = x.copyOf()
        val py = y.copyOf()
        val pz = z.copyOf()

        val fade = if (isDetachedFalling) {
            (1f - (flutterTime / 0.55f).coerceIn(0f, 1f) * 0.85f)
        } else {
            1f
        }

        var maxZ = 0f
        for (i in 0 until totalVerts) {
            if (pz[i] > maxZ) maxZ = pz[i]
        }
        val bend = (maxZ / (w * 0.20f)).coerceIn(0f, 1f)

        // Accumulate smooth area-weighted 3D normals
        val nx = FloatArray(totalVerts)
        val ny = FloatArray(totalVerts)
        val nz = FloatArray(totalVerts)
        val triCount = triIndices.size / 3
        for (t in 0 until triCount) {
            val a = triIndices[t * 3]
            val b = triIndices[t * 3 + 1]
            val c = triIndices[t * 3 + 2]
            val abx = px[b] - px[a]; val aby = py[b] - py[a]; val abz = pz[b] - pz[a]
            val acx = px[c] - px[a]; val acy = py[c] - py[a]; val acz = pz[c] - pz[a]
            val fnx = aby * acz - abz * acy
            val fny = abz * acx - abx * acz
            val fnz = abx * acy - aby * acx
            nx[a] += fnx; ny[a] += fny; nz[a] += fnz
            nx[b] += fnx; ny[b] += fny; nz[b] += fnz
            nx[c] += fnx; ny[c] += fny; nz[c] += fnz
        }

        val lx = -0.26f; val ly = -0.44f; val lz = 0.86f
        val lLen = sqrt(lx * lx + ly * ly + lz * lz)
        val nLx = lx / lLen; val nLy = ly / lLen; val nLz = lz / lLen

        val hx = nLx; val hy = nLy; val hz = nLz + 1f
        val hLen = sqrt(hx * hx + hy * hy + hz * hz)
        val nHx = hx / hLen; val nHy = hy / hLen; val nHz = hz / hLen

        val unx = FloatArray(totalVerts)
        val uny = FloatArray(totalVerts)
        val unz = FloatArray(totalVerts)
        val sx = FloatArray(totalVerts)
        val sy = FloatArray(totalVerts)
        val shx = FloatArray(totalVerts)
        val shy = FloatArray(totalVerts)
        val shadeFront = FloatArray(totalVerts)
        val colFront = IntArray(totalVerts)
        val colBack = IntArray(totalVerts)

        val focal = w * 2.65f
        val camCx = w * 0.5f
        val camCy = h * 0.42f
        val tipX = if (activeSide == TearSide.LEFT) attachLeft * w else attachRight * w

        for (i in 0 until totalVerts) {
            val zVal = pz[i]
            val scale = focal / max(focal * 0.35f, focal - zVal)
            val vx = camCx + (px[i] - camCx) * scale
            val vy = camCy + (py[i] - camCy) * scale
            sx[i] = vx
            sy[i] = vy

            val zElev = max(0f, zVal)
            shx[i] = vx + zElev * 0.16f + 2.5f
            shy[i] = vy + zElev * 0.28f + 5f

            val nLen = sqrt(nx[i] * nx[i] + ny[i] * ny[i] + nz[i] * nz[i]).coerceAtLeast(1e-4f)
            val ux = nx[i] / nLen
            val uy = ny[i] / nLen
            val uz = nz[i] / nLen
            unx[i] = ux; uny[i] = uy; unz[i] = uz

            val dotFront = (ux * nLx + uy * nLy + uz * nLz).coerceIn(0f, 1f)
            val dotBack = ((-ux) * nLx + (-uy) * nLy + (-uz) * nLz).coerceIn(0f, 1f)

            val dotNH = (ux * nHx + uy * nHy + uz * nHz).coerceIn(0f, 1f)
            val spec = dotNH.pow(12f) * 0.12f * bend

            val tipDist = hypot(px[i] - tipX, py[i])
            val tipAo = if (tornFraction > 0.02f) exp(-(tipDist * tipDist) / (w * w * 0.015f)) * 0.08f else 0f

            val fBright = ((0.66f + 0.36f * dotFront - tipAo + spec) * fade).coerceIn(0.45f, 1.06f)
            val bBright = ((0.60f + 0.36f * dotBack) * fade).coerceIn(0.42f, 1.00f)

            shadeFront[i] = fBright
            colFront[i] = packFrontTint(fBright)
            colBack[i] = packBackTint(bBright)
        }

        // Separate front-facing and back-facing passes so grazing crest triangles never interleave/flash
        val frontList = ArrayList<RenderTriangle>(triCount)
        val backList = ArrayList<RenderTriangle>(triCount / 2)
        for (t in 0 until triCount) {
            val a = triIndices[t * 3]
            val b = triIndices[t * 3 + 1]
            val c = triIndices[t * 3 + 2]
            val ax = sx[a]; val ay = sy[a]
            val bx = sx[b]; val by = sy[b]
            val cx = sx[c]; val cy = sy[c]
            val screenCross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
            val isFront = screenCross >= 0f
            val cols = if (isFront) colFront else colBack
            val avgZ = (pz[a] + pz[b] + pz[c]) / 3f

            val tri = RenderTriangle(
                x0 = ax, y0 = ay, u0 = restU[a] * w, v0 = restV[a] * h, c0 = cols[a],
                x1 = bx, y1 = by, u1 = restU[b] * w, v1 = restV[b] * h, c1 = cols[b],
                x2 = cx, y2 = cy, u2 = restU[c] * w, v2 = restV[c] * h, c2 = cols[c],
                sx0 = shx[a], sy0 = shy[a],
                sx1 = shx[b], sy1 = shy[b],
                sx2 = shx[c], sy2 = shy[c],
                avgZ = avgZ,
                isFront = isFront
            )
            if (isFront) frontList.add(tri) else backList.add(tri)
        }
        val zOrder = compareBy<RenderTriangle>({ it.avgZ }, { it.v0 }, { it.u0 }, { it.v1 }, { it.u1 })
        frontList.sortWith(zOrder)
        backList.sortWith(zOrder)
        val combinedPaper = ArrayList<RenderTriangle>(frontList.size + backList.size)
        combinedPaper.addAll(frontList)
        combinedPaper.addAll(backList)

        val edgeWalls = buildEdgeThicknessWalls(px, py, pz, unx, uny, unz, sx, sy, fade, focal, camCx, camCy)
        val pulpTris = buildTornTopPulpRim(sx, sy, pz, shadeFront, fade)
        val stubTris = buildTopStubTris(
            leftSpan = if (isDetachedFalling) 1f else attachLeft,
            rightStart = if (isDetachedFalling) 1f else attachRight
        )
        val fibers = buildTipFiberStrands(sx, sy)

        val shadowOp = if (isDetachedFalling) {
            0.30f * fade
        } else {
            (0.12f + 0.26f * bend).coerceIn(0.12f, 0.38f)
        }

        return TopTearRenderFrame(
            frontTris = frontList,
            backTris = backList,
            paperTris = combinedPaper,
            edgeWallTris = edgeWalls,
            pulpTris = pulpTris,
            stubTris = stubTris,
            fiberStrands = fibers,
            dustParticles = dustParticles.toList(),
            hasActiveRender = true,
            isDetached = isDetachedFalling,
            isFinished = false,
            ripProgress = tornFraction,
            attachLeft = attachLeft,
            attachRight = attachRight,
            shadowAlpha = shadowOp,
            globalFade = fade,
            needsAnimation = isTearing || isDetachedFalling || !settled || dustParticles.isNotEmpty()
        )
    }

    /**
     * Extrudes true 3D lit ivory paper thickness walls around the receipt perimeter
     * (left, right, bottom, and torn top segments) so folded crests & borders read as cardstock.
     */
    private fun buildEdgeThicknessWalls(
        px: FloatArray,
        py: FloatArray,
        pz: FloatArray,
        unx: FloatArray,
        uny: FloatArray,
        unz: FloatArray,
        sx: FloatArray,
        sy: FloatArray,
        fade: Float,
        focal: Float,
        camCx: Float,
        camCy: Float
    ): List<PulpTriangle> {
        val w = widthPx
        val thicknessZ = (w * 0.014f).coerceIn(3.5f, 6.0f)
        val thicknessXY = (w * 0.006f).coerceIn(1.8f, 3.2f)
        val litColor = packEdgeWallColor(0.95f * fade)
        val shadowColor = packEdgeWallColor(0.76f * fade)

        val out = ArrayList<PulpTriangle>((COLS * 2 + ROWS * 2) * 2)

        fun extrudeBackScreen(edgeIdx: Int, innerIdx: Int): Pair<Float, Float> {
            var ox = px[edgeIdx] - px[innerIdx]
            var oy = py[edgeIdx] - py[innerIdx]
            var oz = pz[edgeIdx] - pz[innerIdx]
            val oLen = sqrt(ox * ox + oy * oy + oz * oz).coerceAtLeast(1e-4f)
            ox /= oLen; oy /= oLen; oz /= oLen

            val bx = px[edgeIdx] - unx[edgeIdx] * thicknessZ * 0.45f + ox * thicknessXY
            val by = py[edgeIdx] - uny[edgeIdx] * thicknessZ * 0.45f + oy * thicknessXY
            val depthDrop = max(thicknessZ * 0.65f, abs(unz[edgeIdx]) * thicknessZ)
            val bz = (pz[edgeIdx] - depthDrop).coerceIn(-w * 0.25f, w * 0.62f)
            val scale = focal / max(focal * 0.35f, focal - bz)
            return (camCx + (bx - camCx) * scale) to (camCy + (by - camCy) * scale)
        }

        fun addWallSegment(k0: Int, in0: Int, k1: Int, in1: Int, color: Int) {
            val f0x = sx[k0]; val f0y = sy[k0]
            val f1x = sx[k1]; val f1y = sy[k1]
            val (b0x, b0y) = extrudeBackScreen(k0, in0)
            val (b1x, b1y) = extrudeBackScreen(k1, in1)
            val zAvg = (pz[k0] + pz[k1]) * 0.5f - 0.5f
            out.add(PulpTriangle(f0x, f0y, color, f1x, f1y, color, b1x, b1y, color, zAvg))
            out.add(PulpTriangle(f0x, f0y, color, b1x, b1y, color, b0x, b0y, color, zAvg))
        }

        // Left border (lit)
        for (j in 0 until ROWS) {
            val k0 = j * countX
            val k1 = (j + 1) * countX
            addWallSegment(k0, k0 + 1, k1, k1 + 1, litColor)
        }
        // Right border (bevel shadow)
        for (j in 0 until ROWS) {
            val k0 = j * countX + COLS
            val k1 = (j + 1) * countX + COLS
            addWallSegment(k0, k0 - 1, k1, k1 - 1, shadowColor)
        }
        // Bottom border (bevel shadow)
        for (i in 0 until COLS) {
            val k0 = ROWS * countX + i
            val k1 = k0 + 1
            addWallSegment(k0, k0 - countX, k1, k1 - countX, shadowColor)
        }
        // Torn top border segments (lit)
        if (isDetachedFalling) {
            for (i in 0 until COLS) {
                addWallSegment(i, i + countX, i + 1, i + 1 + countX, litColor)
            }
        } else {
            val leftEndIdx = (attachLeft * COLS).toInt().coerceIn(0, COLS)
            for (i in 0 until leftEndIdx) {
                addWallSegment(i, i + countX, i + 1, i + 1 + countX, litColor)
            }
            val rightStartIdx = (attachRight * COLS).toInt().coerceIn(0, COLS)
            for (i in rightStartIdx until COLS) {
                addWallSegment(i, i + countX, i + 1, i + 1 + countX, litColor)
            }
        }

        return out
    }

    // ==================== Deterministic Multi-Octave Torn Fracture Edge ====================

    private fun hash1D(n: Int): Float {
        var x = n xor 20261210
        x = (x xor (x ushr 16)) * 0x45d9f3b
        x = (x xor (x ushr 16)) * 0x45d9f3b
        x = x xor (x ushr 16)
        return (x and 0x7FFFFFFF).toFloat() / 0x7FFFFFFF.toFloat()
    }

    private fun valueNoise1D(pos: Float, seedOffset: Int): Float {
        val fl = floor(pos).toInt()
        val f = pos - fl
        val t = f * f * (3f - 2f * f)
        val v0 = hash1D(fl + seedOffset)
        val v1 = hash1D(fl + 1 + seedOffset)
        return v0 + (v1 - v0) * t
    }

    /**
     * Pure deterministic multi-octave jagged paper tear profile in [0, 1] over material coordinate u.
     */
    private fun tearNoise(u: Float): Float {
        val n1 = valueNoise1D(u * 40f, 101)
        val n2 = valueNoise1D(u * 90f, 307)
        val n3 = valueNoise1D(u * 200f, 709)
        return (0.55f * n1 + 0.30f * n2 + 0.15f * n3).coerceIn(0f, 1f)
    }

    private fun buildTornTopPulpRim(
        sx: FloatArray,
        sy: FloatArray,
        pz: FloatArray,
        shadeFront: FloatArray,
        fade: Float
    ): List<PulpTriangle> {
        if (isDetachedFalling) {
            return buildTornSpanPulp(0, COLS, sx, sy, pz, shadeFront, fade, tipU = null)
        }
        val out = ArrayList<PulpTriangle>(COLS * 24)
        val leftEndIdx = (attachLeft * COLS).toInt().coerceIn(0, COLS)
        if (leftEndIdx > 0) {
            out.addAll(buildTornSpanPulp(0, leftEndIdx, sx, sy, pz, shadeFront, fade, tipU = attachLeft))
        }
        val rightStartIdx = (attachRight * COLS).toInt().coerceIn(0, COLS)
        if (rightStartIdx < COLS) {
            out.addAll(buildTornSpanPulp(rightStartIdx, COLS, sx, sy, pz, shadeFront, fade, tipU = attachRight))
        }
        return out
    }

    private fun buildTornSpanPulp(
        startI: Int,
        endI: Int,
        sx: FloatArray,
        sy: FloatArray,
        pz: FloatArray,
        shadeFront: FloatArray,
        fade: Float,
        tipU: Float?
    ): List<PulpTriangle> {
        val subs = 6
        val totalSegs = (endI - startI) * subs
        if (totalSegs <= 0) return emptyList()

        val out = ArrayList<PulpTriangle>(totalSegs * 4)
        val amp = (widthPx * 0.018f).coerceIn(4f, 9f)
        val outlineWidth = 1.2f
        val outlineAlpha = (0x40 * fade).toInt().coerceIn(0, 0x40)
        val outlineCol = (outlineAlpha shl 24) or 0x00A8987A

        fun samplePoint(i: Int, frac: Float, outArr: FloatArray) {
            val a0 = i
            val b0 = i + 1
            val a1 = countX + i
            val b1 = countX + i + 1

            val px = sx[a0] + (sx[b0] - sx[a0]) * frac
            val py = sy[a0] + (sy[b0] - sy[a0]) * frac

            var nxA = sx[a0] - sx[a1]
            var nyA = sy[a0] - sy[a1]
            val lenA = hypot(nxA, nyA).coerceAtLeast(1e-3f)
            nxA /= lenA; nyA /= lenA

            var nxB = sx[b0] - sx[b1]
            var nyB = sy[b0] - sy[b1]
            val lenB = hypot(nxB, nyB).coerceAtLeast(1e-3f)
            nxB /= lenB; nyB /= lenB

            var nx = nxA + (nxB - nxA) * frac
            var ny = nyA + (nyB - nyA) * frac
            val nLen = hypot(nx, ny).coerceAtLeast(1e-3f)
            nx /= nLen; ny /= nLen

            val u = (i + frac) / COLS
            val tipFade = if (tipU != null) smoothstep(0f, 0.03f, abs(u - tipU)) else 1f
            val hOut = amp * (0.25f + 0.75f * tearNoise(u)) * tipFade
            val shade = shadeFront[a0] + (shadeFront[b0] - shadeFront[a0]) * frac

            outArr[0] = px - nx * 1.0f // inX
            outArr[1] = py - ny * 1.0f // inY
            outArr[2] = px + nx * hOut // outX
            outArr[3] = py + ny * hOut // outY
            outArr[4] = outArr[2] + nx * outlineWidth // lineX
            outArr[5] = outArr[3] + ny * outlineWidth // lineY
            outArr[6] = (pz[a0] + (pz[b0] - pz[a0]) * frac) + 0.5f // z
            outArr[7] = shade
        }

        val p0 = FloatArray(8)
        val p1 = FloatArray(8)

        for (i in startI until endI) {
            for (s in 0 until subs) {
                val f0 = s.toFloat() / subs
                val f1 = (s + 1).toFloat() / subs
                samplePoint(i, f0, p0)
                samplePoint(i, f1, p1)

                val inCol0 = packCreamInnerColor(p0[7], fade)
                val inCol1 = packCreamInnerColor(p1[7], fade)
                val outCol = packPulpOuterColor(fade)
                val zAvg = (p0[6] + p1[6]) * 0.5f

                // Jagged cellulose fringe quad
                out.add(PulpTriangle(p0[0], p0[1], inCol0, p1[2], p1[3], outCol, p1[0], p1[1], inCol1, zAvg))
                out.add(PulpTriangle(p0[0], p0[1], inCol0, p0[2], p0[3], outCol, p1[2], p1[3], outCol, zAvg))

                // Crisp thin fracture edge outline
                out.add(PulpTriangle(p0[2], p0[3], outlineCol, p1[4], p1[5], outlineCol, p1[2], p1[3], outlineCol, zAvg + 0.1f))
                out.add(PulpTriangle(p0[2], p0[3], outlineCol, p0[4], p0[5], outlineCol, p1[4], p1[5], outlineCol, zAvg + 0.1f))
            }
        }
        return out
    }

    private fun buildTopStubTris(leftSpan: Float, rightStart: Float): List<PulpTriangle> {
        val out = ArrayList<PulpTriangle>(120)
        val topCol = 0xFFEFE6D0.toInt()
        val botCol = 0xFFE2D6BC.toInt()
        val segW = widthPx / (28f * 3f)
        val maxStubH = (widthPx * 0.015f).coerceIn(4f, 8f)

        fun appendStub(u0: Float, u1: Float) {
            if (u1 - u0 <= 0.01f) return
            val xStart = u0 * widthPx
            val xEnd = u1 * widthPx
            val count = max(1, ((xEnd - xStart) / segW).toInt())
            val dx = (xEnd - xStart) / count
            for (k in 0 until count) {
                val x0 = xStart + k * dx
                val x1 = x0 + dx
                val nu0 = (x0 / widthPx).coerceIn(0f, 1f)
                val nu1 = (x1 / widthPx).coerceIn(0f, 1f)
                val s0 = maxStubH * (0.20f + 0.80f * (1f - tearNoise(nu0)))
                val s1 = maxStubH * (0.20f + 0.80f * (1f - tearNoise(nu1)))
                out.add(PulpTriangle(x0, 0f, topCol, x1, 0f, topCol, x1, s1, botCol, -2f))
                out.add(PulpTriangle(x0, 0f, topCol, x1, s1, botCol, x0, s0, botCol, -2f))
            }
        }

        appendStub(0f, leftSpan)
        if (rightStart < 1f) {
            appendStub(rightStart, 1f)
        }
        return out
    }

    private fun buildTipFiberStrands(sx: FloatArray, sy: FloatArray): List<FiberStrand> {
        if (!isTearing || tornFraction < 0.03f || tornFraction > 0.96f) return emptyList()
        val out = ArrayList<FiberStrand>(4)
        val isLeft = activeSide == TearSide.LEFT
        val anchorU = if (isLeft) attachLeft else attachRight
        val anchorX = anchorU * widthPx
        val tipCol = if (isLeft) {
            ((attachLeft * COLS).toInt() - 1).coerceIn(0, COLS)
        } else {
            ((attachRight * COLS).toInt() + 1).coerceIn(0, COLS)
        }
        val tx = sx[tipCol]
        val ty = sy[tipCol]
        val stretch = hypot(tx - anchorX, ty)
        if (stretch in 3f..(widthPx * 0.18f)) {
            val baseAlpha = (1f - stretch / (widthPx * 0.18f)).coerceIn(0.22f, 0.9f)
            val sign = if (isLeft) -1f else 1f
            for (k in 0 until 4) {
                val n = tearNoise(anchorU + k * 0.013f)
                val offX = sign * (1.5f + k * 3.2f + n * 3f)
                val endBias = 0.35f + 0.65f * hash1D(k * 97 + (anchorU * 100f).toInt())
                val ex = anchorX + (tx - anchorX) * endBias + offX * 0.35f
                val ey = max(1.5f, ty * endBias)
                out.add(
                    FiberStrand(
                        x0 = anchorX + offX,
                        y0 = 1f,
                        x1 = ex,
                        y1 = ey,
                        alpha = baseAlpha * (0.55f + 0.45f * n)
                    )
                )
            }
        }
        return out
    }

    private fun spawnDust(x: Float, y: Float, z: Float, count: Int) {
        for (i in 0 until count) {
            if (dustParticles.size >= 84) dustParticles.removeAt(0)
            dustParticles.add(
                PaperDustParticle(
                    x = x + (rng.nextFloat() - 0.5f) * 14f,
                    y = y + rng.nextFloat() * 10f,
                    z = z + rng.nextFloat() * 10f,
                    vx = (rng.nextFloat() - 0.5f) * widthPx * 0.42f,
                    vy = rng.nextFloat() * widthPx * 0.38f,
                    vz = widthPx * (0.16f + rng.nextFloat() * 0.36f),
                    life = 1f,
                    decay = 1.15f + rng.nextFloat() * 0.9f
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
                p.vz -= widthPx * 0.62f * dt
                p.vy += widthPx * 0.25f * dt
                p.vx *= damping
                p.vy *= damping
                p.x += p.vx * dt
                p.y += p.vy * dt
                p.z = (p.z + p.vz * dt).coerceAtLeast(1f)
            }
            i--
        }
    }

    private fun smoothstep(edge0: Float, edge1: Float, x: Float): Float {
        val t = ((x - edge0) / (edge1 - edge0).coerceAtLeast(1e-5f)).coerceIn(0f, 1f)
        return t * t * (3f - 2f * t)
    }

    private fun packFrontTint(factor: Float): Int {
        val r = (factor * 255f).toInt().coerceIn(112, 255)
        val g = ((factor * 0.992f) * 255f).toInt().coerceIn(110, 255)
        val b = ((factor * 0.974f) * 255f).toInt().coerceIn(106, 255)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packBackTint(factor: Float): Int {
        val r = (factor * 255f).toInt().coerceIn(106, 250)
        val g = ((factor * 0.972f) * 255f).toInt().coerceIn(102, 242)
        val b = ((factor * 0.928f) * 255f).toInt().coerceIn(96, 232)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packEdgeWallColor(factor: Float): Int {
        val r = (255 * factor).toInt().coerceIn(145, 252)
        val g = (247 * factor).toInt().coerceIn(138, 244)
        val b = (228 * factor).toInt().coerceIn(124, 226)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packCreamInnerColor(shade: Float, fade: Float): Int {
        val s = shade.coerceIn(0.45f, 1.06f)
        val r = (250 * s).toInt().coerceIn(110, 255)
        val g = (245 * s).toInt().coerceIn(108, 255)
        val b = (232 * s).toInt().coerceIn(102, 255)
        val a = (255 * fade).toInt().coerceIn(0, 255)
        return (a shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packPulpOuterColor(fade: Float): Int {
        val r = (255 * fade).toInt().coerceIn(180, 255)
        val g = (253 * fade).toInt().coerceIn(176, 255)
        val b = (246 * fade).toInt().coerceIn(168, 255)
        val a = (0xE6 * fade).toInt().coerceIn(0, 0xE6)
        return (a shl 24) or (r shl 16) or (g shl 8) or b
    }
}
