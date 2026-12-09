package com.personalassistant.konbini.data

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

data class LocalParsedEvent(
    val title: String,
    val startAt: Long,
    val endAt: Long
)

object ReceiptFormatter {

    private val bulletPrefixRe = Regex("""^\s*(?:[-•*▪▫▶◆]|\d+[.)、:：])\s*""")
    private val timeClueRe = Regex("""(今天|明天|后天|大后天|今晚|明早|明晚|下周[一二三四五六日天]|周[一二三四五六日天])?\s*(上午|早上|中午|下午|晚上|凌晨)?\s*(\d{1,2})\s*(?:[:：点.]\s*(\d{1,2}|半))?""")
    private val stopWords = setOf(
        "今天", "明天", "昨天", "一下", "帮我", "这个", "那个", "需要", "可以", "就是",
        "然后", "已经", "安排", "提醒", "记录", "小时", "分钟", "上午", "下午", "晚上",
        "什么", "怎么", "一下", "我们", "自己", "应该", "觉得", "没有", "不要"
    )

    fun inferCategory(input: String, selected: ReceiptCategory): ReceiptCategory {
        val text = input.trim()
        if (text.isEmpty()) return selected
        return when {
            Regex("""(几点|什么时候|帮我查|搜索|怎么|为什么|\?|？)""").containsMatchIn(text) &&
                !Regex("""(点开|点上|点去|安排|日程|提醒我)""").containsMatchIn(text) -> ReceiptCategory.ASK
            Regex("""(明天|后天|今晚|明早|下周|周[一二三四五六日天]|\d{1,2}\s*[点:：])""").containsMatchIn(text) ->
                ReceiptCategory.SCHEDULE
            Regex("""(待办|记得|别忘|买|交|提交|整理|完成|打卡|复习)""").containsMatchIn(text) ->
                ReceiptCategory.TODO
            else -> selected
        }
    }

    fun parseReplyToReceiptLines(rawReply: String, fallbackInput: String): List<ReceiptLineItem> {
        val cleaned = rawReply
            .replace("\r\n", "\n")
            .replace("**", "")
            .replace("`", "")
            .trim()
        if (cleaned.isEmpty()) {
            return listOf(ReceiptLineItem(index = 1, text = fallbackInput.trim().ifEmpty { "已入账" }, badge = "收录"))
        }

        val rawLines = cleaned
            .split('\n')
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.all { ch -> ch == '-' || ch == '=' || ch == '─' } }

        val expanded = mutableListOf<String>()
        for (line in rawLines) {
            val stripped = line.replace(bulletPrefixRe, "").trim()
            if (stripped.isEmpty()) continue
            if (stripped.length > 72 && (stripped.contains("；") || stripped.contains("。"))) {
                val parts = stripped.split(Regex("""[；。]""")).map { it.trim() }.filter { it.length >= 3 }
                if (parts.size in 2..5) {
                    expanded.addAll(parts)
                } else {
                    expanded.add(stripped)
                }
            } else {
                expanded.add(stripped)
            }
        }

