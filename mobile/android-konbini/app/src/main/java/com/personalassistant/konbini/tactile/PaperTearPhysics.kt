package com.personalassistant.konbini.tactile

import kotlin.math.abs
import kotlin.math.pow

/**
 * Pure physics model converting horizontal drag offset on a thermal receipt into
 * 3D perspective curl, hinge pivot, paper bend highlight, underside curl flap,
 * and tear seam progression.
 */
data class PaperTearPose(
    /** Normalized tear progression [0f, 1f] along the top perforation line (may slightly exceed 1 when snapped). */
    val progress: Float = 0f,
    /** +1 when pulling right (rips left-to-right, pivots near right hinge), -1 when pulling left. */
    val direction: Float = 1f,
    /** Pivot X fraction [0f, 1f] of the still-attached corner on the top cutter bar. */
    val hingePivotX: Float = 0.92f,
    /** Horizontal translation in px (dampened while still attached, freed once snapped). */
    val translationX: Float = 0f,
    /** Vertical sag/drop in px as the torn edge peels downward away from the cutter bar. */
    val translationY: Float = 0f,
    /** 2D swing angle around the attached top hinge (degrees). */
    val rotationZ: Float = 0f,
    /** 3D yaw curling the peeled edge toward the viewer (degrees). */
    val rotationY: Float = 0f,
    /** 3D pitch lifting the bottom of the thermal slip off the counter (degrees). */
    val rotationX: Float = 0f,
    /** How strongly the curved paper bend ridge catches warm konbini overhead light [0f, 1f]. */
    val curlIntensity: Float = 0f,
    /** Size factor [0f, 1f] of the rolled-back underside paper corner flap. */
    val cornerCurlSize: Float = 0f,
    /** Vertical separation gap (px) opening at the ripped side of the perforation seam. */
    val seamGapPx: Float = 0f,
    /** Cast shadow elevation offset (px) underneath the peeling receipt. */
    val shadowElevationPx: Float = 0f
)

object PaperTearPhysics {

    /**
     * Computes the instantaneous 3D bending & ripping pose while dragging or flying away.
     */
    fun computePose(
        dragX: Float,
        snapThresholdPx: Float,
        detached: Boolean = false
    ): PaperTearPose {
        val safeThreshold = snapThresholdPx.coerceAtLeast(120f)
        val absDrag = abs(dragX)
        if (absDrag < 0.5f && !detached) return PaperTearPose()

        val dir = if (dragX >= 0f) 1f else -1f
        val rawProgress = (absDrag / safeThreshold).coerceIn(0f, 1.8f)
        val clampedProgress = rawProgress.coerceIn(0f, 1f)
        // Smooth ease-out curve for physical paper stiffness before yielding
        val bendCurve = 1f - (1f - clampedProgress).pow(1.65f)

        // Pulling right (+1) rips from LEFT -> RIGHT while hinging near TOP-RIGHT (0.92f).
        // Pulling left (-1) rips from RIGHT -> LEFT while hinging near TOP-LEFT (0.08f).
        val hingeX = if (dir > 0f) {
            (0.92f - clampedProgress * 0.08f).coerceIn(0.75f, 0.96f)
        } else {
            (0.08f + clampedProgress * 0.08f).coerceIn(0.04f, 0.25f)
        }

        val tx = if (detached) dragX else dragX * 0.62f
        val ty = if (detached) {
            18f + (rawProgress - 0.6f).coerceAtLeast(0f) * 95f
        } else {
            bendCurve * 26f
        }

        // Negative rotationZ around right hinge drops the ripped LEFT side downward;
        // Positive rotationZ around left hinge drops the ripped RIGHT side downward.
        val rotZ = if (detached) {
            -dir * (11f + (rawProgress - 1f).coerceAtLeast(0f) * 18f).coerceAtMost(28f)
        } else {
            -dir * (bendCurve * 9.5f)
        }

        // Positive rotationY around right hinge swings left ripped edge forward toward viewer
        val rotY = if (detached) {
            dir * (22f + (rawProgress - 1f).coerceAtLeast(0f) * 26f).coerceAtMost(42f)
        } else {
            dir * (bendCurve * 21f)
        }

        // Tilt bottom slightly forward toward user as they lift the slip off the serrated cutter
        val rotX = if (detached) {
            -(12f + (rawProgress - 1f).coerceAtLeast(0f) * 16f).coerceAtMost(26f)
        } else {
            -(bendCurve * 11.5f)
        }

        val curlIntensity = if (detached) 0.95f else bendCurve
        val cornerCurl = if (detached) 1f else (clampedProgress * 1.1f).coerceIn(0f, 1f)
        val seamGap = if (detached) 42f else (bendCurve * 24f)
        val shadowElev = if (detached) 28f else (bendCurve * 20f)

        return PaperTearPose(
            progress = clampedProgress,
            direction = dir,
            hingePivotX = hingeX,
            translationX = tx,
            translationY = ty,
            rotationZ = rotZ,
            rotationY = rotY,
            rotationX = rotX,
            curlIntensity = curlIntensity,
            cornerCurlSize = cornerCurl,
            seamGapPx = seamGap,
            shadowElevationPx = shadowElev
        )
    }
}
