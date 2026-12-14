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
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import com.personalassistant.mobile.reminder.DeadlineReminderCalculator
import androidx.compose.material.icons.Icons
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

private val CardShape = RoundedCornerShape(16.dp)
private val FieldShape = RoundedCornerShape(14.dp)
private val PillShape = RoundedCornerShape(999.dp)

@Composable
fun ProfileScreen(
    tools: @Composable () -> Unit,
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
    flipFocusEnabled: Boolean = true,
    onToggleFlipFocus: (Boolean) -> Unit = {},
    deadlineIntervalHours: Int = 24,
    deadlineReminderTime: String = "09:30",
    onUpdateDeadlineDefaults: (Int, String) -> Unit = { _, _ -> },
    onSimulateFlipFocus: () -> Unit = {},
    onSimulateScreenshotRadar: () -> Unit = {},
    contextState: ContextStateFile = ContextStateFile(),
    onAddContextTrigger: (String) -> Boolean = { false },
    onToggleContextTrigger: (String, Boolean) -> Unit = { _, _ -> },
    onDeleteContextTrigger: (String) -> Unit = {},
    onSavePlaceAnchor: (PlaceAnchor) -> Unit = {},
    onTestContextTrigger: (String) -> Unit = {},
    onShowToast: (String) -> Unit = {}
) {
    val online = state.pairing.isPaired || state.conn == ConnectionStatus.Standalone

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("我的", style = MaterialTheme.typography.headlineMedium, color = MacaronPalette.Ink)
        Text(
            text = "常用工具在这里，向下滚动可管理目标、记忆、提醒和电脑连接。",
            style = MaterialTheme.typography.bodyMedium,
            color = MacaronPalette.Muted
        )

        tools()
        GoalsSection(
            state = state,
            online = online,
            onCreateGoal = onCreateGoal,
            onSetGoalStatus = onSetGoalStatus,
            onDeleteGoal = onDeleteGoal,
            onRunGoal = onRunGoal
        )

        MemoriesSection(
            state = state,
            online = online,
            onCreateMemory = onCreateMemory,
            onToggleMemoryPin = onToggleMemoryPin,
            onDeleteMemory = onDeleteMemory
        )

        CaptureSection(
            screenshotWatchEnabled = screenshotWatchEnabled,
            onToggleScreenshotWatch = onToggleScreenshotWatch,
            onSimulateScreenshotRadar = onSimulateScreenshotRadar,
            onShowToast = onShowToast
        )

        ContextTriggersSection(
            contextMonitorEnabled = contextMonitorEnabled,
            onToggleContextMonitor = onToggleContextMonitor,
            contextState = contextState,
            onAddContextTrigger = onAddContextTrigger,
            onToggleContextTrigger = onToggleContextTrigger,
            onDeleteContextTrigger = onDeleteContextTrigger,
            onSavePlaceAnchor = onSavePlaceAnchor,
            onTestContextTrigger = onTestContextTrigger,
            onShowToast = onShowToast
        )

        ConnectionSection(
            state = state,
            onSyncNow = onSyncNow,
            onUnpair = onUnpair,
            onOpenPairing = onOpenPairing
        )

        SettingsSection(
            hapticsEnabled = hapticsEnabled,
            onToggleHaptics = onToggleHaptics,
            webSearchEnabled = webSearchEnabled,
            onToggleWebSearch = onToggleWebSearch,
            flipFocusEnabled = flipFocusEnabled,
            onToggleFlipFocus = onToggleFlipFocus,
            deadlineIntervalHours = deadlineIntervalHours,
            deadlineReminderTime = deadlineReminderTime,
            onUpdateDeadlineDefaults = onUpdateDeadlineDefaults,
            onSimulateFlipFocus = onSimulateFlipFocus
        )

        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun SectionHeader(
    title: String,
    trailing: @Composable RowScope.() -> Unit = {}
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
        trailing()
    }
}

