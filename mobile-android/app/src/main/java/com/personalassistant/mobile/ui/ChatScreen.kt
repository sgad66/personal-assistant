package com.personalassistant.mobile.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.data.ConflictItemDto
import com.personalassistant.mobile.data.ConversationMessageDto
import com.personalassistant.mobile.data.ConversationTurn
import com.personalassistant.mobile.data.ParsePreview
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.haptics.LocalHaptics
import com.personalassistant.mobile.ui.haptics.tactileClickable
import com.personalassistant.mobile.ui.theme.MacaronPalette
import com.personalassistant.mobile.web.WebRules
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun ChatScreen(
    state: AppUiState,
    onResolve: (kind: String, selectedIndexes: List<Int>, choice: String?) -> Unit,
    onDeleteMessage: (String) -> Unit
) {
    val messages = state.snapshot.messages
    val haptics = LocalHaptics.current
    val listState = rememberLazyListState()
    var deleteCandidate by remember { mutableStateOf<ConversationMessageDto?>(null) }

    LaunchedEffect(messages.size, state.sending, state.conversationState) {
        val total = messages.size + (if (state.outbox.isNotEmpty()) state.outbox.size else 0)
        if (total > 0) {
            listState.animateScrollToItem(total)
        }
    }

    if (deleteCandidate != null) {
        AlertDialog(
            onDismissRequest = { deleteCandidate = null },
            title = { Text("删除这条消息？") },
            text = { Text("删除后电脑端与手机端会同步移除。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        val id = deleteCandidate?.messageId
                        deleteCandidate = null
                        if (id != null) {
                            haptics.play(HapticPattern.WARNING)
                            onDeleteMessage(id)
                        }
                    }
                ) {
                    Text("确认删除", color = MacaronPalette.Danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteCandidate = null }) {
                    Text("取消")
                }
            }
        )
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column {
                Text("和团子聊聊", style = MaterialTheme.typography.titleLarge, color = MacaronPalette.Ink)
                Text(
                    text = if (state.sending) "团子正在认真整理…" else "长按消息可删除",
                    style = MaterialTheme.typography.labelMedium,
                    color = MacaronPalette.Muted
                )
            }
            Mascot(
                mood = if (state.sending) MascotMood.THINKING else MascotMood.HAPPY,
                size = 42.dp
            )
        }

        if (messages.isEmpty() && state.outbox.isEmpty() && !state.sending) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Mascot(mood = MascotMood.HAPPY, size = 88.dp)
                    Text("今天想安排什么？", style = MaterialTheme.typography.titleLarge, color = MacaronPalette.Ink)
                    Text(
                        text = "打字、按住麦克风说话，或发一张通知截图，团子帮你解析日程。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MacaronPalette.Muted
                    )
                }
            }
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 104.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                items(messages, key = { it.messageId }) { msg ->
                    ChatBubble(
                        message = msg,
                        onLongClick = {
                            haptics.play(HapticPattern.WARNING)
                            deleteCandidate = msg
                        }
                    )
                }

                items(state.outbox, key = { it.clientMessageId }) { item ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        Surface(
                            shape = RoundedCornerShape(18.dp),
                            color = MacaronPalette.Pink.copy(alpha = 0.7f),
                            modifier = Modifier.widthIn(max = 280.dp)
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text(item.text, color = MacaronPalette.Ink)
                                Text(
                                    "等待连上电脑后发送…",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MacaronPalette.Muted
                                )
                            }
                        }
                    }
                }

                if (state.sending) {
                    item(key = "typing") {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Mascot(mood = MascotMood.THINKING, size = 34.dp)
                            Surface(
                                shape = RoundedCornerShape(18.dp),
                                color = Color.White,
                                border = BorderStroke(1.2.dp, MacaronPalette.Line)
                            ) {
                                Text(
                                    "正在思考中…",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MacaronPalette.Muted,
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                                )
                            }
                        }
                    }
                }

                val turn = state.lastTurn
                if (turn != null) {
                    item(key = "approval_${turn.assistantMessage.messageId}_${turn.state}") {
                        ApprovalCard(turn = turn, busy = state.sending, onResolve = onResolve)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
private fun ChatBubble(
    message: ConversationMessageDto,
    onLongClick: () -> Unit
) {
    val isUser = message.role == "user"
    val fmt = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }
    val context = LocalContext.current
    val haptics = LocalHaptics.current
    val urls = remember(message.content) { WebRules.extractHttpUrls(message.content) }

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start,
        verticalAlignment = Alignment.Top
    ) {
        if (!isUser) {
            Mascot(
                mood = if (message.status == "failed") MascotMood.SURPRISED else MascotMood.HAPPY,
                size = 34.dp,
                modifier = Modifier.padding(top = 2.dp, end = 8.dp)
            )
        }
        Column(horizontalAlignment = if (isUser) Alignment.End else Alignment.Start) {
            Box(
                modifier = Modifier
                    .widthIn(max = 286.dp)
                    .background(
                        brush = if (isUser) {
                            Brush.linearGradient(listOf(MacaronPalette.Accent, MacaronPalette.PeachDeep))
                        } else {
                            Brush.linearGradient(listOf(Color.White, Color.White))
                        },
                        shape = RoundedCornerShape(
                            topStart = if (isUser) 20.dp else 6.dp,
                            topEnd = if (isUser) 6.dp else 20.dp,
                            bottomStart = 20.dp,
                            bottomEnd = 20.dp
                        )
                    )
                    .combinedClickable(onClick = {}, onLongClick = onLongClick)
                    .padding(horizontal = 14.dp, vertical = 10.dp)
            ) {
                Text(
                    text = message.content,
                    color = if (isUser) Color.White else MacaronPalette.Ink,
                    style = MaterialTheme.typography.bodyLarge
                )
            }
            if (urls.isNotEmpty()) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.padding(top = 6.dp)
                ) {
                    urls.take(4).forEach { url ->
                        val host = remember(url) {
                            try {
                                Uri.parse(url).host?.removePrefix("www.").orEmpty().ifBlank { "网页" }
                            } catch (_: Exception) {
                                "网页"
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MacaronPalette.Sky.copy(alpha = 0.72f),
                            border = BorderStroke(1.dp, MacaronPalette.Line),
                            modifier = Modifier.tactileClickable(HapticPattern.SOFT_TAP, pressedScale = 0.94f) {
                                try {
                                    context.startActivity(
                                        Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                        }
                                    )
                                } catch (_: Exception) {
                                    haptics.play(HapticPattern.WARNING)
                                }
                            }
                        ) {
                            Text(
                                text = "打开网页 · $host",
                                style = MaterialTheme.typography.labelMedium,
                                color = MacaronPalette.Ink,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                            )
                        }
                    }
                }
            }
            Text(
                text = fmt.format(Date(message.createdAt)),
                style = MaterialTheme.typography.labelMedium,
                color = MacaronPalette.Muted,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
            )
        }
    }
}

