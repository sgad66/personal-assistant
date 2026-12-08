package com.personalassistant.mobile.context

import kotlinx.serialization.Serializable
import java.util.Calendar
import java.util.UUID
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

@Serializable
enum class ContextTriggerKind {
    PLACE_LEAVE,
    PLACE_ARRIVE,
    WIFI_CONNECT,
    WIFI_DISCONNECT,
    MOTION_START
}

@Serializable
data class PlaceAnchor(
    val label: String,
    val wifiSsid: String = "",
    val latitude: Double? = null,
    val longitude: Double? = null,
    val radiusMeters: Float = 180f
)

@Serializable
data class ContextTrigger(
    val triggerId: String = "",
    val reminderText: String = "",
    val kind: ContextTriggerKind = ContextTriggerKind.PLACE_LEAVE,
    val placeLabel: String = "",
    val eveningOnly: Boolean = false,
    val enabled: Boolean = true,
    val createdAt: Long = 0L,
    val triggeredAt: Long? = null
)

object ContextTriggerParser {
    private val remindSplitRegex = Regex("""(?:的时候|之后|以后|后|时)[，,\s]*提醒我[去要]?\s*""")
    private val wifiRegex = Regex("""连[上接]?\s*([A-Za-z0-9_-]*)\s*Wi-?Fi""", RegexOption.IGNORE_CASE)
    private val leaveRegex = Regex("""(?:离开|走出|下班离开|出发离开)\s*([\u4e00-\u9fffA-Za-z0-9]{1,8})""")
    private val arriveRegex = Regex("""(?:回到|到达|到|进入|路过)\s*([\u4e00-\u9fffA-Za-z0-9]{1,8}?)(?=连[上接]|的|后|时|$|\s)""")
    private val motionRegex = Regex("""(?:开始走路|步行|外出散步|运动|起身走动)""")

    fun parse(text: String, now: Long = System.currentTimeMillis()): ContextTrigger? {
        val trimmed = text.trim()
        if (!trimmed.contains("提醒我")) return null

        val parts = trimmed.split(remindSplitRegex, limit = 2)
        if (parts.size != 2) return null

        val condition = parts[0].trim()
        val action = parts[1].trim().trimEnd('。', '！', '!', '.', ' ')
        if (action.length < 2) return null

        val eveningOnly = condition.contains("晚上") || condition.contains("下班") || condition.contains("夜里")

        val kind: ContextTriggerKind
        val placeLabel: String

        val wifiMatch = wifiRegex.find(condition)
        val leaveMatch = leaveRegex.find(condition)
        val arriveMatch = arriveRegex.find(condition)

        when {
            wifiMatch != null -> {
                kind = if (condition.contains("断开")) ContextTriggerKind.WIFI_DISCONNECT else ContextTriggerKind.WIFI_CONNECT
                val ssidHint = wifiMatch.groupValues[1].trim()
                placeLabel = when {
                    ssidHint.isNotEmpty() -> ssidHint
                    arriveMatch != null -> normalizePlace(arriveMatch.groupValues[1])
                    condition.contains("家") -> "家"
                    condition.contains("公司") -> "公司"
                    else -> "家"
                }
            }
            leaveMatch != null -> {
                kind = ContextTriggerKind.PLACE_LEAVE
                placeLabel = normalizePlace(leaveMatch.groupValues[1])
            }
            motionRegex.containsMatchIn(condition) -> {
                kind = ContextTriggerKind.MOTION_START
                placeLabel = "开始移动"
            }
            arriveMatch != null -> {
                kind = ContextTriggerKind.PLACE_ARRIVE
                placeLabel = normalizePlace(arriveMatch.groupValues[1])
            }
            else -> return null
        }

        return ContextTrigger(
            triggerId = "ctx_${UUID.randomUUID().toString().take(8)}",
            reminderText = action.take(80),
            kind = kind,
            placeLabel = placeLabel,
            eveningOnly = eveningOnly,
            enabled = true,
            createdAt = now
        )
    }

    private fun normalizePlace(raw: String): String {
        val cleaned = raw.replace(Regex("(连上|连接|的|里|边|面)$"), "").trim()
        return cleaned.ifEmpty { raw }
    }
}