@Composable
private fun SectionCard(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    Card(
        shape = CardShape,
        colors = CardDefaults.cardColors(containerColor = MacaronPalette.Surface),
        border = BorderStroke(1.dp, MacaronPalette.Line),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        content()
    }
}

/* ------------------------------ 1. 目标 ------------------------------ */

@Composable
private fun GoalsSection(
    state: AppUiState,
    online: Boolean,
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
                        singleLine = true,
                        shape = FieldShape
                    )
                    OutlinedTextField(
                        value = instruction,
                        onValueChange = { instruction = it.take(300) },
                        label = { Text("每天 21:00 跟进内容") },
                        shape = FieldShape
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

    SectionHeader(title = "目标") {
        TextButton(onClick = { createOpen = true }, enabled = online) {
            Text("+ 新建", color = if (online) MacaronPalette.Accent else MacaronPalette.Muted)
        }
    }

    if (state.snapshot.goals.isEmpty()) {
        SectionCard {
            Text(
                text = "还没有进行中的目标",
                style = MaterialTheme.typography.bodyMedium,
                color = MacaronPalette.Muted,
                modifier = Modifier.padding(16.dp)
            )
        }
    } else {
        state.snapshot.goals.forEach { goal ->
            GoalCard(
                goal = goal,
                local = !state.pairing.isPaired || goal.goalId in state.snapshot.phoneOnly,
                online = online || goal.goalId in state.snapshot.phoneOnly,
                onSetGoalStatus = onSetGoalStatus,
                onDeleteGoal = onDeleteGoal,
                onRunGoal = onRunGoal
            )
        }
    }
}

@Composable
private fun GoalCard(
    goal: GoalView,
    local: Boolean,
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
        SectionCard {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(contentAlignment = Alignment.Center, modifier = Modifier.size(48.dp)) {
                        CircularProgressIndicator(
                            progress = { animatedProgress },
                            color = MacaronPalette.Accent,
                            trackColor = MacaronPalette.Surface2,
                            strokeWidth = 5.dp,
                            modifier = Modifier.fillMaxSize()
                        )
                        Text("${goal.progress}%", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(if (local) "仅手机 · ${goal.title}" else goal.title, style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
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
                            shape = PillShape,
                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
                        ) { Text(if (local) "手动推进 10%" else "立即跟进") }
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onSetGoalStatus(goal.goalId, "pause")
                            },
                            enabled = online,
                            shape = PillShape
                        ) { Text("暂停") }
                    } else if (goal.status == "paused") {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onSetGoalStatus(goal.goalId, "resume")
                            },
                            enabled = online,
                            shape = PillShape
                        ) { Text("继续") }
                    }
                    if (goal.status != "completed") {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.TASK_COMPLETE)
                                onSetGoalStatus(goal.goalId, "complete")
                            },
                            enabled = online,
                            shape = PillShape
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

/* ------------------------------ 2. 长期记忆 ------------------------------ */

@Composable
private fun MemoriesSection(
    state: AppUiState,
    online: Boolean,
    onCreateMemory: (String, String) -> Unit,
    onToggleMemoryPin: (String, Boolean) -> Unit,
    onDeleteMemory: (String) -> Unit
) {
    var draft by remember { mutableStateOf("") }
    val haptics = LocalHaptics.current

    SectionHeader(title = "长期记忆")

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        OutlinedTextField(
            value = draft,
            onValueChange = { draft = it.take(200) },
            placeholder = { Text("添加一条偏好或习惯…") },
            singleLine = true,
            enabled = online,
            shape = FieldShape,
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
            enabled = online && draft.isNotBlank() && draft.trim().length <= 200,
            shape = PillShape,
            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
        ) { Text("添加") }
    }

    state.snapshot.memories.forEach { item ->
        val editable = online || item.memoryId in state.snapshot.phoneOnly
        val pinScale by animateFloatAsState(
            targetValue = if (item.pinned) 1.15f else 1f,
            animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
            label = "pinScale"
        )
        TactileSwipeCard(
            enabled = editable,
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
            }
        ) {
            SectionCard {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(item.content, color = MacaronPalette.Ink)
                        Text(if (item.memoryId in state.snapshot.phoneOnly) "仅手机 · ${item.kind}" else item.kind, style = MaterialTheme.typography.labelMedium, color = MacaronPalette.Muted)
                    }
                    IconButton(
                        onClick = {
                            haptics.play(HapticPattern.TICK)
                            onToggleMemoryPin(item.memoryId, !item.pinned)
                        },
                        enabled = editable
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
                        enabled = editable
                    ) {
                        Icon(Icons.Rounded.Delete, contentDescription = "删除", tint = MacaronPalette.Danger)
                    }
                }
            }
        }
    }
}

