package com.personalassistant.mobile.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.focus.FocusReward
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.haptics.tactileClickable
import com.personalassistant.mobile.ui.theme.MacaronPalette

/**
 * 16x11 Pixel-Art Sleeping Red Fox perched on the input bar.
 * Legend:
 * '.' = transparent
 * 'O' = dark outline (#2A1810)
 * 'R' = fox fur orange-red (#E85D2A)
 * 'L' = highlight fur (#FF8C52)
 * 'C' = cream cheek/belly (#FFF1DC)
 * 'W' = white tail tip (#FFFFFF)
 */
private val FOX_SPRITE = arrayOf(
    "....OO....OO....",
    "...ORRO..ORRO...",
    "...ORRRRRRRRO...",
    "..ORRRORRORRRO..",
    "..ORCCRRRRCCRO..",
    "..OOOCRRRRCOOO..",
    "....ORRRRRRRO.OO",
    "...ORRRRRRRRRROO",
    "..ORRRCCCCCCRRWO",
    "..OOCCCCCCCCOOWO",
    "...OOOOOOOOOOOO."
)

@Composable
fun PixelRedFoxSleeping(
    onPat: () -> Unit,
    modifier: Modifier = Modifier
) {
    val transition = rememberInfiniteTransition(label = "foxSleep")
    val breath by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1500), RepeatMode.Reverse),
        label = "foxBreath"
    )
    val zFloat by transition.animateFloat(
        initialValue = 0f,
        targetValue = -10f,
        animationSpec = infiniteRepeatable(tween(1800), RepeatMode.Restart),
        label = "foxZzz"
    )

    Box(
        modifier = modifier
            .tactileClickable(HapticPattern.SOFT_TAP, pressedScale = 0.92f) { onPat() }
    ) {
        Canvas(
            modifier = Modifier
                .width(68.dp)
                .height(48.dp)
                .offset(y = (breath * 1.5f).dp)
        ) {
            val cols = FOX_SPRITE[0].length
            val rows = FOX_SPRITE.size
            val cellW = size.width / cols
            val cellH = size.height / rows

            for (r in 0 until rows) {
                val line = FOX_SPRITE[r]
                for (c in 0 until cols) {
                    val ch = line[c]
                    val color = when (ch) {
                        'O' -> Color(0xFF2B1810)
                        'R' -> Color(0xFFE85D2A)
                        'L' -> Color(0xFFFF8C52)
                        'C' -> Color(0xFFFFF1DC)
                        'W' -> Color(0xFFFFFFFF)
                        else -> null
                    } ?: continue
                    drawRect(
                        color = color,
                        topLeft = Offset(c * cellW, r * cellH),
                        size = Size(cellW + 0.6f, cellH + 0.6f)
                    )
                }
            }
        }
        Text(
            text = "Zzz",
            style = MaterialTheme.typography.labelSmall,
            color = MacaronPalette.Accent,
            fontWeight = FontWeight.ExtraBold,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .offset(x = 12.dp, y = zFloat.dp)
        )
    }
}

@Composable
fun FlipFocusSurpriseBanner(
    reward: FocusReward?,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    AnimatedVisibility(
        visible = reward != null,
        enter = fadeIn() + slideInVertically { it / 2 },
        exit = fadeOut() + slideOutVertically { it / 2 },
        modifier = modifier
    ) {
        if (reward != null) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = Color(0xFFFFF7ED),
                border = BorderStroke(2.dp, Color(0xFFE85D2A)),
                shadowElevation = 6.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = "🦊 扣桌专注完成",
                            style = MaterialTheme.typography.labelMedium,
                            color = Color(0xFFC2410C),
                            fontWeight = FontWeight.ExtraBold
                        )
                        Text(
                            text = reward.message,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MacaronPalette.Ink,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    TextButton(onClick = onDismiss) {
                        Text("揉揉它", color = Color(0xFFE85D2A), fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}
