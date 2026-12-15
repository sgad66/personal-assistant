package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.AiFeedback
import com.personalassistant.mobile.model.EventStatus
import com.personalassistant.mobile.model.GoalItem
import com.personalassistant.mobile.model.GoalMilestone
import com.personalassistant.mobile.model.ScheduleItem
import com.personalassistant.mobile.model.TodoItem
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.util.UUID

data class AiEngineState(
    val events: List<ScheduleItem>,
    val todos: List<TodoItem>,
    val goals: List<GoalItem>
)

data class AiExecutionResult(
    val nextState: AiEngineState,
    val feedback: AiFeedback
)

object LocalAiEngine {

    fun buildDailySummary(events: List<ScheduleItem>, todos: List<TodoItem>, referenceMinute: Int = 14 * 60 + 10): String {
        val todayEvents = events.filter { it.dayOffset == 0 }.sortedBy { it.startMinute }
        val weekTotal = events.size
        val undoneTodos = todos.filter { !it.done }
        val highCount = undoneTodos.count { it.isHighPriority }
        val nextEvt = todayEvents.firstOrNull { it.status == EventStatus.UPCOMING && it.startMinute >= referenceMinute }
            ?: todayEvents.firstOrNull { it.status == EventStatus.UPCOMING }

        if (todayEvents.isEmpty() && undoneTodos.isEmpty()) {
            return "今日日程与待办已清空，本周共 $weekTotal 项安排，可做轻量复盘。"
        }
        val gapHint = if (nextEvt != null && nextEvt.startMinute > referenceMinute) {
            val gap = nextEvt.startMinute - referenceMinute
            if (gap >= 25) "${ScheduleItem.formatMinute(nextEvt.startMinute)}「${nextEvt.title}」前有 ${gap} 分钟空档"
            else "即将进入 ${ScheduleItem.formatMinute(nextEvt.startMinute)}「${nextEvt.title}」"
        } else {
            "今日主线日程接近收尾"
        }
        val todoHint = when {
            undoneTodos.isEmpty() -> "待办已全部完成"
            highCount > 0 -> "待办 ${undoneTodos.size} 项（含 ${highCount} 项高优）"
            else -> "待办剩 ${undoneTodos.size} 项"
        }
        return "今日 ${todayEvents.size} 项（本周共 $weekTotal 项），$gapHint，$todoHint。"
    }

