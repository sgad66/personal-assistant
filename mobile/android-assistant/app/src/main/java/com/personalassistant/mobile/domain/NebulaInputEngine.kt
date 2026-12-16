package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.AsteroidItem
import com.personalassistant.mobile.model.NebulaInputPreferKind
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetSource
import com.personalassistant.mobile.model.ScheduleItem
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

sealed interface NebulaIntent {
    data object Empty : NebulaIntent
    data object AutoSchedule : NebulaIntent
    data class ToPc(val message: String) : NebulaIntent
    data class RescheduleOrCancel(val raw: String, val preview: String) : NebulaIntent
    data class AskAi(val query: String) : NebulaIntent
    data class Planet(
        val title: String,
        val dayOffset: Int,
        val startMinute: Int,
        val endMinute: Int,
        val startAt: Long,
        val endAt: Long,
        val category: PlanetCategory,
        val satellites: List<String>,
        val asteroids: List<String>
    ) : NebulaIntent

    data class Satellite(val title: String, val deadlineAt: Long? = null) : NebulaIntent
    data class Asteroid(
        val title: String,
        val estimatedMinutes: Int?,
        val category: PlanetCategory
    ) : NebulaIntent
}

data class PlannedAsteroidSlot(
    val asteroidId: String,
    val title: String,
    val startAt: Long,
    val endAt: Long
)

data class AutoSchedulePlan(
    val scheduled: List<PlannedAsteroidSlot>,
    val unscheduled: List<String>
)

object NebulaInputEngine {
    private val titleSpaces = Regex("\\s+")

    fun isDuplicate(planet: NebulaIntent.Planet, events: List<ScheduleItem>): Boolean {
        val title = planet.title.trim().replace(titleSpaces, " ")
        return events.any { event ->
            event.dayOffset == planet.dayOffset &&
                event.startMinute == planet.startMinute && event.endMinute == planet.endMinute &&
                event.title.trim().replace(titleSpaces, " ") == title
        }
    }

    private const val MAX_TITLE = 40
    private const val DEFAULT_PLANET_MINUTES = 60
    private const val DEFAULT_ASTEROID_MINUTES = 30
    private const val MIN_FIT_MINUTES = 20
    private const val BUFFER_MS = 5 * NebulaOrbitMath.MINUTE_MS

    private val CHORE_PREFIX = Regex("^(?:记得|别忘了|别忘记|不要忘了|提醒我|要|得|顺便|还要|顺手|再)\\s*")
    private val TRAILING_PUNCT = Regex("[，,。.!！?？~～\\s]+$")
    private val AUTO_SCHEDULE_PATTERN = Regex(
        "(见缝插针|塞进空[档闲时间]+|自动排程|安排小行星|排进空[档闲]|把小事.*(?:塞|排)|把待办.*(?:塞|排)|帮我.*空[档闲].*排)"
    )
    private val ASK_AI_PATTERN = Regex(
        "(?:[?？]\\s*$|^(?:帮我分析|帮我规划|帮我总结|查一下|搜索|对比|为什么|怎么|什么是|有什么安排|今天有什么|明天有什么|空档|有空|空闲))"
    )
    private val TO_PC_REGEX = Regex("^(?:发给电脑|告诉电脑|通知电脑|同步给电脑)[：: ]*(.+)$")
    private val MOVE_DAY_REGEX = Regex("(.*?)(?:改到|挪到|推迟到|移到|延后到)\\s*((?:这周|本周|下周)?(?:今天|今日|明天|明日|后天|(?:周|星期|礼拜)[一二三四五六日天]))(.*)")
    private val SAME_DAY_MOVE_REGEX = Regex("(.+?)(?:改到|挪到|改在|推迟到)(.+)")
    private val CANCEL_REGEX = Regex("^(?:取消|删掉|删除|移除)(.+)$")
    private val DONE_REGEX = Regex("^(?:完成|做完了|勾掉|搞定|打卡)[：: ]*(.+)$")
    private val ASTEROID_CLAUSE_PREFIX = Regex("^(?:顺便|另外|今天还要|还要|再顺手|顺手)\\s*")
    private val SATELLITE_CLAUSE_PREFIX = Regex(
        "^(?:提前(?:要|需要|记得)?|之前(?:要|需要|记得)?|先(?:要|去)?|需要(?:先)?|记得先|准备(?:一下)?|包括|步骤[：:]?|子任务[：:]?)\\s*"
    )
    private val DURATION_HINT_PATTERN = Regex("(\\d+(?:\\.\\d+)?|半)\\s*(?:个)?\\s*(?:小时|钟头)|(\\d+)\\s*分钟")
    private val TIME_RANGE_PATTERN = Regex("(\\d{1,2}[:：]\\d{2})\\s*[-~—至到]+\\s*(\\d{1,2}[:：]\\d{2})")
    private val DEADLINE_PATTERN = Regex("(截止|前交|前完成|之前完成|deadline)", RegexOption.IGNORE_CASE)
    private val RELATIVE_DEADLINE_PATTERN = Regex("(\\d+)\\s*(?:个)?\\s*(分钟|小时|钟头)(?:后|内)")

