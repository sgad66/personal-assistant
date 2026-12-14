package com.personalassistant.mobile.model

import kotlinx.serialization.Serializable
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
    GOALS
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
    val outboundToPcText: String? = null
)

@Serializable
data class PersistedScheduleState(
    val events: List<ScheduleItem>,
    val todos: List<TodoItem>,
    val goals: List<GoalItem>,
    val wanMessages: List<WanChatMsg> = emptyList(),
    val pairCode: String = "",
    val deviceName: String = "我的安卓手机",
    val wanAutoConnect: Boolean = false
)

object SampleScheduleData {
    fun initialEvents(): List<ScheduleItem> = listOf(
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
                GoalMilestone("g2-m1", "敲定首屏日程时间轴与待办同屏排版", done = true),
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