    fun execute(rawInput: String, state: AiEngineState, today: LocalDate = LocalDate.now()): AiExecutionResult {
        val text = rawInput.trim()
        if (text.isEmpty()) {
            return AiExecutionResult(state, AiFeedback("请输入日程、待办或目标指令。", canUndo = false))
        }

        // 1. 发消息给电脑
        val toPcRegex = Regex("^(?:发给电脑|告诉电脑|通知电脑|同步给电脑)[：: ]*(.+)$")
        toPcRegex.find(text)?.let { match ->
            val msg = match.groupValues[1].trim()
            if (msg.isNotEmpty()) {
                return AiExecutionResult(
                    nextState = state,
                    feedback = AiFeedback(
                        message = "正在发送给电脑：「$msg」",
                        canUndo = false,
                        outboundToPcText = msg
                    )
                )
            }
        }

        // 2. 空档/负载问答
        if (Regex("(空档|有空|空闲|还剩什么|今天安排)").containsMatchIn(text) && !Regex("(加|建|改|删|取消)").containsMatchIn(text)) {
            return AiExecutionResult(state, AiFeedback(buildGapAnswer(state), canUndo = false))
        }

        // 3. 改期到明天 / 后天 / 周一~周日
        val moveDayRegex = Regex("(.*?)(?:改到|挪到|推迟到|移到|延后到)\\s*((?:这周|本周|下周)?(?:今天|今日|明天|明日|后天|(?:周|星期|礼拜)[一二三四五六日天]))(.*)")
        moveDayRegex.find(text)?.let { match ->
            val targetDayToken = match.groupValues[2]
            val targetOffset = parseTargetDayOffset(targetDayToken, today)
            if (targetOffset != null) {
                val targetHint = (match.groupValues[1] + " " + match.groupValues[3]).trim()
                val matched = findBestEvent(state.events.filter { it.dayOffset == 0 }, targetHint)
                    ?: findBestEvent(state.events, targetHint)
                if (matched != null) {
                    val explicitTargetTime = parseTimeMinutes(match.groupValues[3])
                    val duration = (matched.endMinute - matched.startMinute).coerceAtLeast(20)
                    val newStart = explicitTargetTime ?: matched.startMinute
                    val updatedEvt = matched.copy(
                        startMinute = newStart,
                        endMinute = (newStart + duration).coerceAtMost(23 * 60 + 55),
                        dayOffset = targetOffset,
                        status = if (targetOffset < 0) EventStatus.ENDED else EventStatus.UPCOMING
                    )
                    val nextEvents = state.events.map { if (it.id == matched.id) updatedEvt else it }
                        .sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
                    return AiExecutionResult(
                        nextState = state.copy(events = nextEvents),
                        feedback = AiFeedback(
                            message = "已将「${ScheduleItem.formatMinute(matched.startMinute)} ${matched.title}」改到${formatDayLabel(targetOffset, today)} ${updatedEvt.timeRangeText}。",
                            canUndo = true,
                            highlightId = updatedEvt.id,
                            focusDayOffset = targetOffset
                        )
                    )
                }
            }
        }

        // 4. 同日改时间
        val sameDayMoveRegex = Regex("(.+?)(?:改到|挪到|改在|推迟到)(.+)")
        sameDayMoveRegex.find(text)?.let { match ->
            val newTime = parseTimeMinutes(match.groupValues[2])
            if (newTime != null) {
                val matched = findBestEvent(state.events.filter { it.dayOffset == 0 }, match.groupValues[1])
                    ?: findBestEvent(state.events, match.groupValues[1])
                if (matched != null) {
                    val duration = (matched.endMinute - matched.startMinute).coerceAtLeast(20)
                    val updatedEvt = matched.copy(
                        startMinute = newTime,
                        endMinute = (newTime + duration).coerceAtMost(23 * 60 + 55),
                        status = EventStatus.UPCOMING
                    )
                    val nextEvents = state.events.map { if (it.id == matched.id) updatedEvt else it }
                        .sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
                    return AiExecutionResult(
                        nextState = state.copy(events = nextEvents),
                        feedback = AiFeedback(
                            message = "已将「${matched.title}」调整至${formatDayLabel(updatedEvt.dayOffset, today)} ${updatedEvt.timeRangeText}。",
                            canUndo = true,
                            highlightId = updatedEvt.id,
                            focusDayOffset = updatedEvt.dayOffset
                        )
                    )
                }
            }
        }

        // 5. 取消 / 删除日程
        val cancelRegex = Regex("^(?:取消|删掉|删除|移除)(.+)$")
        cancelRegex.find(text)?.let { match ->
            val hint = match.groupValues[1]
            val matchedEvt = findBestEvent(state.events, hint)
            if (matchedEvt != null) {
                return AiExecutionResult(
                    nextState = state.copy(events = state.events.filterNot { it.id == matchedEvt.id }),
                    feedback = AiFeedback(
                        message = "已取消「${matchedEvt.timeRangeText} ${matchedEvt.title}」。",
                        canUndo = true
                    )
                )
            }
        }

        // 6. 完成待办或目标步骤
        val doneRegex = Regex("^(?:完成|做完了|勾掉|搞定|打卡)[：: ]*(.+)$")
        doneRegex.find(text)?.let { match ->
            val keyword = cleanActionPhrase(match.groupValues[1])
            val todoMatch = state.todos.firstOrNull { !it.done && scoreMatch(it.title, keyword) > 0 }
            if (todoMatch != null) {
                val nextTodos = state.todos.map {
                    if (it.id == todoMatch.id) it.copy(done = true, priorityLabel = "已完成") else it
                }
                return AiExecutionResult(
                    nextState = state.copy(todos = nextTodos),
                    feedback = AiFeedback(
                        message = "已勾选完成待办「${todoMatch.title}」。",
                        canUndo = true,
                        highlightId = todoMatch.id
                    )
                )
            }
            for (goal in state.goals) {
                val step = goal.milestones.firstOrNull { !it.done && (scoreMatch(it.title, keyword) > 0 || scoreMatch(goal.title, keyword) > 0) }
                if (step != null) {
                    val nextGoals = state.goals.map { g ->
                        if (g.id != goal.id) g
                        else g.copy(milestones = g.milestones.map { m -> if (m.id == step.id) m.copy(done = true) else m })
                    }
                    val updatedGoal = nextGoals.first { it.id == goal.id }
                    return AiExecutionResult(
                        nextState = state.copy(goals = nextGoals),
                        feedback = AiFeedback(
                            message = "已推进目标「${goal.title}」：完成「${step.title}」（${updatedGoal.progressPercent}%）。",
                            canUndo = true,
                            highlightId = goal.id
                        )
                    )
                }
            }
        }

        // 7. 新增目标
        val goalRegex = Regex("^(?:新增目标|新建目标|新目标|目标)[：: ]+(.+)$")
        goalRegex.find(text)?.let { match ->
            val title = cleanActionPhrase(match.groupValues[1]).take(36)
            if (title.isNotEmpty()) {
                val id = "goal-${UUID.randomUUID().toString().take(8)}"
                val newGoal = GoalItem(
                    id = id,
                    title = title,
                    categoryLabel = "自定义",
                    cycleLabel = "进行中",
                    milestones = listOf(
                        GoalMilestone("$id-1", "梳理「$title」的关键材料与计划"),
                        GoalMilestone("$id-2", "完成核心阶段实践推进"),
                        GoalMilestone("$id-3", "最终检查并归档复盘")
                    )
                )
                return AiExecutionResult(
                    nextState = state.copy(goals = listOf(newGoal) + state.goals),
                    feedback = AiFeedback(
                        message = "已创建目标「$title」并拆解 3 个阶段节点。",
                        canUndo = true,
                        highlightId = id
                    )
                )
            }
        }

        // 8. 新增待办
        val isExplicitTodo = Regex("(待办|提醒我|别忘了|记得)").containsMatchIn(text)
        val parsedTime = parseTimeMinutes(text)
        if (isExplicitTodo || (parsedTime == null && !Regex("^(安排|日程)").containsMatchIn(text))) {
            val cleanTodo = extractTodoTitle(text)
            if (cleanTodo.isNotEmpty()) {
                val isHigh = Regex("(高优|紧急|重要|马上|务必|前交|截止)").containsMatchIn(text)
                val id = "todo-${UUID.randomUUID().toString().take(8)}"
                val newTodo = TodoItem(
                    id = id,
                    title = cleanTodo,
                    done = false,
                    priorityLabel = if (isHigh) "高优" else "今日",
                    isHighPriority = isHigh,
                    dueLabel = if (isHigh) "优先处理" else "AI 添加"
                )
                return AiExecutionResult(
                    nextState = state.copy(todos = listOf(newTodo) + state.todos),
                    feedback = AiFeedback(
                        message = "已将「$cleanTodo」加入待办清单。",
                        canUndo = true,
                        highlightId = id
                    )
                )
            }
        }

        // 9. 新增日程（包含明确时间）
        if (parsedTime != null) {
            val dayOffset = parseTargetDayOffset(text, today) ?: 0
            val title = extractEventTitle(text)
            val id = "evt-${UUID.randomUUID().toString().take(8)}"
            val newEvt = ScheduleItem(
                id = id,
                title = title,
                startMinute = parsedTime,
                endMinute = (parsedTime + 45).coerceAtMost(23 * 60 + 55),
                location = if (dayOffset != 0) "待定" else "已排程",
                tag = "AI 安排",
                status = if (dayOffset < 0) EventStatus.ENDED else EventStatus.UPCOMING,
                dayOffset = dayOffset
            )
            val nextEvents = (state.events + newEvt).sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
            return AiExecutionResult(
                nextState = state.copy(events = nextEvents),
                feedback = AiFeedback(
                    message = "已为你安排${formatDayLabel(dayOffset, today)} ${newEvt.timeRangeText}「$title」。",
                    canUndo = true,
                    highlightId = id,
                    focusDayOffset = dayOffset
                )
            )
        }

        return AiExecutionResult(
            state,
            AiFeedback("暂未识别出明确的时间或待办动作，你可以试试「把买教材加进待办」或「把下午3点的会改到周四」。", canUndo = false)
        )
    }