    val NEBULA_QUICK_HINTS = listOf(
        "晚上9点打绝区零，提前更新补丁和领体力，顺便取个快递",
        "明天下午3点写产品方案，先整理数据、画原型",
        "把小行星见缝插针塞进今天空档",
        "记得喝水 20分钟"
    )

    private fun tidy(text: String): String =
        text.replace(TRAILING_PUNCT, "").trim().take(MAX_TITLE)

    private fun splitItems(raw: String): List<String> =
        raw.split(Regex("[、,，;；]|(?:\\s*(?:和|以及|并且|还有|再)\\s*)|[和与](?=[^\\d])"))
            .map { part -> tidy(part.replace(Regex("^(?:要|去|先|把|给)\\s*"), "")) }
            .filter { it.isNotEmpty() }

    fun extractDurationMinutes(text: String): Int? {
        val m = DURATION_HINT_PATTERN.find(text) ?: return null
        val hourStr = m.groupValues[1]
        if (hourStr.isNotEmpty()) {
            val hours = if (hourStr == "半") 0.5 else hourStr.toDoubleOrNull()
            if (hours != null && hours.isFinite() && hours > 0.0) {
                return (hours * 60.0).roundToInt().coerceIn(10, 180)
            }
        }
        val minStr = m.groupValues[2]
        if (minStr.isNotEmpty()) {
            val mins = minStr.toIntOrNull()
            if (mins != null && mins > 0) {
                return mins.coerceIn(10, 180)
            }
        }
        return null
    }

    data class MultiBodyResult(
        val mainClause: String,
        val satellites: List<String>,
        val asteroids: List<String>
    )

    fun decomposeMultiBody(text: String): MultiBodyResult {
        val clauses = text
            .split(Regex("[，,；;]+"))
            .map { it.trim() }
            .filter { it.isNotEmpty() }

        if (clauses.size <= 1) {
            return MultiBodyResult(mainClause = text, satellites = emptyList(), asteroids = emptyList())
        }

        val mainParts = mutableListOf<String>()
        val satellites = mutableListOf<String>()
        val asteroids = mutableListOf<String>()
        var mode = "main"

        for (i in clauses.indices) {
            val clause = clauses[i]
            if (i > 0 && ASTEROID_CLAUSE_PREFIX.containsMatchIn(clause)) {
                mode = "ast"
                val body = clause.replaceFirst(ASTEROID_CLAUSE_PREFIX, "")
                asteroids.addAll(splitItems(body))
                continue
            }
            if (i > 0 && SATELLITE_CLAUSE_PREFIX.containsMatchIn(clause)) {
                mode = "sat"
                val body = clause.replaceFirst(SATELLITE_CLAUSE_PREFIX, "")
                satellites.addAll(splitItems(body))
                continue
            }
            when (mode) {
                "sat" -> satellites.addAll(splitItems(clause))
                "ast" -> asteroids.addAll(splitItems(clause))
                else -> mainParts.add(clause)
            }
        }

        return MultiBodyResult(
            mainClause = mainParts.joinToString("，").ifEmpty { clauses[0] },
            satellites = satellites.distinct().take(8),
            asteroids = asteroids.distinct().take(8)
        )
    }

