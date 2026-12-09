package com.personalassistant.mobile.ui

import android.content.Intent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.data.ConnectionStatus
import com.personalassistant.mobile.data.ScheduleEvent
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.haptics.LazyRowScrollDetent
import com.personalassistant.mobile.ui.haptics.LocalHaptics
import com.personalassistant.mobile.ui.haptics.tactileClickable
import com.personalassistant.mobile.ui.theme.MacaronPalette
import com.personalassistant.mobile.voice.BlindVoiceActivity
import com.personalassistant.mobile.voice.ParsedVoiceSchedule
import com.personalassistant.mobile.voice.VoiceDumpEntry
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private data class FeedEntry(
    val id: String,
    val badge: String,
    val badgeColor: Color,
    val title: String,
    val body: String,
    val at: Long,
    val openTab: Int
)

@Composable
fun TodayScreen(
    state: AppUiState,
    voiceDumps: List<VoiceDumpEntry> = emptyList(),
    onPrompt: (String) -> Unit,
    onOpenEventTab: () -> Unit,
    onOpenTab: (Int) -> Unit,
    onOpenPairing: () -> Unit = {},
    onIngestDumpSchedule: (String, Int, ParsedVoiceSchedule) -> Unit = { _, _, _ -> },
    onAcknowledgeDump: (String) -> Unit = {}
) {
    val context = LocalContext.current
    val haptics = LocalHaptics.current
    val now = System.currentTimeMillis()
    val cal = remember(now / 60_000L) { Calendar.getInstance().apply { timeInMillis = now } }
    val hour = cal.get(Calendar.HOUR_OF_DAY)
    val greeting = when {
        hour < 6 -> "夜深了"
        hour < 11 -> "早安"
        hour < 14 -> "中午好"
        hour < 18 -> "下午好"
        else -> "晚上好"
    }
    val mood = if (hour >= 22 || hour < 7) MascotMood.SLEEPY else MascotMood.HAPPY

    val dayStart = remember(now / 60_000L) {
        Calendar.getInstance().apply {
            timeInMillis = now
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }
    val dayEnd = dayStart + 24 * 3600_000L
    val todayEvents = remember(state.snapshot.events, dayStart) {
        state.snapshot.events
            .filter { it.endAt > dayStart && it.startAt < dayEnd }
            .sortedBy { it.startAt }
    }

    val feedEntries = remember(state.snapshot.messages, state.snapshot.goals) {
        buildFeedEntries(state)
    }
    val focusWords = remember(state.snapshot) {
        FocusWordExtractor.extract(state.snapshot)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 14.dp, bottom = 104.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Mascot(mood = mood, size = 64.dp)
                    Column {
                        Text(
                            text = SimpleDateFormat("M月d日 EEEE", Locale.CHINA).format(Date(now)),
                            style = MaterialTheme.typography.labelMedium,
                            color = MacaronPalette.Muted
                        )
                        Text(
                            text = "${greeting}呀",
                            style = MaterialTheme.typography.headlineMedium,
                            color = MacaronPalette.Ink
                        )
                    }
                }
            }
        }

        item {
            ConnectionPill(state = state, onOpenPairing = onOpenPairing)
        }

        val pendingDumps = voiceDumps.filter { !it.acknowledged }
        if (pendingDumps.isNotEmpty()) {
            item {
                val dump = pendingDumps.first()
                VoiceMorningDigestCard(
                    dump = dump,
                    onIngestSchedule = { idx, item ->
                        haptics.play(HapticPattern.TASK_COMPLETE)
                        onIngestDumpSchedule(dump.dumpId, idx, item)
                    },
                    onAcknowledge = {
                        haptics.play(HapticPattern.TICK)
                        onAcknowledgeDump(dump.dumpId)
                    }
                )
            }
        }

        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = MacaronPalette.Surface2,
                        border = BorderStroke(1.dp, MacaronPalette.Line),
                        modifier = Modifier.tactileClickable(
                            pattern = HapticPattern.PRIMARY_PRESS,
                            pressedScale = 0.94f
                        ) {
                            context.startActivity(Intent(context, BlindVoiceActivity::class.java))
                        }
                    ) {
                        Text(
                            text = "🎙 盲操倾倒",
                            style = MaterialTheme.typography.labelMedium,
                            color = MacaronPalette.Ink,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)
                        )
                    }
                }
                val prompts = listOf("明天有什么安排？", "帮我安排明天下午三点开会", "我离开公司的时候提醒我拿快递")
                items(prompts) { prompt ->
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = Color.White,
                        border = BorderStroke(1.dp, MacaronPalette.LineStrong),
                        modifier = Modifier.tactileClickable(
                            pattern = HapticPattern.SOFT_TAP,
                            pressedScale = 0.95f
                        ) { onPrompt(prompt) }
                    ) {
                        Text(
                            text = prompt,
                            style = MaterialTheme.typography.labelMedium,
                            color = MacaronPalette.Ink2,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)
                        )
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("今日安排 (${todayEvents.size})", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                Text(
                    text = "查看周视图 →",
                    style = MaterialTheme.typography.labelMedium,
                    color = MacaronPalette.Accent,
                    modifier = Modifier.tactileClickable(HapticPattern.SOFT_TAP) { onOpenEventTab() }
                )
            }
            Spacer(Modifier.height(8.dp))
            if (todayEvents.isEmpty()) {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MacaronPalette.Surface),
                    border = BorderStroke(1.dp, MacaronPalette.Line),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "今天还没有日程，问问下方团子或者去日程页添一件吧。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MacaronPalette.Muted,
                        modifier = Modifier.padding(18.dp)
                    )
                }
            } else {
                val eventRowState = rememberLazyListState()
                LazyRowScrollDetent(eventRowState)
                LazyRow(
                    state = eventRowState,
                    flingBehavior = rememberSnapFlingBehavior(eventRowState),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(todayEvents, key = { it.eventId }) { event ->
                        TodayEventCard(event = event, onClick = onOpenEventTab)
                    }
                }
            }
        }

        item {
            RecentFocusCloudCard(
                words = focusWords,
                onPickWord = { word -> onPrompt("聊聊我最近关注的「$word」") }
            )
        }

        item {
            Text("动态流", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
        }

        if (feedEntries.isEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, MacaronPalette.Line),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Mascot(mood = MascotMood.LOVE, size = 44.dp)
                        Text(
                            text = "这里会记录团子帮你的安排、目标跟进进度和早晚回顾。",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MacaronPalette.Muted
                        )
                    }
                }
            }
        } else {
            items(feedEntries, key = { it.id }) { entry ->
                FeedCard(entry = entry, onClick = { onOpenTab(entry.openTab) })
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RecentFocusCloudCard(
    words: List<MobileFocusWord>,
    onPickWord: (String) -> Unit
) {
    val haptics = LocalHaptics.current
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("近期焦点词云", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
            Text(
                text = "截屏/分享攻略自动沉淀",
                style = MaterialTheme.typography.labelMedium,
                color = MacaronPalette.Muted
            )
        }
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MacaronPalette.Surface),
            border = BorderStroke(1.dp, MacaronPalette.Line),
            modifier = Modifier.fillMaxWidth()
        ) {
            if (words.isEmpty()) {
                Text(
                    text = "截图攻略、干货或分享图文拖入侧边后，关键词会自动沉淀在这里。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MacaronPalette.Muted,
                    modifier = Modifier.padding(16.dp)
                )
            } else {
                FlowRow(
                    modifier = Modifier.padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    words.forEachIndexed { idx, item ->
                        val pastel = PastelColors.of(item.word)
                        val bg = if (item.isPinnedGuide) Color(0xFFE0F7FA) else pastel.bg
                        val border = if (item.isPinnedGuide) Color(0xFF0E7490) else pastel.border
                        val fg = if (item.isPinnedGuide) Color(0xFF0B2C31) else pastel.fg
                        val scaleWeight = idx < 3
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = bg,
                            border = BorderStroke(1.dp, border),
                            modifier = Modifier.tactileClickable(HapticPattern.SOFT_TAP) {
                                haptics.play(HapticPattern.TICK)
                                onPickWord(item.word)
                            }
                        ) {
                            Text(
                                text = if (item.isPinnedGuide) "✦ ${item.word}" else item.word,
                                style = if (scaleWeight) MaterialTheme.typography.titleSmall else MaterialTheme.typography.labelMedium,
                                fontWeight = if (scaleWeight) FontWeight.Bold else FontWeight.Medium,
                                color = fg,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun VoiceMorningDigestCard(
    dump: VoiceDumpEntry,
    onIngestSchedule: (Int, ParsedVoiceSchedule) -> Unit,
    onAcknowledge: () -> Unit
) {
    val fmt = remember { SimpleDateFormat("M/d HH:mm", Locale.getDefault()) }
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, MacaronPalette.Line),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "语音整理单 · ${dump.targetDateKey}",
                    style = MaterialTheme.typography.titleMedium,
                    color = MacaronPalette.Accent
                )
                TextButton(onClick = onAcknowledge) { Text("已阅收起", color = MacaronPalette.Muted) }
            }
            if (dump.schedules.isNotEmpty()) {
                dump.schedules.forEachIndexed { idx, s ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("日程：${s.title}", color = MacaronPalette.Ink, fontWeight = FontWeight.SemiBold)
                            Text(fmt.format(Date(s.startAt)), style = MaterialTheme.typography.labelMedium, color = MacaronPalette.Muted)
                        }
                        if (!s.ingested) {
                            Button(
                                onClick = { onIngestSchedule(idx, s) },
                                shape = RoundedCornerShape(999.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
                            ) { Text("入库") }
                        } else {
                            Text("已入库 ✓", color = MacaronPalette.Sage, style = MaterialTheme.typography.labelMedium)
                        }
                    }
                }
            }
            if (dump.todos.isNotEmpty()) {
                Text("待办：${dump.todos.joinToString("；")}", style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Ink2)
            }
            if (dump.ideas.isNotEmpty()) {
                Text("灵感：${dump.ideas.joinToString("；")}", style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Muted)
            }
        }
    }
}