    fun parseTargetDayOffset(text: String, today: LocalDate = LocalDate.now()): Int? {
        if (text.contains("后天")) return 2
        if (text.contains("明天") || text.contains("明日")) return 1
        if (text.contains("今天") || text.contains("今日")) return 0

        val weekMatch = Regex("(这周|本周|下周)?(?:周|星期|礼拜)([一二三四五六日天])").find(text) ?: return null
        val prefix = weekMatch.groupValues[1]
        val targetDow = when (weekMatch.groupValues[2]) {
            "一" -> DayOfWeek.MONDAY
            "二" -> DayOfWeek.TUESDAY
            "三" -> DayOfWeek.WEDNESDAY
            "四" -> DayOfWeek.THURSDAY
            "五" -> DayOfWeek.FRIDAY
            "六" -> DayOfWeek.SATURDAY
            "日", "天" -> DayOfWeek.SUNDAY
            else -> return null
        }
        val monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        val targetDate = monday.plusDays((targetDow.value - DayOfWeek.MONDAY.value).toLong())
            .let { if (prefix == "下周") it.plusWeeks(1) else it }
        return ChronoUnit.DAYS.between(today, targetDate).toInt()
    }

    private fun formatDayLabel(dayOffset: Int, today: LocalDate): String = when (dayOffset) {
        0 -> "今日"
        1 -> "明天"
        2 -> "后天"
        else -> {
            val d = today.plusDays(dayOffset.toLong())
            val w = when (d.dayOfWeek) {
                DayOfWeek.MONDAY -> "周一"
                DayOfWeek.TUESDAY -> "周二"
                DayOfWeek.WEDNESDAY -> "周三"
                DayOfWeek.THURSDAY -> "周四"
                DayOfWeek.FRIDAY -> "周五"
                DayOfWeek.SATURDAY -> "周六"
                DayOfWeek.SUNDAY -> "周日"
            }
            "${d.monthValue}月${d.dayOfMonth}日($w)"
        }
    }

