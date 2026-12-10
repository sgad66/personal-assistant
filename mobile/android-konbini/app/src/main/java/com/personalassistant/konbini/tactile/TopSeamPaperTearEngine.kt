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
import kotlin.random.Random

/**
 * Calm, physically grounded top-perforation paper tear & 3D curl engine for thermal receipts:
 * - Tearing occurs strictly along the top serrated cutter line (y = 0); receipt body never splits.
 * - Un-torn top vertices in [attachLeft, attachRight] remain pinned to y = 0 at all times.
 * - Separates frontTris and backTris into clean single-side sorted batches so grazing crests never flash.
 * - Smoothly low-pass filters cursor & fold normal and uses critically-damped release springs (zero jitter).
 * - Extrudes true 3D lit ivory paper thickness walls around all perimeter borders + torn pulp rim.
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

    // Gesture & low-pass filtered fold state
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
    private var targetPeelStrength: Float = 0f
    private var peelStrength: Float = 0f
    private var smoothHnX: Float = -1f
    private var smoothHnY: Float = 0f
    private var hnInitialized: Boolean = false
    private var targetLeftSwing: Float = 0f
    private var targetRightSwing: Float = 0f
    private var downPullPx: Float = 0f
    private var lastToothCount: Int = 0

    // Critically-damped pendulum & curl relaxation
    private var curlRelax: Float = 0f
    private var swingLeftAngle: Float = 0f
    private var swingLeftVel: Float = 0f
    private var swingRightAngle: Float = 0f
    private var swingRightVel: Float = 0f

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
        targetPeelStrength = 0f
        peelStrength = 0f
        curlRelax = 0f
        hnInitialized = false
        targetLeftSwing = 0f
        targetRightSwing = 0f
        downPullPx = 0f
        swingLeftAngle = 0f
        swingLeftVel = 0f
        swingRightAngle = 0f
        swingRightVel = 0f
        lastToothCount = 0
        curVelX = 0f
        curVelY = 0f
        dustParticles.clear()
    }

    fun beginTear(localX: Float, localY: Float) {
        if (isDetachedFalling || isFinished) return
        isTearing = true
        sideLocked = false
        hnInitialized = false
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
        targetPeelStrength = 0.08f
        peelStrength = 0.08f
        downPullPx = 0f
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
        downPullPx = downPull

        val spanAtStart = max(0.05f, gestureStartAttachRight - gestureStartAttachLeft)
        val uRel = ((grabU - gestureStartAttachLeft) / spanAtStart).coerceIn(0f, 1f)
        val centerExtra = 1f - abs(uRel - 0.5f) * 2f

        val slackPx = widthPx * (0.042f + 0.125f * grabV + 0.045f * centerExtra.coerceIn(0f, 1f))
        val tearSpanPx = widthPx * (0.43f + 0.14f * grabV)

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
            spawnDust(tipX, 4f, z = 10f, count = min(3, 1 + toothTicks))
        }

        val pullNorm = (dragDist / (widthPx * 0.50f)).coerceIn(0f, 1.35f)
        targetPeelStrength = min(1f, 0.22f + pullNorm * 0.86f + tornFraction * 0.28f)

        val outAndDown = hypot(outwardPull, downPull) / max(widthPx, 1f)
        targetLeftSwing = if (attachLeft > 0.01f) {
            (0.05f * attachLeft + outAndDown * 0.38f * (if (activeSide == TearSide.LEFT) 1f else 0.32f) +
                (max(0f, crossPull) / widthPx) * 0.06f).coerceIn(0f, 0.48f)
        } else 0f
        targetRightSwing = if (attachRight < 0.99f) {
            (0.05f * (1f - attachRight) + outAndDown * 0.38f * (if (activeSide == TearSide.RIGHT) 1f else 0.32f) +
                (max(0f, crossPull) / widthPx) * 0.06f).coerceIn(0f, 0.48f)
        } else 0f

        advanceSmoothState(dt)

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
     * Smoothly converges filtered pointer, fold normal, swing angles, and dust between touch events
     * at steady VSync cadence without mutating [attachLeft] or [attachRight].
     */
    fun stepWhileTearing(dtSec: Float) {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)
        if (!isTearing || isDetachedFalling) return
        advanceSmoothState(dt)
    }

    private fun advanceSmoothState(dt: Float) {
        val curK = 1f - exp(-22f * dt)
        smoothCurX += (rawCurX - smoothCurX) * curK
        smoothCurY += (rawCurY - smoothCurY) * curK

        peelStrength += (targetPeelStrength - peelStrength) * (1f - exp(-24f * dt))
        curlRelax = 1f

        val dir = if (activeSide == TearSide.LEFT) 1f else -1f
        val sdx = smoothCurX - grabX
        val sdy = smoothCurY - grabY
        var rawHnX = -sdx
        var rawHnY = if (sdy > 0f) -sdy * 0.42f else -sdy * 0.95f
        val hnLen = hypot(rawHnX, rawHnY)
        if (hnLen > 1e-3f) {
            rawHnX /= hnLen
            rawHnY /= hnLen
        } else {
            rawHnX = -dir
            rawHnY = 0f
        }
        if (!hnInitialized) {
            smoothHnX = rawHnX
            smoothHnY = rawHnY
            hnInitialized = true
        } else {
            val hnK = 1f - exp(-14f * dt)
            smoothHnX += (rawHnX - smoothHnX) * hnK
            smoothHnY += (rawHnY - smoothHnY) * hnK
            val sl = hypot(smoothHnX, smoothHnY).coerceAtLeast(1e-4f)
            smoothHnX /= sl
            smoothHnY /= sl
        }

        val swingLerp = 1f - exp(-16f * dt)
        swingLeftAngle += (targetLeftSwing - swingLeftAngle) * swingLerp
        swingRightAngle += (targetRightSwing - swingRightAngle) * swingLerp
        swingLeftVel = 0f
        swingRightVel = 0f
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
        downPullPx = 0f

        val releaseSpeed = hypot(curVelX, curVelY)
        if (tornFraction >= 0.92f || (tornFraction >= 0.82f && releaseSpeed > widthPx * 0.95f)) {
            if (activeSide == TearSide.LEFT) attachLeft = attachRight else attachRight = attachLeft
            triggerFullDetachment()
            return false
        }

        if (tornFraction < 0.06f) {
            attachLeft = 0f
            attachRight = 1f
            targetLeftSwing = 0f
            targetRightSwing = 0f
            return false
        }

        return true
    }

    fun stepAnimation(dtSec: Float) {
        val dt = dtSec.coerceIn(0.004f, 0.05f)
        updateDust(dt)

        if (isDetachedFalling) {
            flutterTime += dt
            val dir = if (activeSide == TearSide.LEFT) 1f else -1f
            airVelY += heightPx * 1.18f * dt
            airVelZ -= widthPx * 1.38f * dt

            airVelX += sin(flutterTime * 8.2f) * widthPx * 1.15f * dt
            airVelZ += cos(flutterTime * 6.4f) * widthPx * 0.36f * dt

            val dampXY = exp(-1.8f * dt)
            airVelX *= dampXY
            airVelY *= exp(-0.92f * dt)
            airVelZ *= dampXY

            airPosX += airVelX * dt
            airPosY += airVelY * dt
            airPosZ = (airPosZ + airVelZ * dt).coerceAtLeast(-widthPx * 0.16f)

            airPitch += cos(flutterTime * 7.0f) * 1.45f * dt
            airRoll += sin(flutterTime * 6.2f) * 1.65f * dt
            airYaw += 0.75f * dir * dt

            if (flutterTime >= 0.48f) {
                isDetachedFalling = false
                isFinished = true
            }
            return
        }

        if (!isTearing) {
            if (curlRelax > 0.004f) {
                curlRelax *= exp(-9.5f * dt)
                peelStrength *= exp(-9.0f * dt)
            } else {
                curlRelax = 0f
                peelStrength = 0f
            }

            // Critically-damped spring pendulum (zeta ≈ 0.92) -> settles smoothly without vibration
            val eqLeft = (attachLeft * 0.20f).coerceIn(0f, 0.20f)
            val eqRight = ((1f - attachRight) * 0.20f).coerceIn(0f, 0.20f)

            val stiffness = 48f
            val damping = 12.8f

            val accL = -stiffness * (swingLeftAngle - eqLeft) - damping * swingLeftVel
            swingLeftVel += accL * dt
            swingLeftAngle = (swingLeftAngle + swingLeftVel * dt).coerceIn(-0.04f, 0.52f)

            val accR = -stiffness * (swingRightAngle - eqRight) - damping * swingRightVel
            swingRightVel += accR * dt
            swingRightAngle = (swingRightAngle + swingRightVel * dt).coerceIn(-0.04f, 0.52f)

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
        spawnDust(endX, 4f, z = 18f, count = 16)

        airPosX = 0f
        airPosY = heightPx * 0.02f
        airPosZ = widthPx * 0.14f
        airVelX = (curVelX * 0.32f).coerceIn(-widthPx * 1.3f, widthPx * 1.3f) + dir * widthPx * 0.34f
        airVelY = (curVelY * 0.32f).coerceIn(-heightPx * 0.55f, heightPx * 0.85f) + heightPx * 0.16f
        airVelZ = widthPx * 0.45f
        airPitch = 0.22f
        airRoll = -0.26f * dir
        airYaw = 0f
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

        val eqLeft = (attachLeft * 0.20f).coerceIn(0f, 0.20f)
        val eqRight = ((1f - attachRight) * 0.20f).coerceIn(0f, 0.20f)
        val springMoving = curlRelax > 0.01f ||
            abs(swingLeftAngle - eqLeft) > 0.002f || abs(swingLeftVel) > 0.01f ||
            abs(swingRightAngle - eqRight) > 0.002f || abs(swingRightVel) > 0.01f

        val needMesh = isTearing || isDetachedFalling || isPartiallyTorn ||
            springMoving || dustParticles.isNotEmpty()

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
        val px = FloatArray(totalVerts)
        val py = FloatArray(totalVerts)
        val pz = FloatArray(totalVerts)

        val fade = if (isDetachedFalling) {
            (1f - (flutterTime / 0.48f).coerceIn(0f, 1f) * 0.85f)
        } else {
            1f
        }

        val dir = if (activeSide == TearSide.LEFT) 1f else -1f
        val sdx = smoothCurX - grabX
        val sdy = smoothCurY - grabY
        val dragMag = hypot(sdx, sdy)
        val crossPull = sdx * dir
        val upPull = max(0f, -sdy)

        val crossRatio = if (dragMag > 1f) (crossPull / dragMag).coerceIn(0f, 1f) else 0f
        val upRatio = if (dragMag > 1f) (upPull / dragMag).coerceIn(0f, 1f) else 0f
        val peelGate = smoothstep(0.12f, 0.48f, max(crossRatio, upRatio * 1.1f)) * curlRelax

        val foldInfluence = (peelStrength * peelGate).coerceIn(0f, 1f)
        val hnX = if (hnInitialized) smoothHnX else -dir
        val hnY = if (hnInitialized) smoothHnY else 0f

        val xL = attachLeft * w
        val xR = attachRight * w
        val tipX = if (activeSide == TearSide.LEFT) xL else xR

        val midX = (grabX + smoothCurX) * 0.5f
        val midY = (grabY + smoothCurY) * 0.5f
        val tornFollow = (crossRatio * smoothstep(0.03f, 0.25f, tornFraction)).coerceIn(0f, 1f)
        val foldX = midX + (tipX - midX) * (0.52f * tornFollow)
        val foldY = midY * (1f - 0.35f * tornFollow)

        // Exact clamp over attached top cutter segment [xL, xR] at y = 0
        val sA = (xL - foldX) * hnX + (0f - foldY) * hnY
        val sB = (xR - foldX) * hnX + (0f - foldY) * hnY
        val sShift = max(0f, max(sA, sB))

        // Broader stiff-paper cylindrical bend radius (thick thermal paper feel)
        val edgeProx = max(abs(grabU - 0.5f) * 2f, abs(grabV - 0.5f) * 2f).coerceIn(0f, 1f)
        val rollR = max(w * 0.14f, w * (0.24f - 0.08f * foldInfluence - 0.025f * edgeProx))
        val maxTheta = min(PI.toFloat() * 0.90f, 0.42f + foldInfluence * 2.45f)
        val arcMax = rollR * maxTheta

        val overhangBlend = w * 0.08f
        val sinSwingL = sin(swingLeftAngle)
        val cosSwingL = cos(swingLeftAngle)
        val liftSwingL = sin(swingLeftAngle * 0.65f)
        val sinSwingR = sin(swingRightAngle)
        val cosSwingR = cos(swingRightAngle)
        val liftSwingR = sin(swingRightAngle * 0.65f)
        val downGiveAmp = if (isTearing) min(downPullPx, w * 0.22f) * 0.14f else 0f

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

                // Strict top cutter bar pin invariant
                val onAttachedTop = (j == 0) && (u >= attachLeft - 1e-4f) && (u <= attachRight + 1e-4f)
                if (onAttachedTop) {
                    px[idx] = restX
                    py[idx] = 0f
                    pz[idx] = 0f
                    continue
                }

                val clampedBarX = restX.coerceIn(xL, xR)
                val barDist = hypot(restX - clampedBarX, restY)
                val mob = smoothstep(0f, h * 0.24f, barDist)

                var vx = restX
                var vy = restY
                var vz = 0f

                // Mode A: Smooth C1 cantilevered flap swing (no polar kinks or stretch)
                if (attachLeft > 0.005f && swingLeftAngle > 0.001f) {
                    val dL = smoothPositive(xL - restX, overhangBlend)
                    if (dL > 0f) {
                        vx += dL * (1f - cosSwingL)
                        vy += dL * sinSwingL
                        vz += dL * liftSwingL * 0.32f * (1f - 0.30f * v)
                    }
                }
                if (attachRight < 0.995f && swingRightAngle > 0.001f) {
                    val dR = smoothPositive(restX - xR, overhangBlend)
                    if (dR > 0f) {
                        vx -= dR * (1f - cosSwingR)
                        vy += dR * sinSwingR
                        vz += dR * liftSwingR * 0.32f * (1f - 0.30f * v)
                    }
                }

                if (downGiveAmp > 0f && mob > 0f) {
                    vy += mob * downGiveAmp * v
                }

                // Mode B: Broad inextensible cylindrical curl for cross-peel or bottom-up curl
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

                // Subtle bottom thermal-roll memory
                if (mob > 0f) {
                    val rollMem = max(0f, (v - 0.65f) / 0.35f).pow(1.9f) * w * 0.016f *
                        (1f + peelStrength * 0.45f)
                    vz += rollMem * mob
                }

                px[idx] = vx
                py[idx] = vy
                pz[idx] = vz.coerceIn(-w * 0.16f, w * 0.65f)
            }
        }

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
            val spec = dotNH.pow(12f) * 0.12f * max(foldInfluence, swingLeftAngle + swingRightAngle)

            val sFold = ((px[i] - foldX) * hnX + (py[i] - foldY) * hnY) - sShift
            val underShadow = if (foldInfluence > 0.08f && sFold in (-w * 0.22f)..0f) {
                (1f + sFold / (w * 0.22f)).coerceIn(0f, 1f) * 0.15f * foldInfluence
            } else {
                0f
            }

            val tipDist = hypot(px[i] - tipX, py[i])
            val tipAo = if (tornFraction > 0.02f) exp(-(tipDist * tipDist) / (w * w * 0.015f)) * 0.08f else 0f

            val fBright = ((0.66f + 0.36f * dotFront - underShadow - tipAo + spec) * fade).coerceIn(0.45f, 1.06f)
            val bBright = ((0.60f + 0.36f * dotBack) * fade).coerceIn(0.42f, 1.00f)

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
        val pulpTris = buildTornTopPulpRim(sx, sy, pz, fade)
        val stubTris = buildTopStubTris(
            leftSpan = if (isDetachedFalling) 1f else attachLeft,
            rightStart = if (isDetachedFalling) 1f else attachRight
        )
        val fibers = buildTipFiberStrands(sx, sy)

        val shadowOp = if (isDetachedFalling) {
            0.30f * fade
        } else {
            (0.14f + 0.22f * max(foldInfluence, (swingLeftAngle + swingRightAngle) * 1.3f)).coerceIn(0.12f, 0.38f)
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
            needsAnimation = isTearing || isDetachedFalling || springMoving || dustParticles.isNotEmpty()
        )
    }

    /**
     * Extrudes true 3D lit ivory paper thickness walls around the receipt perimeter
     * (left, right, bottom, and torn top segments) so folded crests & borders read as thick cardstock.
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
            val z = (pz[k0] + pz[k1]) * 0.5f - 0.5f
            out.add(PulpTriangle(f0x, f0y, color, f1x, f1y, color, b1x, b1y, color, z))
            out.add(PulpTriangle(f0x, f0y, color, b1x, b1y, color, b0x, b0y, color, z))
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
        val rightStartIdx = (attachRight * COLS).toInt().coerceIn(0, COLS)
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
        val lz = rSq * widthPx * 0.15f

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

    private fun smoothPositive(d: Float, b: Float): Float {
        if (d <= 0f) return 0f
        return (d * d) / (d + b)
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

    private fun packPulpColor(fade: Float): Int {
        val r = (255 * fade).toInt().coerceIn(180, 255)
        val g = (252 * fade).toInt().coerceIn(176, 255)
        val b = (244 * fade).toInt().coerceIn(168, 255)
        return (0xF2 shl 24) or (r shl 16) or (g shl 8) or b
    }

    private fun packStubColor(): Int = 0xFFEFE6D0.toInt()
}
