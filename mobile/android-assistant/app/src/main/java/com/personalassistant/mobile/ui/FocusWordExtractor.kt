package com.personalassistant.mobile.ui

import com.personalassistant.mobile.data.Snapshot

enum class FocusWordKind(val label: String, val priority: Int) {
    SCHEDULE("日程", 0),
    GOAL("目标", 1),
    MEMORY("记忆", 2),
    CONVERSATION("对话", 3)
}

data class MobileFocusWord(
    val word: String,
    val weight: Double,
    val count: Int = 1,
    val primaryKind: FocusWordKind = FocusWordKind.CONVERSATION,
    val isPinnedGuide: Boolean = false
)

object FocusWordExtractor {
    private val stopSet = setOf(
        "可以", "没有", "什么", "怎么", "一下", "这个", "那个", "事情", "需要", "觉得",
        "知道", "看看", "谢谢", "你好", "好的", "就是", "然后", "另外", "还有", "关于",
        "安排", "今天", "明天", "后天", "小时", "分钟", "小红书", "分享", "截屏收藏",
        "图片", "截图", "照片", "附件", "文件", "视频", "语音", "文档", "帮我", "整理"
    )
    private val stopEnglish = setOf(
        "a", "an", "the", "and", "or", "but", "for", "with", "to", "of", "in", "on", "at",
        "is", "are", "was", "were", "be", "been", "this", "that", "these", "those", "it",
        "its", "i", "you", "he", "she", "we", "they", "my", "your", "our", "their", "me",
        "do", "does", "did", "will", "would", "can", "could", "should", "have", "has",
        "had", "not", "from", "by", "as", "so", "if", "then", "than", "too", "very",
        "just", "about", "into", "over", "after", "before", "up", "down", "out", "off",
        "please", "help", "ok", "okay",
        "january", "february", "march", "april", "may", "june", "july", "august",
        "september", "october", "november", "december",
        "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
        "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
        "kb", "mb", "gb", "tb"
    )
    private val splitRegex = Regex("[\\s，,。；;！!？?：:|/·【】《》\"'()（）]+")
    private val leadingDigitsCjkRegex = Regex("""^\d{1,2}(?=[\u4e00-\u9fff])""")
    private val pureDigitsRegex = Regex("""^\d+$""")

    private data class WordAcc(
        var display: String,
        var weight: Double,
        var count: Int,
        var bestKind: FocusWordKind,
        var isPinnedGuide: Boolean
    )

    fun extract(snapshot: Snapshot, limit: Int = 18): List<MobileFocusWord> {
        val table = linkedMapOf<String, WordAcc>()

        fun addSource(text: String, baseWeight: Double, kind: FocusWordKind, isGuide: Boolean = false) {
            val cleaned = text.trim()
            if (cleaned.isEmpty()) return
            val parts = cleaned.split(splitRegex)
            for (raw in parts) {
                var token = raw.trim().replace(leadingDigitsCjkRegex, "")
                if (token.endsWith("的") && token.length > 2) {
                    token = token.dropLast(1)
                }
                if (token.length !in 2..16) continue
                if (pureDigitsRegex.matches(token)) continue
                val lower = token.lowercase()
                if (token in stopSet || lower in stopEnglish) continue

                val existing = table[lower]
                if (existing == null) {
                    table[lower] = WordAcc(
                        display = token,
                        weight = baseWeight,
                        count = 1,
                        bestKind = kind,
                        isPinnedGuide = isGuide
                    )
                } else {
                    existing.weight += baseWeight
                    existing.count += 1
                    if (kind.priority < existing.bestKind.priority) {
                        existing.bestKind = kind
                    }
                    if (isGuide) existing.isPinnedGuide = true
                    if (token.any { it.isUpperCase() } && existing.display.none { it.isUpperCase() }) {
                        existing.display = token
                    }
                }
            }
        }

        for (ev in snapshot.events) {
            addSource(ev.title, 1.7, FocusWordKind.SCHEDULE)
        }
        for (goal in snapshot.goals) {
            if (goal.status == "active") {
                addSource(goal.title, 2.3, FocusWordKind.GOAL)
                goal.nextStep?.let { addSource(it, 1.4, FocusWordKind.GOAL) }
            }
        }
        for (mem in snapshot.memories) {
            val isGuide = mem.content.startsWith("【") || mem.pinned
            addSource(mem.content, if (isGuide) 3.0 else 1.5, FocusWordKind.MEMORY, isGuide = isGuide)
        }
        for (msg in snapshot.messages.takeLast(16)) {
            if (msg.role == "user") {
                addSource(msg.content, 1.0, FocusWordKind.CONVERSATION)
            }
        }

        return table.values
            .sortedWith(
                compareByDescending<WordAcc> { it.weight }
                    .thenByDescending { it.count }
                    .thenBy { it.bestKind.priority }
            )
            .take(limit)
            .map { acc ->
                MobileFocusWord(
                    word = acc.display,
                    weight = acc.weight,
                    count = acc.count,
                    primaryKind = acc.bestKind,
                    isPinnedGuide = acc.isPinnedGuide
                )
            }
    }
}
