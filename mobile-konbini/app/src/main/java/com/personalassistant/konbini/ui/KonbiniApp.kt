package com.personalassistant.konbini.ui

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.speech.RecognizerIntent
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.personalassistant.konbini.data.MobileAttachmentPayload
import com.personalassistant.konbini.tactile.KonbiniHaptic
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.ui.components.KonbiniBackdropCanvas
import com.personalassistant.konbini.ui.screens.ArchiveScreen
import com.personalassistant.konbini.ui.screens.CounterScreen
import com.personalassistant.konbini.ui.screens.SyncConsoleScreen
import com.personalassistant.konbini.ui.theme.KonbiniColors
import com.personalassistant.konbini.ui.theme.pixelBevel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.util.Locale

@Composable
fun KonbiniApp(viewModel: KonbiniViewModel) {
    val state by viewModel.uiState.collectAsState()
    val feedback = LocalKonbiniFeedback.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val qrLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents
        if (!raw.isNullOrBlank()) {
            viewModel.pairWithQr(raw)
        }
    }

    val imageLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val payload = encodeImageAttachment(context, uri)
                if (payload != null) {
                    viewModel.setPendingImage(payload)
                    feedback.keyClick()
                } else {
                    feedback.haptic(KonbiniHaptic.WARNING)
                }
            }
        }
    }

    val voiceLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == Activity.RESULT_OK) {
            val spoken = res.data
                ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                ?.firstOrNull()
            if (!spoken.isNullOrBlank()) {
                viewModel.appendVoiceText(spoken)
                feedback.keyClick()
            }
        }
    }

    fun launchQrScanner() {
        val opts = ScanOptions().apply {
            setCaptureActivity(QrScanActivity::class.java)
            setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            setPrompt("对准电脑端「手机互通」二维码")
            setBeepEnabled(false)
            setOrientationLocked(true)
        }
        qrLauncher.launch(opts)
    }

    fun launchVoiceInput() {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.CHINA.toLanguageTag())
            putExtra(RecognizerIntent.EXTRA_PROMPT, "说出灵感、待办或日程...")
        }
        runCatching { voiceLauncher.launch(intent) }.onFailure {
            feedback.haptic(KonbiniHaptic.WARNING)
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        // Full-bleed animated 16-bit rainy midnight convenience store backdrop
        KonbiniBackdropCanvas(
            weatherMood = state.prefs.weatherMood,
            modifier = Modifier.fillMaxSize()
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
        ) {
            // Compact status notification ribbon when active
            state.statusBanner?.let { msg ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                        .background(KonbiniColors.LcdBg.copy(alpha = 0.96f), RectangleShape)
                        .border(2.dp, KonbiniColors.ShelfWarmGlow, RectangleShape)
                        .padding(horizontal = 10.dp, vertical = 6.dp)
                ) {
                    Text(
                        text = "▸ $msg",
                        color = KonbiniColors.WarmLamp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.sp
                    )
                }
            }

            // Main active counter / archive / sync screen
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(top = 4.dp)
            ) {
                when (state.tab) {
                    KonbiniTab.COUNTER -> CounterScreen(
                        state = state,
                        onDraftChange = viewModel::updateDraft,
                        onCategoryChange = viewModel::selectCategory,
                        onPickImage = { imageLauncher.launch("image/*") },
                        onClearImage = { viewModel.setPendingImage(null) },
                        onVoiceInput = ::launchVoiceInput,
                        onSubmit = viewModel::submitInput,
                        onTearArchive = viewModel::tearArchiveReceipt,
                        onUndoTear = viewModel::undoLastTear,
                        onTagClick = viewModel::openTagFilter,
                        onCycleWeather = viewModel::cycleWeatherMood,
                        onOpenSync = { viewModel.selectTab(KonbiniTab.SYNC) }
                    )

                    KonbiniTab.ARCHIVE -> ArchiveScreen(
                        state = state,
                        onSelectSubTab = viewModel::selectArchiveSubTab,
                        onQueryChange = viewModel::updateArchiveQuery,
                        onReprint = viewModel::reprintReceipt,
                        onDeleteReceipt = viewModel::deleteReceipt,
                        onCreateQuickSchedule = viewModel::createQuickSchedule,
                        onCancelEvent = viewModel::cancelScheduleEvent
                    )

                    KonbiniTab.SYNC -> SyncConsoleScreen(
                        state = state,
                        onScanQr = ::launchQrScanner,
                        onManualPair = viewModel::pairManual,
                        onSyncNow = { viewModel.syncNow(silent = false) },
                        onUnpair = viewModel::unpair,
                        onToggleHaptics = viewModel::toggleHaptics,
                        onToggleSound = viewModel::toggleSound,
                        onSelectWeatherMood = viewModel::setWeatherMood
                    )
                }
            }

            Spacer(Modifier.height(6.dp))

            // Chunky retro cash-register bottom navigation bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 6.dp)
                    .pixelBevel(background = KonbiniColors.RegisterDark, borderWidth = 2.dp)
                    .padding(5.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                KonbiniTab.entries.forEach { tab ->
                    val active = state.tab == tab
                    val badge = when (tab) {
                        KonbiniTab.COUNTER -> state.activeReceipts.size.takeIf { it > 0 }?.toString()
                        KonbiniTab.ARCHIVE -> state.archivedReceipts.size.takeIf { it > 0 }?.toString()
                        KonbiniTab.SYNC -> null
                    }
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .pixelBevel(
                                background = if (active) KonbiniColors.ShelfWarmGlow else KonbiniColors.RegisterFace,
                                highlight = if (active) KonbiniColors.WarmLamp else KonbiniColors.RegisterHighlight,
                                borderWidth = 1.5.dp
                            )
                            .clickable {
                                feedback.keyClick()
                                viewModel.selectTab(tab)
                            }
                            .padding(vertical = 8.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (tab == KonbiniTab.SYNC) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .background(
                                        if (state.isOnline) KonbiniColors.LedGreen else KonbiniColors.NeonCyan,
                                        RectangleShape
                                    )
                                    .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                            )
                            Spacer(Modifier.width(5.dp))
                        }
                        Text(
                            text = if (badge != null) "${tab.label}·$badge" else tab.label,
                            color = if (active) KonbiniColors.InkCharcoal else KonbiniColors.TextPrimary,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }
    }
}

private suspend fun encodeImageAttachment(context: Context, uri: Uri): MobileAttachmentPayload? =
    withContext(Dispatchers.IO) {
        runCatching {
            val rawBytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                ?: return@withContext null
            val bitmap = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size)
                ?: return@withContext null
            val maxSide = 1024
            val scaled = if (bitmap.width > maxSide || bitmap.height > maxSide) {
                val ratio = minOf(maxSide.toFloat() / bitmap.width, maxSide.toFloat() / bitmap.height)
                Bitmap.createScaledBitmap(
                    bitmap,
                    (bitmap.width * ratio).toInt().coerceAtLeast(1),
                    (bitmap.height * ratio).toInt().coerceAtLeast(1),
                    true
                )
            } else {
                bitmap
            }
            val out = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 82, out)
            if (scaled !== bitmap) scaled.recycle()
            bitmap.recycle()
            val encoded = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            MobileAttachmentPayload(
                kind = "image",
                mimeType = "image/jpeg",
                fileName = "receipt_${System.currentTimeMillis() % 10000}.jpg",
                base64 = encoded
            )
        }.getOrNull()
    }
