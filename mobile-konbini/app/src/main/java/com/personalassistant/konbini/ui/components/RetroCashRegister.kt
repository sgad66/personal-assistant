package com.personalassistant.konbini.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.konbini.data.ReceiptCategory
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.ui.theme.KonbiniColors
import com.personalassistant.konbini.ui.theme.pixelBevel

/**
 * Top retro thermal printer head bezel with glowing LED status, weather stamp,
 * and dark metal serrated paper slot from which live thermal receipts emerge.
 */
@Composable
fun PrinterHeadBezel(
    isOnline: Boolean,
    desktopName: String,
    isPrinting: Boolean,
    weatherStamp: String,
    nextSerial: Int,
    pendingCount: Int,
    onCycleWeather: () -> Unit,
    onOpenSync: () -> Unit,
    modifier: Modifier = Modifier
) {
    val feedback = LocalKonbiniFeedback.current
    Column(
        modifier = modifier
            .fillMaxWidth()
            .pixelBevel(
                background = KonbiniColors.RegisterFace,
                highlight = KonbiniColors.RegisterHighlight,
                shadow = KonbiniColors.RegisterShadow
            )
            .padding(horizontal = 12.dp, vertical = 9.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.clickable {
                    feedback.keyClick()
                    onOpenSync()
                }
            ) {
                // Status pixel LED
                Box(
                    modifier = Modifier
                        .size(9.dp)
                        .background(
                            when {
                                isPrinting -> KonbiniColors.LedAmber
                                isOnline -> KonbiniColors.LedGreen
                                else -> KonbiniColors.NeonCyan
                            },
                            RectangleShape
                        )
                        .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                )
                Spacer(Modifier.width(7.dp))
                Text(
                    text = when {
                        isPrinting -> "PRINTING..."
                        isOnline -> "PC已联机 · ${desktopName.ifBlank { "电脑" }}"
                        else -> "离线收银 · 点此联机"
                    },
                    color = KonbiniColors.LcdText,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp
                )
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = weatherStamp,
                    color = KonbiniColors.WarmLamp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.5.sp,
                    modifier = Modifier
                        .background(KonbiniColors.LcdBg, RectangleShape)
                        .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                        .clickable {
                            feedback.keyClick()
                            onCycleWeather()
                        }
                        .padding(horizontal = 7.dp, vertical = 3.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "#${nextSerial.toString().padStart(4, '0')}",
                    color = KonbiniColors.TextSub,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 10.sp
                )
            }
        }

        if (pendingCount > 0) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = "▪ 有 $pendingCount 张离线小票待同步到电脑",
                color = KonbiniColors.LedAmber,
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp
            )
        }

        Spacer(Modifier.height(8.dp))

        // Thermal printer dark paper exit slot with serrated tear bar teeth
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(14.dp)
                .background(KonbiniColors.RegisterBorder, RectangleShape)
                .border(1.dp, KonbiniColors.RegisterHighlight.copy(alpha = 0.45f), RectangleShape)
        ) {
            Canvas(modifier = Modifier.fillMaxWidth().height(14.dp)) {
                val toothW = 10f
                var x = 6f
                while (x < size.width - 10f) {
                    drawRect(
                        color = Color(0xFF6B7794),
                        topLeft = Offset(x, 2f),
                        size = Size(5f, 3.5f)
                    )
                    x += toothW
                }
                // Warm amber slit reflection while printing
                if (isPrinting) {
                    drawRect(
                        color = KonbiniColors.ShelfWarmGlow.copy(alpha = 0.55f),
                        topLeft = Offset(8f, 8f),
                        size = Size((size.width - 16f).coerceAtLeast(0f), 3f)
                    )
                }
            }
        }
    }
}

/**
 * Compact retro pixel cash register input console with laser scan beam flash,
 * quick category buttons, voice/image buttons, and tactile "嘀·入账" submit key.
 */