@Composable
private fun ConnectionPill(state: AppUiState, onOpenPairing: () -> Unit) {
    val desktop = state.snapshot.desktopName.ifBlank { state.pairing.desktopName }.ifBlank { "电脑" }
    val (dotColor, label) = when (state.conn) {
        ConnectionStatus.Online -> MacaronPalette.Sage to "已连接「$desktop」"
        ConnectionStatus.Standalone -> MacaronPalette.Accent to "本地独立模式 · 点此可随时配对电脑"
        ConnectionStatus.Offline -> {
            val outboxHint = if (state.outbox.isNotEmpty()) " · ${state.outbox.size} 条待发送" else ""
            MacaronPalette.Muted to "离线$outboxHint"
        }
        ConnectionStatus.Unpaired -> MacaronPalette.Warn to "未配对 · 点此连接电脑"
    }
    val clickableMod = if (state.conn == ConnectionStatus.Standalone || state.conn == ConnectionStatus.Unpaired) {
        Modifier.tactileClickable(HapticPattern.SOFT_TAP) { onOpenPairing() }
    } else {
        Modifier
    }
    Surface(
        shape = RoundedCornerShape(999.dp),
        color = MacaronPalette.Surface,
        border = BorderStroke(1.dp, MacaronPalette.Line),
        modifier = clickableMod
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(dotColor)
            )
            Text(text = label, style = MaterialTheme.typography.labelMedium, color = MacaronPalette.Ink)
        }
    }
}

