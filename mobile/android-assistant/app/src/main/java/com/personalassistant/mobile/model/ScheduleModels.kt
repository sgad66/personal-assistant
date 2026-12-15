package com.personalassistant.mobile.model

import kotlinx.serialization.Serializable
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import kotlin.math.roundToInt

@Serializable
enum class EventStatus {
    ENDED,
    ACTIVE,
    UPCOMING
}

@Serializable
data class ScheduleItem(
    val id: String,
    val title: String,
    val startMinute: Int,
    val endMinute: Int,
    val location: String = "",
    val tag: String = "",
    val status: EventStatus = EventStatus.UPCOMING,
    val dayOffset: Int = 0,
    val fromDesktop: Boolean = false
) {
    val timeRangeText: String
        get() = "${formatMinute(startMinute)}–${formatMinute(endMinute)}"

    companion object {
        fun formatMinute(totalMinutes: Int): String {
            val clamped = totalMinutes.coerceIn(0, 23 * 60 + 59)
            val h = clamped / 60
            val m = clamped % 60
            return "%02d:%02d".format(h, m)
        }
    }
}

@Serializable
data class TodoItem(
    val id: String,
    val title: String,
    val done: Boolean = false,
    val priorityLabel: String = "今日",
    val isHighPriority: Boolean = false,
    val dueLabel: String = "",
    val fromDesktop: Boolean = false
)

@Serializable
data class GoalMilestone(
    val id: String,
    val title: String,
    val done: Boolean = false
)

@Serializable
data class GoalItem(
    val id: String,
    val title: String,
    val categoryLabel: String,
    val cycleLabel: String,
    val milestones: List<GoalMilestone>
) {
    val doneCount: Int
        get() = milestones.count { it.done }

    val progressPercent: Int
        get() = if (milestones.isEmpty()) 0 else ((doneCount * 100.0) / milestones.size).roundToInt()
}

@Serializable
data class WanChatMsg(
    val msgId: String,
    val fromId: String,
    val fromName: String,
    val fromRole: String,
    val text: String,
    val sentAt: Long,
    val delivered: Boolean = false
)

enum class MainTab {
    TODAY,
    GOALS,
    MONITOR,
    SETTINGS
}

enum class WeekViewMode {
    CLEAR,
    FULL
}

enum class WanStatus {
    DISABLED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    ERROR
}

data class WanPeer(
    val deviceId: String,
    val name: String,
    val role: String,
    val lastSeenAt: Long
)

data class AiFeedback(
    val message: String,
    val canUndo: Boolean = false,
    val highlightId: String? = null,
    val outboundToPcText: String? = null,
    val focusDayOffset: Int? = null
)

@Serializable
data class PersistedScheduleState(
    val events: List<ScheduleItem>,
    val todos: List<TodoItem>,
    val goals: List<GoalItem>,
    val wanMessages: List<WanChatMsg> = emptyList(),
    val pairCode: String = "",
    val deviceName: String = "我的安卓手机",
    val wanAutoConnect: Boolean = false,
    val satellites: List<SatelliteItem> = emptyList(),
    val asteroids: List<AsteroidItem> = emptyList(),
    val categoryOverrides: Map<String, PlanetCategory> = emptyMap(),
    val nebulaSeeded: Boolean = false
)

object SampleScheduleData {
    fun weekDays(today: LocalDate = LocalDate.now()): List<LocalDate> {
        val monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        return (0L..6L).map { monday.plusDays(it) }
    }

    fun initialTodayEvents(): List<ScheduleItem> = listOf(
        ScheduleItem(
            id = "evt-1",
            title = "晨间课程导学与文献速览",
            startMinute = 9 * 60 + 30,
            endMinute = 10 * 60 + 15,
            location = "图书馆三层",
            tag = "已结束",
            status = EventStatus.ENDED,
            dayOffset = 0
        ),
        ScheduleItem(
            id = "evt-2",
            title = "数据结构实验代码联调",
            startMinute = 13 * 60 + 30,
            endMinute = 14 * 60 + 10,
            location = "教三 402",
            tag = "核心",
            status = EventStatus.ACTIVE,
            dayOffset = 0
        ),
        ScheduleItem(
            id = "evt-3",
            title = "产品体验评审会",
            startMinute = 15 * 60,
            endMinute = 16 * 60,
            location = "线上腾讯会议",
            tag = "弹性",
            status = EventStatus.UPCOMING,
            dayOffset = 0
        ),
        ScheduleItem(
            id = "evt-4",
            title = "操场 5 公里轻松跑",
            startMinute = 19 * 60 + 30,
            endMinute = 20 * 60 + 20,
            location = "西操场",
            tag = "习惯",
            status = EventStatus.UPCOMING,
            dayOffset = 0
        )
    )