    private fun buildGapAnswer(state: AiEngineState): String {
        val today = state.events.filter { it.dayOffset == 0 }.sortedBy { it.startMinute }
        val gaps = mutableListOf<String>()
        var cursor = 14 * 60 + 10
        for (evt in today) {
            if (evt.endMinute <= cursor) continue
            if (evt.startMinute - cursor >= 25) {
                gaps.add("${ScheduleItem.formatMinute(cursor)}–${ScheduleItem.formatMinute(evt.startMinute)}")
            }
            cursor = maxOf(cursor, evt.endMinute)
        }
        if (21 * 60 + 30 - cursor >= 30) {
            gaps.add("${ScheduleItem.formatMinute(cursor)}–21:30")
        }
        val undoneCount = state.todos.count { !it.done }
        val gapText = if (gaps.isEmpty()) "今天剩余时段较满" else "今日空档有 ${gaps.take(2).joinToString("、")}"
        return "$gapText；当前还剩 $undoneCount 项未完成待办。"
    }

    private fun findBestEvent(events: List<ScheduleItem>, hint: String): ScheduleItem? {
        val hintTime = parseTimeMinutes(hint)
        if (hintTime != null) {
            val byTime = events.minByOrNull { kotlin.math.abs(it.startMinute - hintTime) }
            if (byTime != null && kotlin.math.abs(byTime.startMinute - hintTime) <= 60) {
                return byTime
            }
        }
        val cleaned = cleanActionPhrase(hint)
        return events
            .map { it to scoreMatch(it.title + " " + it.location + " " + it.tag, cleaned) }
            .filter { it.second > 0 }
            .maxByOrNull { it.second }
            ?.first
    }