@Composable
private fun ApprovalCard(
    turn: ConversationTurn,
    busy: Boolean,
    onResolve: (kind: String, selectedIndexes: List<Int>, choice: String?) -> Unit
) {
    val haptics = LocalHaptics.current
    when (turn.state) {
        "clarifying" -> {
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MacaronPalette.Butter.copy(alpha = 0.55f)),
                border = BorderStroke(1.5.dp, MacaronPalette.Warn.copy(alpha = 0.45f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("还差一点信息", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    Text(
                        "直接在下方输入补充时间或标题，团子会合并到这件事里。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MacaronPalette.Ink2
                    )
                }
            }
        }
        "duplicate" -> {
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MacaronPalette.Sky.copy(alpha = 0.45f)),
                border = BorderStroke(1.5.dp, MacaronPalette.Line),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("这件事已经存在", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    Text(
                        "没有重复写入，如果要调整可以直接告诉团子新的时间。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MacaronPalette.Ink2
                    )
                }
            }
        }
        "confirming" -> {
            val preview = turn.parsePreview ?: return
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.LineStrong),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("我理解的是这样", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    PreviewSummary(preview)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onResolve("reparse", emptyList(), null)
                            },
                            enabled = !busy,
                            shape = RoundedCornerShape(999.dp)
                        ) { Text("重新描述") }
                        Button(
                            onClick = {
                                haptics.play(HapticPattern.TASK_COMPLETE)
                                onResolve("confirm_understanding", emptyList(), null)
                            },
                            enabled = !busy,
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
                        ) { Text("确认安排") }
                    }
                }
            }
        }
        "candidate_select" -> {
            val candidates = turn.candidates ?: return
            if (candidates.isEmpty()) return
            val selected = remember(candidates) {
                mutableStateListOf<Int>().apply { addAll(candidates.indices) }
            }
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MacaronPalette.LineStrong),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("识别到 ${candidates.size} 项安排", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    candidates.forEachIndexed { idx, candidate ->
                        val checked = selected.contains(idx)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = checked,
                                onCheckedChange = { ok ->
                                    haptics.play(HapticPattern.TICK)
                                    if (ok && !selected.contains(idx)) selected.add(idx)
                                    if (!ok) selected.remove(idx)
                                }
                            )
                            Column {
                                Text(candidate.title ?: "未命名事项", fontWeight = FontWeight.SemiBold, color = MacaronPalette.Ink)
                                Text(formatPreviewTime(candidate), style = MaterialTheme.typography.labelMedium, color = MacaronPalette.Muted)
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onResolve("reject_candidates", emptyList(), null)
                            },
                            enabled = !busy,
                            shape = RoundedCornerShape(999.dp)
                        ) { Text("全部放弃") }
                        Button(
                            onClick = {
                                haptics.play(HapticPattern.TASK_COMPLETE)
                                onResolve("confirm_candidates", selected.sorted(), null)
                            },
                            enabled = !busy && selected.isNotEmpty(),
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
                        ) { Text("写入 ${selected.size} 项") }
                    }
                }
            }
        }
        "conflict" -> {
            val conflicts = turn.conflicts ?: return
            if (conflicts.isEmpty()) return
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFFF8E8)),
                border = BorderStroke(1.5.dp, MacaronPalette.Warn.copy(alpha = 0.55f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("这个时间和已有安排重叠", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                    conflicts.forEach { c -> ConflictRow(c) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onResolve("conflict_decision", emptyList(), "reschedule")
                            },
                            enabled = !busy,
                            shape = RoundedCornerShape(999.dp)
                        ) { Text("改时间") }
                        OutlinedButton(
                            onClick = {
                                haptics.play(HapticPattern.SOFT_TAP)
                                onResolve("conflict_decision", emptyList(), "abandon")
                            },
                            enabled = !busy,
                            shape = RoundedCornerShape(999.dp)
                        ) { Text("放弃") }
                        Button(
                            onClick = {
                                haptics.play(HapticPattern.TASK_COMPLETE)
                                onResolve("conflict_decision", emptyList(), "create_anyway")
                            },
                            enabled = !busy,
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent)
                        ) { Text("仍然创建") }
                    }
                }
            }
        }
    }
}

