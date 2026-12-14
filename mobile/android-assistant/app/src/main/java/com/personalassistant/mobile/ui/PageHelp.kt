package com.personalassistant.mobile.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.composed
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics

private val targets = staticCompositionLocalOf<MutableMap<String, Rect>?> { null }

fun Modifier.guide(id: String) = composed {
    val store = targets.current
    DisposableEffect(store, id) { onDispose { store?.remove(id) } }
    onGloballyPositioned { box -> store?.set(id, box.boundsInRoot()) }
}

private val intros = listOf(
    "在今天查看安排、记录待办和想法。首页模块可以在「我的 → 看板主题」排序或隐藏。",
    "在对话里整理想法、图片或语音。长按消息可删除，在「我的 → 手机 AI」可选择直连自己的模型。",
    "点日期查看当天安排，左右滑动切换周。日程先保存到手机，配对后可处理离线修改。",
    "这里管理目标、记忆、模型、专注、监控、插件和社交。向下滚动可以配对电脑并配置提醒。"
)
private val steps = listOf(
    listOf("composer" to "在此输入日程或想法，例如明天九点去图书馆。", "notes" to "切换待办、随想与复盘，点加号新建。配对后可在卡片里开启同步。",
        "calendar" to "点这里前往周视图。"),
    listOf("composer" to "输入消息后，点右侧箭头发送。", "voice" to "按住麦克风说话，松开发送语音。", "image" to "选择一张图片，交给当前模型或本机识图。"),
    listOf("week" to "点日期切换当天安排，也可以左右滑动翻周。", "new-event" to "点加号创建日程或只设置截止时间。"),
    listOf("tool-手机 AI" to "填写自己的模型服务地址与密钥，保存并测试连接。", "tool-资料同步" to "查看冲突，选择要导入电脑的本机记录。",
        "tool-专注" to "启动专注、休息或查看最近七天的统计。",
        "tool-监控站" to "手动检查网页、仓库和公众号。", "tool-插件市场" to "预览插件权限并在电脑安装。", "tool-好友" to "通过已配对电脑查看联系人和收发消息。",
        "tool-社群" to "浏览本地帖子、收藏和评论。", "tool-看板主题" to "更改配色和首页模块的显示顺序。")
)

@Composable
fun PageHost(tab: Int, modifier: Modifier, content: @Composable BoxScope.() -> Unit) {
    val boxes = remember(tab) { mutableStateMapOf<String, Rect>() }
    var root by remember { mutableStateOf(Rect.Zero) }
    var index by remember(tab) { mutableIntStateOf(-1) }
    var visible by remember(tab) { mutableStateOf(emptyList<Pair<String, String>>()) }
    Box(modifier.onGloballyPositioned { root = it.boundsInRoot() }) {
        CompositionLocalProvider(targets provides boxes) { content() }
        if (index < 0) {
            Surface(modifier = Modifier.align(Alignment.TopEnd).padding(4.dp).size(38.dp)
                .semantics { contentDescription = "页面指南" }, shape = CircleShape,
                color = MaterialTheme.colorScheme.surface, shadowElevation = 3.dp,
                onClick = {
                    visible = steps[tab].filter { (id, _) -> boxes[id]?.let { it.width > 0 && it.height > 0 && it.overlaps(root) } == true }
                    index = 0
                }) { Box(contentAlignment = Alignment.Center) { Text("?", style = MaterialTheme.typography.titleLarge) } }
        } else {
            BackHandler { index = -1 }
            val step = visible.getOrNull(index - 1)
            val rect = step?.let { boxes[it.first] }?.translate(-root.topLeft)
            val accent = MaterialTheme.colorScheme.primary
            Canvas(Modifier.fillMaxSize().clickable { index = -1 }) {
                val radius = CornerRadius(11.dp.toPx())
                val path = Path().apply {
                    fillType = PathFillType.EvenOdd
                    addRect(Rect(Offset.Zero, size))
                    if (rect != null) addRoundRect(RoundRect(rect, radius))
                }
                drawPath(path, Color.Black.copy(alpha = .54f))
                if (rect != null) drawRoundRect(accent, rect.topLeft, rect.size, radius, style = Stroke(3.dp.toPx()))
            }
            val align = if (rect == null) Alignment.Center else if (rect.center.y < root.height / 2) Alignment.BottomCenter else Alignment.TopCenter
            val maxHeight = with(androidx.compose.ui.platform.LocalDensity.current) { (root.height * .46f).toDp() }
            Card(modifier = Modifier.align(align).padding(14.dp).fillMaxWidth().heightIn(max = maxHeight),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.padding(18.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("页面指南   ${index + 1} / ${visible.size + 1}", style = MaterialTheme.typography.titleMedium)
                    Text(step?.second ?: intros[tab])
                    Row {
                        TextButton(onClick = { index = -1 }) { Text("退出") }
                        if (index > 0) TextButton(onClick = { index-- }) { Text("上一步") }
                        Button(onClick = { if (index == visible.size) index = -1 else index++ }) {
                            Text(if (index == visible.size) "完成" else "下一步")
                        }
                    }
                }
            }
        }
    }
}
