package com.personalassistant.mobile.ui

import android.content.Intent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.reminder.DeadlineReminderCalculator
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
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
    pocketNotes: @Composable () -> Unit,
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
    val nextFocusTitle = remember(todayEvents, now) {
        todayEvents.firstOrNull { now in it.startAt until it.endAt || it.startAt >= now }?.title
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 14.dp, bottom = 104.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            InteractiveDangoHeader(
                dateLabel = SimpleDateFormat("M月d日 EEEE", Locale.CHINA).format(Date(now)),
                greeting = "${greeting}呀",
                baseMood = mood,
                focusTitle = nextFocusTitle,
                todayCount = todayEvents.size,
                onOpenChat = { onOpenTab(1) }
            )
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

        for (module in Appearance.order) {
            if (module in Appearance.hidden) continue
            when (module) {
                "notes" -> {
                    item(key = "pocket-notes") { Box(Modifier.guide("notes")) { pocketNotes() } }
                }
                "calendar" -> {
                    item(key = "calendar") {
                        Row(
                            modifier = Modifier.fillMaxWidth().guide("calendar"),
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
                }
                "cloud" -> {
                    item(key = "cloud") {
                        RecentFocusCloudCard(
                            words = focusWords,
                            onPickWord = { word -> onPrompt("聊聊我最近关注的「$word」") }
                        )
                    }
                }
                "feed" -> {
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
        }
    }
}

@Composable
private fun InteractiveDangoHeader(
    dateLabel: String,
    greeting: String,
    baseMood: MascotMood,
    focusTitle: String?,
    todayCount: Int,
    onOpenChat: () -> Unit
) {
    val haptics = LocalHaptics.current
    val scope = rememberCoroutineScope()
    var overrideMood by remember { mutableStateOf<MascotMood?>(null) }
    var bubbleText by remember { mutableStateOf<String?>(null) }
    var bubbleTick by remember { mutableIntStateOf(0) }
    var comboCount by remember { mutableIntStateOf(0) }
    var lastTapAt by remember { mutableLongStateOf(0L) }
    var lineCursor by remember { mutableIntStateOf(0) }
    var loveCursor by remember { mutableIntStateOf(0) }
    var particleGlyph by remember { mutableStateOf<String?>(null) }
    var particleTick by remember { mutableIntStateOf(0) }

    val scaleAnim = remember { Animatable(1f) }
    val hopAnim = remember { Animatable(0f) }

    LaunchedEffect(overrideMood, bubbleTick) {
        if (overrideMood != null) {
            delay(if (overrideMood == MascotMood.SURPRISED) 4200L else 3600L)
            overrideMood = null
        }
    }
    LaunchedEffect(bubbleTick) {
        if (bubbleText != null) {
            delay(4200L)
            bubbleText = null
        }
    }
    LaunchedEffect(particleTick) {
        if (particleGlyph != null) {
            delay(900L)
            particleGlyph = null
        }
    }

    val effectiveMood = overrideMood ?: baseMood
    val loveLines = remember {
        listOf(
            "嘿嘿，最喜欢被你摸头啦 ♥",
            "贴贴~ 充电满格，随时叫我帮忙 ♥",
            "被摸得脸红啦，今天也会好好陪着你"
        )
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(contentAlignment = Alignment.TopCenter) {
                Mascot(
                    mood = effectiveMood,
                    size = 64.dp,
                    modifier = Modifier
                        .graphicsLayer {
                            scaleX = scaleAnim.value
                            scaleY = 2f - scaleAnim.value
                            translationY = hopAnim.value
                        }
                        .tactileClickable(pattern = HapticPattern.SOFT_TAP, pressedScale = 0.90f) {
                            val now = System.currentTimeMillis()
                            comboCount = if (now - lastTapAt <= 3500L) comboCount + 1 else 1
                            lastTapAt = now

                            when {
                                baseMood == MascotMood.SLEEPY && overrideMood == null -> {
                                    overrideMood = MascotMood.SURPRISED
                                    bubbleText = "唔…被你戳醒啦，夜深了早点休息呀"
                                    particleGlyph = "✦"
                                    haptics.play(HapticPattern.TICK)
                                }
                                comboCount >= 3 -> {
                                    overrideMood = MascotMood.LOVE
                                    bubbleText = loveLines[loveCursor % loveLines.size]
                                    loveCursor += 1
                                    particleGlyph = "♥"
                                    haptics.play(HapticPattern.TASK_COMPLETE)
                                }
                                else -> {
                                    val useThinking = overrideMood == MascotMood.HAPPY
                                    overrideMood = if (useThinking) MascotMood.THINKING else MascotMood.HAPPY
                                    particleGlyph = if (useThinking) "♪" else "✦"
                                    val pool = buildList {
                                        if (!focusTitle.isNullOrBlank()) {
                                            add("别忘了「$focusTitle」，我会提前叫你")
                                        }
                                        if (todayCount == 0) {
                                            add("今天很清爽，摸摸我充个电~")
                                            add("有想做的事，放进下方输入框就行")
                                        } else {
                                            add("今日有 $todayCount 项安排，一项一项来就好")
                                        }
                                        add("我在呢！摸摸头，今天也要顺顺利利")
                                    }
                                    bubbleText = pool[lineCursor % pool.size]
                                    lineCursor += 1
                                }
                            }
                            bubbleTick += 1
                            particleTick += 1

                            scope.launch {
                                scaleAnim.snapTo(1.14f)
                                hopAnim.snapTo(-14f)
                                launch {
                                    scaleAnim.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium))
                                }
                                launch {
                                    hopAnim.animateTo(0f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow))
                                }
                            }
                        }
                )

                if (particleGlyph != null) {
                    Text(
                        text = particleGlyph!!,
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Accent,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.offset { IntOffset(0, -14) }
                    )
                }
            }

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = dateLabel,
                    style = MaterialTheme.typography.labelMedium,
                    color = MacaronPalette.Muted
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = greeting,
                        style = MaterialTheme.typography.headlineMedium,
                        color = MacaronPalette.Ink
                    )
                    Text(
                        text = "点团子互动",
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Muted
                    )
                }
            }
        }

        AnimatedVisibility(
            visible = bubbleText != null,
            enter = fadeIn(tween(180)) + scaleIn(initialScale = 0.94f, animationSpec = tween(180)),
            exit = fadeOut(tween(160)) + scaleOut(targetScale = 0.96f, animationSpec = tween(160))
        ) {
            Surface(
                shape = RoundedCornerShape(999.dp),
                color = MacaronPalette.Surface,
                border = BorderStroke(1.dp, MacaronPalette.LineStrong),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = bubbleText.orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MacaronPalette.Ink2,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(Modifier.width(8.dp))
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = MacaronPalette.Accent.copy(alpha = 0.12f),
                        modifier = Modifier.tactileClickable(HapticPattern.SOFT_TAP) { onOpenChat() }
                    ) {
                        Text(
                            text = "聊聊 →",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = MacaronPalette.Accent,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                }
            }
        }
    }
}

