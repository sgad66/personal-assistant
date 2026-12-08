package com.personalassistant.mobile.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.PushPin
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.personalassistant.mobile.capture.ScreenshotWatchService
import com.personalassistant.mobile.context.ContextMonitorService
import com.personalassistant.mobile.context.ContextStateFile
import com.personalassistant.mobile.context.ContextTrigger
import com.personalassistant.mobile.context.ContextTriggerKind
import com.personalassistant.mobile.context.PlaceAnchor
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.data.ConnectionStatus
import com.personalassistant.mobile.data.GoalView
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.haptics.LocalHaptics
import com.personalassistant.mobile.ui.haptics.TactileSwipeCard
import com.personalassistant.mobile.ui.haptics.tactileClickable
import com.personalassistant.mobile.ui.theme.MacaronPalette
import com.personalassistant.mobile.voice.BlindVoiceActivity
import com.personalassistant.mobile.widget.TimeWaterlineWidget
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private enum class SpaceSection { GRID, GOALS, MEMORIES, CAPTURE, CONTEXT, CONNECTION, ABOUT }

@Composable
fun SpacesScreen(
    state: AppUiState,
    onCreateGoal: (String, String, String, Int, Int, Int, Int, (Boolean) -> Unit) -> Unit,
    onSetGoalStatus: (String, String) -> Unit,
    onDeleteGoal: (String) -> Unit,
    onRunGoal: (String) -> Unit,
    onCreateMemory: (String, String) -> Unit,
    onToggleMemoryPin: (String, Boolean) -> Unit,
    onDeleteMemory: (String) -> Unit,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit,
    onOpenPairing: () -> Unit = {},
    hapticsEnabled: Boolean = true,
    onToggleHaptics: (Boolean) -> Unit = {},
    screenshotWatchEnabled: Boolean = false,
    onToggleScreenshotWatch: (Boolean) -> Unit = {},
    contextMonitorEnabled: Boolean = false,
    onToggleContextMonitor: (Boolean) -> Unit = {},
    webSearchEnabled: Boolean = true,
    onToggleWebSearch: (Boolean) -> Unit = {},
    contextState: ContextStateFile = ContextStateFile(),
    onAddContextTrigger: (String) -> Boolean = { false },
    onToggleContextTrigger: (String, Boolean) -> Unit = { _, _ -> },
    onDeleteContextTrigger: (String) -> Unit = {},
    onSavePlaceAnchor: (PlaceAnchor) -> Unit = {},
    onTestContextTrigger: (String) -> Unit = {},
    onShowToast: (String) -> Unit = {}
) {
    var section by remember { mutableStateOf(SpaceSection.GRID) }
    val online = state.conn == ConnectionStatus.Online || state.conn == ConnectionStatus.Standalone

    when (section) {
        SpaceSection.GRID -> {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 18.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text("我的空间", style = MaterialTheme.typography.headlineMedium, color = MacaronPalette.Ink)
                Text("目标、记忆、截屏识图、桌面小组件与情境提醒都在这里。", style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Muted)

                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                    SpaceTile(
                        title = "目标跟进",
                        subtitle = "${state.snapshot.goals.count { it.status == "active" }} 个进行中",
                        color = MacaronPalette.Peach,
                        modifier = Modifier.weight(1f),
                        onClick = { section = SpaceSection.GOALS }
                    )
                    SpaceTile(
                        title = "长期记忆",
                        subtitle = "${state.snapshot.memories.size} 条记忆",
                        color = MacaronPalette.Lav.copy(alpha = 0.55f),
                        modifier = Modifier.weight(1f),
                        onClick = { section = SpaceSection.MEMORIES }
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                    SpaceTile(
                        title = "截屏与小组件",
                        subtitle = if (screenshotWatchEnabled) "截屏监听已开" else "识图 · 倾倒 · 水位线",
                        color = MacaronPalette.Butter.copy(alpha = 0.72f),
                        modifier = Modifier.weight(1f),
                        onClick = { section = SpaceSection.CAPTURE }
                    )
                    SpaceTile(
                        title = "情境触发提醒",
                        subtitle = "${contextState.triggers.count { it.enabled && it.triggeredAt == null }} 条守护中",
                        color = MacaronPalette.Pink.copy(alpha = 0.72f),
                        modifier = Modifier.weight(1f),
                        onClick = { section = SpaceSection.CONTEXT }
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                    SpaceTile(
                        title = "电脑连接",
                        subtitle = when (state.conn) {
                            ConnectionStatus.Online -> "已在线"
                            ConnectionStatus.Standalone -> "本地独立模式"
                            ConnectionStatus.Offline -> "离线"
                            ConnectionStatus.Unpaired -> "未配对"
                        },
                        color = MacaronPalette.Mint,
                        modifier = Modifier.weight(1f),
                        onClick = { section = SpaceSection.CONNECTION }
                    )
                    SpaceTile(
                        title = "关于团子",
                        subtitle = "手感与设置",
                        color = MacaronPalette.Sky,
                        modifier = Modifier.weight(1f),
                        onClick = { section = SpaceSection.ABOUT }
                    )
                }
            }
        }
        SpaceSection.GOALS -> GoalsSubScreen(
            state = state,
            online = online,
            onBack = { section = SpaceSection.GRID },
            onCreateGoal = onCreateGoal,
            onSetGoalStatus = onSetGoalStatus,
            onDeleteGoal = onDeleteGoal,
            onRunGoal = onRunGoal
        )
        SpaceSection.MEMORIES -> MemoriesSubScreen(
            state = state,
            online = online,
            onBack = { section = SpaceSection.GRID },
            onCreateMemory = onCreateMemory,
            onToggleMemoryPin = onToggleMemoryPin,
            onDeleteMemory = onDeleteMemory
        )
        SpaceSection.CAPTURE -> CaptureAndWidgetSubScreen(
            screenshotWatchEnabled = screenshotWatchEnabled,
            onToggleScreenshotWatch = onToggleScreenshotWatch,
            onShowToast = onShowToast,
            onBack = { section = SpaceSection.GRID }
        )
        SpaceSection.CONTEXT -> ContextTriggersSubScreen(
            contextMonitorEnabled = contextMonitorEnabled,
            onToggleContextMonitor = onToggleContextMonitor,
            contextState = contextState,
            onAddContextTrigger = onAddContextTrigger,
            onToggleContextTrigger = onToggleContextTrigger,
            onDeleteContextTrigger = onDeleteContextTrigger,
            onSavePlaceAnchor = onSavePlaceAnchor,
            onTestContextTrigger = onTestContextTrigger,
            onShowToast = onShowToast,
            onBack = { section = SpaceSection.GRID }
        )
        SpaceSection.CONNECTION -> ConnectionSubScreen(
            state = state,
            onBack = { section = SpaceSection.GRID },
            onSyncNow = onSyncNow,
            onUnpair = onUnpair,
            onOpenPairing = onOpenPairing
        )
        SpaceSection.ABOUT -> AboutSubScreen(
            hapticsEnabled = hapticsEnabled,
            onToggleHaptics = onToggleHaptics,
            webSearchEnabled = webSearchEnabled,
            onToggleWebSearch = onToggleWebSearch,
            onBack = { section = SpaceSection.GRID }
        )
    }
}

