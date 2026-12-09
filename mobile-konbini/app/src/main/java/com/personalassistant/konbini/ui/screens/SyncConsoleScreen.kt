package com.personalassistant.konbini.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.konbini.data.NightWeatherMood
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.ui.KonbiniUiState
import com.personalassistant.konbini.ui.theme.KonbiniColors
import com.personalassistant.konbini.ui.theme.pixelBevel
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun SyncConsoleScreen(
    state: KonbiniUiState,
    onScanQr: () -> Unit,
    onManualPair: (String, String, String) -> Unit,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit,
    onToggleHaptics: () -> Unit,
    onToggleSound: () -> Unit,
    onSelectWeatherMood: (NightWeatherMood) -> Unit,
    modifier: Modifier = Modifier
) {
    val feedback = LocalKonbiniFeedback.current
    var showManual by remember { mutableStateOf(false) }
    var hostInput by remember { mutableStateOf(state.pairing.hosts.firstOrNull().orEmpty()) }
    var portInput by remember {
        mutableStateOf(if (state.pairing.port > 0) state.pairing.port.toString() else "")
    }
    var codeInput by remember { mutableStateOf("") }
    val syncTimeFmt = remember { SimpleDateFormat("HH:mm:ss", Locale.US) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // 1. Desktop LAN Pairing & Sync Console Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .pixelBevel(background = KonbiniColors.RegisterDark.copy(alpha = 0.94f), borderWidth = 2.dp)
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(10.dp)
                            .background(
                                when {
                                    state.isOnline -> KonbiniColors.LedGreen
                                    state.pairing.isPaired -> KonbiniColors.LedAmber
                                    else -> KonbiniColors.NeonCyan
                                },
                                RectangleShape
                            )
                            .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = when {
                            state.isOnline -> "PC 已联机 · ${state.pairing.desktopName.ifBlank { "电脑端" }}"
                            state.pairing.isPaired -> "已配对 · 等待电脑上线"
                            else -> "独立离线收银模式"
                        },
                        color = KonbiniColors.WarmLamp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 13.sp
                    )
                }
                Text(
                    text = if (state.lastSyncAt > 0L) syncTimeFmt.format(Date(state.lastSyncAt)) else "LOCAL",
                    color = KonbiniColors.LcdText,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 10.5.sp
                )
            }

            // LCD Status Readout
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(KonbiniColors.LcdBg, RectangleShape)
                    .border(1.5.dp, KonbiniColors.RegisterBorder, RectangleShape)
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                Text(
                    text = "累计出票: ${state.receipts.size} 张  |  已归档: ${state.archivedReceipts.size} 张",
                    color = KonbiniColors.LcdText,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp
                )
                Text(
                    text = "同步日程: ${state.allEvents.size} 条  |  待补传小票: ${state.outboxCount} 张",
                    color = KonbiniColors.LcdAmber,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp
                )
                if (state.pairing.isPaired) {
                    Text(
                        text = "主机: ${state.pairing.hosts.joinToString(", ")}:${state.pairing.port}",
                        color = KonbiniColors.TextSub,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp
                    )
                }
            }

            // Big QR Scan Pair Key
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .pixelBevel(
                        background = KonbiniColors.ScanOrange,
                        highlight = Color(0xFFFFB088),
                        shadow = Color(0xFF9C3014),
                        borderWidth = 2.dp
                    )
                    .clickable(enabled = !state.busy) {
                        feedback.keyClick()
                        onScanQr()
                    }
                    .padding(vertical = 11.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = if (state.pairing.isPaired) "📷 重新扫码配对电脑端" else "📷 扫码连接电脑端",
                    color = Color.White,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 13.5.sp
                )
            }

            // Sync / Manual / Unpair row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (state.pairing.isPaired) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .pixelBevel(background = KonbiniColors.RegisterRaised, borderWidth = 1.5.dp)
                            .clickable(enabled = !state.busy) {
                                feedback.keyClick()
                                onSyncNow()
                            }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "🔄 立即同步",
                            color = KonbiniColors.LcdText,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.5.sp
                        )
                    }
                }

                Box(
                    modifier = Modifier
                        .weight(1f)
                        .pixelBevel(background = KonbiniColors.RegisterFace, borderWidth = 1.5.dp)
                        .clickable {
                            feedback.keyClick()
                            showManual = !showManual
                        }
                        .padding(vertical = 8.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = if (showManual) "▲ 收起手动配对" else "⌨ 手动输入配对码",
                        color = KonbiniColors.TextPrimary,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.5.sp
                    )
                }

                if (state.pairing.isPaired) {
                    Box(
                        modifier = Modifier
                            .pixelBevel(background = KonbiniColors.RegisterFace, borderWidth = 1.5.dp)
                            .clickable { onUnpair() }
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "断开",
                            color = KonbiniColors.StampCoral,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.5.sp
                        )
                    }
                }
            }

            if (showManual) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(KonbiniColors.RegisterFace, RectangleShape)
                        .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    ManualInputRow("电脑局域网 IP", hostInput, "如 192.168.1.8") { hostInput = it }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.weight(1f)) {
                            ManualInputRow("端口", portInput, "如 45812") {
                                portInput = it.filter(Char::isDigit).take(5)
                            }
                        }
                        Box(modifier = Modifier.weight(1f)) {
                            ManualInputRow("6 位配对码", codeInput, "123456") {
                                codeInput = it.filter(Char::isDigit).take(6)
                            }
                        }
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .pixelBevel(background = KonbiniColors.ShelfWarmGlow, borderWidth = 1.5.dp)
                            .clickable(enabled = !state.busy) {
                                feedback.keyClick()
                                onManualPair(hostInput, portInput, codeInput)
                            }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "确认配对电脑",
                            color = KonbiniColors.InkCharcoal,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp
                        )
                    }
                }
            }

            Text(
                text = "提示：在电脑端打开「设置 → 手机互通」展示二维码即可扫码配对；不连电脑也可独立出票记账。",
                color = KonbiniColors.TextSub,
                fontFamily = FontFamily.Monospace,
                fontSize = 10.5.sp,
                lineHeight = 16.sp
            )
        }

        // 2. Tactile Haptics & Retro POS Sound Switches
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .pixelBevel(background = KonbiniColors.RegisterDark.copy(alpha = 0.94f), borderWidth = 2.dp)
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = "★ 收银机手感与音效 ★",
                color = KonbiniColors.WarmLamp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 12.5.sp
            )

            PixelSwitchRow(
                title = "震动触觉反馈",
                subtitle = "扫码双震 / 出纸步进 / 滑撕逐齿震动",
                checked = state.prefs.hapticsEnabled,
                onToggle = onToggleHaptics
            )
            PixelSwitchRow(
                title = "收银机合成音效",
                subtitle = "2620Hz 扫码嘀声 / 纸卷撕裂声",
                checked = state.prefs.soundEnabled,
                onToggle = onToggleSound
            )

            Text(
                text = "手感试机按键：",
                color = KonbiniColors.TextSub,
                fontFamily = FontFamily.Monospace,
                fontSize = 10.5.sp
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                TestHapticButton("嘀 · 扫码", Modifier.weight(1f)) { feedback.scanBeep() }
                TestHapticButton("▦ 出纸齿", Modifier.weight(1f)) { feedback.printerStep() }
                TestHapticButton("✂ 撕小票", Modifier.weight(1f)) { feedback.tearSnap() }
            }
        }

        // 3. Rainy Night Convenience Store Atmosphere Picker
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .pixelBevel(background = KonbiniColors.RegisterDark.copy(alpha = 0.94f), borderWidth = 2.dp)
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = "★ 窗外雨夜氛围 ★",
                color = KonbiniColors.WarmLamp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 12.5.sp
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                NightWeatherMood.entries.forEach { mood ->
                    val active = state.prefs.weatherMood == mood
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .pixelBevel(
                                background = if (active) KonbiniColors.ShelfWarmGlow else KonbiniColors.RegisterFace,
                                highlight = if (active) KonbiniColors.WarmLamp else KonbiniColors.RegisterHighlight,
                                borderWidth = 1.5.dp
                            )
                            .clickable {
                                feedback.keyClick()
                                onSelectWeatherMood(mood)
                            }
                            .padding(vertical = 7.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = mood.label,
                            color = if (active) KonbiniColors.InkCharcoal else KonbiniColors.TextPrimary,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        }

        Spacer(Modifier.height(6.dp))
    }
}