@Composable
private fun TodayEventCard(event: ScheduleEvent, onClick: () -> Unit) {
    val pastel = PastelColors.of(event.eventId)
    val bg = if (event.hasConflict) MacaronPalette.Surface2 else pastel.bg
    val border = if (event.hasConflict) MacaronPalette.Warn else pastel.border
    val fg = if (event.hasConflict) MacaronPalette.Ink else pastel.fg
    val fmt = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = bg),
        border = BorderStroke(1.dp, border),
        modifier = Modifier
            .width(190.dp)
            .tactileClickable(pattern = HapticPattern.SOFT_TAP, pressedScale = 0.965f) { onClick() }
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                text = "${fmt.format(Date(event.startAt))}–${fmt.format(Date(event.endAt))}",
                style = MaterialTheme.typography.labelMedium,
                color = fg.copy(alpha = 0.85f)
            )
            Text(
                text = event.title,
                style = MaterialTheme.typography.titleMedium,
                color = fg,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            if (!event.location.isNullOrBlank()) {
                Text(
                    text = event.location,
                    style = MaterialTheme.typography.labelMedium,
                    color = fg.copy(alpha = 0.75f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            if (event.hasConflict) {
                Text(
                    text = "时间重叠",
                    style = MaterialTheme.typography.labelMedium,
                    color = MacaronPalette.Warn,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}

@Composable
private fun FeedCard(entry: FeedEntry, onClick: () -> Unit) {
    val fmt = remember { SimpleDateFormat("MM/dd HH:mm", Locale.getDefault()) }
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, MacaronPalette.Line),
        modifier = Modifier
            .fillMaxWidth()
            .tactileClickable(pattern = HapticPattern.SOFT_TAP, pressedScale = 0.98f) { onClick() }
    ) {
        Column(modifier = Modifier.padding(15.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = entry.badgeColor,
                    border = BorderStroke(1.dp, MacaronPalette.Line)
                ) {
                    Text(
                        text = entry.badge,
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Ink,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                    )
                }
                Text(
                    text = fmt.format(Date(entry.at)),
                    style = MaterialTheme.typography.labelMedium,
                    color = MacaronPalette.Muted
                )
            }
            Text(text = entry.title, style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
            Text(
                text = entry.body,
                style = MaterialTheme.typography.bodyMedium,
                color = MacaronPalette.Ink2,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

private fun buildFeedEntries(state: AppUiState): List<FeedEntry> {
    val entries = mutableListOf<FeedEntry>()
    for (msg in state.snapshot.messages) {
        if (msg.role != "assistant") continue
        val isCare = msg.content.contains("今日计划") || msg.content.contains("晚间回顾") || msg.content.contains("每周回顾")
        when {
            msg.relatedGoalId != null -> entries.add(
                FeedEntry(
                    id = "msg_${msg.messageId}",
                    badge = "目标汇报",
                    badgeColor = MacaronPalette.Peach,
                    title = "目标跟进消息",
                    body = msg.content,
                    at = msg.createdAt,
                    openTab = 3
                )
            )
            msg.relatedEventId != null -> entries.add(
                FeedEntry(
                    id = "msg_${msg.messageId}",
                    badge = "日程变动",
                    badgeColor = MacaronPalette.Mint,
                    title = "日程已更新",
                    body = msg.content,
                    at = msg.createdAt,
                    openTab = 2
                )
            )
            isCare -> entries.add(
                FeedEntry(
                    id = "msg_${msg.messageId}",
                    badge = "日常回顾",
                    badgeColor = MacaronPalette.Lav.copy(alpha = 0.45f),
                    title = "团子的贴心回顾",
                    body = msg.content,
                    at = msg.createdAt,
                    openTab = 1
                )
            )
        }
    }
    for (goal in state.snapshot.goals) {
        val latest = goal.checkpoints.lastOrNull() ?: continue
        entries.add(
            FeedEntry(
                id = "cp_${goal.goalId}_${latest.at}",
                badge = "进度 ${latest.progress}%",
                badgeColor = MacaronPalette.Butter,
                title = goal.title,
                body = latest.summary,
                at = latest.at,
                openTab = 3
            )
        )
    }
    return entries.sortedByDescending { it.at }.take(25)
}