@Composable
private fun SpaceTile(
    title: String,
    subtitle: String,
    color: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = color),
        border = BorderStroke(1.5.dp, Color.White.copy(alpha = 0.7f)),
        modifier = modifier
            .height(136.dp)
            .tactileClickable(pattern = HapticPattern.SOFT_TAP, pressedScale = 0.96f) { onClick() }
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge, color = MacaronPalette.Ink)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Ink2)
        }
    }
}

@Composable
private fun SubHeader(title: String, onBack: () -> Unit, trailing: @Composable () -> Unit = {}) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            val haptics = LocalHaptics.current
            IconButton(onClick = {
                haptics.play(HapticPattern.TICK)
                onBack()
            }) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "返回") }
            Text(title, style = MaterialTheme.typography.titleLarge, color = MacaronPalette.Ink)
        }
        trailing()
    }
}

@Composable
private fun GoalsSubScreen(
    state: AppUiState,
    online: Boolean,
    onBack: () -> Unit,
    onCreateGoal: (String, String, String, Int, Int, Int, Int, (Boolean) -> Unit) -> Unit,
    onSetGoalStatus: (String, String) -> Unit,
    onDeleteGoal: (String) -> Unit,
    onRunGoal: (String) -> Unit
) {
    var createOpen by remember { mutableStateOf(false) }

    if (createOpen) {
        var title by remember { mutableStateOf("") }
        var instruction by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { createOpen = false },
            title = { Text("新建每日目标") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = title,
                        onValueChange = { title = it.take(50) },
                        label = { Text("目标名称") },
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = instruction,
                        onValueChange = { instruction = it.take(300) },
                        label = { Text("每天 21:00 跟进内容") }
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = title.isNotBlank(),
                    onClick = {
                        onCreateGoal(
                            title.trim(),
                            instruction.trim().ifBlank { title.trim() },
                            "daily",
                            21,
                            0,
                            1,
                            60
                        ) { ok -> if (ok) createOpen = false }
                    }
                ) { Text("建立") }
            },
            dismissButton = { TextButton(onClick = { createOpen = false }) { Text("取消") } }
        )
    }

    Column(modifier = Modifier.fillMaxSize()) {
        SubHeader(
            title = "目标跟进",
            onBack = onBack,
            trailing = {
                TextButton(onClick = { createOpen = true }, enabled = online) {
                    Text("+ 新建", color = if (online) MacaronPalette.Accent else MacaronPalette.Muted)
                }
            }
        )
        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (state.snapshot.goals.isEmpty()) {
                item {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Mascot(mood = MascotMood.LOVE, size = 64.dp)
                        Text("还没有进行中的目标", color = MacaronPalette.Muted)
                    }
                }
            } else {
                items(state.snapshot.goals, key = { it.goalId }) { goal ->
                    GoalCard(goal = goal, online = online, onSetGoalStatus = onSetGoalStatus, onDeleteGoal = onDeleteGoal, onRunGoal = onRunGoal)
                }
            }
        }
    }
}