private fun kindDotColor(kind: FocusWordKind): Color = when (kind) {
    FocusWordKind.SCHEDULE -> MacaronPalette.Accent
    FocusWordKind.GOAL -> MacaronPalette.Sage
    FocusWordKind.MEMORY -> MacaronPalette.Warn
    FocusWordKind.CONVERSATION -> MacaronPalette.Muted
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RecentFocusCloudCard(
    words: List<MobileFocusWord>,
    onPickWord: (String) -> Unit
) {
    val haptics = LocalHaptics.current
    var activeKind by remember { mutableStateOf<FocusWordKind?>(null) }
    val availableKinds = remember(words) {
        FocusWordKind.entries.filter { kind -> words.any { it.primaryKind == kind } }
    }
    val effectiveKind = if (activeKind != null && activeKind in availableKinds) activeKind else null
    val filtered = remember(words, effectiveKind) {
        if (effectiveKind == null) words else words.filter { it.primaryKind == effectiveKind }
    }
    val spotlights = remember(filtered) { filtered.take(3) }
    val ribbon = remember(filtered) { filtered.drop(spotlights.size).take(9) }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("近期焦点", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
            Text(
                text = "与电脑端同步提炼",
                style = MaterialTheme.typography.labelMedium,
                color = MacaronPalette.Muted
            )
        }

        if (availableKinds.size >= 2) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = if (effectiveKind == null) MacaronPalette.Ink else MacaronPalette.Surface,
                    border = BorderStroke(1.dp, if (effectiveKind == null) MacaronPalette.Ink else MacaronPalette.Line),
                    modifier = Modifier.tactileClickable(HapticPattern.TICK) { activeKind = null }
                ) {
                    Text(
                        text = "全部",
                        style = MaterialTheme.typography.labelMedium,
                        color = if (effectiveKind == null) Color.White else MacaronPalette.Muted,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)
                    )
                }
                availableKinds.forEach { kind ->
                    val selected = effectiveKind == kind
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = if (selected) MacaronPalette.Surface2 else MacaronPalette.Surface,
                        border = BorderStroke(1.dp, if (selected) MacaronPalette.LineStrong else MacaronPalette.Line),
                        modifier = Modifier.tactileClickable(HapticPattern.TICK) { activeKind = kind }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .clip(CircleShape)
                                    .background(kindDotColor(kind))
                            )
                            Text(
                                text = kind.label,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                color = if (selected) MacaronPalette.Ink else MacaronPalette.Ink2
                            )
                        }
                    }
                }
            }
        }

        Card(
            shape = RoundedCornerShape(18.dp),
            colors = CardDefaults.cardColors(containerColor = MacaronPalette.Surface.copy(alpha = 0.85f)),
            border = BorderStroke(1.dp, MacaronPalette.Line),
            modifier = Modifier.fillMaxWidth()
        ) {
            if (filtered.isEmpty()) {
                Text(
                    text = "截图攻略、日程或日常对话达到 3 个关键词后，这里将整理成你的焦点看板。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MacaronPalette.Muted,
                    modifier = Modifier.padding(16.dp)
                )
            } else {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (spotlights.isNotEmpty()) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            spotlights.forEach { item ->
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    colors = CardDefaults.cardColors(containerColor = MacaronPalette.Surface),
                                    border = BorderStroke(1.dp, MacaronPalette.Line),
                                    modifier = Modifier
                                        .weight(1f)
                                        .tactileClickable(HapticPattern.SOFT_TAP, pressedScale = 0.96f) {
                                            haptics.play(HapticPattern.TICK)
                                            onPickWord(item.word)
                                        }
                                ) {
                                    Column(
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
                                        verticalArrangement = Arrangement.spacedBy(5.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(6.dp)
                                                        .clip(CircleShape)
                                                        .background(kindDotColor(item.primaryKind))
                                                )
                                                Text(
                                                    text = item.primaryKind.label,
                                                    style = MaterialTheme.typography.labelMedium,
                                                    color = MacaronPalette.Muted
                                                )
                                            }
                                            Text(
                                                text = "×${item.count}",
                                                style = MaterialTheme.typography.labelMedium,
                                                color = MacaronPalette.Muted
                                            )
                                        }
                                        Text(
                                            text = item.word,
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.SemiBold,
                                            color = MacaronPalette.Ink,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (ribbon.isNotEmpty()) {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(7.dp),
                            verticalArrangement = Arrangement.spacedBy(7.dp)
                        ) {
                            ribbon.forEach { item ->
                                Surface(
                                    shape = RoundedCornerShape(999.dp),
                                    color = MacaronPalette.Surface,
                                    border = BorderStroke(1.dp, MacaronPalette.Line),
                                    modifier = Modifier.tactileClickable(HapticPattern.SOFT_TAP, pressedScale = 0.96f) {
                                        haptics.play(HapticPattern.TICK)
                                        onPickWord(item.word)
                                    }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(5.dp)
                                                .clip(CircleShape)
                                                .background(kindDotColor(item.primaryKind))
                                        )
                                        Text(
                                            text = item.word,
                                            style = MaterialTheme.typography.labelMedium,
                                            color = MacaronPalette.Ink2
                                        )
                                        if (item.count > 1) {
                                            Text(
                                                text = "×${item.count}",
                                                style = MaterialTheme.typography.labelMedium,
                                                color = MacaronPalette.Muted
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
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (event.isDeadlineOnly) {
                        val dl = event.deadlineAt ?: event.endAt
                        "截止 ${fmt.format(Date(dl))}"
                    } else {
                        "${fmt.format(Date(event.startAt))}–${fmt.format(Date(event.endAt))}"
                    },
                    style = MaterialTheme.typography.labelMedium,
                    color = fg.copy(alpha = 0.85f)
                )
                if (event.isDeadlineOnly) {
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = MacaronPalette.Accent.copy(alpha = 0.14f)
                    ) {
                        Text(
                            text = "DDL",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = MacaronPalette.Accent,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 1.dp)
                        )
                    }
                } else if (!event.note.isNullOrBlank()) {
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = Color.White.copy(alpha = 0.72f)
                    ) {
                        Text(
                            text = "详情",
                            style = MaterialTheme.typography.labelMedium,
                            color = MacaronPalette.Ink2,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 1.dp)
                        )
                    }
                }
            }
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