        val capped = expanded.take(8)
        if (capped.isEmpty()) {
            return listOf(ReceiptLineItem(index = 1, text = cleaned.take(120), badge = "回复"))
        }
        return capped.mapIndexed { idx, line ->
            ReceiptLineItem(
                index = idx + 1,
                text = line.take(140),
                badge = inferLineBadge(line, idx)
            )
        }
    }

    private fun inferLineBadge(line: String, idx: Int): String = when {
        Regex("""(已安排|已修改|已写入|日程|开会|上课|考试|截止)""").containsMatchIn(line) -> "日程"
        Regex("""(冲突|重叠|注意|警告|失败)""").containsMatchIn(line) -> "注意"
        Regex("""(第一步|下一步|建议|先|准备|可以)""").containsMatchIn(line) -> "行动"
        Regex("""(链接|网址|http|检索|联网)""").containsMatchIn(line) -> "情报"
        idx == 0 -> "摘要"
        else -> "条目"
    }

    fun extractReceiptTags(
        inputText: String,
        replyText: String,
        category: ReceiptCategory
    ): List<String> {
        val tags = LinkedHashSet<String>()
        tags.add(category.tag)
        val combined = "$inputText $replyText"

        // Extract explicit #hashtags first
        Regex("""#([\u4e00-\u9fffA-Za-z0-9_-]{2,12})""").findAll(combined).forEach { match ->
            tags.add(match.groupValues[1])
        }

        // Domain keywords
        val domainMap = listOf(
            "会议" to "会议",
            "周会" to "会议",
            "上课" to "课程",
            "考试" to "考试",
            "作业" to "作业",
            "问卷" to "待办",
            "复盘" to "复盘",
            "设计" to "设计",
            "灵感" to "灵感",
            "代码" to "开发",
            "bug" to "排障",
            "报错" to "排障",
            "购物" to "采购",
            "快递" to "生活",
            "运动" to "健康",
            "健身" to "健康"
        )
        val lower = combined.lowercase(Locale.ROOT)
        for ((needle, tag) in domainMap) {
            if (lower.contains(needle) && tags.size < 4) {
                tags.add(tag)
            }
        }

        // Extract crisp Chinese noun phrases from input if still fewer than 3 tags
        if (tags.size < 3) {
            Regex("""[\u4e00-\u9fff]{2,5}""").findAll(inputText).forEach { m ->
                val word = m.value
                if (tags.size < 4 && word !in stopWords && !word.startsWith("明天") && !word.startsWith("今天")) {
                    tags.add(word.take(4))
                }
            }
        }

        return tags.take(4).toList()
    }

    fun generateBarcodeCode(serialNo: Int, createdAt: Long, category: ReceiptCategory): String {
        val datePart = SimpleDateFormat("MMdd", Locale.US).format(Date(createdAt))
        val seq = serialNo.coerceAtLeast(1).toString().padStart(4, '0')
        return "KBN-${category.shortCode}-$datePart-$seq"
    }

    /**
     * Generates deterministic crisp pixel bar widths (alternating dark/light) for rendering
     * an authentic thermal receipt Code-128 style barcode on Compose Canvas.
     */
    fun encodeBarcodeModules(code: String): List<Int> {
        val bars = mutableListOf<Int>()
        // Start guard: 2-1-1-2
        bars.addAll(listOf(2, 1, 1, 2, 1, 1))
        var checksum = 17
        for ((i, ch) in code.withIndex()) {
            val v = ch.code
            checksum = (checksum * 31 + v + i) and 0x7FFF
            val b1 = (v and 0x03).coerceIn(1, 3)
            val s1 = ((v shr 2) and 0x01) + 1
            val b2 = ((v shr 3) and 0x02).coerceAtLeast(1)
            val s2 = ((v shr 5) and 0x01) + 1
            bars.add(b1)
            bars.add(s1)
            bars.add(b2)
            bars.add(s2)
        }
        // Checksum tail + stop guard
        bars.add((checksum % 3) + 1)
        bars.add(1)
        bars.addAll(listOf(2, 1, 2, 1, 2))
        return bars
    }

    fun tryParseLocalSchedule(input: String, now: Long): LocalParsedEvent? {
        val match = timeClueRe.find(input) ?: return null
        val dayWord = match.groupValues[1]
        val periodWord = match.groupValues[2]
        val rawHour = match.groupValues[3].toIntOrNull() ?: return null
        val minToken = match.groupValues[4]
        val minute = when (minToken) {
            "半" -> 30
            "" -> 0
            else -> minToken.toIntOrNull()?.coerceIn(0, 59) ?: 0
        }
        var hour = rawHour.coerceIn(0, 23)
        if ((periodWord == "下午" || periodWord == "晚上" || dayWord == "今晚" || dayWord == "明晚") && hour in 1..11) {
            hour += 12
        } else if (periodWord == "中午" && hour in 1..10) {
            hour += 12
        }

        val cal = Calendar.getInstance().apply {
            timeInMillis = now
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        when {
            dayWord == "明天" || dayWord == "明早" || dayWord == "明晚" -> cal.add(Calendar.DAY_OF_YEAR, 1)
            dayWord == "后天" -> cal.add(Calendar.DAY_OF_YEAR, 2)
            dayWord == "大后天" -> cal.add(Calendar.DAY_OF_YEAR, 3)
            dayWord.startsWith("下周") || dayWord.startsWith("周") -> {
                val targetDow = weekdayOf(dayWord.last())
                if (targetDow != null) {
                    val currentDow = cal.get(Calendar.DAY_OF_WEEK)
                    var diff = (targetDow - currentDow + 7) % 7
                    if (dayWord.startsWith("下周")) diff += 7
                    if (diff == 0) diff = 7
                    cal.add(Calendar.DAY_OF_YEAR, diff)
                }
            }
        }
        cal.set(Calendar.HOUR_OF_DAY, hour)
        cal.set(Calendar.MINUTE, minute)
        if (cal.timeInMillis <= now && dayWord.isEmpty()) {
            cal.add(Calendar.DAY_OF_YEAR, 1)
        }
        val title = input
            .replace(match.value, " ")
            .replace(Regex("""^(帮我|提醒我|安排|记一下|记录)"""), "")
            .replace(Regex("""\s+"""), " ")
            .trim()
            .ifEmpty { "日程事项" }
            .take(40)
        return LocalParsedEvent(
            title = title,
            startAt = cal.timeInMillis,
            endAt = cal.timeInMillis + 60 * 60_000L
        )
    }

    private fun weekdayOf(ch: Char): Int? = when (ch) {
        '日', '天' -> Calendar.SUNDAY
        '一' -> Calendar.MONDAY
        '二' -> Calendar.TUESDAY
        '三' -> Calendar.WEDNESDAY
        '四' -> Calendar.THURSDAY
        '五' -> Calendar.FRIDAY
        '六' -> Calendar.SATURDAY
        else -> null
    }

    fun buildOfflineReply(
        input: String,
        category: ReceiptCategory,
        parsedEvent: LocalParsedEvent?
    ): String {
        val timeFmt = SimpleDateFormat("M月d日 HH:mm", Locale.CHINA)
        return when {
            parsedEvent != null -> buildString {
                appendLine("已离线收录日程：${parsedEvent.title}")
                appendLine("时间：${timeFmt.format(Date(parsedEvent.startAt))} - ${SimpleDateFormat("HH:mm", Locale.CHINA).format(Date(parsedEvent.endAt))}")
                append("连上电脑端后将自动同步并触发提前 10 分钟提醒。")
            }
            category == ReceiptCategory.IDEA -> buildString {
                appendLine("灵感已打印入账，趁热留存原始念头：")
                appendLine(input.trim())
                append("下一步建议：可滑撕本张小票归档，连上电脑后自动并入 AI 对话与思维暗房。")
            }
            category == ReceiptCategory.TODO -> buildString {
                appendLine("待办已扫码入账：${input.trim()}")
                appendLine("拆分建议：先抽出 15 分钟完成最小起手动作。")
                append("已加入待同步队列，联网配对电脑后自动同步。")
            }
            else -> buildString {
                appendLine("当前处于离线收银模式，已为你先打印记录：")
                appendLine(input.trim())
                append("在「联机」页扫码连接电脑端后，即可调用电脑端 AI 模型与联网检索。")
            }
        }
    }

    fun filterReceiptsByQuery(receipts: List<ThermalReceipt>, query: String): List<ThermalReceipt> {
        val q = query.trim().removePrefix("#").lowercase(Locale.ROOT)
        if (q.isEmpty()) return receipts
        return receipts.filter { r ->
            r.barcodeCode.lowercase(Locale.ROOT).contains(q) ||
                r.inputText.lowercase(Locale.ROOT).contains(q) ||
                r.tags.any { it.lowercase(Locale.ROOT).contains(q) } ||
                r.lines.any { it.text.lowercase(Locale.ROOT).contains(q) }
        }
    }
}
