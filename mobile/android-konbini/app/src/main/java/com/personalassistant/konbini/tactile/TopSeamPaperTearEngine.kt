package com.personalassistant.konbini.tactile

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

/**
 * Physically authentic top-perforation paper tear & 3D curl engine for thermal receipts:
 * - The receipt body NEVER splits down the middle; tearing occurs strictly along the top cutter seam (y = 0).
 * - Preserves an exact pin invariant along the un-torn top segment [attachLeft, attachRight].
 * - Responds distinctly to finger grab position (u, v) and 2D pull vector (cross-peel curl,
 *   outward-down conical swing, center tension bow, or upward bottom curl).
 * - Retains persistent partial top tears when released mid-way, renders torn paper stubs gripped
 *   inside the cutter teeth, 3D white cellulose pulp rims, micro-fibers at the crack tip, and
 *   lambertian + satin-specular + under-curl contact shadow lighting.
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
        val paperTris: List<RenderTriangle>,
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
        const val COLS = 22
        const val ROWS = 30
        private const val CUTTER_TEETH = 26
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

    // Gesture state
    private var sideLocked: Boolean = false
    private var gestureStartAttachLeft: Float = 0f
    private var gestureStartAttachRight: Float = 1f
    private var grabX: Float = 0f
    private var grabY: Float = 0f
    private var grabU: Float = 0f
    private var grabV: Float = 0f
    private var rawCurX: Float = 0f
    private var rawCurY: Float = 0f
    private var smoothCurX: Float = 0f
    private var smoothCurY: Float = 0f
    private var curVelX: Float = 0f
    private var curVelY: Float = 0f
    private var peelStrength: Float = 0f
    private var lastToothCount: Int = 0

    // Persistent / post-release spring pendulum & curl relaxation
    private var curlRelax: Float = 0f
    private var swingLeftAngle: Float = 0f
    private var swingLeftVel: Float = 0f
    private var swingRightAngle: Float = 0f
    private var swingRightVel: Float = 0f
    private var springRecoil: Float = 0f
    private var snapCooldownTimer: Float = 0f

    // Aerodynamic flutter detachment state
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

    private val rng = Random(20261210L)
    private val dustParticles = ArrayList<PaperDustParticle>(96)

    private val countX = COLS + 1
    private val countY = ROWS + 1
    private val totalVerts = countX * countY

    // Cached rest grid coordinates
    private val restU = FloatArray(totalVerts) { idx -> (idx % countX).toFloat() / COLS }
    private val restV = FloatArray(totalVerts) { idx -> (idx / countX).toFloat() / ROWS }
    private val triIndices = IntArray(COLS * ROWS * 6)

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
        smoothCurX *= sx; smoothCurY *= sy
        airPosX *= sx; airPosY *= sy; airPosZ *= sx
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
        peelStrength = 0f
        curlRelax = 0f
        swingLeftAngle = 0f
        swingLeftVel = 0f
        swingRightAngle = 0f
        swingRightVel = 0f
        springRecoil = 0f
        snapCooldownTimer = 0f
        lastToothCount = 0
        curVelX = 0f
        curVelY = 0f
        dustParticles.clear()
    }

    fun beginTear(localX: Float, localY: Float) {
        if (isDetachedFalling || isFinished) return
        isTearing = true
        sideLocked = false
        gestureStartAttachLeft = attachLeft
        gestureStartAttachRight = attachRight
        grabX = localX.coerceIn(2f, widthPx - 2f)
        grabY = localY.coerceIn(2f, heightPx - 2f)
        grabU = (grabX / widthPx).coerceIn(0f, 1f)
        grabV = (grabY / heightPx).coerceIn(0f, 1f)
        rawCurX = grabX
        rawCurY = grabY
        smoothCurX = grabX
        smoothCurY = grabY
        curVelX = 0f
        curVelY = 0f
        curlRelax = 1f
        peelStrength = 0.06f
        lastToothCount = (tornFraction * CUTTER_TEETH).toInt()
    }

    fun updateTear(localX: Float, localY: Float, dtSec: Float): TopTearStepFeedback {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)
        if (!isTearing || isDetachedFalling) return TopTearStepFeedback()

        val curX = localX.coerceIn(-widthPx * 0.65f, widthPx * 1.65f)
        val curY = localY.coerceIn(-heightPx * 0.45f, heightPx * 1.45f)
        curVelX = ((curX - rawCurX) / dt).coerceIn(-widthPx * 5f, widthPx * 5f)
        curVelY = ((curY - rawCurY) / dt).coerceIn(-heightPx * 5f, heightPx * 5f)
        rawCurX = curX
        rawCurY = curY

        val smoothK = 1f - exp(-34f * dt)
        smoothCurX += (curX - smoothCurX) * smoothK
        smoothCurY += (curY - smoothCurY) * smoothK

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

        // High grabs rip almost immediately; bottom grabs accumulate curl slack before tearing y = 0
        val slackPx = widthPx * (0.042f + 0.125f * grabV + 0.045f * centerExtra.coerceIn(0f, 1f))
        val tearSpanPx = widthPx * (0.43f + 0.14f * grabV)

        // Upward bottom curls contribute gently so user can lift & curl the bottom before tearing seam
        val lateralPull = max(max(0f, crossPull), outwardPull * 0.88f)
        val verticalPull = downPull * 0.82f + upPull * 0.34f
        val effectivePull = hypot(lateralPull, verticalPull)

        val baseTorn = if (activeSide == TearSide.LEFT) gestureStartAttachLeft else (1f - gestureStartAttachRight)
        val rawTarget = ((effectivePull - slackPx) / tearSpanPx).coerceIn(0f, 1f)
        val effectiveTorn = if (baseTorn > 0.02f) {
            (baseTorn + rawTarget * (1f - baseTorn * 0.35f)).coerceIn(0f, 1f)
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
            spawnDust(tipX, 4f, z = 10f, count = min(4, 1 + toothTicks))
        }

        // Smooth deformation targets (snappy response for thin thermal paper)
        val pullNorm = (dragDist / (widthPx * 0.52f)).coerceIn(0f, 1.35f)
        val targetPeel = min(1f, 0.20f + pullNorm * 0.85f + tornFraction * 0.30f)
        peelStrength += (targetPeel - peelStrength) * (1f - exp(-26f * dt))
        curlRelax = 1f

        // Update spring swing angles cleanly while dragging
        val outAndDown = hypot(outwardPull, downPull) / max(widthPx, 1f)
        val targetLeftSwing = if (attachLeft > 0.01f) {
            (0.06f * attachLeft + outAndDown * 0.42f * (if (activeSide == TearSide.LEFT) 1f else 0.35f) +
                (max(0f, crossPull) / widthPx) * 0.10f).coerceIn(0f, 0.55f)
        } else 0f
        val targetRightSwing = if (attachRight < 0.99f) {
            (0.06f * (1f - attachRight) + outAndDown * 0.42f * (if (activeSide == TearSide.RIGHT) 1f else 0.35f) +
                (max(0f, crossPull) / widthPx) * 0.10f).coerceIn(0f, 0.55f)
        } else 0f

        val swingLerp = 1f - exp(-22f * dt)
        val prevL = swingLeftAngle
        val prevR = swingRightAngle
        swingLeftAngle += (targetLeftSwing - swingLeftAngle) * swingLerp
        swingRightAngle += (targetRightSwing - swingRightAngle) * swingLerp
        swingLeftVel = (swingLeftAngle - prevL) / dt
        swingRightVel = (swingRightAngle - prevR) / dt

        val snapSpeed = ((tearDelta / dt) / 1.35f).coerceIn(0f, 1f)
        val feedbackIntensity = max(snapSpeed, if (toothTicks > 0) 0.45f else 0f)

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
     * Releases finger mid-tear:
     * - If tornFraction < 0.06f: springs intact back onto cutter bar (returns false).
     * - If >= 0.92f (or >= 0.82f with strong release velocity): snaps free and flutters away (returns false, isDetachedFalling = true).
     * - Otherwise: permanently retains the torn top gap and relaxes into a hanging gravity droop (returns true).
     */
    fun releaseTear(): Boolean {
        if (!isTearing || isDetachedFalling) return false
        isTearing = false
        sideLocked = false

        val releaseSpeed = hypot(curVelX, curVelY)
        if (tornFraction >= 0.92f || (tornFraction >= 0.82f && releaseSpeed > widthPx * 0.95f)) {
            if (activeSide == TearSide.LEFT) attachLeft = attachRight else attachRight = attachLeft
            triggerFullDetachment()
            return false
        }

        if (tornFraction < 0.06f) {
            attachLeft = 0f
            attachRight = 1f
            springRecoil = 0.045f
            return false
        }

        springRecoil = 0.06f
        return true
    }

    fun stepAnimation(dtSec: Float) {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)

        if (abs(springRecoil) > 0.001f) {
            springRecoil *= exp(-7.5f * dt)
        } else {
            springRecoil = 0f
        }

        if (isDetachedFalling) {
            flutterTime += dt
            val dir = if (activeSide == TearSide.LEFT) 1f else -1f
            airVelY += heightPx * 1.18f * dt
            airVelZ -= widthPx * 1.38f * dt

            // Karman-vortex aerodynamic glide & gentle sway
            airVelX += sin(flutterTime * 8.4f) * widthPx * 1.25f * dt
            airVelZ += cos(flutterTime * 6.8f) * widthPx * 0.42f * dt

            val dampXY = exp(-1.8f * dt)
            airVelX *= dampXY
            airVelY *= exp(-0.92f * dt)
            airVelZ *= dampXY

            airPosX += airVelX * dt
            airPosY += airVelY * dt
            airPosZ = (airPosZ + airVelZ * dt).coerceAtLeast(-widthPx * 0.18f)

            airPitch += cos(flutterTime * 7.2f) * 1.55f * dt
            airRoll += sin(flutterTime * 6.4f) * 1.75f * dt
            airYaw += 0.78f * dir * dt

            if (flutterTime >= 0.48f) {
                isDetachedFalling = false
                isFinished = true
            }
            return
        }

        if (!isTearing) {
            // Exponentially relax manual cylindrical curl back into natural flat/drooping drape
            if (curlRelax > 0.004f) {
                curlRelax *= exp(-8.5f * dt)
                peelStrength *= exp(-7.5f * dt)
            } else {
                curlRelax = 0f
                peelStrength = 0f
            }

            // Under-damped spring pendulum toward static gravity droop equilibrium
            val eqLeft = (attachLeft * 0.24f).coerceIn(0f, 0.24f)
            val eqRight = ((1f - attachRight) * 0.24f).coerceIn(0f, 0.24f)

            val stiffness = 58f
            val damping = 7.2f

            val accL = -stiffness * (swingLeftAngle - eqLeft) - damping * swingLeftVel
            swingLeftVel += accL * dt
            swingLeftAngle = (swingLeftAngle + swingLeftVel * dt).coerceIn(-0.08f, 0.6f)

            val accR = -stiffness * (swingRightAngle - eqRight) - damping * swingRightVel
            swingRightVel += accR * dt
            swingRightAngle = (swingRightAngle + swingRightVel * dt).coerceIn(-0.08f, 0.6f)

            if (curlRelax == 0f &&
                abs(swingLeftAngle - eqLeft) < 0.002f && abs(swingLeftVel) < 0.01f &&
                abs(swingRightAngle - eqRight) < 0.002f && abs(swingRightVel) < 0.01f
            ) {
                swingLeftAngle = eqLeft
                swingLeftVel = 0f
                swingRightAngle = eqRight
                swingRightVel = 0f
            }
        }
    }

    private fun triggerFullDetachment() {
        isTearing = false
        isDetachedFalling = true
        flutterTime = 0f
        val dir = if (activeSide == TearSide.LEFT) 1f else -1f
        val endX = if (activeSide == TearSide.LEFT) attachLeft * widthPx else attachRight * widthPx
        spawnDust(endX, 4f, z = 18f, count = 18)

        airPosX = 0f
        airPosY = heightPx * 0.02f
        airPosZ = widthPx * 0.14f
        airVelX = (curVelX * 0.35f).coerceIn(-widthPx * 1.4f, widthPx * 1.4f) + dir * widthPx * 0.34f
        airVelY = (curVelY * 0.35f).coerceIn(-heightPx * 0.6f, heightPx * 0.9f) + heightPx * 0.16f
        airVelZ = widthPx * 0.48f
        airPitch = 0.22f
        airRoll = -0.28f * dir
        airYaw = 0f
    }

    // ==================== 4-Layer Inextensible 3D Surface Deformation ====================

    fun buildRenderFrame(): TopTearRenderFrame {
        if (isFinished) {
            return TopTearRenderFrame(
                paperTris = emptyList(),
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
            abs(springRecoil) > 0.002f || curlRelax > 0.01f ||
            abs(swingLeftVel) > 0.01f || abs(swingRightVel) > 0.01f ||
            dustParticles.isNotEmpty()

        if (!needMesh) {
            return TopTearRenderFrame(
                paperTris = emptyList(),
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
        val px = FloatArray(totalVerts)
        val py = FloatArray(totalVerts)
        val pz = FloatArray(totalVerts)

        val eqLeft = (attachLeft * 0.24f).coerceIn(0f, 0.24f)
        val eqRight = ((1f - attachRight) * 0.24f).coerceIn(0f, 0.24f)
        val springMoving = abs(springRecoil) > 0.002f || curlRelax > 0.01f ||
            abs(swingLeftAngle - eqLeft) > 0.003f || abs(swingLeftVel) > 0.015f ||
            abs(swingRightAngle - eqRight) > 0.003f || abs(swingRightVel) > 0.015f

        val fade = if (isDetachedFalling) {
            (1f - (flutterTime / 0.48f).coerceIn(0f, 1f) * 0.85f)
        } else {
            1f
        }

        // Precompute cylindrical fold parameters & strict top-bar pin clamp
        val dir = if (activeSide == TearSide.LEFT) 1f else -1f
        val sdx = smoothCurX - grabX
        val sdy = smoothCurY - grabY
        val dragMag = hypot(sdx, sdy)
        val crossPull = sdx * dir
        val upPull = max(0f, -sdy)
        val downPull = max(0f, sdy)

        // Gate cylindrical curl: active on cross-peel or upward bottom-curl; minimal on pure downward/outward yanks
        val crossRatio = if (dragMag > 1f) (crossPull / dragMag).coerceIn(0f, 1f) else 0f
        val upRatio = if (dragMag > 1f) (upPull / dragMag).coerceIn(0f, 1f) else 0f
        val peelGate = smoothstep(0.08f, 0.45f, max(crossRatio, upRatio * 1.15f)) * curlRelax

        val foldInfluence = (peelStrength * peelGate).coerceIn(0f, 1f)
        var hnX = -sdx
        var hnY = if (sdy > 0f) -sdy * 0.42f else -sdy * 0.95f
        val hnLen = hypot(hnX, hnY)
        if (hnLen > 1e-3f) {
            hnX /= hnLen
            hnY /= hnLen
        } else {
            hnX = -dir
            hnY = 0f
        }
        val midX = (grabX + smoothCurX) * 0.5f
        val midY = (grabY + smoothCurY) * 0.5f

        val xL = attachLeft * w
        val xR = attachRight * w
        val tipX = if (activeSide == TearSide.LEFT) xL else xR

        val tornFollow = (crossRatio * smoothstep(0.03f, 0.25f, tornFraction)).coerceIn(0f, 1f)
        val foldX = midX + (tipX - midX) * (0.52f * tornFollow)
        val foldY = midY * (1f - 0.35f * tornFollow)

        // Exact clamp over attached top segment [attachLeft*W, attachRight*W] at y = 0
        val barX0 = xL
        val barX1 = xR
        val sA = (barX0 - foldX) * hnX + (0f - foldY) * hnY
        val sB = (barX1 - foldX) * hnX + (0f - foldY) * hnY
        val sShift = max(0f, max(sA, sB))

        // Corner/edge grab -> tighter thermal curl radius; center grab -> broader arch
        val edgeProx = max(abs(grabU - 0.5f) * 2f, abs(grabV - 0.5f) * 2f).coerceIn(0f, 1f)
        val rollR = max(w * 0.095f, w * (0.19f - 0.095f * foldInfluence - 0.03f * edgeProx))
        val maxTheta = min(PI.toFloat() * 0.92f, 0.45f + foldInfluence * 2.55f)
        val arcMax = rollR * maxTheta

        // Evaluate 3D deformed positions across all 23 x 31 grid vertices
        for (j in 0..ROWS) {
            val v = j.toFloat() / ROWS
            for (i in 0..COLS) {
                val u = i.toFloat() / COLS
                val idx = j * countX + i
                val restX = u * w
                val restY = v * h

                if (isDetachedFalling) {
                    val (fx, fy, fz) = evalFlutterVertex(restX, restY)
                    px[idx] = fx; py[idx] = fy; pz[idx] = fz
                    continue
                }

                // Strict top cutter bar pin invariant!
                val onAttachedTop = (j == 0) && (u >= attachLeft - 1e-4f) && (u <= attachRight + 1e-4f)
                if (onAttachedTop) {
                    px[idx] = restX
                    py[idx] = 0f
                    pz[idx] = 0f
                    continue
                }

                // Smooth distance to still-attached cutter segment [xL, xR] at y = 0
                val clampedBarX = restX.coerceIn(xL, xR)
                val barDist = hypot(restX - clampedBarX, restY)
                val mob = smoothstep(0f, h * 0.26f, barDist)

                var vx = restX
                var vy = restY
                var vz = 0f

                // Layer 1: Conical Hinge & Gravity Swing around torn top tip(s)
                if (attachLeft > 0.005f && swingLeftAngle > 0.001f) {
                    val rx = vx - xL
                    val ry = vy
                    val r = hypot(rx, ry)
                    if (r > 0.5f) {
                        val psi = atan2(ry, -rx).coerceIn(0f, PI.toFloat())
                        val coneW = cos(psi * 0.5f).coerceIn(0f, 1f).pow(1.45f) *
                            smoothstep(0f, w * 0.055f, r)
                        if (coneW > 1e-4f) {
                            val ang = -swingLeftAngle * coneW
                            val ca = cos(ang)
                            val sa = sin(ang)
                            vx = xL + (rx * ca - ry * sa)
                            vy = rx * sa + ry * ca
                            vz += sin(psi).coerceAtLeast(0f).pow(1.15f) * swingLeftAngle * min(r, w * 0.52f) * 0.28f
                        }
                    }
                }
                if (attachRight < 0.995f && swingRightAngle > 0.001f) {
                    val rx = vx - xR
                    val ry = vy
                    val r = hypot(rx, ry)
                    if (r > 0.5f) {
                        val psi = atan2(ry, rx).coerceIn(0f, PI.toFloat())
                        val coneW = cos(psi * 0.5f).coerceIn(0f, 1f).pow(1.45f) *
                            smoothstep(0f, w * 0.055f, r)
                        if (coneW > 1e-4f) {
                            val ang = swingRightAngle * coneW
                            val ca = cos(ang)
                            val sa = sin(ang)
                            vx = xR + (rx * ca - ry * sa)
                            vy = rx * sa + ry * ca
                            vz += sin(psi).coerceAtLeast(0f).pow(1.15f) * swingRightAngle * min(r, w * 0.52f) * 0.28f
                        }
                    }
                }

                // Subtle serrated tooth micro-relief on torn top edge j == 0
                if (j == 0 && (u < attachLeft - 1e-4f || u > attachRight + 1e-4f)) {
                    val toothDrop = (w * 0.006f) + abs(sin(restX * 0.22f)) * (w * 0.011f)
                    vy += toothDrop
                }

                // Layer 2: Exact Inextensible Midpoint-Fold Cylindrical Curl
                if (foldInfluence > 0.01f) {
                    val sRaw = ((vx - foldX) * hnX + (vy - foldY) * hnY) - sShift
                    if (sRaw > 0.01f) {
                        val uRoll: Float
                        val hRoll: Float
                        if (sRaw <= arcMax) {
                            val theta = sRaw / rollR
                            uRoll = rollR * sin(theta)
                            hRoll = rollR * (1f - cos(theta))
                        } else {
                            val rem = sRaw - arcMax
                            uRoll = rollR * sin(maxTheta) + rem * cos(maxTheta)
                            hRoll = rollR * (1f - cos(maxTheta)) + rem * sin(maxTheta)
                        }
                        val deltaN = uRoll - sRaw
                        vx += hnX * deltaN
                        vy += hnY * deltaN
                        vz += hRoll
                    }
                }

                // Layer 3: Thermal Roll Memory, Tension Ridge & Finger-Pinch Micro-Cup
                if (mob > 0f) {
                    // Subtle bottom curl characteristic of rolled thermal receipt paper
                    val rollMem = max(0f, (v - 0.62f) / 0.38f).pow(1.9f) * w * 0.022f *
                        (1f + peelStrength * 0.6f)
                    vz += rollMem * mob

                    // Center downward pull elastic belly bow & recoil ripple
                    if (isTearing) {
                        val duG = (u - grabU) * (w / h)
                        val dvG = (v - grabV)
                        val pinchDistSq = duG * duG + dvG * dvG
                        val pinchCup = exp(-pinchDistSq / 0.16f) * (downPull / w).coerceIn(0f, 0.8f) * w * 0.055f
                        vz += pinchCup * mob

                        // Slight downward tension give near grab point when yanked down
                        val downGive = exp(-pinchDistSq / 0.35f) * min(downPull, w * 0.25f) * 0.20f * mob
                        vy += downGive
                    }

                    if (abs(springRecoil) > 0.001f) {
                        vz += sin(v * PI.toFloat()) * w * springRecoil * mob
                    }
                }

                px[idx] = vx
                py[idx] = vy
                pz[idx] = vz.coerceIn(-w * 0.16f, w * 0.65f)
            }
        }

        // Accumulate smooth area-weighted 3D normals for Lambertian + specular shading
        val nx = FloatArray(totalVerts)
        val ny = FloatArray(totalVerts)
        val nz = FloatArray(totalVerts)
        val triCount = triIndices.size / 3
        for (t in 0 until triCount) {
            val a = triIndices[t * 3]
            val b = triIndices[t * 3 + 1]
            val c = triIndices[t * 3 + 2]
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

        // Warm convenience-store overhead lamp L and half-vector H
        val lx = -0.26f; val ly = -0.44f; val lz = 0.86f
        val lLen = sqrt(lx * lx + ly * ly + lz * lz)
        val nLx = lx / lLen; val nLy = ly / lLen; val nLz = lz / lLen

        val hx = nLx; val hy = nLy; val hz = nLz + 1f
        val hLen = sqrt(hx * hx + hy * hy + hz * hz)
        val nHx = hx / hLen; val nHy = hy / hLen; val nHz = hz / hLen

        val sx = FloatArray(totalVerts)
        val sy = FloatArray(totalVerts)
        val shx = FloatArray(totalVerts)
        val shy = FloatArray(totalVerts)
        val colFront = IntArray(totalVerts)
        val colBack = IntArray(totalVerts)

        val focal = w * 2.65f
        val camCx = w * 0.5f
        val camCy = h * 0.42f

        for (i in 0 until totalVerts) {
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

            val dotFront = (unx * nLx + uny * nLy + unz * nLz).coerceIn(0f, 1f)
            val dotBack = ((-unx) * nLx + (-uny) * nLy + (-unz) * nLz).coerceIn(0f, 1f)

            // Thermal satin specular highlight along curved front ridge
            val dotNH = (unx * nHx + uny * nHy + unz * nHz).coerceIn(0f, 1f)
            val spec = dotNH.pow(14f) * 0.22f * max(foldInfluence, swingLeftAngle + swingRightAngle)

            // Under-curl contact shadow on flat front paper right beneath the rolled flap
            val sFold = ((px[i] - foldX) * hnX + (py[i] - foldY) * hnY) - sShift
            val underShadow = if (foldInfluence > 0.08f && sFold in (-w * 0.22f)..0f) {
                (1f + sFold / (w * 0.22f)).coerceIn(0f, 1f) * 0.16f * foldInfluence
            } else {
                0f
            }

            // Crease AO right around active tear vertex (tipX, 0)
            val tipDist = hypot(px[i] - tipX, py[i])
            val tipAo = if (tornFraction > 0.02f) exp(-(tipDist * tipDist) / (w * w * 0.015f)) * 0.10f else 0f

            val fBright = ((0.60f + 0.42f * dotFront - underShadow - tipAo + spec) * fade).coerceIn(0.42f, 1.08f)
            // Matte uncoated warmer parchment backside (no satin specular)
            val bBright = ((0.54f + 0.44f * dotBack) * fade).coerceIn(0.40f, 1.00f)

            colFront[i] = packFrontTint(fBright)
            colBack[i] = packBackTint(bBright)
        }

        val outTris = ArrayList<RenderTriangle>(triCount)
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

            outTris.add(
                RenderTriangle(
                    x0 = ax, y0 = ay, u0 = restU[a] * w, v0 = restV[a] * h, c0 = cols[a],
                    x1 = bx, y1 = by, u1 = restU[b] * w, v1 = restV[b] * h, c1 = cols[b],
                    x2 = cx, y2 = cy, u2 = restU[c] * w, v2 = restV[c] * h, c2 = cols[c],
                    sx0 = shx[a], sy0 = shy[a],
                    sx1 = shx[b], sy1 = shy[b],
                    sx2 = shx[c], sy2 = shy[c],
                    avgZ = avgZ,
                    isFront = isFront
                )
            )
        }
        outTris.sortBy { it.avgZ }

        // Build 3D white cellulose pulp rim along torn top segments (j = 0, u outside [attachLeft, attachRight])
        val pulpTris = buildTornTopPulpRim(sx, sy, pz, fade)
        // Build remaining jagged paper stub inside the printer slot [0..attachLeft] and [attachRight..1]
        val stubTris = buildTopStubTris(
            leftSpan = if (isDetachedFalling) 1f else attachLeft,
            rightStart = if (isDetachedFalling) 1f else attachRight
        )
        // Taut micro-fibers spanning cutter tooth (tipX, 0) to the nearest peeling paper vertex
        val fibers = buildTipFiberStrands(sx, sy)

        val shadowOp = if (isDetachedFalling) {
            0.30f * fade
        } else {
            (0.14f + 0.24f * max(foldInfluence, (swingLeftAngle + swingRightAngle) * 1.4f)).coerceIn(0.12f, 0.42f)
        }

        return TopTearRenderFrame(
            paperTris = outTris,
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
            needsAnimation = isTearing || isDetachedFalling || springMoving || dustParticles.isNotEmpty()
        )
    }

    private fun buildTornTopPulpRim(
        sx: FloatArray,
        sy: FloatArray,
        pz: FloatArray,
        fade: Float
    ): List<PulpTriangle> {
        if (isDetachedFalling) return buildTornSpanPulp(0, COLS, sx, sy, pz, fade)
        val out = ArrayList<PulpTriangle>(COLS * 2)
        val leftEndIdx = (attachLeft * COLS).toInt().coerceIn(0, COLS)
        if (leftEndIdx > 0) {
            out.addAll(buildTornSpanPulp(0, leftEndIdx, sx, sy, pz, fade))
        }
        val rightStartIdx = ((attachRight * COLS).toInt()).coerceIn(0, COLS)
        if (rightStartIdx < COLS) {
            out.addAll(buildTornSpanPulp(rightStartIdx, COLS, sx, sy, pz, fade))
        }
        return out
    }

    private fun buildTornSpanPulp(
        startI: Int,
        endI: Int,
        sx: FloatArray,
        sy: FloatArray,
        pz: FloatArray,
        fade: Float
    ): List<PulpTriangle> {
        val out = ArrayList<PulpTriangle>((endI - startI) * 2)
        val pulpH = (widthPx * 0.011f).coerceIn(3f, 6.5f)
        val pulpCol = packPulpColor(fade)
        for (i in startI until endI) {
            val a0 = i
            val b0 = i + 1
            val a1 = countX + i
            val b1 = countX + i + 1

            // Outward top edge unit normal in projected screen coords using column vector toward row 1
            var nxA = sx[a0] - sx[a1]
            var nyA = sy[a0] - sy[a1]
            val lenA = hypot(nxA, nyA).coerceAtLeast(1e-3f)
            nxA /= lenA; nyA /= lenA

            var nxB = sx[b0] - sx[b1]
            var nyB = sy[b0] - sy[b1]
            val lenB = hypot(nxB, nyB).coerceAtLeast(1e-3f)
            nxB /= lenB; nyB /= lenB

            val hA = pulpH * (0.45f + 0.65f * abs(sin(i * 1.9f + 0.4f)))
            val hB = pulpH * (0.45f + 0.65f * abs(sin((i + 1) * 1.9f + 0.4f)))

            val axIn = sx[a0] - nxA * 1.0f; val ayIn = sy[a0] - nyA * 1.0f
            val bxIn = sx[b0] - nxB * 1.0f; val byIn = sy[b0] - nyB * 1.0f
            val axOut = sx[a0] + nxA * hA; val ayOut = sy[a0] + nyA * hA
            val bxOut = sx[b0] + nxB * hB; val byOut = sy[b0] + nyB * hB
            val z = (pz[a0] + pz[b0]) * 0.5f + 0.5f

            out.add(PulpTriangle(axIn, ayIn, pulpCol, bxOut, byOut, pulpCol, bxIn, byIn, pulpCol, z))
            out.add(PulpTriangle(axIn, ayIn, pulpCol, axOut, ayOut, pulpCol, bxOut, byOut, pulpCol, z))
        }
        return out
    }

    private fun buildTopStubTris(leftSpan: Float, rightStart: Float): List<PulpTriangle> {
        val out = ArrayList<PulpTriangle>(40)
        val stubCol = packStubColor()
        val segW = widthPx / 28f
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
                val xm = (x0 + x1) * 0.5f
                val toothH = maxStubH * (0.42f + 0.58f * abs(sin(xm * 0.14f)))
                out.add(PulpTriangle(x0, 0f, stubCol, x1, 0f, stubCol, xm, toothH, stubCol, -2f))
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
        val out = ArrayList<FiberStrand>(3)
        val isLeft = activeSide == TearSide.LEFT
        val anchorX = if (isLeft) attachLeft * widthPx else attachRight * widthPx
        val tipCol = if (isLeft) {
            ((attachLeft * COLS).toInt() - 1).coerceIn(0, COLS)
        } else {
            ((attachRight * COLS).toInt() + 1).coerceIn(0, COLS)
        }
        val tx = sx[tipCol]
        val ty = sy[tipCol]
        val stretch = hypot(tx - anchorX, ty)
        if (stretch in 3f..(widthPx * 0.18f)) {
            val alpha = (1f - stretch / (widthPx * 0.18f)).coerceIn(0.25f, 0.9f)
            out.add(FiberStrand(anchorX, 1f, tx, ty, alpha))
            out.add(FiberStrand(anchorX + (if (isLeft) -3f else 3f), 0.5f, (anchorX + tx) * 0.52f, ty * 0.65f, alpha * 0.72f))
        }
        return out
    }

    private fun evalFlutterVertex(vx: Float, vy: Float): Triple<Float, Float, Float> {
        val cx = widthPx * 0.5f
        val cy = heightPx * 0.45f
        val lx = vx - cx
        val ly = vy - cy
        val rSq = (lx * lx + ly * ly * 0.6f) / (widthPx * widthPx)
        val lz = rSq * widthPx * 0.16f

        val cosP = cos(airPitch); val sinP = sin(airPitch)
        val cosR = cos(airRoll); val sinR = sin(airRoll)
        val cosY = cos(airYaw); val sinY = sin(airYaw)

        val y1 = ly * cosP - lz * sinP
        val z1 = ly * sinP + lz * cosP
        val x2 = lx * cosR + z1 * sinR
        val z2 = -lx * sinR + z1 * cosR
        val x3 = x2 * cosY - y1 * sinY
        val y3 = x2 * sinY + y1 * cosY

        return Triple(cx + x3 + airPosX, cy + y3 + airPosY, z2 + airPosZ)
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
        val r = (factor * 255f).toInt().coerceIn(106, 255)
        val g = ((factor * 0.992f) * 255f).toInt().coerceIn(104, 255)
        val b = ((factor * 0.974f) * 255f).toInt().coerceIn(100, 255)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packBackTint(factor: Float): Int {
        val r = (factor * 255f).toInt().coerceIn(102, 252)
        val g = ((factor * 0.976f) * 255f).toInt().coerceIn(98, 246)
        val b = ((factor * 0.935f) * 255f).toInt().coerceIn(92, 236)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packPulpColor(fade: Float): Int {
        val r = (255 * fade).toInt().coerceIn(180, 255)
        val g = (252 * fade).toInt().coerceIn(176, 255)
        val b = (244 * fade).toInt().coerceIn(168, 255)
        return (0xF2 shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packStubColor(): Int = 0xFFEFE6D0.toInt()
}