    fun classifyNebulaInput(
        raw: String,
        nowMs: Long = System.currentTimeMillis(),
        today: LocalDate = LocalDate.now(),
        focusedPlanetKey: String? = null,
        preferKind: NebulaInputPreferKind? = null,
        zone: ZoneId = ZoneId.systemDefault()
    ): NebulaIntent {
        val text = raw.trim()
        if (text.isEmpty()) return NebulaIntent.Empty

        if (AUTO_SCHEDULE_PATTERN.containsMatchIn(text)) {
            return NebulaIntent.AutoSchedule
        }

        TO_PC_REGEX.find(text)?.let { m ->
            val msg = m.groupValues[1].trim()
            if (msg.isNotEmpty()) return NebulaIntent.ToPc(msg)
        }

        if (MOVE_DAY_REGEX.containsMatchIn(text) ||
            (SAME_DAY_MOVE_REGEX.containsMatchIn(text) && LocalAiEngine.parseTimeMinutes(text) != null) ||
            CANCEL_REGEX.containsMatchIn(text) ||
            DONE_REGEX.containsMatchIn(text)
        ) {
            return NebulaIntent.RescheduleOrCancel(text, "日程改期 / 操作 · $text")
        }

        val decomposed = decomposeMultiBody(text)
        val parsedDayOffset = LocalAiEngine.parseTargetDayOffset(decomposed.mainClause, today)
            ?: LocalAiEngine.parseTargetDayOffset(text, today)
            ?: 0

        val rangeMatch = TIME_RANGE_PATTERN.find(decomposed.mainClause) ?: TIME_RANGE_PATTERN.find(text)
        val parsedStartMin = if (rangeMatch != null) {
            LocalAiEngine.parseTimeMinutes(rangeMatch.groupValues[1])
        } else {
            LocalAiEngine.parseTimeMinutes(decomposed.mainClause) ?: LocalAiEngine.parseTimeMinutes(text)
        }
        val parsedEndMinFromRange = if (rangeMatch != null) {
            LocalAiEngine.parseTimeMinutes(rangeMatch.groupValues[2])
        } else {
            null
        }

        val isDeadline = DEADLINE_PATTERN.containsMatchIn(text) &&
            (!text.contains("点") || focusedPlanetKey != null || preferKind == NebulaInputPreferKind.SATELLITE) &&
            rangeMatch == null
        if (parsedStartMin != null && !isDeadline) {
            val durationMin = if (parsedEndMinFromRange != null && parsedEndMinFromRange > parsedStartMin) {
                parsedEndMinFromRange - parsedStartMin
            } else {
                extractDurationMinutes(decomposed.mainClause) ?: DEFAULT_PLANET_MINUTES
            }
            val endMin = min(23 * 60 + 55, parsedStartMin + durationMin)
            val dayStart = NebulaOrbitMath.dayStartMillis(parsedDayOffset, today, zone)
            val startAt = dayStart + parsedStartMin * NebulaOrbitMath.MINUTE_MS
            val endAt = dayStart + max(parsedStartMin + 15, endMin) * NebulaOrbitMath.MINUTE_MS
            val title = stripPlanetTitle(decomposed.mainClause)
            return NebulaIntent.Planet(
                title = title,
                dayOffset = parsedDayOffset,
                startMinute = parsedStartMin,
                endMinute = max(parsedStartMin + 15, endMin),
                startAt = startAt,
                endAt = endAt,
                category = NebulaOrbitMath.classifyCategory(title),
                satellites = decomposed.satellites,
                asteroids = decomposed.asteroids
            )
        }

        if (ASK_AI_PATTERN.containsMatchIn(text)) {
            return NebulaIntent.AskAi(text)
        }

        val relativeDeadlineAt = extractRelativeDeadlineAt(text, nowMs)
        val clockDeadlineAt = if (parsedStartMin != null && (isDeadline || preferKind == NebulaInputPreferKind.SATELLITE || focusedPlanetKey != null)) {
            NebulaOrbitMath.dayStartMillis(parsedDayOffset, today, zone) + parsedStartMin * NebulaOrbitMath.MINUTE_MS
        } else {
            null
        }
        val parsedDeadlineAt = relativeDeadlineAt ?: clockDeadlineAt

        val chore = tidy(text.replaceFirst(CHORE_PREFIX, "")).ifEmpty { tidy(text) }
        val wantSatellite = preferKind == NebulaInputPreferKind.SATELLITE ||
            (preferKind != NebulaInputPreferKind.ASTEROID &&
                (focusedPlanetKey != null || (isDeadline && parsedDeadlineAt != null)))
        if (wantSatellite) {
            return NebulaIntent.Satellite(title = chore, deadlineAt = parsedDeadlineAt)
        }

        val estimatedMinutes = extractDurationMinutes(text)
        return NebulaIntent.Asteroid(
            title = chore,
            estimatedMinutes = estimatedMinutes,
            category = NebulaOrbitMath.classifyCategory(chore)
        )
    }

    private fun extractRelativeDeadlineAt(text: String, nowMs: Long): Long? {
        val m = RELATIVE_DEADLINE_PATTERN.find(text) ?: return null
        val amount = m.groupValues[1].toLongOrNull()?.coerceIn(1L, 720L) ?: return null
        val unit = m.groupValues[2]
        val mins = if (unit == "分钟") amount else amount * 60L
        return nowMs + mins * NebulaOrbitMath.MINUTE_MS
    }

    private fun stripPlanetTitle(mainClause: String): String {
        var s = mainClause
            .replace(TIME_RANGE_PATTERN, "")
            .replace(Regex("(这周|本周|下周)?(?:周|星期|礼拜)[一二三四五六日天]"), "")
            .replace(Regex("(今天|今日|明天|明日|后天)"), "")
            .replace(
                Regex("(早上|清晨|上午|中午|下午|傍晚|晚上|今晚)?\\s*([0-2]?\\d|[一二三四五六七八九十两]+)\\s*[:：点时]\\s*(\\d{1,2}|半|一刻|三刻)?分?"),
                ""
            )
            .replace(DURATION_HINT_PATTERN, "")
            .replace(Regex("^(请|帮我|麻烦)?(安排|加个|加一个|添加|新建|创建)?"), "")
            .replaceFirst(CHORE_PREFIX, "")
            .trim()
        s = tidy(s)
        return s.ifEmpty { tidy(mainClause).ifEmpty { "新行星日程" } }
    }

