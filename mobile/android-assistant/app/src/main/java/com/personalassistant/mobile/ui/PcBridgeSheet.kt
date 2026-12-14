package com.personalassistant.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.viewmodel.MainUiState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PcBridgeSheet(
    state: MainUiState,
    onDismiss: () -> Unit,
    onConnect: (String) -> String?,
    onDisconnect: () -> Unit,
    onSyncFromDesktop: () -> Unit,
    onSendChat: (String) -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var codeInput by remember(state.pairCode) { mutableStateOf(state.pairCode) }
    var codeError by remember { mutableStateOf<String?>(null) }
    var chatDraft by remember { mutableStateOf("") }
    val timeFormatter = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = AppColors.BgCanvas
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = "跨网电脑互联",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary
                    )
                    val subtitle = when (state.wanStatus) {
                        WanStatus.CONNECTED -> "已连接${state.wanActiveRelay?.let { " · $it" } ?: ""}（端到端加密）"
                        WanStatus.CONNECTING -> "正在连接跨网中继…"
                        WanStatus.RECONNECTING -> "正在切换/重连中继…"
                        WanStatus.ERROR -> "连接异常"
                        WanStatus.DISABLED -> "无需同一局域网，输入电脑端配对码即可互通"
                    }
                    Text(
                        text = subtitle,
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary
                    )
                }

                val isOnline = state.wanPeers.isNotEmpty()
                Surface(
                    color = if (isOnline) AppColors.SuccessSoft else AppColors.SubtleSurface,
                    shape = RoundedCornerShape(999.dp)
                ) {
                    Text(
                        text = if (isOnline) "电脑在线" else if (state.wanStatus == WanStatus.CONNECTED) "等待电脑" else "未互联",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium,
                        color = if (isOnline) AppColors.Success else AppColors.TextSecondary,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }

            Surface(
                color = AppColors.CardSurface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, AppColors.CardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedTextField(
                        value = codeInput,
                        onValueChange = {
                            codeInput = it
                            codeError = null
                        },
                        singleLine = true,
                        label = { Text("电脑端 6 位配对码或配对链接", fontSize = 12.sp) },
                        placeholder = { Text("例如 PA7829 或 pa-sync://wan?c=...", fontSize = 12.5.sp) },
                        modifier = Modifier.fillMaxWidth()
                    )

                    val displayErr = codeError ?: state.wanError
                    if (displayErr != null) {
                        Text(text = displayErr, fontSize = 11.5.sp, color = Color(0xFFDC2626))
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Button(
                            onClick = { codeError = onConnect(codeInput) },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = AppColors.Primary,
                                contentColor = AppColors.OnPrimary
                            ),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(
                                text = if (state.wanStatus == WanStatus.CONNECTED) "重新配对" else "连接电脑",
                                fontSize = 13.sp
                            )
                        }

                        if (state.wanStatus != WanStatus.DISABLED) {
                            OutlinedButton(
                                onClick = onDisconnect,
                                border = BorderStroke(1.dp, AppColors.CardBorder)
                            ) {
                                Text("断开", fontSize = 13.sp, color = AppColors.TextSecondary)
                            }
                        }

                        OutlinedButton(
                            onClick = onSyncFromDesktop,
                            enabled = state.wanStatus == WanStatus.CONNECTED && !state.pcSyncBusy,
                            border = BorderStroke(1.dp, AppColors.CardBorder)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Refresh,
                                contentDescription = null,
                                modifier = Modifier.size(15.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(if (state.pcSyncBusy) "同步中" else "拉取日程", fontSize = 12.5.sp)
                        }
                    }
                }
            }

            Surface(
                color = AppColors.CardSurface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, AppColors.CardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = "实时加密消息",
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary
                        )
                        Text(
                            text = "${state.wanMessages.size} 条",
                            fontSize = 11.5.sp,
                            color = AppColors.TextSecondary
                        )
                    }

                    if (state.wanMessages.isEmpty()) {
                        Text(
                            text = "在桌面端「设置 → 手机互通 → 跨网互联」打开开关并填入同一配对码，即可跨越蜂窝网与校园/家庭宽带实时互通消息。",
                            fontSize = 12.sp,
                            lineHeight = 17.sp,
                            color = AppColors.TextMuted,
                            modifier = Modifier.padding(vertical = 8.dp)
                        )
                    } else {
                        LazyColumn(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(max = 220.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            items(state.wanMessages, key = { it.msgId }) { msg ->
                                val isSelf = msg.fromRole == "android"
                                Surface(
                                    color = if (isSelf) AppColors.PrimarySoft else AppColors.SubtleSurface,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Text(
                                                text = if (isSelf) "我（手机）" else msg.fromName,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Medium,
                                                color = if (isSelf) AppColors.Primary else AppColors.TextSecondary
                                            )
                                            Text(
                                                text = buildString {
                                                    append(timeFormatter.format(Date(msg.sentAt)))
                                                    if (isSelf) {
                                                        append(if (msg.delivered) " ✓ 已送达" else " · 已发送")
                                                    }
                                                },
                                                fontSize = 10.5.sp,
                                                color = AppColors.TextMuted
                                            )
                                        }
                                        Text(
                                            text = msg.text,
                                            fontSize = 13.sp,
                                            color = AppColors.TextPrimary,
                                            modifier = Modifier.padding(top = 2.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedTextField(
                            value = chatDraft,
                            onValueChange = { chatDraft = it },
                            singleLine = true,
                            placeholder = { Text("给电脑发消息…", fontSize = 12.5.sp) },
                            modifier = Modifier.weight(1f)
                        )
                        val canSend = state.wanStatus == WanStatus.CONNECTED && chatDraft.isNotBlank()
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(42.dp)
                                .clip(CircleShape)
                                .background(if (canSend) AppColors.Primary else AppColors.SubtleSurface)
                                .clickable(enabled = canSend) {
                                    onSendChat(chatDraft)
                                    chatDraft = ""
                                }
                        ) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Rounded.Send,
                                contentDescription = "发送消息",
                                tint = if (canSend) AppColors.OnPrimary else AppColors.TextMuted,
                                modifier = Modifier.size(17.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}
