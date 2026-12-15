package com.personalassistant.mobile.model

import androidx.compose.ui.graphics.Color
import kotlinx.serialization.Serializable

@Serializable
enum class PlanetCategory(val label: String) {
    WORK("工作"),
    STUDY("学习"),
    LIFE("生活"),
    PLAY("娱乐"),
    OTHER("其他")
}

data class GemHue(
    val name: String,
    val baseHex: Long,
    val lightHex: Long,
    val deepHex: Long,
    val glowR: Int,
    val glowG: Int,
    val glowB: Int
) {
    val baseColor: Color get() = Color(baseHex)
    val lightColor: Color get() = Color(lightHex)
    val deepColor: Color get() = Color(deepHex)
    fun glowColor(alpha: Float = 1f): Color =
        Color(glowR / 255f, glowG / 255f, glowB / 255f, alpha.coerceIn(0f, 1f))
}

val CATEGORY_HUES: Map<PlanetCategory, GemHue> = mapOf(
    PlanetCategory.WORK to GemHue(
        name = "sapphire",
        baseHex = 0xFF6EA8FF,
        lightHex = 0xFFE8F2FF,
        deepHex = 0xFF152D63,
        glowR = 110, glowG = 168, glowB = 255
    ),
    PlanetCategory.STUDY to GemHue(
        name = "amethyst",
        baseHex = 0xFFB396FF,
        lightHex = 0xFFF0E9FF,
        deepHex = 0xFF32216B,
        glowR = 179, glowG = 150, glowB = 255
    ),
    PlanetCategory.LIFE to GemHue(
        name = "topaz",
        baseHex = 0xFFF5B971,
        lightHex = 0xFFFFF3DF,
        deepHex = 0xFF5E3415,
        glowR = 245, glowG = 185, glowB = 113
    ),
    PlanetCategory.PLAY to GemHue(
        name = "emerald",
        baseHex = 0xFF5CE1B8,
        lightHex = 0xFFE2FFF5,
        deepHex = 0xFF114A3B,
        glowR = 92, glowG = 225, glowB = 184
    ),
    PlanetCategory.OTHER to GemHue(
        name = "aqua",
        baseHex = 0xFF8DD7EA,
        lightHex = 0xFFECF9FF,
        deepHex = 0xFF1B465A,
        glowR = 141, glowG = 215, glowB = 234
    )
)

enum class PlanetRingKind {
    GOAL,
    RECURRING,
    NONE
}

enum class PlanetState {
    PAST,
    CURRENT,
    NEXT,
    FUTURE
}

enum class CameraPreset(val label: String) {
    DEFAULT("默认"),
    TOP("俯视"),
    SIDE("侧视")
}

enum class NebulaInputPreferKind {
    ASTEROID,
    SATELLITE
}

@Serializable
data class SatelliteItem(
    val id: String,
    val title: String,
    val planetKey: String,
    val createdAt: Long,
    val doneAt: Long? = null,
    val sample: Boolean = false,
    val deadlineAt: Long? = null,
    val absorbedAt: Long? = null
)

@Serializable
data class AsteroidItem(
    val id: String,
    val title: String,
    val createdAt: Long,
    val doneAt: Long? = null,
    val estimatedMinutes: Int? = null,
    val category: PlanetCategory = PlanetCategory.OTHER,
    val sample: Boolean = false
)

data class PlanetSource(
    val key: String,
    val title: String,
    val startAt: Long,
    val endAt: Long,
    val location: String = "",
    val sample: Boolean = false,
    val category: PlanetCategory? = null,
    val isRecurring: Boolean = false,
    val linkedGoalTitle: String? = null,
    val tag: String = "",
    val allowExpiry: Boolean = !sample
)

data class PlanetModel(
    val key: String,
    val title: String,
    val startAt: Long,
    val endAt: Long,
    val location: String,
    val sample: Boolean,
    val tag: String,
    val isRecurring: Boolean,
    val linkedGoalTitle: String?,
    val angle: Double,
    val orbitRadius: Double,
    val size: Double,
    val state: PlanetState,
    val resolvedCategory: PlanetCategory,
    val hue: GemHue,
    val ringTilt: Double,
    val ringKind: PlanetRingKind,
    val hasRing: Boolean,
    val allowExpiry: Boolean = !sample
)

data class DemoSandboxState(
    val dayStart: Long,
    val planets: List<PlanetSource>,
    val satellites: List<SatelliteItem>,
    val asteroids: List<AsteroidItem>,
    val enteredAt: Long = System.currentTimeMillis()
)

data class NebulaToast(
    val id: Long,
    val text: String,
    val isWarn: Boolean = false,
    val actionLabel: String? = null
)

sealed interface NebulaSceneSignal {
    val seq: Long