@Composable
private fun GoalCard(
    goal: GoalView,
    online: Boolean,
    onSetGoalStatus: (String, String) -> Unit,
    onDeleteGoal: (String) -> Unit,
    onRunGoal: (String) -> Unit
) {
    val haptics = LocalHaptics.current
    val animatedProgress by animateFloatAsState(
        targetValue = (goal.progress / 100f).coerceIn(0f, 1f),
        animationSpec = spring(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessLow),
        label = "goalProgress"
    )
    TactileSwipeCard(
        enabled = online,
        startActionLabel = if (goal.status != "completed") "完成目标" else null,
        startActionColor = MacaronPalette.Sage,
        startActionIcon = Icons.Rounded.Check,
        onStartAction = if (goal.status != "completed") {
            {
                haptics.play(HapticPattern.TASK_COMPLETE)
                onSetGoalStatus(goal.goalId, "complete")
            }
        } else null,
        endActionLabel = "删除目标",
        endActionColor = MacaronPalette.Danger,
        endActionIcon = Icons.Rounded.Delete,
        onEndAction = {
            haptics.play(HapticPattern.WARNING)
            onDeleteGoal(goal.goalId)
        }
    ) {
        Card(
            shape = RoundedCornerShape(22.dp),
            colors = CardDefaults.cardColors(containerColor = Color.White),
            border = BorderStroke(1.5.dp, MacaronPalette.Line),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(contentAlignment = Alignment.Center, modifier = Modifier.size(48.dp)) {
                        CircularProgressIndicator(
                            progress = { animatedProgress },
                            color = MacaronPalette.Accent,
                            trackColor = MacaronPalette.Pink.copy(alpha = 0.4f),
                            strokeWidth = 5.dp,
                            modifier = Modifier.fillMaxSize()
                        )
                        Text("${goal.progress}%", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(goal.title, style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                        Text(goal.instruction, style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Muted)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (goal.status == "active") {
                        Button(
                            onClick = {
                                haptics.play(HapticPattern.PRIMARY_PRESS)
                                onRunGoal(goal.goalId)
                            },
                            enabled = online,
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
                        ) { Text("立即跟进") }
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onSetGoalStatus(goal.goalId, "pause")
                            },
                            enabled = online,
                            shape = RoundedCornerShape(999.dp)
                        ) { Text("暂停") }
                    } else if (goal.status == "paused") {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onSetGoalStatus(goal.goalId, "resume")
                            },
                            enabled = online,
                            shape = RoundedCornerShape(999.dp)
                        ) { Text("继续") }
                    }
                    if (goal.status != "completed") {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.TASK_COMPLETE)
                                onSetGoalStatus(goal.goalId, "complete")
                            },
                            enabled = online,
                            shape = RoundedCornerShape(999.dp)
                        ) { Text("完成") }
                    }
                    IconButton(
                        onClick = {
                            haptics.play(HapticPattern.WARNING)
                            onDeleteGoal(goal.goalId)
                        },
                        enabled = online
                    ) {
                        Icon(Icons.Rounded.Delete, contentDescription = "删除目标", tint = MacaronPalette.Danger)
                    }
                }
            }
        }
    }
}

