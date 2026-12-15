package com.personalassistant.mobile.model

import kotlinx.serialization.Serializable

@Serializable
enum class AppFontPreset(
    val storageKey: String,
    val label: String,
    val description: String,
    val samplePrimary: String,
    val sampleMeta: String
) {
    DEFAULT(
        storageKey = "default",
        label = "星云默认",
        description = "沿用星云原版搭配（时钟衬线 + 正文系统字体）",
        samplePrimary = "晨光星轨",
        sampleMeta = "Aa 09:30"
    ),
    SANS(
        storageKey = "sans",
        label = "清朗黑体",
        description = "统一现代无衬线字体，简洁利落",
        samplePrimary = "晨光星轨",
        sampleMeta = "Aa 09:30"
    ),
    SERIF(
        storageKey = "serif",
        label = "书页宋体",
        description = "优雅衬线与宋体气质，阅读更沉静",
        samplePrimary = "晨光星轨",
        sampleMeta = "Aa 09:30"
    ),
    MONO(
        storageKey = "mono",
        label = "终端等宽",
        description = "清晰等宽字符与数字，排程对齐直观",
        samplePrimary = "晨光星轨",
        sampleMeta = "Aa 09:30"
    ),
    CURSIVE(
        storageKey = "cursive",
        label = "轻逸手写",
        description = "柔和手写笔触，让时间与数字更有温度",
        samplePrimary = "晨光星轨",
        sampleMeta = "Aa 09:30"
    );

    companion object {
        fun fromStorageKey(raw: String?): AppFontPreset {
            if (raw.isNullOrBlank()) return DEFAULT
            return entries.firstOrNull {
                it.storageKey.equals(raw.trim(), ignoreCase = true) ||
                    it.name.equals(raw.trim(), ignoreCase = true)
            } ?: DEFAULT
        }
    }
}

@Serializable
enum class AppFontScale(
    val storageKey: String,
    val label: String,
    val scale: Float
) {
    COMPACT("compact", "紧凑", 0.90f),
    STANDARD("standard", "标准", 1.00f),
    COMFORT("comfort", "舒适", 1.10f),
    LARGE("large", "偏大", 1.20f);

    companion object {
        fun fromStorageKey(raw: String?): AppFontScale {
            if (raw.isNullOrBlank()) return STANDARD
            return entries.firstOrNull {
                it.storageKey.equals(raw.trim(), ignoreCase = true) ||
                    it.name.equals(raw.trim(), ignoreCase = true)
            } ?: STANDARD
        }
    }
}

data class LocalDataSummary(
    val eventCount: Int,
    val todoCount: Int,
    val goalCount: Int,
    val satelliteCount: Int,
    val asteroidCount: Int,
    val monitorSourceCount: Int,
    val wanMessageCount: Int,
    val hasPairCode: Boolean,
    val categoryOverrideCount: Int
) {
    val totalRecordCount: Int
        get() = eventCount + todoCount + goalCount + satelliteCount +
            asteroidCount + monitorSourceCount + wanMessageCount

    val hasAnyData: Boolean
        get() = totalRecordCount > 0 || hasPairCode || categoryOverrideCount > 0

    fun formatParts(): List<String> = buildList {
        if (eventCount > 0) add("日程 $eventCount 条")
        if (todoCount > 0) add("待办 $todoCount 条")
        if (goalCount > 0) add("目标 $goalCount 个")
        if (satelliteCount > 0) add("卫星 $satelliteCount 颗")
        if (asteroidCount > 0) add("小行星 $asteroidCount 颗")
        if (monitorSourceCount > 0) add("监控源 $monitorSourceCount 个")
        if (wanMessageCount > 0) add("电脑消息 $wanMessageCount 条")
        if (hasPairCode) add("电脑配对配置")
    }
}
