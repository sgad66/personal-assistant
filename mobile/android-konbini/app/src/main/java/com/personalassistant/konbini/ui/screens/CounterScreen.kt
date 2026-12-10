package com.personalassistant.konbini.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.personalassistant.konbini.data.ReceiptCategory
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.ui.KonbiniUiState
import com.personalassistant.konbini.ui.components.PrinterHeadBezel
import com.personalassistant.konbini.ui.components.RegisterInputDeck
import com.personalassistant.konbini.ui.components.ThermalReceiptCard
import com.personalassistant.konbini.ui.theme.KonbiniColors
import com.personalassistant.konbini.ui.theme.pixelBevel

@Composable
fun CounterScreen(
    state: KonbiniUiState,
    onDraftChange: (String) -> Unit,
    onCategoryChange: (ReceiptCategory) -> Unit,
    onPickImage: () -> Unit,
    onClearImage: () -> Unit,
    onVoiceInput: () -> Unit,
    onSubmit: () -> Unit,
    onTearArchive: (String) -> Unit,
    onUndoTear: () -> Unit,
    onTagClick: (String) -> Unit,
    onCycleWeather: () -> Unit,
    onOpenSync: () -> Unit,
    modifier: Modifier = Modifier
) {
    val feedback = LocalKonbiniFeedback.current
    val listState = rememberLazyListState()
    val activeReceipts = state.activeReceipts

    LaunchedEffect(activeReceipts.firstOrNull()?.receiptId) {
        if (activeReceipts.isNotEmpty()) {
            listState.animateScrollToItem(0)
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 10.dp)
    ) {
        // 1. Retro printer head & serrated paper exit slot
        PrinterHeadBezel(
            isOnline = state.isOnline,
            desktopName = state.pairing.desktopName,
            isPrinting = state.busy,
            weatherStamp = state.weatherStamp,
            nextSerial = state.prefs.nextSerial,
            pendingCount = state.outboxCount,
            onCycleWeather = onCycleWeather,
            onOpenSync = onOpenSync,
            modifier = Modifier.zIndex(2f)
        )

        // 2. Thermal paper tray emerging right beneath the slot
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            if (activeReceipts.isEmpty() && !state.busy) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 12.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .pixelBevel(
                                background = KonbiniColors.RegisterDark.copy(alpha = 0.86f),
                                borderWidth = 2.dp
                            )
                            .padding(horizontal = 16.dp, vertical = 18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = "★ 出纸口已清空 ★",
                            color = KonbiniColors.WarmLamp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 14.sp
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = "所有小票都已撕下归档。\n在下方输入灵感、待办或日程，嘀一声吐出新小票。",
                            color = KonbiniColors.TextSub,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.5.sp,
                            lineHeight = 18.sp
                        )
                    }
                }
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 0.dp, bottom = 14.dp, start = 6.dp, end = 6.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (state.busy) {
                        item(key = "printing_feed") {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(KonbiniColors.PaperCream, RectangleShape)
                                    .border(1.dp, KonbiniColors.PaperRule, RectangleShape)
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "▪ 热敏头加热中 · 正在接收 AI 回执...",
                                    color = KonbiniColors.InkCharcoal,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.5.sp
                                )
                                Text(
                                    text = "FEED",
                                    color = KonbiniColors.StampCoral,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 10.sp
                                )
                            }
                        }
                    }

                    items(
                        items = activeReceipts,
                        key = { it.receiptId }
                    ) { receipt ->
                        ThermalReceiptCard(
                            receipt = receipt,
                            animatePrint = receipt.receiptId == state.animatingReceiptId,
                            tearable = true,
                            canScrollList = listState.canScrollForward || listState.canScrollBackward,
                            onTearArchive = { onTearArchive(receipt.receiptId) },
                            onTagClick = onTagClick
                        )
                    }
                }
            }
        }

        // Undo tear notification ribbon
        if (state.lastTornReceiptId != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp)
                    .background(KonbiniColors.LcdBg, RectangleShape)
                    .border(2.dp, KonbiniColors.ShelfWarmGlow, RectangleShape)
                    .padding(horizontal = 10.dp, vertical = 7.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "✂ 已撕下小票并归档至「票据箱」",
                    color = KonbiniColors.WarmLamp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp
                )
                Text(
                    text = "撤销",
                    color = Color.White,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 11.sp,
                    modifier = Modifier
                        .background(KonbiniColors.StampCoral, RectangleShape)
                        .clickable {
                            feedback.keyClick()
                            onUndoTear()
                        }
                        .padding(horizontal = 8.dp, vertical = 3.dp)
                )
            }
        }

        // 3. Bottom retro cash register input console
        RegisterInputDeck(
            draft = state.draft,
            selectedCategory = state.selectedCategory,
            busy = state.busy,
            scanFlashSignal = state.scanFlashSignal,
            pendingImageLabel = state.pendingImage?.fileName,
            onDraftChange = onDraftChange,
            onCategoryChange = onCategoryChange,
            onPickImage = onPickImage,
            onClearImage = onClearImage,
            onVoiceInput = onVoiceInput,
            onSubmit = onSubmit
        )
    }
}