@Composable
private fun MemoriesSubScreen(
    state: AppUiState,
    online: Boolean,
    onBack: () -> Unit,
    onCreateMemory: (String, String) -> Unit,
    onToggleMemoryPin: (String, Boolean) -> Unit,
    onDeleteMemory: (String) -> Unit
) {
    var draft by remember { mutableStateOf("") }
    val haptics = LocalHaptics.current
    Column(modifier = Modifier.fillMaxSize()) {
        SubHeader(title = "长期记忆", onBack = onBack)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(200) },
                placeholder = { Text("添加一条偏好或习惯…") },
                singleLine = true,
                enabled = online,
                modifier = Modifier.weight(1f)
            )
            Button(
                onClick = {
                    val text = draft.trim()
                    if (text.isNotEmpty()) {
                        haptics.play(HapticPattern.TASK_COMPLETE)
                        onCreateMemory(text, "preference")
                        draft = ""
                    }
                },
                enabled = online && draft.isNotBlank(),
                shape = RoundedCornerShape(999.dp),
                colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
            ) { Text("添加") }
        }
        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(state.snapshot.memories, key = { it.memoryId }) { item ->
                val pinScale by animateFloatAsState(
                    targetValue = if (item.pinned) 1.15f else 1f,
                    animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
                    label = "pinScale"
                )
                TactileSwipeCard(
                    enabled = online,
                    startActionLabel = if (item.pinned) "取消置顶" else "置顶记忆",
                    startActionColor = MacaronPalette.Accent,
                    startActionIcon = Icons.Rounded.PushPin,
                    onStartAction = {
                        haptics.play(HapticPattern.TICK)
                        onToggleMemoryPin(item.memoryId, !item.pinned)
                    },
                    endActionLabel = "删除",
                    endActionColor = MacaronPalette.Danger,
                    endActionIcon = Icons.Rounded.Delete,
                    onEndAction = {
                        haptics.play(HapticPattern.WARNING)
                        onDeleteMemory(item.memoryId)
                    },
                    modifier = Modifier.animateItem()
                ) {
                    Card(
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.2.dp, MacaronPalette.Line),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(item.content, color = MacaronPalette.Ink)
                                Text(item.kind, style = MaterialTheme.typography.labelMedium, color = MacaronPalette.Muted)
                            }
                            IconButton(
                                onClick = {
                                    haptics.play(HapticPattern.TICK)
                                    onToggleMemoryPin(item.memoryId, !item.pinned)
                                },
                                enabled = online
                            ) {
                                Icon(
                                    Icons.Rounded.PushPin,
                                    contentDescription = "置顶",
                                    tint = if (item.pinned) MacaronPalette.Accent else MacaronPalette.Muted,
                                    modifier = Modifier.graphicsLayer {
                                        scaleX = pinScale
                                        scaleY = pinScale
                                    }
                                )
                            }
                            IconButton(
                                onClick = {
                                    haptics.play(HapticPattern.WARNING)
                                    onDeleteMemory(item.memoryId)
                                },
                                enabled = online
                            ) {
                                Icon(Icons.Rounded.Delete, contentDescription = "删除", tint = MacaronPalette.Danger)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ConnectionSubScreen(
    state: AppUiState,
    onBack: () -> Unit,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit,
    onOpenPairing: () -> Unit
) {
    val fmt = remember { SimpleDateFormat("M月d日 HH:mm:ss", Locale.getDefault()) }
    var confirmUnpair by remember { mutableStateOf(false) }
    val haptics = LocalHaptics.current

    Column(modifier = Modifier.fillMaxSize()) {
        SubHeader(title = "电脑连接", onBack = onBack)
        Column(
            modifier = Modifier.padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (!state.pairing.isPaired) {
                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.5.dp, MacaronPalette.Line),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("当前为本地独立模式", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                        Text(
                            "无需电脑也能完整记录日程、使用截屏识图、盲操语音与情境提醒。随时配对电脑即可开启双端实时同步。",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MacaronPalette.Muted
                        )
                    }
                }
                Button(
                    onClick = {
                        haptics.play(HapticPattern.PRIMARY_PRESS)
                        onOpenPairing()
                    },
                    shape = RoundedCornerShape(999.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("去扫码配对电脑") }
            } else {
                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.5.dp, MacaronPalette.Line),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = if (state.conn == ConnectionStatus.Online) "状态：在线" else "状态：离线",
                            style = MaterialTheme.typography.titleMedium,
                            color = MacaronPalette.Ink
                        )
                        Text("电脑名称：${state.snapshot.desktopName.ifBlank { state.pairing.desktopName }}", color = MacaronPalette.Ink2)
                        Text("局域网地址：${state.pairing.hosts.joinToString(", ")}:${state.pairing.port}", color = MacaronPalette.Muted)
                        if (state.lastSyncAt > 0L) {
                            Text("最近同步：${fmt.format(Date(state.lastSyncAt))}", color = MacaronPalette.Muted)
                        }
                    }
                }
                Button(
                    onClick = {
                        haptics.play(HapticPattern.PRIMARY_PRESS)
                        onSyncNow()
                    },
                    shape = RoundedCornerShape(999.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("立即同步") }

                OutlinedButton(
                    onClick = {
                        if (!confirmUnpair) {
                            haptics.play(HapticPattern.SOFT_TAP)
                            confirmUnpair = true
                        } else {
                            haptics.play(HapticPattern.WARNING)
                            onUnpair()
                        }
                    },
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (confirmUnpair) "确认解除配对并重新扫码" else "重新配对 / 解除配对", color = MacaronPalette.Danger)
                }
            }
        }
    }
}