object ContextTriggerEvaluator {
    fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val earthRadius = 6_371_000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2).pow(2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2).pow(2)
        val c = 2 * atan2(sqrt(a), sqrt(1 - a))
        return earthRadius * c
    }

    fun isWithinTimeWindow(trigger: ContextTrigger, now: Long): Boolean {
        if (!trigger.eveningOnly) return true
        val hour = Calendar.getInstance().apply { timeInMillis = now }.get(Calendar.HOUR_OF_DAY)
        return hour >= 18 || hour < 3
    }

    fun evaluateWifiChange(
        triggers: List<ContextTrigger>,
        anchors: List<PlaceAnchor>,
        previousSsid: String?,
        currentSsid: String?,
        now: Long
    ): List<ContextTrigger> {
        val fired = mutableListOf<ContextTrigger>()
        val prevNorm = normalizeSsid(previousSsid)
        val currNorm = normalizeSsid(currentSsid)
        if (prevNorm == currNorm) return fired

        for (trigger in triggers) {
            if (!trigger.enabled || trigger.triggeredAt != null) continue
            if (!isWithinTimeWindow(trigger, now)) continue

            val anchor = anchors.firstOrNull { it.label == trigger.placeLabel }
            val targetSsid = normalizeSsid(anchor?.wifiSsid?.ifBlank { trigger.placeLabel } ?: trigger.placeLabel)
            val matchesCurr = currNorm.isNotEmpty() && (currNorm == targetSsid || currNorm.contains(targetSsid))
            val matchedPrev = prevNorm.isNotEmpty() && (prevNorm == targetSsid || prevNorm.contains(targetSsid))

            when (trigger.kind) {
                ContextTriggerKind.WIFI_CONNECT,
                ContextTriggerKind.PLACE_ARRIVE -> if (matchesCurr && !matchedPrev) fired.add(trigger)
                ContextTriggerKind.WIFI_DISCONNECT -> if (matchedPrev && !matchesCurr) fired.add(trigger)
                else -> Unit
            }
        }
        return fired
    }

    /**
     * Evaluates location geofences with enter/exit hysteresis (`radius` to enter, `radius * 1.45` to leave)
     * to prevent GPS jitter around buildings from misfiring.
     */
    fun evaluateLocationTransition(
        triggers: List<ContextTrigger>,
        anchors: List<PlaceAnchor>,
        wasInsideByPlace: Map<String, Boolean>,
        latitude: Double,
        longitude: Double,
        now: Long
    ): Pair<Map<String, Boolean>, List<ContextTrigger>> {
        val nextInside = wasInsideByPlace.toMutableMap()
        val fired = mutableListOf<ContextTrigger>()

        for (anchor in anchors) {
            val aLat = anchor.latitude ?: continue
            val aLon = anchor.longitude ?: continue
            val dist = haversineMeters(latitude, longitude, aLat, aLon)
            val prevInside = wasInsideByPlace[anchor.label] ?: false
            val nowInside = when {
                !prevInside && dist <= anchor.radiusMeters -> true
                prevInside && dist > anchor.radiusMeters * 1.45f -> false
                else -> prevInside
            }
            nextInside[anchor.label] = nowInside

            if (nowInside == prevInside) continue
            for (trigger in triggers) {
                if (!trigger.enabled || trigger.triggeredAt != null) continue
                if (trigger.placeLabel != anchor.label) continue
                if (!isWithinTimeWindow(trigger, now)) continue
                if (nowInside && trigger.kind == ContextTriggerKind.PLACE_ARRIVE) {
                    fired.add(trigger)
                } else if (!nowInside && trigger.kind == ContextTriggerKind.PLACE_LEAVE) {
                    fired.add(trigger)
                }
            }
        }
        return nextInside to fired
    }

    fun evaluateMotionStart(triggers: List<ContextTrigger>, now: Long): List<ContextTrigger> {
        return triggers.filter {
            it.enabled &&
                it.triggeredAt == null &&
                it.kind == ContextTriggerKind.MOTION_START &&
                isWithinTimeWindow(it, now)
        }
    }

    private fun normalizeSsid(raw: String?): String {
        return raw.orEmpty().trim().trim('"').lowercase()
    }
}