    private fun scoreMatch(haystack: String, needle: String): Int {
        if (needle.isEmpty()) return 0
        var score = 0
        if (haystack.contains(needle, ignoreCase = true)) score += 10
        val tokens = needle.replace(Regex("[的了把将今天下午上午晚上点分个项会]"), " ").trim()
        for (ch in tokens) {
            if (!ch.isWhitespace() && haystack.contains(ch)) score += 1
        }
        if (needle.contains("会") && haystack.contains("会")) score += 3
        return score
    }

    private fun extractTodoTitle(raw: String): String {
        var s = raw
            .replace(Regex("^(请|帮我|麻烦)?(把|将)?"), "")
            .replace(Regex("(加进|添加到|加入|放进|记入|写进)待办(清单)?$"), "")
            .replace(Regex("^(待办|提醒我|别忘了|记得)[：: ]*"), "")
            .trim()
        s = s.replace(Regex("[。！!]$"), "").trim()
        return s.take(40)
    }

    private fun extractEventTitle(raw: String): String {
        var s = raw
            .replace(Regex("(这周|本周|下周)?(?:周|星期|礼拜)[一二三四五六日天]"), "")
            .replace(Regex("(今天|明天|明日|后天)"), "")
            .replace(Regex("(早上|清晨|上午|中午|下午|傍晚|晚上|今晚)?\\s*([0-2]?\\d|[一二三四五六七八九十两]+)\\s*[:：点时]\\s*(\\d{1,2}|半|一刻|三刻)?分?"), "")
            .replace(Regex("^(请|帮我|麻烦)?(安排|加个|加一个|添加|新建|创建)?"), "")
            .trim()
        s = s.replace(Regex("[。！!]$"), "").trim()
        return if (s.isEmpty()) "新日程安排" else s.take(36)
    }

    private fun cleanActionPhrase(raw: String): String =
        raw.replace(Regex("^(把|将|那个|这个|一下|的)+"), "")
            .replace(Regex("[。！!？?]$"), "")
            .trim()

    fun parseTimeMinutes(raw: String): Int? {
        val colonMatch = Regex("(?<!\\d)([01]?\\d|2[0-3])[:：]([0-5]\\d)(?!\\d)").find(raw)
        if (colonMatch != null) {
            val h = colonMatch.groupValues[1].toInt()
            val m = colonMatch.groupValues[2].toInt()
            return h * 60 + m
        }

        val cnMatch = Regex("(早上|清晨|上午|中午|下午|傍晚|晚上|今晚)?\\s*(\\d{1,2}|[一二三四五六七八九十两]{1,3})\\s*[点时]\\s*(\\d{1,2}|半|一刻|三刻)?分?").find(raw)
            ?: return null
        val period = cnMatch.groupValues[1]
        var hour = parseCnOrInt(cnMatch.groupValues[2]) ?: return null
        val minPart = cnMatch.groupValues[3]
        val minute = when (minPart) {
            "" -> 0
            "半" -> 30
            "一刻" -> 15
            "三刻" -> 45
            else -> minPart.toIntOrNull()?.coerceIn(0, 59) ?: 0
        }
        if (period in listOf("下午", "傍晚", "晚上", "今晚") && hour in 1..11) {
            hour += 12
        } else if (period == "中午" && hour in 1..10) {
            hour += 12
        }
        if (hour !in 0..23) return null
        return hour * 60 + minute
    }

    private fun parseCnOrInt(token: String): Int? {
        token.toIntOrNull()?.let { return it }
        val map = mapOf(
            '零' to 0, '一' to 1, '二' to 2, '两' to 2, '三' to 3, '四' to 4,
            '五' to 5, '六' to 6, '七' to 7, '八' to 8, '九' to 9, '十' to 10
        )
        if (token.length == 1) return map[token[0]]
        if (token.startsWith("十") && token.length == 2) return 10 + (map[token[1]] ?: return null)
        if (token.endsWith("十") && token.length == 2) return (map[token[0]] ?: return null) * 10
        if (token.length == 3 && token[1] == '十') {
            val tens = map[token[0]] ?: return null
            val ones = map[token[2]] ?: return null
            return tens * 10 + ones
        }
        return null
    }
}