@Composable
fun RegisterInputDeck(
    draft: String,
    selectedCategory: ReceiptCategory,
    busy: Boolean,
    scanFlashSignal: Int,
    pendingImageLabel: String?,
    onDraftChange: (String) -> Unit,
    onCategoryChange: (ReceiptCategory) -> Unit,
    onPickImage: () -> Unit,
    onClearImage: () -> Unit,
    onVoiceInput: () -> Unit,
    onSubmit: () -> Unit,
    modifier: Modifier = Modifier
) {
    val feedback = LocalKonbiniFeedback.current
    val laserProgress = remember { Animatable(0f) }

    LaunchedEffect(scanFlashSignal) {
        if (scanFlashSignal > 0) {
            laserProgress.snapTo(0.01f)
            laserProgress.animateTo(1f, animationSpec = tween(durationMillis = 360))
            laserProgress.snapTo(0f)
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .pixelBevel(
                background = KonbiniColors.RegisterDark,
                highlight = KonbiniColors.RegisterHighlight,
                shadow = KonbiniColors.RegisterShadow
            )
            .padding(horizontal = 10.dp, vertical = 9.dp)
    ) {
        // Row 1: Category register keys
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            ReceiptCategory.entries.forEach { cat ->
                val active = cat == selectedCategory
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .pixelBevel(
                            background = if (active) KonbiniColors.ShelfWarmGlow else KonbiniColors.RegisterFace,
                            highlight = if (active) KonbiniColors.WarmLamp else KonbiniColors.RegisterHighlight,
                            shadow = KonbiniColors.RegisterShadow,
                            borderWidth = 1.5.dp
                        )
                        .clickable {
                            feedback.keyClick()
                            onCategoryChange(cat)
                        }
                        .padding(vertical = 5.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = cat.label,
                        color = if (active) KonbiniColors.InkCharcoal else KonbiniColors.TextPrimary,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.5.sp
                    )
                }
            }
        }

        if (pendingImageLabel != null) {
            Spacer(Modifier.height(6.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(KonbiniColors.LcdBg, RectangleShape)
                    .border(1.dp, KonbiniColors.LedAmber, RectangleShape)
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "📷 已附加图片：$pendingImageLabel",
                    color = KonbiniColors.LcdAmber,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp
                )
                Text(
                    text = "✕ 移除",
                    color = KonbiniColors.StampCoral,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp,
                    modifier = Modifier.clickable {
                        feedback.keyClick()
                        onClearImage()
                    }
                )
            }
        }

        Spacer(Modifier.height(8.dp))

        // Row 2: LCD scanner input strip + red laser beam overlay
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(KonbiniColors.LcdBg, RectangleShape)
                .border(2.dp, KonbiniColors.RegisterBorder, RectangleShape)
                .padding(horizontal = 10.dp, vertical = 9.dp)
        ) {
            BasicTextField(
                value = draft,
                onValueChange = onDraftChange,
                textStyle = TextStyle(
                    color = KonbiniColors.LcdText,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 14.sp,
                    lineHeight = 19.sp
                ),
                cursorBrush = SolidColor(KonbiniColors.ShelfWarmGlow),
                maxLines = 3,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = {
                    if (!busy && (draft.isNotBlank() || pendingImageLabel != null)) onSubmit()
                }),
                decorationBox = { inner ->
                    if (draft.isEmpty()) {
                        Text(
                            text = "输入灵感 / 待办 / 日程，嘀一声扫码入账…",
                            color = KonbiniColors.LcdText.copy(alpha = 0.42f),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.5.sp
                        )
                    }
                    inner()
                },
                modifier = Modifier.fillMaxWidth()
            )

            // Red POS barcode laser sweep flash
            if (laserProgress.value > 0f) {
                Canvas(modifier = Modifier.matchParentSize()) {
                    val beamX = size.width * laserProgress.value
                    drawRect(
                        color = KonbiniColors.ScanLaser.copy(alpha = 0.22f),
                        topLeft = Offset((beamX - 24f).coerceAtLeast(0f), 0f),
                        size = Size(48f, size.height)
                    )
                    drawRect(
                        color = KonbiniColors.ScanLaser.copy(alpha = 0.92f),
                        topLeft = Offset(beamX, 0f),
                        size = Size(3.5f, size.height)
                    )
                }
            }
        }

        Spacer(Modifier.height(8.dp))

        // Row 3: Tool buttons + chunky orange "嘀 · 入账" register key
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // Image scan button
            Box(
                modifier = Modifier
                    .height(40.dp)
                    .width(44.dp)
                    .pixelBevel(
                        background = KonbiniColors.RegisterRaised,
                        borderWidth = 2.dp
                    )
                    .clickable(enabled = !busy) {
                        feedback.keyClick()
                        onPickImage()
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Default.CameraAlt,
                    contentDescription = "附加图片",
                    tint = KonbiniColors.WarmLamp,
                    modifier = Modifier.size(18.dp)
                )
            }

            // Voice dictation button
            Box(
                modifier = Modifier
                    .height(40.dp)
                    .width(44.dp)
                    .pixelBevel(
                        background = KonbiniColors.RegisterRaised,
                        borderWidth = 2.dp
                    )
                    .clickable(enabled = !busy) {
                        feedback.keyClick()
                        onVoiceInput()
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Default.Mic,
                    contentDescription = "语音录入",
                    tint = KonbiniColors.NeonCyan,
                    modifier = Modifier.size(18.dp)
                )
            }

            // Primary tactile POS enter key
            val canSend = !busy && (draft.isNotBlank() || pendingImageLabel != null)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(40.dp)
                    .pixelBevel(
                        background = if (canSend) KonbiniColors.ScanOrange else KonbiniColors.RegisterFace,
                        highlight = if (canSend) Color(0xFFFFB088) else KonbiniColors.RegisterHighlight,
                        shadow = if (canSend) Color(0xFF9C3014) else KonbiniColors.RegisterShadow,
                        borderWidth = 2.dp
                    )
                    .clickable(enabled = canSend) { onSubmit() },
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = if (busy) "出纸中..." else "嘀 · 扫码入账",
                    color = if (canSend) Color.White else KonbiniColors.TextSub,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 14.sp,
                    letterSpacing = 1.sp
                )
            }
        }
    }
}
