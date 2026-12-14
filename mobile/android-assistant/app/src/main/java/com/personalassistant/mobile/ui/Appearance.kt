package com.personalassistant.mobile.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import android.content.Context
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color

data class PaperStyle(val label: String, val accent: Color, val paper: Color, val tint: Color)
val styles = listOf(
    PaperStyle("暖橘", Color(0xFFC55339), Color(0xFFFAF9F6), Color(0xFFF6F5F1)),
    PaperStyle("松绿", Color(0xFF306354), Color(0xFFF2F7F4), Color(0xFFE4F0E9)),
    PaperStyle("雾蓝", Color(0xFF315F99), Color(0xFFF1F5FC), Color(0xFFE5EEFB)),
    PaperStyle("暮紫", Color(0xFF78509D), Color(0xFFF9F5FC), Color(0xFFF1E9F8))
)
val modules = linkedMapOf("notes" to "待办、随想与复盘", "calendar" to "今日安排", "cloud" to "近期焦点", "feed" to "动态流")

fun moduleOrder(value: String) = (value.split(',') + modules.keys).filter { it in modules }.distinct()

object Appearance {
    var style by mutableStateOf(styles.first())
    var order by mutableStateOf(modules.keys.toList())
    var hidden by mutableStateOf(emptySet<String>())
    private fun store(context: Context) = context.getSharedPreferences("appearance", 0)

    fun load(context: Context) {
        val prefs = store(context)
        style = styles.find { it.label == prefs.getString("style", "") } ?: styles.first()
        order = moduleOrder(prefs.getString("order", "").orEmpty())
        hidden = prefs.getStringSet("hidden", emptySet()).orEmpty().toSet()
    }

    fun save(context: Context) {
        store(context).edit().putString("style", style.label).putString("order", order.joinToString(","))
            .putStringSet("hidden", hidden).apply()
    }
}

@Composable
fun BoardSettings() {
    val context = androidx.compose.ui.platform.LocalContext.current
    Text("主题配色", style = MaterialTheme.typography.titleMedium)
    styles.chunked(2).forEach { pair ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            pair.forEach { style ->
                Button(modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = style.accent),
                    onClick = { Appearance.style = style; Appearance.save(context) }) {
                    Text((if (Appearance.style == style) "✓ " else "") + style.label)
                }
            }
        }
    }
    HorizontalDivider()
    Text("首页顺序与显示", style = MaterialTheme.typography.titleMedium)
    val order = Appearance.order
    order.forEachIndexed { i, id ->
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = id !in Appearance.hidden, onCheckedChange = {
                Appearance.hidden = if (it) Appearance.hidden - id else Appearance.hidden + id
                Appearance.save(context)
            })
            Text(modules.getValue(id), Modifier.weight(1f))
            for (offset in listOf(-1, 1)) {
                TextButton(enabled = i + offset in order.indices, onClick = {
                    Appearance.order = order.toMutableList().apply { add(i + offset, removeAt(i)) }
                    Appearance.save(context)
                }) { Text(if (offset < 0) "上移" else "下移") }
            }
        }
    }
    TextButton(onClick = {
        Appearance.order = modules.keys.toList()
        Appearance.hidden = emptySet()
        Appearance.style = styles.first()
        Appearance.save(context)
    }) { Text("恢复默认布局和配色") }
}