    data class ResetView(override val seq: Long) : NebulaSceneSignal
    data class ChoosePreset(override val seq: Long, val preset: CameraPreset) : NebulaSceneSignal
    data class FocusPlanet(override val seq: Long, val key: String) : NebulaSceneSignal
    data class ClearFocus(override val seq: Long) : NebulaSceneSignal
    data class CompleteSatellite(override val seq: Long, val id: String) : NebulaSceneSignal
    data class CompleteAsteroid(override val seq: Long, val id: String) : NebulaSceneSignal
    data class CaptureAsteroid(override val seq: Long, val asteroidId: String, val targetAngle: Double) : NebulaSceneSignal
    data class CaptureAsteroidToPlanet(override val seq: Long, val asteroidId: String, val planetKey: String) : NebulaSceneSignal
}

object NebulaSampleFactory {
    private val SAMPLE_CHORES = listOf(
        "sample:ds" to "交上周作业",
        "sample:ds" to "带充电器",
        "sample:ds" to "打印讲义",
        "sample:work" to "同步需求进度",
        "sample:work" to "准备演示稿",
        "sample:lab" to "预习实验步骤",
        "sample:run" to "带水",
        "sample:run" to "换跑鞋",
        "sample:play" to "提前更新补丁",
        "sample:play" to "领体力",
        "sample:review" to "整理今日笔记",
        "sample:review" to "写三行日记"
    )

    private val SAMPLE_ASTEROIDS = listOf(
        Triple("取楼下快递", 15, PlanetCategory.LIFE),
        Triple("喝够 8 杯水", 10, PlanetCategory.LIFE),
        Triple("回复群里消息", 15, PlanetCategory.WORK),
        Triple("背 20 个单词", 25, PlanetCategory.STUDY)
    )

    fun initialRealSatellites(now: Long): List<SatelliteItem> = listOf(
        SatelliteItem(id = "sat-init-1", title = "检查测试用例", planetKey = "evt-2", createdAt = now),
        SatelliteItem(id = "sat-init-2", title = "整理实验数据", planetKey = "evt-2", createdAt = now),
        SatelliteItem(id = "sat-init-3", title = "同步需求进度", planetKey = "evt-3", createdAt = now),
        SatelliteItem(id = "sat-init-4", title = "准备演示稿", planetKey = "evt-3", createdAt = now),
        SatelliteItem(id = "sat-init-5", title = "带水", planetKey = "evt-4", createdAt = now),
        SatelliteItem(id = "sat-init-6", title = "换跑鞋", planetKey = "evt-4", createdAt = now)
    )

    fun initialRealAsteroids(now: Long): List<AsteroidItem> =
        SAMPLE_ASTEROIDS.mapIndexed { index, (title, minutes, category) ->
            AsteroidItem(
                id = "ast-init-${index + 1}",
                title = title,
                createdAt = now,
                estimatedMinutes = minutes,
                category = category
            )
        }

    fun demoPlanets(dayStart: Long): List<PlanetSource> {
        fun at(h: Int, m: Int = 0): Long = dayStart + (h * 60L + m) * 60_000L
        return listOf(
            PlanetSource(
                key = "sample:ds",
                title = "数据结构课",
                startAt = at(8, 30),
                endAt = at(10, 5),
                location = "教学楼 A203",
                category = PlanetCategory.STUDY,
                isRecurring = true,
                sample = true
            ),
            PlanetSource(
                key = "sample:work",
                title = "项目周会评审",
                startAt = at(11),
                endAt = at(12),
                location = "会议室 302",
                category = PlanetCategory.WORK,
                isRecurring = true,
                sample = true
            ),
            PlanetSource(
                key = "sample:lab",
                title = "系统实验课",
                startAt = at(14),
                endAt = at(16, 15),
                location = "实验楼 B 区",
                category = PlanetCategory.STUDY,
                linkedGoalTitle = "本学期实验满分",
                sample = true
            ),
            PlanetSource(
                key = "sample:run",
                title = "傍晚跑步",
                startAt = at(18),
                endAt = at(18, 45),
                location = "东操场",
                category = PlanetCategory.LIFE,
                sample = true
            ),
            PlanetSource(
                key = "sample:play",
                title = "打绝区零",
                startAt = at(21),
                endAt = at(21, 45),
                category = PlanetCategory.PLAY,
                sample = true
            ),
            PlanetSource(
                key = "sample:review",
                title = "睡前阅读复盘",
                startAt = at(23, 15),
                endAt = at(23, 45),
                category = PlanetCategory.STUDY,
                linkedGoalTitle = "每天阅读 30 分钟",
                sample = true
            )
        )
    }

    fun createDemoSandbox(dayStart: Long, now: Long): DemoSandboxState = DemoSandboxState(
        dayStart = dayStart,
        planets = demoPlanets(dayStart).map { it.copy(allowExpiry = it.endAt > now) },
        satellites = SAMPLE_CHORES.mapIndexed { index, (planetKey, title) ->
            SatelliteItem(
                id = "demo_sat_$index",
                title = title,
                planetKey = planetKey,
                createdAt = now,
                sample = true
            )
        },
        asteroids = SAMPLE_ASTEROIDS.mapIndexed { index, (title, minutes, category) ->
            AsteroidItem(
                id = "demo_ast_$index",
                title = title,
                estimatedMinutes = minutes,
                category = category,
                createdAt = now,
                sample = true
            )
        },
        enteredAt = now
    )
}