    fun previewText(
        intent: NebulaIntent,
        today: LocalDate,
        anchorTitle: String?
    ): String? = when (intent) {
        is NebulaIntent.Empty -> null
        is NebulaIntent.AutoSchedule -> "AI 见缝插针 · 自动把外围小行星排入今日空档"
        is NebulaIntent.ToPc -> "跨网传话给电脑 · 「${intent.message}」"
        is NebulaIntent.RescheduleOrCancel -> intent.preview
        is NebulaIntent.AskAi -> "星云助理 · 查询今日轨道空档与安排"
        is NebulaIntent.Planet -> {
            val todayStart = NebulaOrbitMath.dayStartMillis(0, today)
            val whenLabel = if (NebulaOrbitMath.startOfDayOf(intent.startAt) == todayStart) {
                "今天 ${NebulaOrbitMath.formatHourMinute(intent.startAt)}"
            } else {
                "${NebulaOrbitMath.formatDateShort(intent.startAt)} ${NebulaOrbitMath.formatHourMinute(intent.startAt)}"
            }
            val extras = buildList {
                if (intent.satellites.isNotEmpty()) add("${intent.satellites.size} 颗卫星")
                if (intent.asteroids.isNotEmpty()) add("${intent.asteroids.size} 颗小行星")
            }
            val suffix = if (extras.isNotEmpty()) "（含 ${extras.joinToString(" + ")}）" else ""
            "大行星 · $whenLabel · ${intent.title}$suffix"
        }
        is NebulaIntent.Asteroid -> {
            val mins = if (intent.estimatedMinutes != null) " · 约 ${intent.estimatedMinutes} 分钟" else ""
            "小行星 · 落入外围待办带 · ${intent.title}$mins"
        }
        is NebulaIntent.Satellite -> {
            val dlSuffix = intent.deadlineAt?.let { " · 截止 ${NebulaOrbitMath.formatHourMinute(it)}" } ?: ""
            if (!anchorTitle.isNullOrBlank()) {
                "卫星 · 绕「$anchorTitle」转 · ${intent.title}$dlSuffix"
            } else {
                "卫星 · ${intent.title}$dlSuffix"
            }
        }
    }

    fun planAsteroidAutoSchedule(
        asteroids: List<AsteroidItem>,
        planets: List<PlanetSource>,
        dayStart: Long,
        nowMs: Long,
        isToday: Boolean
    ): AutoSchedulePlan {
        if (asteroids.isEmpty()) return AutoSchedulePlan(emptyList(), emptyList())

        val gaps = NebulaOrbitMath.computeOrbitGaps(planets, dayStart, nowMs, isToday, MIN_FIT_MINUTES)
            .map { mutableGap -> mutableGap.startAt to mutableGap.endAt }
            .toMutableList()
        val cursors = LongArray(gaps.size) { gaps[it].first }

        val scheduled = mutableListOf<PlannedAsteroidSlot>()
        val unscheduled = mutableListOf<String>()

        for (ast in asteroids) {
            val desiredMins = (ast.estimatedMinutes ?: DEFAULT_ASTEROID_MINUTES).coerceIn(15, 120)
            val desiredMs = desiredMins.toLong() * NebulaOrbitMath.MINUTE_MS
            var placed = false

            for (idx in gaps.indices) {
                val endAtLimit = gaps[idx].second
                val availMs = endAtLimit - cursors[idx]
                if (availMs >= desiredMs) {
                    val startAt = cursors[idx]
                    val endAt = startAt + desiredMs
                    scheduled.add(PlannedAsteroidSlot(ast.id, ast.title, startAt, endAt))
                    cursors[idx] = endAt + BUFFER_MS
                    placed = true
                    break
                }
                if (availMs >= MIN_FIT_MINUTES.toLong() * NebulaOrbitMath.MINUTE_MS) {
                    val startAt = cursors[idx]
                    val endAt = endAtLimit
                    scheduled.add(PlannedAsteroidSlot(ast.id, ast.title, startAt, endAt))
                    cursors[idx] = endAtLimit
                    placed = true
                    break
                }
            }

            if (!placed) {
                unscheduled.add(ast.title)
            }
        }

        return AutoSchedulePlan(scheduled = scheduled, unscheduled = unscheduled)
    }
}