@Composable
private fun CaptureAndWidgetSubScreen(
    screenshotWatchEnabled: Boolean,
    onToggleScreenshotWatch: (Boolean) -> Unit,
    onShowToast: (String) -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val haptics = LocalHaptics.current
    var overlayGranted by remember { mutableStateOf(Settings.canDrawOverlays(context)) }

    val mediaPerm = if (Build.VERSION.SDK_INT >= 33) {
        Manifest.permission.READ_MEDIA_IMAGES
    } else {
        Manifest.permission.READ_EXTERNAL_STORAGE
    }
    val mediaLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            onToggleScreenshotWatch(true)
            ScreenshotWatchService.start(context)
            haptics.play(HapticPattern.TASK_COMPLETE)
        } else {
            onShowToast("需要相册/图片读取权限才能监听截屏")
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        SubHeader(title = "截屏识图与桌面小组件", onBack = onBack)
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.Line),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("截屏即识别", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                            Text(
                                "截图包含会议通知或高铁车票时，边缘自动滑出胶囊「点一下入库」",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Muted
                            )
                        }
                        Switch(
                            checked = screenshotWatchEnabled,
                            onCheckedChange = { next ->
                                if (!next) {
                                    onToggleScreenshotWatch(false)
                                    ScreenshotWatchService.stop(context)
                                    haptics.play(HapticPattern.TICK)
                                } else {
                                    val ok = ContextCompat.checkSelfPermission(context, mediaPerm) == PackageManager.PERMISSION_GRANTED
                                    if (ok) {
                                        onToggleScreenshotWatch(true)
                                        ScreenshotWatchService.start(context)
                                        haptics.play(HapticPattern.TASK_COMPLETE)
                                    } else {
                                        mediaLauncher.launch(mediaPerm)
                                    }
                                }
                            },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = MacaronPalette.Accent
                            )
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("悬浮轻胶囊权限", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                            Text(
                                if (overlayGranted) "已授权 · 可在其他 App 上直接滑出胶囊" else "未授权 · 将改用通知栏「一键入库」动作",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Muted
                            )
                        }
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                val intent = Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:${context.packageName}")
                                )
                                runCatching { context.startActivity(intent) }
                                overlayGranted = Settings.canDrawOverlays(context)
                            },
                            shape = RoundedCornerShape(999.dp)
                        ) {
                            Text(if (overlayGranted) "重新检查" else "去开启")
                        }
                    }

                    Text(
                        "提示：在微信、浏览器或票务 App 中也能点击「系统分享 → 团子 · 识别入库」，无需授权悬浮窗或后台监听。",
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Ink2
                    )
                }
            }

            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.Line),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("时间水位线 & 盲操语音倾倒", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    Text(
                        "电子墨水 / 流体质感桌面小组件，一眼感知此刻距下一个日程的时间与今日忙碌水位；点右下角麦克风即可关灯盲说，明早呈递结构化整理单。",
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Muted
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                haptics.play(HapticPattern.PRIMARY_PRESS)
                                val pinned = TimeWaterlineWidget.requestPin(context)
                                onShowToast(if (pinned) "请按系统弹窗确认添加小组件" else "请在手机桌面长按添加「时间水位线」小组件")
                            },
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                            modifier = Modifier.weight(1f)
                        ) { Text("添加水位线组件") }
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                context.startActivity(Intent(context, BlindVoiceActivity::class.java))
                            },
                            shape = RoundedCornerShape(999.dp),
                            modifier = Modifier.weight(1f)
                        ) { Text("试一次盲操倾倒") }
                    }
                }
            }
        }
    }
}

