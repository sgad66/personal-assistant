package com.personalassistant.mobile.ui

import com.personalassistant.mobile.data.Snapshot

data class MobileFocusWord(
    val word: String,
    val weight: Double,
    val isPinnedGuide: Boolean = false
)

object FocusWordExtractor {
    private val stopSet = setOf(
        "可以", "没有", "什么", "怎么", "一下", "这个", "那个", "事情", "需要", "觉得",
        "知道", "看看", "谢谢", "你好", "好的", "就是", "然后", "另外", "还有", "关于",
        "安排", "今天", "明天", "后天", "小时", "分钟", "小红书", "分享", "截屏收藏"
    )
    private val splitRegex = Regex("[\\s，,。；;！!？?：:|/·【】《》\"'()（）]+")

    fun extract(snapshot: Snapshot, limit: Int = 14): List<MobileFocusWord> {
        val scores = linkedMapOf<String, Double>()
        val pinnedTags = hashSetOf<String>()

        fun addSource(text: String, baseWeight: Double, isGuide: Boolean = false) {
            val cleaned = text.trim()
            if (cleaned.isEmpty()) return
            val parts = cleaned.split(splitRegex)
                .map { it.trim() }
                .filter { it.length in 2..14 && it !in stopSet }
            for (part in parts) {
                scores[part] = (scores[part] ?: 0.0) + baseWeight
                if (isGuide) pinnedTags.add(part)
            }
        }

        for (mem in snapshot.memories) {
            val isGuide = mem.content.startsWith("【") || mem.pinned
            addSource(mem.content, if (isGuide) 3.2 else 1.5, isGuide = isGuide)
        }
        for (goal in snapshot.goals) {
            if (goal.status == "active") {
                addSource(goal.title, 2.3)
            }
        }
        for (ev in snapshot.events) {
            addSource(ev.title, 1.6)
        }
        for (msg in snapshot.messages.takeLast(12)) {
            if (msg.role == "user") {
                addSource(msg.content, 1.0)
            }
        }

        return scores.entries
            .sortedByDescending { it.value }
            .take(limit)
            .map { (word, weight) ->
                MobileFocusWord(
                    word = word,
                    weight = weight,
                    isPinnedGuide = word in pinnedTags
                )
            }
    }
}