    fun weekSupplementEvents(today: LocalDate = LocalDate.now()): List<ScheduleItem> {
        val out = mutableListOf<ScheduleItem>()
        for (date in weekDays(today)) {
            val offset = ChronoUnit.DAYS.between(today, date).toInt()
            if (offset == 0) continue
            val st = if (offset < 0) EventStatus.ENDED else EventStatus.UPCOMING
            val items = when (date.dayOfWeek) {
                DayOfWeek.MONDAY -> listOf(
                    ScheduleItem("evt-mon-1", "晨间课程导学与文献速览", 9 * 60 + 30, 10 * 60 + 15, "图书馆三层", "课程", st, offset),
                    ScheduleItem("evt-mon-2", "周一项目进度同步会", 15 * 60, 16 * 60, "线上会议", "核心", st, offset)
                )
                DayOfWeek.TUESDAY -> listOf(
                    ScheduleItem("evt-tue-1", "信号与系统课堂精讲", 10 * 60, 11 * 60 + 30, "教二 301", "课程", st, offset),
                    ScheduleItem("evt-tue-2", "实验室硬件联调", 16 * 60, 17 * 60 + 15, "科研楼 508", "实验", st, offset)
                )
                DayOfWeek.WEDNESDAY -> listOf(
                    ScheduleItem("evt-wed-1", "算法设计与分析习题课", 14 * 60, 15 * 60 + 30, "教三 205", "课程", st, offset),
                    ScheduleItem("evt-wed-2", "操场 5 公里间歇跑", 19 * 60 + 30, 20 * 60 + 20, "西操场", "习惯", st, offset)
                )
                DayOfWeek.THURSDAY -> listOf(
                    ScheduleItem("evt-thu-1", "导师课题组进度汇报", 9 * 60, 10 * 60 + 30, "科研楼 312", "核心", st, offset),
                    ScheduleItem("evt-thu-2", "英语学术写作研讨", 15 * 60, 16 * 60 + 15, "主楼 410", "弹性", st, offset)
                )
                DayOfWeek.FRIDAY -> listOf(
                    ScheduleItem("evt-fri-1", "通信原理实验验收", 10 * 60, 11 * 60 + 30, "实验楼 204", "重要", st, offset),
                    ScheduleItem("evt-fri-2", "本周学习复盘与下周规划", 16 * 60 + 30, 17 * 60 + 30, "图书馆自习区", "复盘", st, offset)
                )
                DayOfWeek.SATURDAY -> listOf(
                    ScheduleItem("evt-sat-1", "图书馆专题刷题与错题整理", 14 * 60 + 30, 16 * 60 + 30, "图书馆四层", "复习", st, offset)
                )
                DayOfWeek.SUNDAY -> listOf(
                    ScheduleItem("evt-sun-1", "整理下周课表与采购物资", 10 * 60 + 30, 11 * 60 + 30, "宿舍 / 超市", "生活", st, offset)
                )
            }
            out.addAll(items)
        }
        return out
    }

    fun initialEvents(today: LocalDate = LocalDate.now()): List<ScheduleItem> =
        (initialTodayEvents() + weekSupplementEvents(today))
            .sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))

    fun initialTodos(): List<TodoItem> = listOf(
        TodoItem(
            id = "todo-1",
            title = "回复导师邮件并确认周报提纲",
            done = true,
            priorityLabel = "已完成",
            isHighPriority = false,
            dueLabel = ""
        ),
        TodoItem(
            id = "todo-2",
            title = "提交通信原理实验报告 PDF",
            done = false,
            priorityLabel = "高优",
            isHighPriority = true,
            dueLabel = "18:00前"
        ),
        TodoItem(
            id = "todo-3",
            title = "去南门驿站取专业书快递",
            done = false,
            priorityLabel = "顺路",
            isHighPriority = false,
            dueLabel = "南门驿站"
        ),
        TodoItem(
            id = "todo-4",
            title = "备份电脑桌面课程资料到移动盘",
            done = false,
            priorityLabel = "今日",
            isHighPriority = false,
            dueLabel = "晚间"
        )
    )

    fun initialGoals(): List<GoalItem> = listOf(
        GoalItem(
            id = "goal-1",
            title = "期末核心专业课冲刺复习",
            categoryLabel = "学业",
            cycleLabel = "距考试 12 天",
            milestones = listOf(
                GoalMilestone("g1-m1", "梳理第 1–4 章公式与高频错题", done = true),
                GoalMilestone("g1-m2", "完成首套历年真题限时自测", done = true),
                GoalMilestone("g1-m3", "复盘信号卷积与傅里叶变换专题", done = false),
                GoalMilestone("g1-m4", "汇总实验报告易错检查清单", done = false)
            )
        ),
        GoalItem(
            id = "goal-2",
            title = "个人助理安卓轻量端打磨",
            categoryLabel = "项目",
            cycleLabel = "本周冲刺",
            milestones = listOf(
                GoalMilestone("g2-m1", "敲定首屏本周日程与待办同屏排版", done = true),
                GoalMilestone("g2-m2", "打通手机与电脑异网加密消息互通", done = true),
                GoalMilestone("g2-m3", "邀请 3 位同学体验点击即输入改期", done = false)
            )
        ),
        GoalItem(
            id = "goal-3",
            title = "每周三次 5 公里夜跑",
            categoryLabel = "健康",
            cycleLabel = "第 4 周",
            milestones = listOf(
                GoalMilestone("g3-m1", "周二晚间 5km 匀速跑打卡", done = true),
                GoalMilestone("g3-m2", "周四室内核心训练替代打卡", done = true),
                GoalMilestone("g3-m3", "本周第 3 次 5km 放松慢跑", done = false)
            )
        )
    )
}