@Composable
private fun PixelSwitchRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onToggle: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(KonbiniColors.RegisterFace, RectangleShape)
            .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
            .clickable { onToggle() }
            .padding(horizontal = 10.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                color = KonbiniColors.TextPrimary,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp
            )
            Text(
                text = subtitle,
                color = KonbiniColors.TextSub,
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp
            )
        }
        Spacer(Modifier.width(8.dp))
        Text(
            text = if (checked) "ON" else "OFF",
            color = if (checked) KonbiniColors.InkCharcoal else KonbiniColors.TextSub,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 11.sp,
            modifier = Modifier
                .background(
                    if (checked) KonbiniColors.LedGreen else KonbiniColors.RegisterDark,
                    RectangleShape
                )
                .border(1.5.dp, KonbiniColors.RegisterBorder, RectangleShape)
                .padding(horizontal = 10.dp, vertical = 4.dp)
        )
    }
}

@Composable
private fun TestHapticButton(
    label: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Box(
        modifier = modifier
            .pixelBevel(background = KonbiniColors.RegisterRaised, borderWidth = 1.5.dp)
            .clickable { onClick() }
            .padding(vertical = 7.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            color = KonbiniColors.WarmLamp,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.Bold,
            fontSize = 11.sp
        )
    }
}

@Composable
private fun ManualInputRow(
    label: String,
    value: String,
    placeholder: String,
    onValueChange: (String) -> Unit
) {
    Column {
        Text(
            text = label,
            color = KonbiniColors.TextSub,
            fontFamily = FontFamily.Monospace,
            fontSize = 10.sp
        )
        Spacer(Modifier.height(2.dp))
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            textStyle = TextStyle(
                color = KonbiniColors.LcdText,
                fontFamily = FontFamily.Monospace,
                fontSize = 12.5.sp
            ),
            cursorBrush = SolidColor(KonbiniColors.ShelfWarmGlow),
            decorationBox = { inner ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(KonbiniColors.LcdBg, RectangleShape)
                        .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                        .padding(horizontal = 8.dp, vertical = 6.dp)
                ) {
                    if (value.isEmpty()) {
                        Text(
                            text = placeholder,
                            color = KonbiniColors.LcdText.copy(alpha = 0.38f),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.5.sp
                        )
                    }
                    inner()
                }
            }
        )
    }
}
