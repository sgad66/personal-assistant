package com.personalassistant.mobile.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.personalassistant.mobile.data.QrPayload
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.haptics.LocalHaptics
import com.personalassistant.mobile.ui.haptics.tactileScale
import com.personalassistant.mobile.ui.theme.MacaronBackground
import com.personalassistant.mobile.ui.theme.MacaronPalette

private val FieldShape = RoundedCornerShape(14.dp)

@Composable
fun PairingScreen(
    initialError: String? = null,
    onPair: (hosts: List<String>, port: Int, code: String, desktopName: String, onResult: (Result<Unit>) -> Unit) -> Unit,
    onUseStandalone: () -> Unit = {},
    onDismiss: (() -> Unit)? = null
) {
    var hostInput by remember { mutableStateOf("") }
    var portInput by remember { mutableStateOf("38517") }
    var codeInput by remember { mutableStateOf("") }
    var manualOpen by remember { mutableStateOf(false) }
    var connecting by remember { mutableStateOf(false) }
    var errorText by remember(initialError) { mutableStateOf(initialError) }
    val haptics = LocalHaptics.current

    val scanLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents ?: return@rememberLauncherForActivityResult
        val parsed = QrPayload.parse(raw)
        if (parsed == null) {
            haptics.play(HapticPattern.WARNING)
            errorText = "这不是有效的电脑端配对二维码"
            return@rememberLauncherForActivityResult
        }
        connecting = true
        errorText = null
        onPair(parsed.hosts, parsed.port, parsed.code, parsed.desktopName) { res ->
            connecting = false
            res.onSuccess { haptics.play(HapticPattern.TASK_COMPLETE) }
            res.onFailure {
                haptics.play(HapticPattern.WARNING)
                errorText = it.message ?: "连接失败"
            }
        }
    }

    MacaronBackground {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .safeDrawingPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            if (onDismiss != null) {
                Row(modifier = Modifier.fillMaxWidth()) {
                    TextButton(onClick = {
                        haptics.play(HapticPattern.TICK)
                        onDismiss()
                    }) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "返回")
                        Spacer(Modifier.padding(2.dp))
                        Text("返回", color = MacaronPalette.Ink)
                    }
                }
            }
            Mascot(
                mood = if (connecting) MascotMood.THINKING else MascotMood.HAPPY,
                size = 112.dp
            )
            Spacer(Modifier.height(14.dp))
            Text(
                text = "连接电脑端团子",
                style = MaterialTheme.typography.headlineMedium,
                color = MacaronPalette.Ink
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = "在电脑端打开「设置 → 手机互通」，点击「添加手机」后扫码即可同步日程与对话。",
                style = MaterialTheme.typography.bodyMedium,
                color = MacaronPalette.Muted,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(24.dp))

            val scanInteraction = remember { MutableInteractionSource() }
            val scanPressed by scanInteraction.collectIsPressedAsState()
            Button(
                onClick = {
                    haptics.play(HapticPattern.PRIMARY_PRESS)
                    val opts = ScanOptions().apply {
                        setCaptureActivity(QrScanActivity::class.java)
                        setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                        setPrompt("请对准电脑上的配对二维码（左上角可随时退出）")
                        setBeepEnabled(false)
                        setOrientationLocked(true)
                    }
                    scanLauncher.launch(opts)
                },
                enabled = !connecting,
                interactionSource = scanInteraction,
                shape = RoundedCornerShape(999.dp),
                colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .tactileScale(scanPressed)
            ) {
                Icon(Icons.Rounded.QrCodeScanner, contentDescription = null)
                Spacer(Modifier.padding(4.dp))
                Text(if (connecting) "正在连接…" else "扫描电脑上的二维码", fontWeight = FontWeight.SemiBold)
            }

            Spacer(Modifier.height(12.dp))

            OutlinedButton(
                onClick = {
                    haptics.play(HapticPattern.SOFT_TAP)
                    manualOpen = !manualOpen
                },
                shape = RoundedCornerShape(999.dp),
                border = BorderStroke(1.dp, MacaronPalette.LineStrong),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(if (manualOpen) "收起手动输入" else "手动输入 IP 和配对码", color = MacaronPalette.Ink)
            }

            if (onDismiss == null) {
                Spacer(Modifier.height(6.dp))
                TextButton(
                    onClick = {
                        haptics.play(HapticPattern.SOFT_TAP)
                        onUseStandalone()
                    }
                ) {
                    Text(
                        "暂不配对，先在手机端直接使用 →",
                        color = MacaronPalette.Accent,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            if (manualOpen) {
                Spacer(Modifier.height(16.dp))
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, MacaronPalette.Line),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = hostInput,
                            onValueChange = { hostInput = it },
                            label = { Text("电脑局域网 IP") },
                            placeholder = { Text("例如 192.168.1.8") },
                            singleLine = true,
                            shape = FieldShape,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OutlinedTextField(
                                value = portInput,
                                onValueChange = { portInput = it.filter { ch -> ch.isDigit() } },
                                label = { Text("端口") },
                                singleLine = true,
                                shape = FieldShape,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = codeInput,
                                onValueChange = { if (it.length <= 6) codeInput = it.filter { ch -> ch.isDigit() } },
                                label = { Text("6 位配对码") },
                                singleLine = true,
                                shape = FieldShape,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1.2f)
                            )
                        }
                        Button(
                            onClick = {
                                val hosts = hostInput.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                                val port = portInput.toIntOrNull() ?: 38517
                                if (hosts.isEmpty() || codeInput.length != 6) {
                                    haptics.play(HapticPattern.WARNING)
                                    errorText = "请填写正确的 IP 和 6 位配对码"
                                    return@Button
                                }
                                haptics.play(HapticPattern.PRIMARY_PRESS)
                                connecting = true
                                errorText = null
                                onPair(hosts, port, codeInput, "电脑") { res ->
                                    connecting = false
                                    res.onSuccess { haptics.play(HapticPattern.TASK_COMPLETE) }
                                    res.onFailure {
                                        haptics.play(HapticPattern.WARNING)
                                        errorText = it.message ?: "连接失败"
                                    }
                                }
                            },
                            enabled = !connecting,
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            if (connecting) {
                                CircularProgressIndicator(
                                    modifier = Modifier.padding(end = 8.dp),
                                    color = Color.White,
                                    strokeWidth = 2.dp
                                )
                            }
                            Text("确认配对")
                        }
                    }
                }
            }

            if (!errorText.isNullOrBlank()) {
                Spacer(Modifier.height(14.dp))
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MacaronPalette.Surface),
                    border = BorderStroke(1.dp, MacaronPalette.Danger),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = errorText!!,
                        color = MacaronPalette.Danger,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }
    }
}