@Composable
private fun PreviewSummary(preview: ParsePreview) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("事项：${preview.title ?: "未命名"}", fontWeight = FontWeight.SemiBold, color = MacaronPalette.Ink)
        Text("时间：${formatPreviewTime(preview)}", style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Ink2)
        if (!preview.location.isNullOrBlank()) {
            Text("地点：${preview.location}", style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Ink2)
        }
    }
}

@Composable
private fun ConflictRow(c: ConflictItemDto) {
    val fmt = remember { SimpleDateFormat("M/d HH:mm", Locale.getDefault()) }
    val endFmt = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }
    Text(
        text = "• ${c.title} (${fmt.format(Date(c.startAt))}–${endFmt.format(Date(c.endAt))})",
        style = MaterialTheme.typography.bodyMedium,
        color = MacaronPalette.Ink2
    )
}

private fun formatPreviewTime(preview: ParsePreview): String {
    val s = preview.startAt ?: return "时间待定"
    val startFmt = SimpleDateFormat("M月d日 HH:mm", Locale.getDefault())
    val endFmt = SimpleDateFormat("HH:mm", Locale.getDefault())
    val end = preview.endAt
    return if (end != null) "${startFmt.format(Date(s))}–${endFmt.format(Date(end))}" else startFmt.format(Date(s))
}
