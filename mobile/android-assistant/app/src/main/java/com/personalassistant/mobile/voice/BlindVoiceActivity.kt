package com.personalassistant.mobile.voice

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.personalassistant.mobile.data.CacheStore
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.theme.MacaronPalette
import com.personalassistant.mobile.ui.theme.PaMobileTheme
import kotlinx.coroutines.delay

class BlindVoiceActivity : ComponentActivity() {
    private var speechRecognizer: SpeechRecognizer? = null
    private lateinit var haptics: AndroidHapticEngine

    private var partialState = mutableStateOf("")
    private var listeningState = mutableStateOf(false)
    private var fallbackManualState = mutableStateOf(false)
    private var doneBannerState = mutableStateOf<String?>(null)

    private val audioPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) startListening() else fallbackManualState.value = true
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        haptics = AndroidHapticEngine(this) { true }

        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (granted && SpeechRecognizer.isRecognitionAvailable(this)) {
            startListening()
        } else if (!granted) {
            audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
        } else {
            fallbackManualState.value = true
        }

        setContent {
            PaMobileTheme {
                val partial by partialState
                val listening by listeningState
                val manual by fallbackManualState
                val doneBanner by doneBannerState
                var typedDraft by remember { mutableStateOf("") }

                DisposableEffect(Unit) {
                    onDispose {
                        runCatching { speechRecognizer?.destroy() }
                        speechRecognizer = null
                    }
                }

                LaunchedEffect(doneBanner) {
                    if (doneBanner != null) {
                        delay(800L)
                        finish()
                    }
                }

                val pulse by rememberInfiniteTransition(label = "blindPulse").animateFloat(
                    initialValue = 0.96f,
                    targetValue = 1.12f,
                    animationSpec = infiniteRepeatable(
                        animation = tween(900),
                        repeatMode = RepeatMode.Reverse
                    ),
                    label = "pulseScale"
                )

                // Dark dimmed eyes-free night palette so bedside usage has zero glare
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Color(0xD9121116))
                        .clickable {
                            if (listening) {
                                stopAndCommit()
                            } else if (!manual && doneBanner == null) {
                                finish()
                            }
                        }
                        .padding(24.dp),
                    contentAlignment = Alignment.BottomCenter
                ) {
                    Surface(
                        shape = RoundedCornerShape(30.dp),
                        color = Color(0xFF1D1B22),
                        border = BorderStroke(1.2.dp, Color(0x33FFDFB8)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(enabled = false) {}
                    ) {
                        Column(
                            modifier = Modifier.padding(24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(14.dp)
                        ) {
                            when {
                                doneBanner != null -> {
                                    Text(
                                        doneBanner!!,
                                        style = MaterialTheme.typography.titleLarge,
                                        color = Color(0xFF9DE3C7),
                                        textAlign = TextAlign.Center
                                    )
                                }
                                manual -> {
                                    Text(
                                        "盲操语音倾倒",
                                        style = MaterialTheme.typography.titleMedium,
                                        color = Color(0xFFF6F2EA)
                                    )
                                    Text(
                                        "口述或输入凌乱念头，明早帮你拆成日程 + 待办 + 灵感",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = Color(0xFFA8A1B0),
                                        textAlign = TextAlign.Center
                                    )
                                    OutlinedTextField(
                                        value = typedDraft,
                                        onValueChange = { typedDraft = it },
                                        placeholder = { Text("例如：明天三点见林总，还有记得买牛奶，突然想到可以把卡片做暗房") },
                                        colors = OutlinedTextFieldDefaults.colors(
                                            focusedTextColor = Color(0xFFF6F2EA),
                                            unfocusedTextColor = Color(0xFFF6F2EA)
                                        ),
                                        maxLines = 4,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        OutlinedButton(
                                            onClick = { finish() },
                                            shape = RoundedCornerShape(999.dp),
                                            modifier = Modifier.weight(1f)
                                        ) { Text("取消", color = Color(0xFFD0C9D8)) }
                                        Button(
                                            onClick = { commitDump(typedDraft) },
                                            enabled = typedDraft.isNotBlank(),
                                            shape = RoundedCornerShape(999.dp),
                                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                                            modifier = Modifier.weight(1.3f)
                                        ) { Text("说完即走") }
                                    }
                                }
                                else -> {
                                    Text(
                                        if (listening) "正在倾听 · 说完点一下即可离开" else "准备就绪…",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = Color(0xFFFFD399)
                                    )
                                    Text(
                                        text = partial.ifBlank { "直接把脑海里杂乱的安排、待办或灵感念出来…" },
                                        style = MaterialTheme.typography.bodyLarge,
                                        color = Color(0xFFF6F2EA),
                                        textAlign = TextAlign.Center
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Box(
                                        modifier = Modifier
                                            .size(84.dp)
                                            .graphicsLayer {
                                                val s = if (listening) pulse else 1f
                                                scaleX = s
                                                scaleY = s
                                            }
                                            .clip(CircleShape)
                                            .background(MacaronPalette.Accent)
                                            .clickable { stopAndCommit() },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            Icons.Rounded.Mic,
                                            contentDescription = "完成说话",
                                            tint = Color.White,
                                            modifier = Modifier.size(34.dp)
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                        OutlinedButton(
                                            onClick = {
                                                runCatching { speechRecognizer?.cancel() }
                                                listeningState.value = false
                                                fallbackManualState.value = true
                                            },
                                            shape = RoundedCornerShape(999.dp)
                                        ) { Text("改用文字", color = Color(0xFFD0C9D8)) }
                                        Button(
                                            onClick = { stopAndCommit() },
                                            shape = RoundedCornerShape(999.dp),
                                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Sage)
                                        ) { Text("说完即走") }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun startListening() {
        runCatching {
            val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
            speechRecognizer = recognizer
            recognizer.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    listeningState.value = true
                    haptics.play(HapticPattern.VOICE_START)
                }

                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit

                override fun onEndOfSpeech() {
                    listeningState.value = false
                    haptics.play(HapticPattern.VOICE_STOP)
                }

                override fun onError(error: Int) {
                    listeningState.value = false
                    if (partialState.value.isNotBlank()) {
                        commitDump(partialState.value)
                    } else {
                        fallbackManualState.value = true
                    }
                }

                override fun onResults(results: Bundle?) {
                    listeningState.value = false
                    val spoken = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    val text = spoken?.takeIf { it.isNotBlank() } ?: partialState.value
                    if (text.isNotBlank()) {
                        commitDump(text)
                    } else {
                        fallbackManualState.value = true
                    }
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val chunk = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (!chunk.isNullOrBlank()) partialState.value = chunk
                }

                override fun onEvent(eventType: Int, params: Bundle?) = Unit
            })
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            }
            recognizer.startListening(intent)
        }.onFailure {
            fallbackManualState.value = true
        }
    }

    private fun stopAndCommit() {
        runCatching { speechRecognizer?.stopListening() }
        haptics.play(HapticPattern.VOICE_STOP)
        val text = partialState.value.trim()
        if (text.isNotBlank()) {
            commitDump(text)
        } else {
            fallbackManualState.value = true
        }
    }

    private fun commitDump(raw: String) {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return
        val existing = CacheStore(applicationContext).loadSnapshot().events
        val entry = VoiceDumpDecomposer.decompose(trimmed, existing)
        VoiceDumpStore(applicationContext).add(entry)
        haptics.play(HapticPattern.TASK_COMPLETE)
        doneBannerState.value = buildString {
            append("已收好：")
            append("${entry.schedules.size} 日程 · ${entry.todos.size} 待办 · ${entry.ideas.size} 灵感 ✓")
        }
    }
}
