package com.personalassistant.mobile.capture

import com.personalassistant.mobile.data.ScheduleEvent

enum class CaptureCategory {
    SCHEDULE,
    GUIDE_FOCUS
}

data class FocusKnowledgeItem(
    val title: String,
    val summary: String,
    val keywords: List<String>,
    val sourceTag: String
)

data class ClassifiedCapture(
    val category: CaptureCategory,
    val schedule: ParsedScheduleCandidate? = null,
    val knowledge: FocusKnowledgeItem? = null,
    val rawText: String = ""
)

object CaptureContentClassifier {
    private val guideStrongHints = Regex("(小红书|攻略|对线|出装|符文|连招|干货|教程|食谱|测评|笔记|上分|打法|指南|书单|片单)")
    private val scheduleStrongHints = Regex("(开会|会议|周会|站会|面试|高铁|动车|车次|检票口|航班|登机口|预约|挂号|培训|[GDCZTK]\\d{1,4})")
    private val bookTitleRegex = Regex("《([^》]{2,20})》")
    private val hashTagRegex = Regex("#([\\u4e00-\\u9fffA-Za-z0-9_]{2,16})#?")
    private val stopWords = setOf(
        "小红书", "来自", "分享", "图文", "笔记", "收藏", "点赞", "关注", "评论",
        "微信", "截图", "查看", "全文", "点击", "今天", "这个", "那个", "怎么", "什么"
    )

    fun classify(
        rawText: String,
        existingEvents: List<ScheduleEvent>,
        now: Long = System.currentTimeMillis()
    ): ClassifiedCapture {
        val cleaned = rawText.replace('\r', '\n').trim()
        val hasGuideHint = guideStrongHints.containsMatchIn(cleaned)
        val hasScheduleHint = scheduleStrongHints.containsMatchIn(cleaned)

        val candidate = LocalScheduleParser.parse(cleaned, existingEvents, now)
        if (candidate != null && (!hasGuideHint || hasScheduleHint || candidate.isTicket)) {
            return ClassifiedCapture(
                category = CaptureCategory.SCHEDULE,
                schedule = candidate,
                rawText = cleaned
            )
        }

        val knowledge = extractFocusKnowledge(cleaned)
        return ClassifiedCapture(
            category = CaptureCategory.GUIDE_FOCUS,
            knowledge = knowledge,
            rawText = cleaned
        )
    }

    fun extractFocusKnowledge(rawText: String): FocusKnowledgeItem {
        val text = rawText.replace(Regex("\\s+"), " ").trim()
        val sourceTag = when {
            text.contains("小红书") -> "小红书攻略"
            text.contains("知乎") -> "知乎干货"
            text.contains("B站") || text.contains("bilibili", ignoreCase = true) -> "B站攻略"
            text.contains("攻略") || text.contains("对线") -> "游戏/图文攻略"
            text.contains("教程") || text.contains("指南") -> "实用教程"
            else -> "截屏收藏"
        }

        val keywords = linkedSetOf<String>()
        bookTitleRegex.findAll(text).forEach { m ->
            val v = m.groupValues[1].trim()
            if (v.length >= 2) keywords.add(v)
        }
        hashTagRegex.findAll(text).forEach { m ->
            val v = m.groupValues[1].trim()
            if (v.length >= 2 && v !in stopWords) keywords.add(v)
        }

        val lineHead = text
            .split(Regex("[\\n。！？；：:|]+"))
            .map { it.trim() }
            .firstOrNull { it.length >= 3 }
            .orEmpty()
            .replace(Regex("(小红书|赞|收藏|关注)"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        // Extract crisp topic phrases from Chinese/English segments
        val phraseMatches = Regex("([\\u4e00-\\u9fff]{2,8}(?:攻略|对线|出装|教程|指南|技巧|笔记)|[A-Za-z][A-Za-z0-9\\-]{2,16}|[\\u4e00-\\u9fff]{2,7})")
            .findAll(lineHead.ifBlank { text })
            .map { it.value.trim() }
            .filter { it.length >= 2 && it !in stopWords }
            .toList()

        for (phrase in phraseMatches) {
            if (keywords.size >= 4) break
            if (keywords.none { it.contains(phrase) || phrase.contains(it) }) {
                keywords.add(phrase)
            }
        }

        if (keywords.isEmpty()) {
            keywords.add(if (text.isNotBlank()) text.take(12) else "图文灵感")
        }

        val title = when {
            lineHead.length in 3..26 -> lineHead
            keywords.isNotEmpty() -> keywords.take(2).joinToString(" · ")
            else -> "截屏图文收藏"
        }

        return FocusKnowledgeItem(
            title = title.take(36),
            summary = text.ifBlank { "来自手机截屏/分享的图文攻略" }.take(140),
            keywords = keywords.take(4),
            sourceTag = sourceTag
        )
    }
}
