package com.personalassistant.mobile.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarToday
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material.icons.rounded.Sensors
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.model.MainTab
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.viewmodel.MainViewModel

@Composable
fun MainApp(viewModel: MainViewModel) {
    val state by viewModel.uiState.collectAsState()
    val screen by viewModel.capture.screen.collectAsState()
    val pickRequest by viewModel.capture.pickRequests.collectAsState()
    val picker = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia()
    ) { uri -> uri?.let(viewModel.capture::open) }
    androidx.compose.runtime.LaunchedEffect(pickRequest) {
        if (pickRequest > 0) {
            picker.launch(
                androidx.activity.result.PickVisualMediaRequest(
                    androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly
                )
            )
        }
    }
    screen?.let {
        ScreenshotPopup(it, viewModel.capture, state.wanStatus == com.personalassistant.mobile.model.WanStatus.CONNECTED,
            viewModel::showCaptureDay, choose = {
                picker.launch(androidx.activity.result.PickVisualMediaRequest(
                    androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly))
            })
    }

    AnimatedContent(
        targetState = state.fullWeekOpen,
        transitionSpec = {
            fadeIn(tween(220)) togetherWith fadeOut(tween(180))
        },
        label = "full-week-switch"
    ) { isFullWeek ->
        if (isFullWeek) {
            WeekTimetableScreen(
                state = state,
                onBack = viewModel::closeFullWeek,
                onSelectWeekViewMode = viewModel::setWeekViewMode,
                onSelectDayOffset = viewModel::selectDayOffset,
                onToggleEventDone = viewModel::markEventCompleted,
                onPrefillAi = viewModel::prefillNebulaFromWeek
            )
        } else {
            Box(modifier = Modifier.fillMaxSize()) {
                NebulaBackdrop(modifier = Modifier.fillMaxSize())

                Scaffold(
                    containerColor = Color.Transparent,
                    contentWindowInsets = WindowInsets(0, 0, 0, 0),
                    bottomBar = {
                        NavigationBar(
                            containerColor = AppColors.CardSurface.copy(alpha = 0.92f),
                            tonalElevation = 0.dp,
                            modifier = Modifier.navigationBarsPadding()
                        ) {
                            NavigationBarItem(
                                selected = state.activeTab == MainTab.TODAY,
                                onClick = { viewModel.selectTab(MainTab.TODAY) },
                                icon = {
                                    Icon(
                                        imageVector = Icons.Rounded.CalendarToday,
                                        contentDescription = "星云日程",
                                        modifier = Modifier.size(20.dp)
                                    )
                                },
                                label = {
                                    Text(
                                        text = "星云日程",
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        softWrap = false,
                                        overflow = TextOverflow.Ellipsis,
                                        fontWeight = if (state.activeTab == MainTab.TODAY) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = AppColors.Primary,
                                    selectedTextColor = AppColors.Primary,
                                    indicatorColor = AppColors.PrimarySoft,
                                    unselectedIconColor = AppColors.TextSecondary,
                                    unselectedTextColor = AppColors.TextSecondary
                                )
                            )
                            NavigationBarItem(
                                selected = state.activeTab == MainTab.GOALS,
                                onClick = { viewModel.selectTab(MainTab.GOALS) },
                                icon = {
                                    Icon(
                                        imageVector = Icons.Rounded.Flag,
                                        contentDescription = "目标",
                                        modifier = Modifier.size(20.dp)
                                    )
                                },
                                label = {
                                    Text(
                                        text = "目标",
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        softWrap = false,
                                        overflow = TextOverflow.Ellipsis,
                                        fontWeight = if (state.activeTab == MainTab.GOALS) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = AppColors.Primary,
                                    selectedTextColor = AppColors.Primary,
                                    indicatorColor = AppColors.PrimarySoft,
                                    unselectedIconColor = AppColors.TextSecondary,
                                    unselectedTextColor = AppColors.TextSecondary
                                )
                            )
                            NavigationBarItem(
                                selected = state.activeTab == MainTab.MONITOR,
                                onClick = { viewModel.selectTab(MainTab.MONITOR) },
                                icon = {
                                    Box {
                                        Icon(
                                            imageVector = Icons.Rounded.Sensors,
                                            contentDescription = "监控站",
                                            modifier = Modifier.size(20.dp)
                                        )
                                        if ((state.monitorHasUnread || state.captures.unread) && state.activeTab != MainTab.MONITOR) {
                                            Box(
                                                modifier = Modifier
                                                    .align(Alignment.TopEnd)
                                                    .size(7.dp)
                                                    .clip(CircleShape)
                                                    .background(AppColors.NowRose)
                                            )
                                        }
                                    }
                                },
                                label = {
                                    Text(
                                        text = "监控站",
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        softWrap = false,
                                        overflow = TextOverflow.Ellipsis,
                                        fontWeight = if (state.activeTab == MainTab.MONITOR) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = AppColors.Primary,
                                    selectedTextColor = AppColors.Primary,
                                    indicatorColor = AppColors.PrimarySoft,
                                    unselectedIconColor = AppColors.TextSecondary,
                                    unselectedTextColor = AppColors.TextSecondary
                                )
                            )
                            NavigationBarItem(
                                selected = state.activeTab == MainTab.SETTINGS,
                                onClick = { viewModel.selectTab(MainTab.SETTINGS) },
                                icon = {
                                    Icon(
                                        imageVector = Icons.Rounded.Settings,
                                        contentDescription = "设置",
                                        modifier = Modifier.size(20.dp)
                                    )
                                },
                                label = {
                                    Text(
                                        text = "设置",
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        softWrap = false,
                                        overflow = TextOverflow.Ellipsis,
                                        fontWeight = if (state.activeTab == MainTab.SETTINGS) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = AppColors.Primary,
                                    selectedTextColor = AppColors.Primary,
                                    indicatorColor = AppColors.PrimarySoft,
                                    unselectedIconColor = AppColors.TextSecondary,
                                    unselectedTextColor = AppColors.TextSecondary
                                )
                            )
                        }
                    }
                ) { innerPadding ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(innerPadding)
                            .statusBarsPadding()
                    ) {
                        AnimatedContent(
                            targetState = state.activeTab,
                            transitionSpec = {
                                val forward = targetState.ordinal > initialState.ordinal
                                (slideInHorizontally(tween(220)) { if (forward) it / 8 else -it / 8 } + fadeIn(tween(200))) togetherWith
                                    (slideOutHorizontally(tween(180)) { if (forward) -it / 8 else it / 8 } + fadeOut(tween(150)))
                            },
                            label = "main-tab-transition"
                        ) { tab ->
                            when (tab) {
                                MainTab.TODAY -> TodayScreen(
                                    state = state,
                                    onScreenshot = {
                                        picker.launch(androidx.activity.result.PickVisualMediaRequest(
                                            androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly))
                                    },
                                    onOpenFullWeek = viewModel::openFullWeek,
                                    onOpenPcBridge = viewModel::openPcSheet,
                                    onPrevDay = viewModel::prevDay,
                                    onNextDay = viewModel::nextDay,
                                    onToday = viewModel::goToday,
                                    onFocusPlanet = viewModel::focusPlanet,
                                    onClearFocus = viewModel::clearFocus,
                                    onSelectAsteroid = viewModel::selectAsteroid,
                                    onToggleBelt = { viewModel.toggleBelt() },
                                    onClearAllOverlays = viewModel::clearAllOverlays,
                                    onChoosePreset = viewModel::chooseCameraPreset,
                                    onResetView = viewModel::resetCameraView,
                                    onCustomViewChange = viewModel::setCustomView,
                                    onToggleDemoSandbox = viewModel::toggleDemoSandbox,
                                    onUpdateInput = viewModel::updateNebulaInput,
                                    onTogglePreferKind = viewModel::setPreferInputKind,
                                    onCycleQuickHint = viewModel::cycleQuickHint,
                                    onSubmitInput = viewModel::submitNebulaInput,
                                    onAddSatellite = viewModel::addSatelliteToPlanet,
                                    onUpdateSatelliteDeadline = viewModel::updateSatelliteDeadline,
                                    onCompleteSatellite = viewModel::completeSatellite,
                                    onRequestCompleteSatellite = viewModel::requestCompleteSatelliteOnCanvas,
                                    onSatelliteAbsorbed = viewModel::markSatelliteAbsorbed,
                                    onAddAsteroid = viewModel::addAsteroidToBelt,
                                    onUpdateAsteroid = viewModel::updateAsteroid,
                                    onCompleteAsteroid = viewModel::completeAsteroid,
                                    onRequestCompleteAsteroid = viewModel::requestCompleteAsteroidOnCanvas,
                                    onRemoveAsteroid = viewModel::removeAsteroid,
                                    onDropAsteroidToOrbit = viewModel::dropAsteroidToOrbit,
                                    onDropAsteroidToPlanet = viewModel::dropAsteroidToPlanet,
                                    onAutoSchedule = viewModel::runAutoSchedule,
                                    onChangeCategoryOverride = viewModel::setCategoryOverride,
                                    onDelayFocusedPlanet = viewModel::delayFocusedPlanet,
                                    onAiRescheduleFocused = viewModel::updateNebulaInput,
                                    onCancelFocusedPlanet = viewModel::cancelFocusedPlanet,
                                    onTriggerToastAction = viewModel::triggerNebulaToastAction
                                )
                                MainTab.GOALS -> GoalsScreen(
                                    state = state,
                                    onToggleMilestone = viewModel::toggleGoalMilestone
                                )
                                MainTab.MONITOR -> MonitorScreen(
                                    state = state,
                                    capture = viewModel.capture,
                                    onShowCaptureDay = viewModel::showCaptureDay,
                                    onSelectFilter = viewModel::selectMonitorFilter,
                                    onUpdateQuery = viewModel::updateMonitorQuery,
                                    onAddSource = viewModel::addMonitorSource,
                                    onRemoveSource = viewModel::removeMonitorSource,
                                    onCheckSource = viewModel::checkMonitorSource,
                                    onCheckAll = viewModel::checkAllMonitorSources,
                                    onMarkPullRead = viewModel::markMonitorPullRead,
                                    onDismissNotice = viewModel::dismissMonitorNotice,
                                    onOpenPcBridge = viewModel::openPcSheet,
                                    onRefreshDesktopMonitor = { viewModel.refreshDesktopMonitor(silent = false) },
                                    onTriggerDesktopCheck = viewModel::triggerDesktopMonitorCheck,
                                    onQueryDesktopWechat = viewModel::queryDesktopWechat,
                                    onMarkDesktopPullRead = viewModel::markDesktopPullRead
                                )
                                MainTab.SETTINGS -> SettingsScreen(
                                    state = state,
                                    onSaveCapturePrefs = viewModel.capture::savePreferences,
                                    onSelectFontPreset = viewModel::setFontPreset,
                                    onSelectFontScale = viewModel::setFontScale,
                                    onResetFonts = viewModel::resetFontSettings,
                                    onOpenPcBridge = viewModel::openPcSheet,
                                    onClearAllData = viewModel::clearAllData,
                                    onDismissNotice = viewModel::dismissSettingsNotice
                                )
                            }
                        }

                        // 收到跨网电脑消息时的轻提示浮条
                        AnimatedVisibility(
                            visible = state.incomingBanner != null,
                            enter = slideInVertically(tween(220)) { -it } + fadeIn(tween(180)),
                            exit = slideOutVertically(tween(180)) { -it } + fadeOut(tween(140)),
                            modifier = Modifier
                                .align(Alignment.TopCenter)
                                .padding(horizontal = 16.dp, vertical = 8.dp)
                        ) {
                            val msg = state.incomingBanner
                            if (msg != null) {
                                Surface(
                                    color = AppColors.CardSurface,
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                                    shadowElevation = 6.dp,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable { viewModel.openPcSheet() }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.LaptopMac,
                                            contentDescription = null,
                                            tint = AppColors.Primary,
                                            modifier = Modifier.size(16.dp)
                                        )
                                        Text(
                                            text = "${msg.fromName}：${msg.text}",
                                            fontSize = 12.5.sp,
                                            color = AppColors.TextPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Icon(
                                            imageVector = Icons.Rounded.Close,
                                            contentDescription = "关闭",
                                            tint = AppColors.TextMuted,
                                            modifier = Modifier
                                                .size(15.dp)
                                                .clickable { viewModel.dismissIncomingBanner() }
                                        )
                                    }
                                }
                            }
                        }

                        // 仅在「目标」页展示悬浮 AI 对话栏；第一页直接使用星云底部三体快捷胶囊
                        if (state.activeTab == MainTab.GOALS) {
                            Column(
                                modifier = Modifier
                                    .align(Alignment.BottomCenter)
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                AiFeedbackBanner(
                                    feedback = state.feedback,
                                    onUndo = viewModel::undoLastAiAction,
                                    onDismiss = viewModel::dismissFeedback
                                )
                                AiQuickInputBar(
                                    expanded = state.composerExpanded,
                                    inputText = state.aiInputText,
                                    onOpen = { viewModel.openComposer() },
                                    onClose = viewModel::closeComposer,
                                    onTextChange = viewModel::updateAiInput,
                                    onSubmit = { viewModel.submitAiCommand(it) }
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    state.pendingDuplicate?.let { planet ->
        val time = com.personalassistant.mobile.domain.NebulaOrbitMath.formatHourMinute(planet.startAt)
        AlertDialog(
            onDismissRequest = { viewModel.resolveDuplicate(false) },
            title = { Text("日程已存在") },
            text = { Text("已有同一天 $time 的「${planet.title}」。要再创建一条吗？") },
            confirmButton = {
                TextButton(onClick = { viewModel.resolveDuplicate(false) }) { Text("保留原日程") }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.resolveDuplicate(true) }) { Text("仍然创建") }
            }
        )
    }

    if (state.pcSheetOpen) {
        PcBridgeSheet(
            state = state,
            onDismiss = viewModel::closePcSheet,
            onConnect = viewModel::connectWan,
            onDisconnect = viewModel::disconnectWan,
            onSyncFromDesktop = { viewModel.syncFromDesktop(silent = false) },
            onSendChat = viewModel::sendMessageToPc
        )
    }
}
