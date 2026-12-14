package com.personalassistant.mobile.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PhotoCamera
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.personalassistant.mobile.context.PlaceAnchor
import com.personalassistant.mobile.focus.FlipFocusController
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.haptics.LocalHaptics
import com.personalassistant.mobile.ui.haptics.tactileScale
import com.personalassistant.mobile.ui.theme.MacaronBackground
import com.personalassistant.mobile.ui.theme.MacaronPalette

@Composable
fun MainScaffold(viewModel: MainViewModel) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val tab by viewModel.selectedTab.collectAsStateWithLifecycle()
    val toast by viewModel.toast.collectAsStateWithLifecycle()
    val hapticsEnabled by viewModel.hapticsEnabled.collectAsStateWithLifecycle()
    val screenshotWatchEnabled by viewModel.screenshotWatchEnabled.collectAsStateWithLifecycle()
    val contextMonitorEnabled by viewModel.contextMonitorEnabled.collectAsStateWithLifecycle()
    val webSearchEnabled by viewModel.webSearchEnabled.collectAsStateWithLifecycle()
    val flipFocusEnabled by viewModel.flipFocusEnabled.collectAsStateWithLifecycle()
    val deadlineIntervalHours by viewModel.deadlineIntervalHours.collectAsStateWithLifecycle()
    val deadlineReminderTime by viewModel.deadlineReminderTime.collectAsStateWithLifecycle()
    val activeFoxReward by viewModel.activeFoxReward.collectAsStateWithLifecycle()
    val pendingOpenUrl by viewModel.pendingOpenUrl.collectAsStateWithLifecycle()
    val voiceDumps by viewModel.voiceDumps.collectAsStateWithLifecycle()
    val contextState by viewModel.contextState.collectAsStateWithLifecycle()
    val haptics = LocalHaptics.current
    val snackbarHostState = remember { SnackbarHostState() }

    val notice = toast ?: state.statusNotice ?: state.lastError
    LaunchedEffect(notice) {
        if (!notice.isNullOrBlank()) {
            snackbarHostState.showSnackbar(notice)
            viewModel.clearToast()
        }
    }

    val context = LocalContext.current
    LaunchedEffect(pendingOpenUrl) {
        val url = pendingOpenUrl
        if (!url.isNullOrBlank()) {
            try {
                val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(browserIntent)
            } catch (_: Exception) {
                viewModel.showToast("未找到可用浏览器打开该网页")
            } finally {
                viewModel.consumeOpenUrl()
            }
        }
    }

    val voiceRecorder = remember { VoiceRecorder(context) }
    DisposableEffect(Unit) {
        onDispose { voiceRecorder.stopSilently() }
    }

    val flipFocusController = remember(context) {
        FlipFocusController(
            context = context,
            onStarted = { viewModel.onFlipFocusStarted() },
            onCompleted = { reward ->
                com.personalassistant.mobile.focus.FocusStorage.flipped(context, reward)
                viewModel.onFlipFocusCompleted(reward)
            }
        )
    }
    DisposableEffect(flipFocusEnabled, flipFocusController) {
        if (flipFocusEnabled) {
            flipFocusController.start()
        } else {
            flipFocusController.stop()
        }
        onDispose { flipFocusController.stop() }
    }

    var recording by remember { mutableStateOf(false) }
    var composerText by remember { mutableStateOf("") }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) viewModel.sendImageUri(uri)
    }

    val audioPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) {
            viewModel.showToast("需要麦克风权限才能发送语音")
        }
    }

    state.proposal?.let { ProposalDialog(it, viewModel::proposal) }
    MacaronBackground {
        Scaffold(
            containerColor = Color.Transparent,
            snackbarHost = { SnackbarHost(snackbarHostState) },
            bottomBar = {
                NavigationBar(
                    containerColor = MacaronPalette.Surface,
                    tonalElevation = 0.dp
                ) {
                    val tabs = listOf(
                        Triple("今天", Icons.Rounded.WbSunny, 0),
                        Triple("对话", Icons.Rounded.AutoAwesome, 1),
                        Triple("日程", Icons.Rounded.CalendarMonth, 2),
                        Triple("我的", Icons.Rounded.Person, 3)
                    )
                    tabs.forEach { (label, icon, idx) ->
                        val iconScale by animateFloatAsState(
                            targetValue = if (tab == idx) 1.10f else 1f,
                            animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
                            label = "navIconScale"
                        )
                        NavigationBarItem(
                            selected = tab == idx,
                            onClick = {
                                if (tab != idx) {
                                    haptics.play(HapticPattern.TICK)
                                    viewModel.selectTab(idx)
                                }
                            },
                            icon = {
                                Icon(
                                    icon,
                                    contentDescription = label,
                                    modifier = Modifier.graphicsLayer {
                                        scaleX = iconScale
                                        scaleY = iconScale
                                    }
                                )
                            },
                            label = { Text(label) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MacaronPalette.Ink,
                                selectedTextColor = MacaronPalette.Ink,
                                indicatorColor = Color.Transparent,
                                unselectedIconColor = MacaronPalette.Muted,
                                unselectedTextColor = MacaronPalette.Muted
                            )
                        )
                    }
                }
            }
        ) { innerPadding ->
            PageHost(tab,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .safeDrawingPadding()
            ) {
                when (tab) {
                    0 -> TodayScreen(
                        state = state,
                        pocketNotes = {
                            PocketNotes(state, viewModel.phoneAi, viewModel::editNote, viewModel::resolveNote, viewModel::setRecordSync, viewModel::syncNow)
                        },
                        voiceDumps = voiceDumps,
                        onPrompt = { prompt -> viewModel.sendText(prompt, navigateToChat = true) },
                        onOpenEventTab = { viewModel.selectTab(2) },
                        onOpenTab = { viewModel.selectTab(it) },
                        onOpenPairing = { viewModel.openPairing() },
                        onIngestDumpSchedule = { dumpId, idx, item ->
                            viewModel.ingestVoiceDumpSchedule(dumpId, idx, item)
                        },
                        onAcknowledgeDump = { dumpId -> viewModel.acknowledgeVoiceDump(dumpId) }
                    )
                    1 -> ChatScreen(
                        state = state,
                        onResolve = { kind, idxs, choice -> viewModel.resolveCommand(kind, idxs, choice) },
                        onDeleteMessage = { id -> viewModel.deleteMessage(id) }
                    )
                    2 -> CalendarScreen(
                        state = state,
                        syncStatus = {
                            EventSyncStatus(state, viewModel::sharePhoneEvents, viewModel::resolveEvent, viewModel::syncNow)
                        },
                        onCreateEvent = { t, s, e, l, n, dlOnly, dlAt, iv, cb ->
                            viewModel.createEvent(t, s, e, l, n, dlOnly, dlAt, iv, cb)
                        },
                        onUpdateEvent = { id, t, s, e, l, n, dlOnly, dlAt, iv, incIv, cb ->
                            viewModel.updateEvent(id, t, s, e, l, n, dlOnly, dlAt, iv, incIv, cb)
                        },
                        onCancelEvent = { id, cb -> viewModel.cancelEvent(id, cb) }
                    )
                    else -> ProfileScreen(
                        tools = { MobileTools(viewModel, state) },
                        state = state,
                        onCreateGoal = { t, i, c, h, m, w, iv, cb -> viewModel.createGoal(t, i, c, h, m, w, iv, cb) },
                        onSetGoalStatus = { id, act -> viewModel.setGoalStatus(id, act) },
                        onDeleteGoal = { id -> viewModel.deleteGoal(id) },
                        onRunGoal = { id -> viewModel.runGoal(id) },
                        onCreateMemory = { content, kind -> viewModel.createMemory(content, kind) },
                        onToggleMemoryPin = { id, pinned -> viewModel.toggleMemoryPin(id, pinned) },
                        onDeleteMemory = { id -> viewModel.deleteMemory(id) },
                        onSyncNow = { viewModel.syncNow() },
                        onUnpair = { viewModel.unpair() },
                        onOpenPairing = { viewModel.openPairing() },
                        hapticsEnabled = hapticsEnabled,
                        onToggleHaptics = { viewModel.setHapticsEnabled(it) },
                        screenshotWatchEnabled = screenshotWatchEnabled,
                        onToggleScreenshotWatch = { viewModel.setScreenshotWatchEnabled(it) },
                        contextMonitorEnabled = contextMonitorEnabled,
                        onToggleContextMonitor = { viewModel.setContextMonitorEnabled(it) },
                        webSearchEnabled = webSearchEnabled,
                        onToggleWebSearch = { viewModel.setWebSearchEnabled(it) },
                        flipFocusEnabled = flipFocusEnabled,
                        onToggleFlipFocus = { viewModel.setFlipFocusEnabled(it) },
                        deadlineIntervalHours = deadlineIntervalHours,
                        deadlineReminderTime = deadlineReminderTime,
                        onUpdateDeadlineDefaults = { hours, time -> viewModel.updateDeadlineDefaults(hours, time) },
                        onSimulateFlipFocus = { viewModel.simulateFlipFocusDemo(42) },
                        onSimulateScreenshotRadar = { viewModel.simulateScreenshotRadarDemo() },
                        contextState = contextState,
                        onAddContextTrigger = { text -> viewModel.addContextTriggerFromText(text) },
                        onToggleContextTrigger = { id, en -> viewModel.toggleContextTrigger(id, en) },
                        onDeleteContextTrigger = { id -> viewModel.deleteContextTrigger(id) },
                        onSavePlaceAnchor = { anchor: PlaceAnchor -> viewModel.savePlaceAnchor(anchor) },
                        onTestContextTrigger = { id -> viewModel.testFireContextTrigger(id) },
                        onShowToast = { msg -> viewModel.showToast(msg) }
                    )
                }

                // Floating Muse-style pill composer on Today and Chat tabs
                if (tab == 0 || tab == 1) {
                    Column(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        FlipFocusSurpriseBanner(
                            reward = activeFoxReward,
                            onDismiss = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                viewModel.dismissFoxReward()
                            }
                        )
                        Box(modifier = Modifier.fillMaxWidth()) {
                            FloatingComposer(
                                text = composerText,
                                recording = recording,
                                onTextChange = { composerText = it },
                                onPickImage = {
                                    imagePicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                                },
                                onStartRecord = {
                                    val granted = ContextCompat.checkSelfPermission(
                                        context,
                                        Manifest.permission.RECORD_AUDIO
                                    ) == PackageManager.PERMISSION_GRANTED
                                    if (!granted) {
                                        audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                        false
                                    } else {
                                        recording = voiceRecorder.start()
                                        recording
                                    }
                                },
                                onStopRecord = {
                                    if (recording) {
                                        recording = false
                                        val voice = voiceRecorder.stopAndBuild()
                                        if (voice != null) {
                                            viewModel.sendVoice(voice)
                                        } else {
                                            viewModel.showToast("说话时间太短啦")
                                        }
                                    }
                                },
                                onSend = {
                                    val t = composerText.trim()
                                    if (t.isNotEmpty()) {
                                        composerText = ""
                                        viewModel.sendText(t, navigateToChat = true)
                                    }
                                },
                                modifier = Modifier.fillMaxWidth().guide("composer")
                            )
                            if (activeFoxReward != null) {
                                PixelRedFoxSleeping(
                                    onPat = {
                                        viewModel.showToast("🦊 小红狐在输入框上打了个滚，蹭了蹭你的指尖！")
                                    },
                                    modifier = Modifier
                                        .align(Alignment.TopStart)
                                        .offset(x = 20.dp, y = (-34).dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FloatingComposer(
    text: String,
    recording: Boolean,
    onTextChange: (String) -> Unit,
    onPickImage: () -> Unit,
    onStartRecord: () -> Boolean,
    onStopRecord: () -> Unit,
    onSend: () -> Unit,
    modifier: Modifier = Modifier
) {
    val haptics = LocalHaptics.current
    val micScale by animateFloatAsState(
        targetValue = if (recording) 1.14f else 1f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow),
        label = "micScale"
    )
    val sendInteraction = remember { MutableInteractionSource() }
    val sendPressed by sendInteraction.collectIsPressedAsState()

    Surface(
        shape = RoundedCornerShape(999.dp),
        color = MacaronPalette.Surface,
        shadowElevation = 0.dp,
        border = BorderStroke(1.dp, if (recording) MacaronPalette.Accent else MacaronPalette.LineStrong),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                contentAlignment = Alignment.CenterStart
            ) {
                if (recording) {
                    Text("松开结束录音…", color = MacaronPalette.Accent, style = MaterialTheme.typography.bodyLarge)
                } else {
                    if (text.isEmpty()) {
                        Text("问问团子…", color = MacaronPalette.Muted, style = MaterialTheme.typography.bodyLarge)
                    }
                    BasicTextField(
                        value = text,
                        onValueChange = onTextChange,
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodyLarge.copy(color = MacaronPalette.Ink),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }

            Surface(
                shape = CircleShape,
                color = if (recording) MacaronPalette.Accent else MacaronPalette.Surface2,
                modifier = Modifier
                    .size(38.dp).guide("voice")
                    .graphicsLayer {
                        scaleX = micScale
                        scaleY = micScale
                    }
                    .pointerInput(Unit) {
                        detectTapGestures(
                            onPress = {
                                if (onStartRecord()) {
                                    haptics.play(HapticPattern.VOICE_START)
                                    tryAwaitRelease()
                                    haptics.play(HapticPattern.VOICE_STOP)
                                    onStopRecord()
                                } else {
                                    haptics.play(HapticPattern.WARNING)
                                }
                            }
                        )
                    }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Rounded.Mic,
                        contentDescription = "按住说话",
                        tint = if (recording) Color.White else MacaronPalette.Ink2,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }

            IconButton(
                onClick = {
                    haptics.play(HapticPattern.SOFT_TAP)
                    onPickImage()
                },
                modifier = Modifier.size(38.dp).guide("image")
            ) {
                Icon(Icons.Rounded.PhotoCamera, contentDescription = "发图片", tint = MacaronPalette.Ink2)
            }

            Surface(
                shape = CircleShape,
                color = if (text.isNotBlank()) MacaronPalette.Accent else MacaronPalette.Pink,
                modifier = Modifier
                    .size(38.dp)
                    .tactileScale(pressed = sendPressed && text.isNotBlank(), pressedScale = 0.90f)
            ) {
                IconButton(
                    onClick = {
                        haptics.play(HapticPattern.PRIMARY_PRESS)
                        onSend()
                    },
                    enabled = text.isNotBlank(),
                    interactionSource = sendInteraction
                ) {
                    Icon(
                        Icons.AutoMirrored.Rounded.Send,
                        contentDescription = "发送",
                        tint = Color.White,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }
    }
}
