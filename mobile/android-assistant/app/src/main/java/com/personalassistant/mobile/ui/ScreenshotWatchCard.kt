package com.personalassistant.mobile.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddPhotoAlternate
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.personalassistant.mobile.capture.CaptureBook
import com.personalassistant.mobile.capture.ScreenshotWatchService
import com.personalassistant.mobile.capture.ShareMode
import com.personalassistant.mobile.ui.theme.AppColors

@Composable
internal fun ScreenshotWatchCard(
    book: CaptureBook,
    onSavePreferences: (ShareMode?, Boolean?) -> Unit
) {
    val context = LocalContext.current
    val service = ScreenshotWatchService
    val active by service.running.collectAsState()
    var setup by rememberSaveable { mutableStateOf(false) }
    var read by remember { mutableStateOf(service.canRead(context)) }
    var overlay by remember { mutableStateOf(service.canOverlay(context)) }
    var hint by remember { mutableStateOf("") }
    fun refresh() {
        read = service.canRead(context)
        overlay = service.canOverlay(context)
        if (active && !overlay) service.stop(context)
    }
    LifecycleResumeEffect(Unit) { refresh(); onPauseOrDispose {} }
    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        refresh()
        if (!read) hint = "仅选择部分照片时读不到后续截图。未授权照片权限也可正常使用小黑洞获取文字或系统分享图片。"
    }
    val manage = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { refresh() }
    fun settings(action: String) {
        runCatching { manage.launch(Intent(action, Uri.parse("package:" + context.packageName))) }
            .onFailure { hint = "请在系统设置中找到时屿，管理照片权限和悬浮窗权限。" }
    }
    Surface(
        shape = RoundedCornerShape(18.dp), color = AppColors.CardSurface, modifier = Modifier.fillMaxWidth(),
        border = BorderStroke(1.dp, AppColors.CardBorder)
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Icons.Rounded.AddPhotoAlternate, null, tint = AppColors.Warning)
                Text("小黑洞悬浮窗", Modifier.weight(1f), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Switch(checked = active, onCheckedChange = {
                    if (it) { refresh(); setup = true } else service.stop(context)
                })
            }
            Text(
                if (active) {
                    if (book.persistentOrb) "已开启 · 屏幕边缘常驻纯小黑洞：可直接拖入文字/图片、点按吸入剪贴板、长按选图，截屏后也会自动浮出缩略图。"
                    else "已开启 · 仅在发现新截图时浮出缩略图与小黑洞，忽略 14 秒自动收起。"
                } else {
                    "纯小黑洞悬浮窗（无卡片遮挡），支持拖入或点按获取图片与文字；也可在任意应用选中文字点「时屿黑洞」或直接分享给时屿。"
                },
                fontSize = 13.sp, lineHeight = 19.sp, color = AppColors.TextSecondary
            )
            CaptureToggle("常驻边缘小黑洞（随时拖入/点按文字和图片）", book.persistentOrb) {
                onSavePreferences(null, it)
            }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("连接电脑时的默认处理", fontSize = 12.sp, color = AppColors.TextSecondary)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    ShareMode.entries.forEach { option ->
                        FilterChip(
                            selected = book.shareMode == option,
                            onClick = { onSavePreferences(option, null) },
                            label = { Text(option.label, fontSize = 12.sp) }
                        )
                    }
                }
                Text(
                    when (book.shareMode) {
                        ShareMode.LOCAL -> "始终只在手机本地识图与解析，不发给电脑。"
                        ShareMode.OCR -> "连接电脑时仅发送脱敏文字，断联自动改用手机本地解析。"
                        ShareMode.IMAGE -> "连接电脑时发送压缩截图（文字仍只传脱敏正文），可能调用电脑配置的第三方 API。"
                    },
                    fontSize = 11.5.sp, lineHeight = 16.sp, color = AppColors.TextSecondary
                )
            }
        }
    }
    if (!setup) return
    AlertDialog(
        onDismissRequest = { setup = false },
        title = { Text("开启小黑洞悬浮窗") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                Text("小黑洞将以纯透明小黑洞形式悬浮在屏幕边缘（无卡片边框）。支持拖入文字或图片、点按吸入剪贴板，以及新截图自动弹出。")
                Text("只有主动拖入黑洞后才会识别。可随时从常驻通知或设置关闭。", fontSize = 13.5.sp)
                if (!overlay) {
                    OutlinedButton(onClick = { settings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION) }) {
                        Text("允许显示在其他应用上层（必需）")
                    }
                } else Text("✓  已允许显示悬浮窗", color = AppColors.Success)
                if (!read) {
                    OutlinedButton(onClick = {
                        permissions.launch(buildList {
                            add(service.imagePermission)
                            if (Build.VERSION.SDK_INT >= 34) add(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
                            if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(
                                    context, Manifest.permission.POST_NOTIFICATIONS
                                ) != PackageManager.PERMISSION_GRANTED
                            ) add(Manifest.permission.POST_NOTIFICATIONS)
                        }.toTypedArray())
                    }) { Text("允许访问照片（推荐 · 自动发现新截图）") }
                } else Text("✓  已允许访问照片", color = AppColors.Success)
                if (hint.isNotEmpty()) {
                    Text(hint, color = AppColors.Warning, fontSize = 13.sp)
                    TextButton(onClick = { settings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS) }) { Text("打开应用设置") }
                }
            }
        },
        dismissButton = { TextButton(onClick = { setup = false }) { Text("取消") } },
        confirmButton = {
            Button(enabled = overlay, onClick = {
                runCatching {
                    ContextCompat.startForegroundService(context, Intent(context, ScreenshotWatchService::class.java))
                }.onSuccess { setup = false }.onFailure { hint = "启动失败，请检查系统权限。" }
            }) { Text("开启小黑洞") }
        }
    )
}
