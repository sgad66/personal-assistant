package com.personalassistant.mobile.ui.haptics

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.ui.theme.MacaronPalette
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sign

/**
 * Restrained porcelain spring press-scale modifier.
 */
fun Modifier.tactileScale(
    pressed: Boolean,
    pressedScale: Float = 0.965f
): Modifier = composed {
    val scale by animateFloatAsState(
        targetValue = if (pressed) pressedScale else 1f,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessMediumLow
        ),
        label = "tactileScale"
    )
    this.graphicsLayer {
        scaleX = scale
        scaleY = scale
    }
}

/**
 * Combines restrained spring scale-down with tuned VibrationEffect feedback.
 */
fun Modifier.tactileClickable(
    pattern: HapticPattern = HapticPattern.SOFT_TAP,
    pressedScale: Float = 0.965f,
    enabled: Boolean = true,
    onClick: () -> Unit
): Modifier = composed {
    val haptics = LocalHaptics.current
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    this
        .tactileScale(pressed = pressed && enabled, pressedScale = pressedScale)
        .clickable(
            interactionSource = interaction,
            indication = null,
            enabled = enabled
        ) {
            haptics.play(pattern)
            onClick()
        }
}

/**
 * Emits a subtle `TICK` whenever horizontally scrolling snaps past a new card boundary.
 */
@Composable
fun LazyRowScrollDetent(listState: LazyListState) {
    val haptics = LocalHaptics.current
    LaunchedEffect(listState) {
        var previousIndex = listState.firstVisibleItemIndex
        snapshotFlow { listState.firstVisibleItemIndex }
            .distinctUntilChanged()
            .filter { listState.isScrollInProgress }
            .collect { idx ->
                if (idx != previousIndex) {
                    previousIndex = idx
                    haptics.play(HapticPattern.TICK)
                }
            }
    }
}

/**
 * Tactile horizontal swipe wrapper for Goal, Event, and Memory cards.
 * Fires a crisp single `SWIPE_DETENT` pulse when crossing the activation threshold.
 */
@Composable
fun TactileSwipeCard(
    enabled: Boolean = true,
    startActionLabel: String? = null,
    startActionColor: Color = MacaronPalette.Sage,
    startActionIcon: ImageVector? = null,
    onStartAction: (() -> Unit)? = null,
    endActionLabel: String? = null,
    endActionColor: Color = MacaronPalette.Danger,
    endActionIcon: ImageVector? = null,
    onEndAction: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    if (!enabled || (onStartAction == null && onEndAction == null)) {
        Box(modifier = modifier) { content() }
        return
    }

    val haptics = LocalHaptics.current
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val thresholdPx = remember(density) { with(density) { 82.dp.toPx() } }
    val maxTravelPx = remember(density) { with(density) { 122.dp.toPx() } }

    val offsetX = remember { Animatable(0f) }
    val detent = remember(thresholdPx) { SwipeDetentTracker(thresholdPx) }

    val latestStart by rememberUpdatedState(onStartAction)
    val latestEnd by rememberUpdatedState(onEndAction)

    val rawProgress = (abs(offsetX.value) / thresholdPx).coerceIn(0f, 1.15f)
    val isRightSwipe = offsetX.value >= 0f
    val crossed = abs(offsetX.value) >= thresholdPx

    val pillColor by animateColorAsState(
        targetValue = when {
            !crossed -> MacaronPalette.Surface2
            isRightSwipe -> startActionColor
            else -> endActionColor
        },
        label = "swipePillColor"
    )
    val pillContentColor = if (crossed) Color.White else MacaronPalette.Ink2

    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
    ) {
        if (abs(offsetX.value) > 6f) {
            Row(
                modifier = Modifier
                    .matchParentSize()
                    .background(MacaronPalette.Paper2.copy(alpha = 0.72f))
                    .padding(horizontal = 16.dp),
                horizontalArrangement = if (isRightSwipe) Arrangement.Start else Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                val activeLabel = if (isRightSwipe) startActionLabel else endActionLabel
                val activeIcon = if (isRightSwipe) startActionIcon else endActionIcon
                val pillScale by animateFloatAsState(
                    targetValue = if (crossed) 1f else 0.9f,
                    animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
                    label = "pillScale"
                )
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = pillColor.copy(alpha = (0.35f + 0.65f * rawProgress).coerceIn(0f, 1f)),
                    modifier = Modifier.graphicsLayer {
                        scaleX = pillScale
                        scaleY = pillScale
                    }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (activeIcon != null) {
                            Icon(
                                imageVector = activeIcon,
                                contentDescription = activeLabel,
                                tint = pillContentColor,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                        if (!activeLabel.isNullOrBlank()) {
                            Text(
                                text = activeLabel,
                                style = MaterialTheme.typography.labelMedium,
                                color = pillContentColor
                            )
                        }
                    }
                }
            }
        }

        Box(
            modifier = Modifier
                .offset { IntOffset(offsetX.value.roundToInt(), 0) }
                .draggable(
                    orientation = Orientation.Horizontal,
                    state = rememberDraggableState { delta ->
                        val minBound = if (latestEnd != null) -maxTravelPx else 0f
                        val maxBound = if (latestStart != null) maxTravelPx else 0f
                        val current = offsetX.value
                        val resistance = if (abs(current) > thresholdPx) 0.42f else 1f
                        val candidate = (current + delta * resistance).coerceIn(minBound, maxBound)
                        if (detent.update(candidate) != 0) {
                            haptics.play(HapticPattern.SWIPE_DETENT)
                        }
                        scope.launch { offsetX.snapTo(candidate) }
                    },
                    onDragStopped = {
                        val finalOffset = offsetX.value
                        val direction = if (abs(finalOffset) >= thresholdPx) finalOffset.sign.toInt() else 0
                        detent.reset()
                        if (direction > 0) latestStart?.invoke()
                        else if (direction < 0) latestEnd?.invoke()
                        scope.launch {
                            offsetX.animateTo(
                                targetValue = 0f,
                                animationSpec = spring(
                                    dampingRatio = Spring.DampingRatioNoBouncy,
                                    stiffness = Spring.StiffnessMedium
                                )
                            )
                        }
                    }
                )
        ) {
            content()
        }
    }
}