@SuppressLint("MissingPermission")
@Composable
private fun ContextTriggersSubScreen(
    contextMonitorEnabled: Boolean,
    onToggleContextMonitor: (Boolean) -> Unit,
    contextState: ContextStateFile,
    onAddContextTrigger: (String) -> Boolean,
    onToggleContextTrigger: (String, Boolean) -> Unit,
    onDeleteContextTrigger: (String) -> Unit,
    onSavePlaceAnchor: (PlaceAnchor) -> Unit,
    onTestContextTrigger: (String) -> Unit,
    onShowToast: (String) -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val haptics = LocalHaptics.current
    var draft by remember { mutableStateOf("") }

    val locPerms = arrayOf(
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION
    )
    val locLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        val granted = res.values.any { it }
        onToggleContextMonitor(true)
        ContextMonitorService.start(context)
        if (!granted) {
            onShowToast("未授予定位，将优先使用 Wi-Fi 与运动传感器触发")
        } else {
            haptics.play(HapticPattern.TASK_COMPLETE)
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        SubHeader(title = "地理围栏与情境提醒", onBack = onBack)
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.Line),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("后台情境守护", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                            Text(
                                "监听地点离开/到达、连上指定 Wi-Fi 与移动状态，在最顺手的那一秒弹出提醒",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Muted
                            )
                        }
                        Switch(
                            checked = contextMonitorEnabled,
                            onCheckedChange = { next ->
                                if (!next) {
                                    onToggleContextMonitor(false)
                                    ContextMonitorService.stop(context)
                                    haptics.play(HapticPattern.TICK)
                                } else {
                                    if (ContextMonitorService.hasLocationPermission(context)) {
                                        onToggleContextMonitor(true)
                                        ContextMonitorService.start(context)
                                        haptics.play(HapticPattern.TASK_COMPLETE)
                                    } else {
                                        locLauncher.launch(locPerms)
                                    }
                                }
                            },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = MacaronPalette.Accent
                            )
                        )
                    }

                    OutlinedTextField(
                        value = draft,
                        onValueChange = { draft = it.take(100) },
                        placeholder = { Text("例如：我离开公司的时候提醒我拿快递") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.TICK)
                                draft = "我离开公司的时候提醒我拿快递"
                            },
                            shape = RoundedCornerShape(999.dp),
                            modifier = Modifier.weight(1f)
                        ) { Text("离开公司", maxLines = 1) }
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.TICK)
                                draft = "我晚上到家连上 Wi-Fi 后提醒我给家里打电话"
                            },
                            shape = RoundedCornerShape(999.dp),
                            modifier = Modifier.weight(1f)
                        ) { Text("回家连Wi-Fi", maxLines = 1) }
                    }
                    Button(
                        onClick = {
                            if (onAddContextTrigger(draft)) {
                                haptics.play(HapticPattern.TASK_COMPLETE)
                                draft = ""
                            } else {
                                haptics.play(HapticPattern.WARNING)
                                onShowToast("请写成「离开XX时提醒我…」或「连上Wi-Fi后提醒我…」")
                            }
                        },
                        enabled = draft.isNotBlank(),
                        shape = RoundedCornerShape(999.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("添加情境提醒") }
                }
            }

            // Anchors quick calibration ("家" & "公司")
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.Line),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("地点锚点标定", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    for (anchor in contextState.anchors) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                "${anchor.label} · ${anchor.wifiSsid.ifBlank { "未绑 Wi-Fi" }} · ${if (anchor.latitude != null) "已标定 GPS" else "未标定坐标"}",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Ink2
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    onClick = {
                                        val ssid = ContextMonitorService.readCurrentWifiSsid(context)
                                        if (ssid != null) {
                                            haptics.play(HapticPattern.TASK_COMPLETE)
                                            onSavePlaceAnchor(anchor.copy(wifiSsid = ssid))
                                        } else {
                                            haptics.play(HapticPattern.WARNING)
                                            onShowToast("未读取到当前 Wi-Fi（Android 需先开启定位权限）")
                                        }
                                    },
                                    shape = RoundedCornerShape(999.dp)
                                ) { Text("绑定当前 Wi-Fi") }
                                OutlinedButton(
                                    onClick = {
                                        if (!ContextMonitorService.hasLocationPermission(context)) {
                                            locLauncher.launch(locPerms)
                                            return@OutlinedButton
                                        }
                                        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
                                        val loc = lm?.getLastKnownLocation(LocationManager.FUSED_PROVIDER)
                                            ?: lm?.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
                                            ?: lm?.getLastKnownLocation(LocationManager.GPS_PROVIDER)
                                        if (loc != null) {
                                            haptics.play(HapticPattern.TASK_COMPLETE)
                                            onSavePlaceAnchor(anchor.copy(latitude = loc.latitude, longitude = loc.longitude))
                                        } else {
                                            haptics.play(HapticPattern.WARNING)
                                            onShowToast("暂时无法获取定位，请确认系统定位已打开")
                                        }
                                    },
                                    shape = RoundedCornerShape(999.dp)
                                ) { Text("设为当前位置") }
                            }
                        }
                    }
                }
            }

            if (contextState.triggers.isNotEmpty()) {
                Text("已建立的触发器 (${contextState.triggers.size})", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                for (t: ContextTrigger in contextState.triggers) {
                    val kindLabel = when (t.kind) {
                        ContextTriggerKind.PLACE_LEAVE -> "离开 ${t.placeLabel}"
                        ContextTriggerKind.PLACE_ARRIVE -> "到达 ${t.placeLabel}"
                        ContextTriggerKind.WIFI_CONNECT -> "连上 ${t.placeLabel} Wi-Fi"
                        ContextTriggerKind.WIFI_DISCONNECT -> "断开 ${t.placeLabel} Wi-Fi"
                        ContextTriggerKind.MOTION_START -> "开始移动时"
                    }
                    Card(
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.2.dp, MacaronPalette.Line),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    "$kindLabel${if (t.eveningOnly) " · 仅限晚间" else ""}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MacaronPalette.Accent,
                                    fontWeight = FontWeight.Bold
                                )
                                Switch(
                                    checked = t.enabled && t.triggeredAt == null,
                                    onCheckedChange = { en ->
                                        haptics.play(HapticPattern.TICK)
                                        onToggleContextTrigger(t.triggerId, en)
                                    }
                                )
                            }
                            Text(t.reminderText, color = MacaronPalette.Ink, fontWeight = FontWeight.SemiBold)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    onClick = { onTestContextTrigger(t.triggerId) },
                                    shape = RoundedCornerShape(999.dp)
                                ) { Text("模拟触发") }
                                IconButton(onClick = {
                                    haptics.play(HapticPattern.WARNING)
                                    onDeleteContextTrigger(t.triggerId)
                                }) {
                                    Icon(Icons.Rounded.Delete, contentDescription = "删除", tint = MacaronPalette.Danger)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AboutSubScreen(
    hapticsEnabled: Boolean,
    onToggleHaptics: (Boolean) -> Unit,
    webSearchEnabled: Boolean,
    onToggleWebSearch: (Boolean) -> Unit,
    onBack: () -> Unit
) {
    val haptics = LocalHaptics.current
    Column(modifier = Modifier.fillMaxSize()) {
        SubHeader(title = "关于团子与设置", onBack = onBack)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Mascot(mood = MascotMood.HAPPY, size = 78.dp)
            Text("AI 日程助手 · Android 端", style = MaterialTheme.typography.titleLarge, color = MacaronPalette.Ink)

            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.Line),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("实时联网检索与网页打开", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                            Text(
                                "对话中查攻略、最新资料或贴入网址时自动联网查询，也支持「打开 B 站 / 网页」直达系统浏览器",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Muted
                            )
                        }
                        Switch(
                            checked = webSearchEnabled,
                            onCheckedChange = { next ->
                                onToggleWebSearch(next)
                                haptics.play(if (next) HapticPattern.TICK else HapticPattern.SOFT_TAP)
                            },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = MacaronPalette.Accent
                            )
                        )
                    }
                }
            }

            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.Line),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("触觉反馈与微动效", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                            Text(
                                "在完成任务、按压核心按钮与滑动卡片时提供线性震动与弹簧反馈",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Muted
                            )
                        }
                        Switch(
                            checked = hapticsEnabled,
                            onCheckedChange = { next ->
                                onToggleHaptics(next)
                                if (next) haptics.play(HapticPattern.TICK)
                            },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = MacaronPalette.Accent
                            )
                        )
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MacaronPalette.Surface2,
                            border = BorderStroke(1.dp, MacaronPalette.Line),
                            modifier = Modifier
                                .weight(1f)
                                .tactileClickable(HapticPattern.PRIMARY_PRESS, pressedScale = 0.94f) {}
                        ) {
                            Text(
                                "核心按压",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Ink,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MacaronPalette.Surface2,
                            border = BorderStroke(1.dp, MacaronPalette.Line),
                            modifier = Modifier
                                .weight(1f)
                                .tactileClickable(HapticPattern.SWIPE_DETENT, pressedScale = 0.94f) {}
                        ) {
                            Text(
                                "滑动棘轮",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Ink,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MacaronPalette.Mint.copy(alpha = 0.55f),
                            border = BorderStroke(1.dp, MacaronPalette.Line),
                            modifier = Modifier
                                .weight(1f)
                                .tactileClickable(HapticPattern.TASK_COMPLETE, pressedScale = 0.94f) {}
                        ) {
                            Text(
                                "完成任务",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Ink,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }
                }
            }

            Surface(shape = RoundedCornerShape(20.dp), color = Color.White, border = BorderStroke(1.2.dp, MacaronPalette.Line)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("• 需与电脑连在同一局域网 Wi-Fi 下使用", color = MacaronPalette.Ink2)
                    Text("• 电脑端应用需保持运行（可缩到系统托盘）", color = MacaronPalette.Ink2)
                    Text("• 在目标 / 日程 / 记忆列表左右滑动卡片可直接完成或操作", color = MacaronPalette.Ink2)
                    Text("• 语音录入依赖电脑端「设置 → 连接设置」中的 ASR 语音识别配置", color = MacaronPalette.Ink2)
                }
            }
        }
    }
}
