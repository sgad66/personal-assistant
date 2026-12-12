package com.personalassistant.mobile.capture

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.CacheStore
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.theme.MacaronPalette
import com.personalassistant.mobile.ui.theme.PaMobileTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ShareIngestActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val sharedText = intent?.getStringExtra(Intent.EXTRA_TEXT)
        val sharedUri: Uri? = intent?.data ?: if (Build.VERSION.SDK_INT >= 33) {
            intent?.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(Intent.EXTRA_STREAM)
        }

        if (sharedText.isNullOrBlank() && sharedUri == null) {
            finish()
            return
        }

        val haptics = AndroidHapticEngine(this) { true }

        setContent {
            PaMobileTheme {
                var analyzing by remember { mutableStateOf(true) }
                var candidate by remember { mutableStateOf<ParsedScheduleCandidate?>(null) }
                var knowledge by remember { mutableStateOf<FocusKnowledgeItem?>(null) }
                var doneText by remember { mutableStateOf<String?>(null) }

                LaunchedEffect(Unit) {
                    val extracted = withContext(Dispatchers.IO) {
                        when {
                            !sharedText.isNullOrBlank() -> sharedText
                            sharedUri != null -> OnDeviceOcr.extractText(applicationContext, sharedUri)
                            else -> ""
                        }
                    }
                    val existing = CacheStore(applicationContext).loadSnapshot().events
                    val classified = if (extracted.isNotBlank()) {
                        CaptureContentClassifier.classify(extracted, existing)
                    } else {
                        null
                    }
                    if (classified != null && intent?.action == Intent.ACTION_SEND &&
                        Settings.canDrawOverlays(applicationContext)
                    ) {
                        FloatingCapsuleManager.showScreenshotRadar(applicationContext, sharedUri, classified)
                        finish()
                        return@LaunchedEffect
                    }
                    candidate = classified?.schedule
                    knowledge = classified?.knowledge
                    analyzing = false
                }

                LaunchedEffect(doneText) {
                    if (doneText != null) {
                        delay(850L)
                        finish()
                    }
                }

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(16.dp),
                    contentAlignment = Alignment.BottomCenter
                ) {
                    Surface(
                        shape = RoundedCornerShape(26.dp),
                        color = MacaronPalette.Paper,
                        border = BorderStroke(1.5.dp, MacaronPalette.LineStrong),
                        shadowElevation = 14.dp,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            when {
                                doneText != null -> {
                                    Text(
                                        doneText!!,
                                        style = MaterialTheme.typography.titleMedium,
                                        color = MacaronPalette.Sage,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                                analyzing -> {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        CircularProgressIndicator(color = MacaronPalette.Accent, strokeWidth = 2.dp)
                                        Text("正在本地识别内容…", color = MacaronPalette.Ink)
                                    }
                                }
                                candidate != null -> {
                                    val c = candidate!!
                                    val fmt = SimpleDateFormat("M月d日 HH:mm", Locale.getDefault())
                                    Text(
                                        "识别到新日程 · 点一下入库？",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MacaronPalette.Accent,
                                        fontWeight = FontWeight.Bold
                                    )
                                    Text(c.title, style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                                    Text(
                                        if (c.isDeadlineOnly) "截止 ${fmt.format(Date(c.endAt))}"
                                        else "${fmt.format(Date(c.startAt))} 至 ${fmt.format(Date(c.endAt))}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MacaronPalette.Ink2
                                    )
                                    listOfNotNull(c.location, c.conflictHint).forEach { detail ->
                                        Text(detail, color = MacaronPalette.Ink2)
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        OutlinedButton(
                                            onClick = { finish() },
                                            shape = RoundedCornerShape(999.dp),
                                            modifier = Modifier.weight(1f)
                                        ) { Text("忽略") }
                                        Button(
                                            onClick = {
                                                IngestHelper.persistCandidateAndSyncAsync(applicationContext, c)
                                                haptics.play(HapticPattern.TASK_COMPLETE)
                                                doneText = "已入库并设好提醒 ✓"
                                            },
                                            shape = RoundedCornerShape(999.dp),
                                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                                            modifier = Modifier.weight(1.3f)
                                        ) { Text("1秒入库") }
                                    }
                                }
                                knowledge != null -> {
                                    val k = knowledge!!
                                    Text(
                                        "攻略/图文 · 加入「近期焦点」词云？",
                                        style = MaterialTheme.typography.titleMedium,
                                        color = MacaronPalette.Ink
                                    )
                                    Text(
                                        "【${k.sourceTag}】${k.title} · 关键词：${k.keywords.joinToString(" / ")}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MacaronPalette.Accent
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        OutlinedButton(
                                            onClick = { finish() },
                                            shape = RoundedCornerShape(999.dp),
                                            modifier = Modifier.weight(1f)
                                        ) { Text("忽略") }
                                        Button(
                                            onClick = {
                                                IngestHelper.persistFocusKnowledgeAndSyncAsync(applicationContext, k)
                                                haptics.play(HapticPattern.TASK_COMPLETE)
                                                doneText = "已沉淀进「近期焦点」词云 ✓"
                                            },
                                            shape = RoundedCornerShape(999.dp),
                                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                                            modifier = Modifier.weight(1.3f)
                                        ) { Text("放入近期焦点") }
                                    }
                                }
                                else -> {
                                    Text("未能从图片中读取文字，请换一张清晰的图片。", color = MacaronPalette.Ink)
                                    OutlinedButton(onClick = { finish() }) { Text("关闭") }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
