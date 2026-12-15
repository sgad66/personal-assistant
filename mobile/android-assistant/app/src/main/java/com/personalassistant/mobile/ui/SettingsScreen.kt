package com.personalassistant.mobile.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.TextFields
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.model.AppFontPreset
import com.personalassistant.mobile.model.AppFontScale
import com.personalassistant.mobile.model.LocalDataSummary
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.ui.theme.LocalAppAppearance
import com.personalassistant.mobile.ui.theme.toBodyFontFamily
import com.personalassistant.mobile.ui.theme.toClockFontFamily
import com.personalassistant.mobile.viewmodel.MainUiState

@Composable
fun SettingsScreen(
    state: MainUiState,
    onSaveCapturePrefs: (com.personalassistant.mobile.capture.ShareMode?, Boolean?) -> Unit,
    onSelectFontPreset: (AppFontPreset) -> Unit,
    onSelectFontScale: (AppFontScale) -> Unit,
    onResetFonts: () -> Unit,
    onOpenPcBridge: () -> Unit,
    onClearAllData: (resetAppearance: Boolean) -> Unit,
    onDismissNotice: () -> Unit,
    modifier: Modifier = Modifier
) {
    var confirmClearOpen by remember { mutableStateOf(false) }
    var alsoResetFonts by remember { mutableStateOf(false) }

    val appearance = LocalAppAppearance.current
    val summary = remember(
        state.events,
        state.todos,
        state.goals,
        state.satellites,
        state.asteroids,
        state.monitorSources,
        state.wanMessages,
        state.pairCode,
        state.categoryOverrides
    ) {
        LocalDataSummary(
            eventCount = state.events.size,
            todoCount = state.todos.size,
            goalCount = state.goals.size,
            satelliteCount = state.satellites.size,
            asteroidCount = state.asteroids.size,
            monitorSourceCount = state.monitorSources.size,
            wanMessageCount = state.wanMessages.size,
            hasPairCode = state.pairCode.isNotBlank(),
            categoryOverrideCount = state.categoryOverrides.size
        )
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "settings-header") {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "设置",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary
                )
                Text(
                    text = "界面字体、本地数据与跨网设备管理",
                    fontSize = 12.5.sp,
                    color = AppColors.TextSecondary
                )
            }
        }

        item(key = "screenshot-watch") {
            ScreenshotWatchCard(
                book = state.captures,
                onSavePreferences = onSaveCapturePrefs
            )
        }

        item(key = "settings-notice") {
            AnimatedVisibility(
                visible = state.settingsNotice != null,
                enter = fadeIn(tween(180)),
                exit = fadeOut(tween(140))
            ) {
                val notice = state.settingsNotice
                if (notice != null) {
                    Surface(
                        color = AppColors.SubtleSurface,
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = null,
                                tint = AppColors.Success,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = notice,
                                fontSize = 12.5.sp,
                                color = AppColors.TextPrimary,
                                modifier = Modifier.weight(1f)
                            )
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = "关闭提示",
                                tint = AppColors.TextMuted,
                                modifier = Modifier
                                    .size(16.dp)
                                    .clickable(onClick = onDismissNotice)
                            )
                        }
                    }
                }
            }
        }

        // Card 1: Font & Typography
        item(key = "settings-font-card") {
            Surface(
                color = AppColors.CardSurface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, AppColors.CardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.TextFields,
                                contentDescription = null,
                                tint = AppColors.Primary,
                                modifier = Modifier.size(18.dp)
                            )
                            Column {
                                Text(
                                    text = "修改字体",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AppColors.TextPrimary
                                )
                                Text(
                                    text = "即时应用到全端界面、星云时钟与日程表",
                                    fontSize = 11.5.sp,
                                    color = AppColors.TextSecondary
                                )
                            }
                        }

                        val isCustom = state.fontPreset != AppFontPreset.DEFAULT || state.fontScale != AppFontScale.STANDARD
                        if (isCustom) {
                            Surface(
                                color = AppColors.SubtleSurface,
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, AppColors.CardBorder),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable(onClick = onResetFonts)
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Refresh,
                                        contentDescription = null,
                                        tint = AppColors.TextSecondary,
                                        modifier = Modifier.size(12.dp)
                                    )
                                    Text(
                                        text = "恢复默认",
                                        fontSize = 11.sp,
                                        color = AppColors.TextSecondary
                                    )
                                }
                            }
                        }
                    }

                    // Live Font Preview Box
                    Surface(
                        color = AppColors.SubtleSurface.copy(alpha = 0.72f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.Bottom
                            ) {
                                Text(
                                    text = "09:30",
                                    fontSize = 22.sp,
                                    fontFamily = appearance.clockFontFamily,
                                    fontWeight = FontWeight.Light,
                                    color = AppColors.Primary
                                )
                                Text(
                                    text = "${state.fontPreset.label} · ${state.fontScale.label} (${(state.fontScale.scale * 100).toInt()}%)",
                                    fontSize = 11.sp,
                                    color = AppColors.TextSecondary
                                )
                            }
                            Text(
                                text = "晨光星轨 · 数据结构实验代码联调",
                                fontSize = 13.5.sp,
                                fontFamily = appearance.bodyFontFamily,
                                fontWeight = FontWeight.Medium,
                                color = AppColors.TextPrimary
                            )
                            Text(
                                text = "Aa Bb Cc 0123456789 · 今日待办与周日程预览",
                                fontSize = 11.5.sp,
                                fontFamily = appearance.timeFontFamily,
                                color = AppColors.TextSecondary
                            )
                        }
                    }

                    // 5 Font Presets
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = "字体风格",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextSecondary
                        )
                        AppFontPreset.entries.forEach { preset ->
                            val selected = state.fontPreset == preset
                            Surface(
                                color = if (selected) AppColors.PrimarySoft else AppColors.SubtleSurface.copy(alpha = 0.55f),
                                shape = RoundedCornerShape(12.dp),
                                border = BorderStroke(
                                    width = 1.dp,
                                    color = if (selected) AppColors.Primary else AppColors.CardBorder
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable { onSelectFontPreset(preset) }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            Text(
                                                text = preset.label,
                                                fontSize = 13.5.sp,
                                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                                color = if (selected) AppColors.Primary else AppColors.TextPrimary
                                            )
                                            Text(
                                                text = "${preset.samplePrimary} ${preset.sampleMeta}",
                                                fontSize = 12.sp,
                                                fontFamily = preset.toBodyFontFamily(),
                                                color = AppColors.TextSecondary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        Text(
                                            text = preset.description,
                                            fontSize = 11.sp,
                                            color = AppColors.TextMuted
                                        )
                                    }

                                    Box(
                                        contentAlignment = Alignment.Center,
                                        modifier = Modifier
                                            .size(20.dp)
                                            .clip(CircleShape)
                                            .background(if (selected) AppColors.Primary else Color.Transparent)
                                    ) {
                                        if (selected) {
                                            Icon(
                                                imageVector = Icons.Rounded.Check,
                                                contentDescription = "已选中",
                                                tint = AppColors.OnPrimary,
                                                modifier = Modifier.size(13.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // 4 Font Scales
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = "字号大小",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextSecondary
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            AppFontScale.entries.forEach { scaleOption ->
                                val selected = state.fontScale == scaleOption
                                Surface(
                                    color = if (selected) AppColors.PrimarySoft else AppColors.SubtleSurface.copy(alpha = 0.65f),
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(
                                        1.dp,
                                        if (selected) AppColors.Primary else AppColors.CardBorder
                                    ),
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { onSelectFontScale(scaleOption) }
                                ) {
                                    Column(
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        modifier = Modifier.padding(vertical = 8.dp, horizontal = 4.dp)
                                    ) {
                                        Text(
                                            text = scaleOption.label,
                                            fontSize = 12.sp,
                                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                            color = if (selected) AppColors.Primary else AppColors.TextPrimary,
                                            maxLines = 1,
                                            softWrap = false
                                        )
                                        Text(
                                            text = "${(scaleOption.scale * 100).toInt()}%",
                                            fontSize = 10.sp,
                                            fontFamily = appearance.timeFontFamily,
                                            color = if (selected) AppColors.Primary else AppColors.TextMuted,
                                            maxLines = 1,
                                            softWrap = false
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Card 2: PC Interconnection Status
        item(key = "settings-pc-card") {
            Surface(
                color = AppColors.CardSurface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, AppColors.CardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.LaptopMac,
                        contentDescription = null,
                        tint = AppColors.PrimaryAccent,
                        modifier = Modifier.size(20.dp)
                    )
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = "跨网电脑互联",
                            fontSize = 14.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary
                        )
                        val statusDesc = when {
                            state.wanStatus == WanStatus.CONNECTED && state.wanPeers.isNotEmpty() ->
                                "电脑在线 · ${state.wanActiveRelay ?: "已加密连接"}"
                            state.wanStatus == WanStatus.CONNECTED ->
                                "中继已连接 · 等待电脑上线"
                            state.wanStatus == WanStatus.CONNECTING || state.wanStatus == WanStatus.RECONNECTING ->
                                "正在连接跨网中继…"
                            state.pairCode.isNotBlank() ->
                                "已保存配对码（当前未连接）"
                            else ->
                                "未配对电脑，点击管理连接输入配对码"
                        }
                        Text(
                            text = statusDesc,
                            fontSize = 11.5.sp,
                            color = AppColors.TextSecondary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    OutlinedButton(
                        onClick = onOpenPcBridge,
                        border = BorderStroke(1.dp, AppColors.CardBorderStrong)
                    ) {
                        Text("管理连接", fontSize = 12.sp, color = AppColors.Primary)
                    }
                }
            }
        }

        // Card 3: Data Management (Delete All Data)
        item(key = "settings-data-card") {
            Surface(
                color = AppColors.CardSurface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, AppColors.NowRose.copy(alpha = 0.28f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.DeleteForever,
                            contentDescription = null,
                            tint = AppColors.NowRose,
                            modifier = Modifier.size(19.dp)
                        )
                        Column {
                            Text(
                                text = "本地数据管理",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.TextPrimary
                            )
                            Text(
                                text = "清空本机保存的所有日程、待办、目标、星云对象、监控源与电脑互联记录",
                                fontSize = 11.5.sp,
                                color = AppColors.TextSecondary
                            )
                        }
                    }

                    Surface(
                        color = AppColors.SubtleSurface.copy(alpha = 0.6f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, AppColors.CardBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            val parts = summary.formatParts()
                            Text(
                                text = if (parts.isEmpty()) "当前本机暂无数据记录" else "当前本机数据：${parts.joinToString(" · ")}",
                                fontSize = 12.sp,
                                lineHeight = 17.sp,
                                color = if (parts.isEmpty()) AppColors.TextMuted else AppColors.TextPrimary
                            )
                            Text(
                                text = "删除后不可恢复，重启应用后也不会重新填充示例数据；仅影响本机，不删除电脑端记录。",
                                fontSize = 11.sp,
                                lineHeight = 16.sp,
                                color = AppColors.TextMuted
                            )
                        }
                    }

                    val canClear = summary.hasAnyData || state.wanStatus != WanStatus.DISABLED || state.demoSandbox != null
                    Button(
                        onClick = {
                            alsoResetFonts = false
                            confirmClearOpen = true
                        },
                        enabled = canClear,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AppColors.NowRose.copy(alpha = 0.18f),
                            contentColor = AppColors.NowRose,
                            disabledContainerColor = AppColors.SubtleSurface,
                            disabledContentColor = AppColors.TextMuted
                        ),
                        border = BorderStroke(
                            1.dp,
                            if (canClear) AppColors.NowRose.copy(alpha = 0.55f) else AppColors.CardBorder
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.DeleteForever,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (canClear) "删除所有数据" else "本地数据已清空",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }
    }

    if (confirmClearOpen) {
        val parts = summary.formatParts()
        AlertDialog(
            onDismissRequest = { confirmClearOpen = false },
            containerColor = AppColors.CardSurface,
            titleContentColor = AppColors.TextPrimary,
            textContentColor = AppColors.TextSecondary,
            icon = {
                Icon(
                    imageVector = Icons.Rounded.WarningAmber,
                    contentDescription = null,
                    tint = AppColors.NowRose,
                    modifier = Modifier.size(28.dp)
                )
            },
            title = {
                Text(
                    text = "确认删除所有本地数据？",
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = if (parts.isNotEmpty()) {
                            "将永久清除：${parts.joinToString("、")}，并断开当前电脑互联。"
                        } else {
                            "将永久清除本机所有缓存与连接配置。"
                        },
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        color = AppColors.TextSecondary
                    )
                    Text(
                        text = "此操作不可撤销，清除后不会自动恢复示例数据。",
                        fontSize = 12.sp,
                        color = AppColors.NowRose
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { alsoResetFonts = !alsoResetFonts }
                            .padding(vertical = 2.dp)
                    ) {
                        Checkbox(
                            checked = alsoResetFonts,
                            onCheckedChange = { alsoResetFonts = it },
                            colors = CheckboxDefaults.colors(
                                checkedColor = AppColors.Primary,
                                checkmarkColor = AppColors.OnPrimary,
                                uncheckedColor = AppColors.TextMuted
                            )
                        )
                        Text(
                            text = "同时恢复默认字体设置",
                            fontSize = 12.5.sp,
                            color = AppColors.TextPrimary
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        confirmClearOpen = false
                        onClearAllData(alsoResetFonts)
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = AppColors.NowRose,
                        contentColor = Color.White
                    )
                ) {
                    Text("确认删除", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmClearOpen = false }) {
                    Text("取消", fontSize = 13.sp, color = AppColors.TextSecondary)
                }
            }
        )
    }
}
