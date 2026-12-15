package com.personalassistant.mobile.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sensors
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.domain.MonitorFeedParser
import com.personalassistant.mobile.model.MonitorFilterSection
import com.personalassistant.mobile.model.MonitorRepoEvent
import com.personalassistant.mobile.model.MonitorSource
import com.personalassistant.mobile.model.MonitorSourceKind
import com.personalassistant.mobile.model.MonitorUpdateItem
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.ui.theme.LocalAppAppearance
import com.personalassistant.mobile.viewmodel.MainUiState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun MonitorScreen(
    state: MainUiState,
    capture: com.personalassistant.mobile.capture.CaptureController,
    onShowCaptureDay: (Int) -> Unit,
    onSelectFilter: (MonitorFilterSection) -> Unit,
    onUpdateQuery: (String) -> Unit,
    onAddSource: (
        kind: MonitorSourceKind,
        rawAddress: String,
        repoEvent: MonitorRepoEvent,
        customName: String,
        rawKeywords: String
    ) -> String?,
    onRemoveSource: (String) -> Unit,
    onCheckSource: (String) -> Unit,
    onCheckAll: () -> Unit,
    onMarkPullRead: (sourceId: String, itemId: String) -> Unit,
    onDismissNotice: () -> Unit,
    onOpenPcBridge: () -> Unit,
    onRefreshDesktopMonitor: () -> Unit,
    onTriggerDesktopCheck: (String?) -> Unit,
    onQueryDesktopWechat: (String) -> Unit,
    onMarkDesktopPullRead: (feedId: String, link: String, time: Long) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val appearance = LocalAppAppearance.current
    val timeFmt = remember { SimpleDateFormat("MM/dd HH:mm", Locale.getDefault()) }

    var addOpen by remember { mutableStateOf(false) }
    var addKind by remember { mutableStateOf(MonitorSourceKind.GITHUB) }
    var addAddress by remember { mutableStateOf("") }
    var addEvent by remember { mutableStateOf(MonitorRepoEvent.COMMITS) }
    var addName by remember { mutableStateOf("") }
    var addKeywords by remember { mutableStateOf("") }
    var addError by remember { mutableStateOf<String?>(null) }
    var confirmingRemoveId by remember { mutableStateOf<String?>(null) }
    val expandedUpdates = remember { mutableStateMapOf<String, Boolean>() }

    val openSafeLink: (String) -> Unit = { rawUrl ->
        val trimmed = rawUrl.trim()
        if (trimmed.startsWith("https://", ignoreCase = true) || trimmed.startsWith("http://", ignoreCase = true)) {
            runCatching {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed))
                context.startActivity(intent)
            }
        }
    }

    val filteredSources = remember(state.monitorSources, state.monitorFilter, state.monitorQuery) {
        state.monitorSources
            .filter { src ->
                when (state.monitorFilter) {
                    MonitorFilterSection.ALL -> true
                    MonitorFilterSection.GITHUB -> src.kind == MonitorSourceKind.GITHUB
                    MonitorFilterSection.RSS -> src.kind == MonitorSourceKind.RSS
                    MonitorFilterSection.WEBPAGE -> src.kind == MonitorSourceKind.WEBPAGE
                    MonitorFilterSection.DESKTOP -> false
                }
            }
            .filter { MonitorFeedParser.matchesSearch(it, state.monitorQuery) }
    }

    val showLocalSection = state.monitorFilter != MonitorFilterSection.DESKTOP
    val showDesktopSection = state.monitorFilter == MonitorFilterSection.ALL || state.monitorFilter == MonitorFilterSection.DESKTOP
    val isBusy = state.monitorBusyId != null

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Header + Top Actions
        item(key = "monitor-header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(
                        text = "监控站",
                        fontSize = 20.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary
                    )
                    val totalUpdates = state.monitorSources.sumOf { it.updates.size }
                    Text(
                        text = "${state.monitorSources.size} 个本地来源 · $totalUpdates 条已拉取动态",
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary
                    )
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        color = if (addOpen) AppColors.PrimarySoft else AppColors.SubtleSurface,
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, if (addOpen) AppColors.Primary else AppColors.CardBorderStrong),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable {
                                addOpen = !addOpen
                                addError = null
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                imageVector = if (addOpen) Icons.Rounded.Close else Icons.Rounded.Add,
                                contentDescription = if (addOpen) "收起添加" else "添加监控源",
                                tint = AppColors.Primary,
                                modifier = Modifier.size(15.dp)
                            )
                            Text(
                                text = if (addOpen) "收起" else "添加",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = AppColors.TextPrimary,
                                maxLines = 1,
                                softWrap = false
                            )
                        }
                    }

                    Button(
                        onClick = onCheckAll,
                        enabled = !isBusy,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AppColors.Primary,
                            contentColor = AppColors.OnPrimary
                        ),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = null,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = if (state.monitorBusyId == "all") "监测中…" else "立即监测",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            softWrap = false
                        )
                    }
                }
            }
        }

        // Filter Chips + Local Search
        item(key = "chat-alerts") {
            ChatMonitorCard(state.captures, capture, onShowCaptureDay)
        }
        item(key = "monitor-toolbar") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    MonitorFilterSection.entries.forEach { sec ->
                        val active = state.monitorFilter == sec
                        Surface(
                            color = if (active) AppColors.PrimarySoft else AppColors.CardSurface,
                            shape = RoundedCornerShape(999.dp),
                            border = BorderStroke(1.dp, if (active) AppColors.Primary else AppColors.CardBorder),
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .clickable { onSelectFilter(sec) }
                        ) {
                            Text(
                                text = sec.label,
                                fontSize = 11.5.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (active) AppColors.Primary else AppColors.TextSecondary,
                                modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                maxLines = 1,
                                softWrap = false
                            )
                        }
                    }
                }

                Surface(
                    color = AppColors.CardSurface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Search,
                            contentDescription = null,
                            tint = AppColors.TextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                        Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                            if (state.monitorQuery.isEmpty()) {
                                Text(
                                    text = "检索本机监控源、标题或关键词…",
                                    fontSize = 12.5.sp,
                                    color = AppColors.TextMuted
                                )
                            }
                            BasicTextField(
                                value = state.monitorQuery,
                                onValueChange = onUpdateQuery,
                                singleLine = true,
                                textStyle = LocalTextStyle.current.copy(
                                    fontSize = 12.5.sp,
                                    color = AppColors.TextPrimary
                                ),
                                cursorBrush = SolidColor(AppColors.Primary),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                        if (state.monitorQuery.isNotEmpty()) {
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = "清除搜索",
                                tint = AppColors.TextMuted,
                                modifier = Modifier
                                    .size(16.dp)
                                    .clickable { onUpdateQuery("") }
                            )
                        }
                    }
                }
            }
        }

        // Collapsible Add-Source Form
        item(key = "monitor-add-form") {
            AnimatedVisibility(visible = addOpen) {
                Surface(
                    color = AppColors.CardSurface,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, AppColors.Primary.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = "添加手机端监控源",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            MonitorSourceKind.entries.forEach { k ->
                                val active = addKind == k
                                Surface(
                                    color = if (active) AppColors.PrimarySoft else AppColors.SubtleSurface,
                                    shape = RoundedCornerShape(999.dp),
                                    border = BorderStroke(1.dp, if (active) AppColors.Primary else AppColors.CardBorder),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(999.dp))
                                        .clickable {
                                            addKind = k
                                            addError = null
                                        }
                                ) {
                                    Text(
                                        text = k.label,
                                        fontSize = 11.5.sp,
                                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                        color = if (active) AppColors.Primary else AppColors.TextSecondary,
                                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 5.dp)
                                    )
                                }
                            }
                        }

                        OutlinedTextField(
                            value = addAddress,
                            onValueChange = {
                                addAddress = it
                                addError = null
                            },
                            singleLine = true,
                            label = {
                                Text(
                                    text = when (addKind) {
                                        MonitorSourceKind.GITHUB -> "GitHub 仓库全称或链接"
                                        MonitorSourceKind.RSS -> "RSS / Atom / JSON Feed 地址"
                                        MonitorSourceKind.WEBPAGE -> "公开网页网址（http/https）"
                                    },
                                    fontSize = 12.sp
                                )
                            },
                            placeholder = {
                                Text(
                                    text = when (addKind) {
                                        MonitorSourceKind.GITHUB -> "例如 microsoft/vscode"
                                        MonitorSourceKind.RSS -> "https://example.org/feed.xml"
                                        MonitorSourceKind.WEBPAGE -> "https://example.org/notices"
                                    },
                                    fontSize = 12.sp
                                )
                            },
                            modifier = Modifier.fillMaxWidth()
                        )

                        if (addKind == MonitorSourceKind.GITHUB) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("监测事件：", fontSize = 11.5.sp, color = AppColors.TextSecondary)
                                MonitorRepoEvent.entries.forEach { ev ->
                                    val active = addEvent == ev
                                    Surface(
                                        color = if (active) AppColors.PrimarySoft else AppColors.SubtleSurface,
                                        shape = RoundedCornerShape(8.dp),
                                        border = BorderStroke(1.dp, if (active) AppColors.Primary else AppColors.CardBorder),
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .clickable { addEvent = ev }
                                    ) {
                                        Text(
                                            text = ev.label,
                                            fontSize = 11.sp,
                                            color = if (active) AppColors.Primary else AppColors.TextSecondary,
                                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                                        )
                                    }
                                }
                            }
                        } else {
                            OutlinedTextField(
                                value = addName,
                                onValueChange = { addName = it },
                                singleLine = true,
                                label = { Text("备注名称（可选，默认使用域名）", fontSize = 12.sp) },
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        if (!(addKind == MonitorSourceKind.GITHUB && (addEvent == MonitorRepoEvent.COMMITS || addEvent == MonitorRepoEvent.PULLS))) {
                            OutlinedTextField(
                                value = addKeywords,
                                onValueChange = { addKeywords = it },
                                singleLine = true,
                                label = { Text("关键词过滤（可选，逗号分隔）", fontSize = 12.sp) },
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = {
                                    val err = onAddSource(addKind, addAddress, addEvent, addName, addKeywords)
                                    if (err != null) {
                                        addError = err
                                    } else {
                                        addAddress = ""
                                        addName = ""
                                        addKeywords = ""
                                        addError = null
                                        addOpen = false
                                    }
                                }),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        if (addError != null) {
                            Text(
                                text = addError!!,
                                fontSize = 11.5.sp,
                                color = AppColors.NowRose
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End
                        ) {
                            Button(
                                onClick = {
                                    val err = onAddSource(addKind, addAddress, addEvent, addName, addKeywords)
                                    if (err != null) {
                                        addError = err
                                    } else {
                                        addAddress = ""
                                        addName = ""
                                        addKeywords = ""
                                        addError = null
                                        addOpen = false
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = AppColors.Primary,
                                    contentColor = AppColors.OnPrimary
                                )
                            ) {
                                Icon(Icons.Rounded.Check, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("开启监控", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }

        // Operation Notice Banner
        item(key = "monitor-notice") {
            AnimatedVisibility(
                visible = state.monitorNotice != null,
                enter = fadeIn(tween(180)),
                exit = fadeOut(tween(140))
            ) {
                val notice = state.monitorNotice
                if (notice != null) {
                    Surface(
                        color = AppColors.SubtleSurface,
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Sensors,
                                contentDescription = null,
                                tint = AppColors.Primary,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = notice,
                                fontSize = 12.sp,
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

        // Local Android Monitor Sources
        if (showLocalSection) {
            if (filteredSources.isEmpty()) {
                item(key = "monitor-local-empty") {
                    Surface(
                        color = AppColors.CardSurface,
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(1.dp, AppColors.CardBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = if (state.monitorQuery.isNotBlank()) "没有找到匹配的本机监控源" else "手机端监控站尚未添加来源",
                                fontSize = 14.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.TextPrimary
                            )
                            Text(
                                text = if (state.monitorQuery.isNotBlank()) {
                                    "可清除搜索词或切换筛选分类查看全部来源。"
                                } else {
                                    "无需连接电脑，即可直接在手机跟踪公开 GitHub 仓库、RSS/Atom 订阅与公开网页正文变化。"
                                },
                                fontSize = 12.sp,
                                lineHeight = 17.sp,
                                color = AppColors.TextSecondary
                            )
                            if (state.monitorQuery.isBlank() && !addOpen) {
                                OutlinedButton(
                                    onClick = { addOpen = true },
                                    border = BorderStroke(1.dp, AppColors.Primary.copy(alpha = 0.6f))
                                ) {
                                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(15.dp))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text("添加第一个监控源", fontSize = 12.5.sp, color = AppColors.Primary)
                                }
                            }
                        }
                    }
                }
            } else {
                items(filteredSources, key = { it.id }) { source ->
                    val expanded = expandedUpdates[source.id] ?: false
                    val visibleUpdates = MonitorFeedParser.filterUpdates(source.updates, state.monitorQuery)
                    MonitorSourceCard(
                        source = source,
                        visibleUpdates = visibleUpdates,
                        expanded = expanded,
                        busy = isBusy,
                        checkingThis = state.monitorBusyId == source.id || state.monitorBusyId == "all",
                        confirmingRemove = confirmingRemoveId == source.id,
                        timeFormatter = timeFmt,
                        timeFont = appearance.timeFontFamily,
                        onToggleExpand = { expandedUpdates[source.id] = !expanded },
                        onCheck = { onCheckSource(source.id) },
                        onStartRemove = { confirmingRemoveId = if (confirmingRemoveId == source.id) null else source.id },
                        onCancelRemove = { confirmingRemoveId = null },
                        onConfirmRemove = {
                            confirmingRemoveId = null
                            onRemoveSource(source.id)
                        },
                        onOpenLink = openSafeLink,
                        onMarkPullRead = { itemId -> onMarkPullRead(source.id, itemId) }
                    )
                }
            }
        }

        // Desktop Synced Monitor Station Section
        if (showDesktopSection) {
            item(key = "monitor-desktop-section") {
                DesktopMonitorSection(
                    state = state,
                    isBusy = isBusy,
                    timeFormatter = timeFmt,
                    onOpenPcBridge = onOpenPcBridge,
                    onRefresh = onRefreshDesktopMonitor,
                    onTriggerCheck = { onTriggerDesktopCheck(null) },
                    onQueryWechat = onQueryDesktopWechat,
                    onMarkPullRead = onMarkDesktopPullRead,
                    onOpenLink = openSafeLink
                )
            }
        }
    }
}

@Composable
private fun MonitorSourceCard(
    source: MonitorSource,
    visibleUpdates: List<MonitorUpdateItem>,
    expanded: Boolean,
    busy: Boolean,
    checkingThis: Boolean,
    confirmingRemove: Boolean,
    timeFormatter: SimpleDateFormat,
    timeFont: androidx.compose.ui.text.font.FontFamily,
    onToggleExpand: () -> Unit,
    onCheck: () -> Unit,
    onStartRemove: () -> Unit,
    onCancelRemove: () -> Unit,
    onConfirmRemove: () -> Unit,
    onOpenLink: (String) -> Unit,
    onMarkPullRead: (String) -> Unit
) {
    val badgeColor = when (source.kind) {
        MonitorSourceKind.GITHUB -> AppColors.Primary
        MonitorSourceKind.RSS -> AppColors.Success
        MonitorSourceKind.WEBPAGE -> AppColors.PrimaryAccent
    }
    Surface(
        color = AppColors.CardSurface,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AppColors.CardBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Surface(
                            color = badgeColor.copy(alpha = 0.16f),
                            shape = RoundedCornerShape(999.dp)
                        ) {
                            Text(
                                text = source.repoEvent?.let { "${source.kind.label} · ${it.label}" } ?: source.kind.label,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = badgeColor,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                            )
                        }
                        if (source.unreadCount > 0) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(AppColors.NowRose)
                            )
                        }
                    }
                    Text(
                        text = source.name,
                        fontSize = 14.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    val syncInfo = source.lastSyncAt?.let {
                        "${timeFormatter.format(Date(it))} 检查"
                    } ?: "尚未检查"
                    val countInfo = when {
                        source.kind == MonitorSourceKind.GITHUB && source.repoEvent == MonitorRepoEvent.PULLS ->
                            "未读 PR ${source.updates.count { !it.read }}"
                        source.kind == MonitorSourceKind.GITHUB && source.repoEvent == MonitorRepoEvent.COMMITS ->
                            "最新提交"
                        else -> "已收 ${source.received} 条"
                    }
                    Text(
                        text = "$syncInfo · $countInfo",
                        fontSize = 11.sp,
                        fontFamily = timeFont,
                        color = AppColors.TextSecondary
                    )
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        color = AppColors.SubtleSurface,
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable(enabled = !busy, onClick = onCheck)
                    ) {
                        Text(
                            text = if (checkingThis) "查询中…" else "查询",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = if (busy) AppColors.TextMuted else AppColors.Primary,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                        )
                    }
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(28.dp)
                            .clip(CircleShape)
                            .background(AppColors.SubtleSurface)
                            .clickable(enabled = !busy, onClick = onStartRemove)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.DeleteOutline,
                            contentDescription = "移除 ${source.name}",
                            tint = AppColors.TextSecondary,
                            modifier = Modifier.size(15.dp)
                        )
                    }
                }
            }

            if (source.keywords.isNotEmpty()) {
                Text(
                    text = "关键词 · ${source.keywords.joinToString("、")}",
                    fontSize = 11.sp,
                    color = AppColors.TextMuted
                )
            }

            if (source.lastError != null) {
                Surface(
                    color = AppColors.NowRoseSoft,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "拉取失败 · ${source.lastError}",
                        fontSize = 11.5.sp,
                        color = AppColors.NowRose,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    )
                }
            }

            if (confirmingRemove) {
                Surface(
                    color = AppColors.NowRoseSoft,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, AppColors.NowRose.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "确认移除「${source.name}」？",
                            fontSize = 12.sp,
                            color = AppColors.TextPrimary,
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            text = "取消",
                            fontSize = 12.sp,
                            color = AppColors.TextSecondary,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable(onClick = onCancelRemove)
                                .padding(horizontal = 6.dp, vertical = 3.dp)
                        )
                        Text(
                            text = "确认移除",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.NowRose,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable(onClick = onConfirmRemove)
                                .padding(horizontal = 6.dp, vertical = 3.dp)
                        )
                    }
                }
            }

            val itemsToShow = if (expanded) visibleUpdates else visibleUpdates.take(3)
            if (itemsToShow.isEmpty() && source.lastSyncAt != null && source.lastError == null) {
                Text(
                    text = if (source.kind == MonitorSourceKind.GITHUB && source.repoEvent == MonitorRepoEvent.PULLS) {
                        "暂无未读的开放 PR。"
                    } else {
                        "暂无匹配的更新内容。"
                    },
                    fontSize = 12.sp,
                    color = AppColors.TextMuted
                )
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    itemsToShow.forEach { item ->
                        Surface(
                            color = AppColors.SubtleSurface.copy(alpha = 0.55f),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text(
                                        text = item.title,
                                        fontSize = 12.5.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = if (item.read) AppColors.TextMuted else AppColors.TextPrimary,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier
                                            .weight(1f)
                                            .then(
                                                if (item.link.isNotBlank()) Modifier.clickable { onOpenLink(item.link) }
                                                else Modifier
                                            )
                                    )
                                    if (item.link.isNotBlank()) {
                                        Icon(
                                            imageVector = Icons.AutoMirrored.Rounded.OpenInNew,
                                            contentDescription = "打开链接",
                                            tint = AppColors.Primary,
                                            modifier = Modifier
                                                .size(14.dp)
                                                .clickable { onOpenLink(item.link) }
                                        )
                                    }
                                }
                                if (item.summary.isNotBlank()) {
                                    Text(
                                        text = item.summary,
                                        fontSize = 11.sp,
                                        lineHeight = 15.sp,
                                        color = AppColors.TextSecondary,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    if (item.publishedAt > 0L) {
                                        Text(
                                            text = timeFormatter.format(Date(item.publishedAt)),
                                            fontSize = 10.5.sp,
                                            fontFamily = timeFont,
                                            color = AppColors.TextMuted
                                        )
                                    } else {
                                        Spacer(modifier = Modifier.width(1.dp))
                                    }
                                    if (source.kind == MonitorSourceKind.GITHUB &&
                                        source.repoEvent == MonitorRepoEvent.PULLS &&
                                        !item.read
                                    ) {
                                        Text(
                                            text = "标为已读",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = AppColors.Success,
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
                                                .clickable { onMarkPullRead(item.id) }
                                                .padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (visibleUpdates.size > 3) {
                Text(
                    text = if (expanded) "收起动态" else "查看全部 ${visibleUpdates.size} 条动态",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Medium,
                    color = AppColors.Primary,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onToggleExpand)
                        .padding(horizontal = 4.dp, vertical = 2.dp)
                )
            }
        }
    }
}

@Composable
private fun DesktopMonitorSection(
    state: MainUiState,
    isBusy: Boolean,
    timeFormatter: SimpleDateFormat,
    onOpenPcBridge: () -> Unit,
    onRefresh: () -> Unit,
    onTriggerCheck: () -> Unit,
    onQueryWechat: (String) -> Unit,
    onMarkPullRead: (feedId: String, link: String, time: Long) -> Unit,
    onOpenLink: (String) -> Unit
) {
    Surface(
        color = AppColors.CardSurface,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AppColors.CardBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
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
                        imageVector = Icons.Rounded.LaptopMac,
                        contentDescription = null,
                        tint = AppColors.PrimaryAccent,
                        modifier = Modifier.size(18.dp)
                    )
                    Column {
                        Text(
                            text = "电脑端监控站",
                            fontSize = 14.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary
                        )
                        val desktop = state.desktopMonitor
                        Text(
                            text = desktop?.stationSummary ?: "公众号、邮箱、网站监听与插件",
                            fontSize = 11.sp,
                            color = AppColors.TextSecondary
                        )
                    }
                }

                if (state.wanStatus == WanStatus.CONNECTED) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Surface(
                            color = AppColors.SubtleSurface,
                            shape = RoundedCornerShape(999.dp),
                            border = BorderStroke(1.dp, AppColors.CardBorder),
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .clickable(enabled = !isBusy, onClick = onRefresh)
                        ) {
                            Text(
                                text = if (state.monitorBusyId == "desktop") "同步中…" else "同步",
                                fontSize = 11.sp,
                                color = AppColors.Primary,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                            )
                        }
                        Surface(
                            color = AppColors.PrimarySoft,
                            shape = RoundedCornerShape(999.dp),
                            border = BorderStroke(1.dp, AppColors.Primary.copy(alpha = 0.5f)),
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .clickable(enabled = !isBusy, onClick = onTriggerCheck)
                        ) {
                            Text(
                                text = if (state.monitorBusyId == "desktop_check") "监测中…" else "电脑监测",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                                color = AppColors.Primary,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                            )
                        }
                    }
                } else {
                    OutlinedButton(
                        onClick = onOpenPcBridge,
                        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                    ) {
                        Text("连接电脑", fontSize = 11.5.sp, color = AppColors.Primary)
                    }
                }
            }

            if (state.wanStatus != WanStatus.CONNECTED) {
                Text(
                    text = "连接电脑后可同步微信公众号推文、邮箱监控摘要、学校网站通知与电脑监控插件。",
                    fontSize = 12.sp,
                    lineHeight = 17.sp,
                    color = AppColors.TextMuted
                )
            } else {
                if (state.desktopMonitorError != null) {
                    Text(
                        text = state.desktopMonitorError,
                        fontSize = 11.5.sp,
                        color = AppColors.Warning
                    )
                }
                val desktop = state.desktopMonitor
                if (desktop == null) {
                    Text(
                        text = "点击右上「同步」读取电脑端当前监控源与最新动态。",
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary
                    )
                } else {
                    if (desktop.wechatAccounts.isNotEmpty()) {
                        Text(
                            text = "微信公众号（${desktop.wechatAccounts.size}）",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextSecondary
                        )
                        desktop.wechatAccounts.forEach { acc ->
                            Surface(
                                color = AppColors.SubtleSurface.copy(alpha = 0.55f),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = if (!acc.alias.isNullOrBlank()) "${acc.name}（${acc.alias}）" else acc.name,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = AppColors.TextPrimary,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Text(
                                            text = if (state.monitorBusyId == "wechat:${acc.id}") "查询中…" else "查询推文",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = AppColors.Primary,
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
                                                .clickable(enabled = !isBusy) { onQueryWechat(acc.id) }
                                                .padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }
                                    if (!acc.articleTitle.isNullOrBlank()) {
                                        Text(
                                            text = acc.articleTitle,
                                            fontSize = 12.sp,
                                            color = AppColors.TextPrimary,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.then(
                                                if (!acc.articleLink.isNullOrBlank()) {
                                                    Modifier.clickable { onOpenLink(acc.articleLink) }
                                                } else {
                                                    Modifier
                                                }
                                            )
                                        )
                                        val ts = acc.articleTime ?: acc.directoryTime
                                        if (ts != null && ts > 0L) {
                                            Text(
                                                text = timeFormatter.format(Date(ts)),
                                                fontSize = 10.5.sp,
                                                color = AppColors.TextMuted
                                            )
                                        }
                                    } else {
                                        Text(
                                            text = "暂无缓存推文，点击「查询推文」获取",
                                            fontSize = 11.sp,
                                            color = AppColors.TextMuted
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (desktop.feeds.isNotEmpty()) {
                        Text(
                            text = "电脑 GitHub 与 RSS（${desktop.feeds.size}）",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextSecondary
                        )
                        desktop.feeds.forEach { feed ->
                            Surface(
                                color = AppColors.SubtleSurface.copy(alpha = 0.55f),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Text(
                                        text = feed.name,
                                        fontSize = 12.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AppColors.TextPrimary
                                    )
                                    if (feed.lastError != null) {
                                        Text("错误：${feed.lastError}", fontSize = 11.sp, color = AppColors.NowRose)
                                    }
                                    feed.updates.take(3).forEach { upd ->
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = upd.title,
                                                fontSize = 11.5.sp,
                                                color = AppColors.TextSecondary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier
                                                    .weight(1f)
                                                    .then(
                                                        if (upd.link.isNotBlank()) Modifier.clickable { onOpenLink(upd.link) }
                                                        else Modifier
                                                    )
                                            )
                                            if (feed.repoEvent == "pulls" && upd.link.isNotBlank() && !upd.read) {
                                                Text(
                                                    text = "已读",
                                                    fontSize = 10.5.sp,
                                                    color = AppColors.Success,
                                                    modifier = Modifier
                                                        .padding(start = 6.dp)
                                                        .clickable {
                                                            onMarkPullRead(feed.id, upd.link, upd.publishedAt)
                                                        }
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (!desktop.emailAccount.isNullOrBlank() || desktop.emailUpdates.isNotEmpty()) {
                        Text(
                            text = "邮箱监控${desktop.emailAccount?.let { " · $it" } ?: ""}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextSecondary
                        )
                        desktop.emailUpdates.take(4).forEach { mail ->
                            Surface(
                                color = AppColors.SubtleSurface.copy(alpha = 0.55f),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                    verticalArrangement = Arrangement.spacedBy(2.dp)
                                ) {
                                    Text(
                                        text = mail.subject,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = AppColors.TextPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${mail.sender} · ${timeFormatter.format(Date(mail.time))}",
                                        fontSize = 10.5.sp,
                                        color = AppColors.TextMuted
                                    )
                                    if (!mail.digestSummary.isNullOrBlank()) {
                                        Text(
                                            text = "[${mail.digestCategory ?: "摘要"}] ${mail.digestSummary}",
                                            fontSize = 11.sp,
                                            color = AppColors.PrimaryAccent,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (desktop.websites.isNotEmpty()) {
                        Text(
                            text = "电脑网站监听（${desktop.websites.size}）",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextSecondary
                        )
                        desktop.websites.forEach { site ->
                            Surface(
                                color = AppColors.SubtleSurface.copy(alpha = 0.55f),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                    verticalArrangement = Arrangement.spacedBy(3.dp)
                                ) {
                                    Text(
                                        text = site.name,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = AppColors.TextPrimary
                                    )
                                    site.recentTitles.take(3).forEach { t ->
                                        Text(
                                            text = "• $t",
                                            fontSize = 11.sp,
                                            color = AppColors.TextSecondary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (desktop.plugins.isNotEmpty()) {
                        Text(
                            text = "电脑监控插件（${desktop.plugins.size}）",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextSecondary
                        )
                        desktop.plugins.forEach { plugin ->
                            Surface(
                                color = AppColors.SubtleSurface.copy(alpha = 0.55f),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                    verticalArrangement = Arrangement.spacedBy(3.dp)
                                ) {
                                    Text(
                                        text = "${plugin.name} v${plugin.version}${if (!plugin.enabled) "（已暂停）" else ""}",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = AppColors.TextPrimary
                                    )
                                    plugin.items.take(3).forEach { item ->
                                        Text(
                                            text = "• ${item.title}",
                                            fontSize = 11.sp,
                                            color = AppColors.TextSecondary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.then(
                                                if (item.link.isNotBlank()) Modifier.clickable { onOpenLink(item.link) }
                                                else Modifier
                                            )
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