/* ------------------------------ 3. 录入与小组件 ------------------------------ */

@Composable
private fun CaptureSection(
    screenshotWatchEnabled: Boolean,
    onToggleScreenshotWatch: (Boolean) -> Unit,
    onSimulateScreenshotRadar: () -> Unit,
    onShowToast: (String) -> Unit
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

    SectionHeader(title = "录入与小组件")

    SectionCard {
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
                    shape = PillShape
                ) {
                    Text(if (overlayGranted) "重新检查" else "去开启")
                }
            }

            Text(
                "提示：在微信、浏览器或票务 App 中也能点击「系统分享 → 团子 · 识别入库」，无需授权悬浮窗或后台监听。",
                style = MaterialTheme.typography.labelMedium,
                color = MacaronPalette.Ink2
            )

            OutlinedButton(
                onClick = {
                    haptics.play(HapticPattern.SOFT_TAP)
                    onSimulateScreenshotRadar()
                },
                shape = PillShape,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("✨ 体验「截屏雷达」侧边拖入像素特效")
            }
        }
    }

    SectionCard {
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
                    shape = PillShape,
                    colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                    modifier = Modifier.weight(1f)
                ) { Text("添加水位线组件") }
                OutlinedButton(
                    onClick = {
                        haptics.play(HapticPattern.SOFT_TAP)
                        context.startActivity(Intent(context, BlindVoiceActivity::class.java))
                    },
                    shape = PillShape,
                    modifier = Modifier.weight(1f)
                ) { Text("试一次盲操倾倒") }
            }
        }
    }
}

/* ------------------------------ 4. 情境触发 ------------------------------ */

@SuppressLint("MissingPermission")
@Composable
private fun ContextTriggersSection(
    contextMonitorEnabled: Boolean,
    onToggleContextMonitor: (Boolean) -> Unit,
    contextState: ContextStateFile,
    onAddContextTrigger: (String) -> Boolean,
    onToggleContextTrigger: (String, Boolean) -> Unit,
    onDeleteContextTrigger: (String) -> Unit,
    onSavePlaceAnchor: (PlaceAnchor) -> Unit,
    onTestContextTrigger: (String) -> Unit,
    onShowToast: (String) -> Unit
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

    SectionHeader(title = "情境触发")

    SectionCard {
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
                shape = FieldShape,
                modifier = Modifier.fillMaxWidth()
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = {
                        haptics.play(HapticPattern.TICK)
                        draft = "我离开公司的时候提醒我拿快递"
                    },
                    shape = PillShape,
                    modifier = Modifier.weight(1f)
                ) { Text("离开公司", maxLines = 1) }
                OutlinedButton(
                    onClick = {
                        haptics.play(HapticPattern.TICK)
                        draft = "我晚上到家连上 Wi-Fi 后提醒我给家里打电话"
                    },
                    shape = PillShape,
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
                shape = PillShape,
                colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                modifier = Modifier.fillMaxWidth()
            ) { Text("添加情境提醒") }
        }
    }

    // Anchors quick calibration ("家" & "公司")
    SectionCard {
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
                            shape = PillShape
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
                            shape = PillShape
                        ) { Text("设为当前位置") }
                    }
                }
            }
        }
    }

    if (contextState.triggers.isNotEmpty()) {
        Text(
            "已建立的触发器 (${contextState.triggers.size})",
            style = MaterialTheme.typography.titleMedium,
            color = MacaronPalette.Ink
        )
        for (t: ContextTrigger in contextState.triggers) {
            val kindLabel = when (t.kind) {
                ContextTriggerKind.PLACE_LEAVE -> "离开 ${t.placeLabel}"
                ContextTriggerKind.PLACE_ARRIVE -> "到达 ${t.placeLabel}"
                ContextTriggerKind.WIFI_CONNECT -> "连上 ${t.placeLabel} Wi-Fi"
                ContextTriggerKind.WIFI_DISCONNECT -> "断开 ${t.placeLabel} Wi-Fi"
                ContextTriggerKind.MOTION_START -> "开始移动时"
            }
            SectionCard {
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
                            },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = MacaronPalette.Accent
                            )
                        )
                    }
                    Text(t.reminderText, color = MacaronPalette.Ink, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { onTestContextTrigger(t.triggerId) },
                            shape = PillShape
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

/* ------------------------------ 5. 电脑连接 ------------------------------ */

@Composable
private fun ConnectionSection(
    state: AppUiState,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit,
    onOpenPairing: () -> Unit
) {
    val fmt = remember { SimpleDateFormat("M月d日 HH:mm:ss", Locale.getDefault()) }
    var confirmUnpair by remember { mutableStateOf(false) }
    val haptics = LocalHaptics.current

    SectionHeader(title = "电脑连接")

    if (!state.pairing.isPaired) {
        SectionCard {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("当前为本地独立模式", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                Text(
                    "无需电脑也能完整记录日程、使用截屏识图、盲操语音与情境提醒。配对后已有记录仍留在本机，可从日程页选择同步到电脑。",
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
            shape = PillShape,
            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
            modifier = Modifier.fillMaxWidth()
        ) { Text("去扫码配对电脑") }
    } else {
        SectionCard {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = if (state.conn == ConnectionStatus.Online) "状态：在线" else "状态：离线",
                    style = MaterialTheme.typography.titleMedium,
                    color = MacaronPalette.Ink
                )
                Text("电脑名称：${state.snapshot.desktopName.ifBlank { state.pairing.desktopName }}", color = MacaronPalette.Ink2)
                Text("局域网地址：${state.pairing.hosts.joinToString(", ")}:${state.pairing.port}", color = MacaronPalette.Muted)
                if (state.snapshot.pendingEvents.isNotEmpty()) {
                    Text("日程有待同步的修改，前往「日程」查看详情", color = MacaronPalette.Ink2)
                }
                if (confirmUnpair) {
                    Text("解除后会移除电脑缓存，保留本机记录和未发出的内容。离线删除不会再同步。", color = MacaronPalette.Danger)
                }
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
            shape = PillShape,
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
            shape = PillShape,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(if (confirmUnpair) "确认解除配对并重新扫码" else "重新配对 / 解除配对", color = MacaronPalette.Danger)
        }
    }
}

/* ------------------------------ 6. 设置 ------------------------------ */

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun SettingsSection(
    hapticsEnabled: Boolean,
    onToggleHaptics: (Boolean) -> Unit,
    webSearchEnabled: Boolean,
    onToggleWebSearch: (Boolean) -> Unit,
    flipFocusEnabled: Boolean,
    onToggleFlipFocus: (Boolean) -> Unit,
    deadlineIntervalHours: Int,
    deadlineReminderTime: String,
    onUpdateDeadlineDefaults: (Int, String) -> Unit,
    onSimulateFlipFocus: () -> Unit
) {
    val haptics = LocalHaptics.current
    var pickingDeadlineClock by remember { mutableStateOf(false) }

    if (pickingDeadlineClock) {
        val (initH, initM) = DeadlineReminderCalculator.normalizeClock(deadlineReminderTime)
        val pickerState = rememberTimePickerState(
            initialHour = initH,
            initialMinute = initM,
            is24Hour = true
        )
        AlertDialog(
            onDismissRequest = { pickingDeadlineClock = false },
            confirmButton = {
                TextButton(onClick = {
                    val formatted = DeadlineReminderCalculator.formatClock(pickerState.hour, pickerState.minute)
                    onUpdateDeadlineDefaults(deadlineIntervalHours, formatted)
                    pickingDeadlineClock = false
                }) { Text("确定") }
            },
            dismissButton = {
                TextButton(onClick = { pickingDeadlineClock = false }) { Text("取消") }
            },
            text = { TimePicker(state = pickerState) }
        )
    }

    SectionHeader(title = "设置")

    SectionCard {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("截止事项周期提醒", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    Text(
                        "只有截止时间（DDL）的事项将按此频率与时间提醒，直到截止或手动关闭",
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Muted
                    )
                }
                OutlinedButton(
                    onClick = {
                        haptics.play(HapticPattern.SOFT_TAP)
                        pickingDeadlineClock = true
                    },
                    shape = PillShape
                ) {
                    Text("每日 $deadlineReminderTime")
                }
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                DeadlineReminderCalculator.PRESETS.forEach { (hours, label) ->
                    val selected = deadlineIntervalHours == hours
                    Surface(
                        shape = PillShape,
                        color = if (selected) MacaronPalette.Accent else MacaronPalette.Surface2,
                        border = BorderStroke(1.dp, if (selected) MacaronPalette.Accent else MacaronPalette.Line),
                        modifier = Modifier.tactileClickable(HapticPattern.TICK) {
                            onUpdateDeadlineDefaults(hours, deadlineReminderTime)
                        }
                    ) {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.labelMedium,
                            color = if (selected) Color.White else MacaronPalette.Ink2,
                            modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp)
                        )
                    }
                }
            }
        }
    }

    SectionCard {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("扣桌即专注（Flip-to-Focus）", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    Text(
                        "手机屏幕朝下扣在桌上自动开始专注计时，翻回正面时像素小红狐会在输入框上睡醒等你",
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Muted
                    )
                }
                Switch(
                    checked = flipFocusEnabled,
                    onCheckedChange = { next ->
                        onToggleFlipFocus(next)
                        haptics.play(if (next) HapticPattern.TICK else HapticPattern.SOFT_TAP)
                    },
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = Color.White,
                        checkedTrackColor = MacaronPalette.Accent
                    )
                )
            }
            OutlinedButton(
                onClick = {
                    haptics.play(HapticPattern.TASK_COMPLETE)
                    onSimulateFlipFocus()
                },
                shape = PillShape,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("🦊 预览 42 分钟「像素小红狐」彩蛋")
            }
        }
    }

    SectionCard {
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

    SectionCard {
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
                    shape = PillShape,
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
                    shape = PillShape,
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
                    shape = PillShape,
                    color = MacaronPalette.Surface2,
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

    SectionCard {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("关于", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
            Text("• 日程可离线编辑，联网同步需与电脑在同一局域网", color = MacaronPalette.Ink2, style = MaterialTheme.typography.bodyMedium)
            Text("• 同步时电脑端应用需保持运行（可缩到系统托盘）", color = MacaronPalette.Ink2, style = MaterialTheme.typography.bodyMedium)
            Text("• 在目标 / 日程 / 记忆列表左右滑动卡片可直接完成或操作", color = MacaronPalette.Ink2, style = MaterialTheme.typography.bodyMedium)
            Text("• 可在「手机 AI」设置语音转写模型，或配对电脑使用电脑端语音识别", color = MacaronPalette.Ink2, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
