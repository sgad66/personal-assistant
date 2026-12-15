package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.CATEGORY_HUES
import com.personalassistant.mobile.model.CameraPreset
import com.personalassistant.mobile.model.GoalItem
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetModel
import com.personalassistant.mobile.model.PlanetRingKind
import com.personalassistant.mobile.model.PlanetSource
import com.personalassistant.mobile.model.PlanetState
import com.personalassistant.mobile.model.SatelliteItem
import com.personalassistant.mobile.model.ScheduleItem
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

object NebulaOrbitMath {
    const val DAY_MS = 86_400_000L
    const val HOUR_MS = 3_600_000L
    const val MINUTE_MS = 60_000L
    const val ORBIT_RADIUS = 1.0
    const val DEFAULT_DISTANCE = 3.55
    const val NEAR_PLANE = 0.12
    const val TAU = 2.0 * PI
    const val MIN_LANE_GAP = 0.2
    const val BLACK_HOLE_HORIZON_WORLD = 0.23
    const val BLACK_HOLE_DISK_INNER = 0.27
    const val BLACK_HOLE_DISK_OUTER = 0.64
    const val ORBIT_DROP_MIN_RADIUS = 0.68
    const val ORBIT_DROP_MAX_RADIUS = 1.18

    data class Vec3(val x: Double, val y: Double, val z: Double)

    val ORIGIN = Vec3(0.0, 0.0, 0.0)

    data class Camera(
        val yaw: Double,
        val pitch: Double,
        val distance: Double,
        val target: Vec3 = ORIGIN
    )

    data class Viewport(
        val width: Double,
        val height: Double,
        val cx: Double,
        val cy: Double,
        val focal: Double
    )

    data class Projected(
        val x: Double,
        val y: Double,
        val depth: Double,
        val scale: Double,
        val visible: Boolean
    )

    data class RectF2(
        val x: Double,
        val y: Double,
        val w: Double,
        val h: Double
    )

    data class OrbitGap(
        val startAt: Long,
        val endAt: Long,
        val startAngle: Double,
        val endAngle: Double,
        val minutes: Int
    )

    data class LabelRequest(
        val key: String,
        val anchorX: Double,
        val anchorY: Double,
        val gap: Double,
        val width: Double,
        val height: Double,
        val priority: Double
    )

    data class LabelPlacement(
        val key: String,
        val x: Double,
        val y: Double,
        val visible: Boolean,
        val dirIndex: Int
    )

    fun clamp(value: Double, minVal: Double, maxVal: Double): Double =
        min(maxVal, max(minVal, value))

    fun clampFloat(value: Float, minVal: Float, maxVal: Float): Float =
        min(maxVal, max(minVal, value))

    fun dayRatio(ts: Long, dayStart: Long): Double =
        clamp((ts - dayStart).toDouble() / DAY_MS.toDouble(), 0.0, 1.0)

    /** 00:00 -> 0 rad, 12:00 -> PI. Walked clockwise when seen from above. */
    fun angleOfRatio(ratio: Double): Double = ratio * TAU

    fun orbitPoint(angle: Double, radius: Double = ORBIT_RADIUS): Vec3 =
        Vec3(radius * sin(angle), 0.0, radius * cos(angle))

    fun isCompactViewport(widthDp: Float): Boolean = widthDp < 640f

    fun makeViewport(widthPx: Double, heightPx: Double, density: Float = 1f): Viewport {
        val safeDensity = if (density > 0f) density else 1f
        val widthDp = (widthPx / safeDensity).toFloat()
        val compact = isCompactViewport(widthDp)
        val cy = heightPx * if (compact) 0.50 else 0.46
        val screenRadius = if (compact) {
            min(widthPx * 0.36, heightPx * 0.24)
        } else {
            min(widthPx * 0.31, heightPx * 0.44)
        }
        return Viewport(
            width = widthPx,
            height = heightPx,
            cx = widthPx / 2.0,
            cy = cy,
            focal = screenRadius * DEFAULT_DISTANCE
        )
    }

    fun project(point: Vec3, camera: Camera, viewport: Viewport): Projected {
        val vx = point.x - camera.target.x
        val vy = point.y - camera.target.y
        val vz = point.z - camera.target.z
        val cosY = cos(camera.yaw)
        val sinY = sin(camera.yaw)
        val x1 = vx * cosY - vz * sinY
        val z1 = vx * sinY + vz * cosY
        val cosP = cos(camera.pitch)
        val sinP = sin(camera.pitch)
        val y2 = vy * cosP - z1 * sinP
        val z2 = vy * sinP + z1 * cosP
        val depth = camera.distance - z2
        if (depth < NEAR_PLANE) {
            return Projected(viewport.cx, viewport.cy, depth, 0.0, false)
        }
        val scale = viewport.focal / depth
        return Projected(
            x = viewport.cx + x1 * scale,
            y = viewport.cy - y2 * scale,
            depth = depth,
            scale = scale,
            visible = true
        )
    }

    /** Exact inverse of project() onto y = 0 orbital plane. */
    fun screenToOrbitPlane(sx: Double, sy: Double, camera: Camera, viewport: Viewport): Vec3? {
        if (viewport.focal <= 0.0) return null
        val nx = (sx - viewport.cx) / viewport.focal
        val ny = -(sy - viewport.cy) / viewport.focal
        val cosY = cos(camera.yaw)
        val sinY = sin(camera.yaw)
        val cosP = cos(camera.pitch)
        val sinP = sin(camera.pitch)

        val eyeVy = camera.distance * sinP
        val eyeZ1 = camera.distance * cosP
        val eyeX = camera.target.x + eyeZ1 * sinY
        val eyeY = camera.target.y + eyeVy
        val eyeZ = camera.target.z + eyeZ1 * cosY

        val dirVy = ny * cosP - sinP
        if (abs(dirVy) < 1e-4) return null
        val depth = -eyeY / dirVy
        if (depth <= NEAR_PLANE) return null

        val dirZ1 = -ny * sinP - cosP
        val dirVx = nx * cosY + dirZ1 * sinY
        val dirVz = -nx * sinY + dirZ1 * cosY

        return Vec3(
            x = eyeX + depth * dirVx,
            y = 0.0,
            z = eyeZ + depth * dirVz
        )
    }

    fun angleFromOrbitXZ(x: Double, z: Double): Double {
        var angle = atan2(x, z)
        if (angle < 0.0) angle += TAU
        return angle
    }

    fun angleToDayTimestamp(angle: Double, dayStart: Long, snapMinutes: Int = 15): Long {
        val norm = ((angle % TAU) + TAU) % TAU
        val rawMinutes = (norm / TAU) * 1440.0
        val maxMinutes = max(0, 1440 - snapMinutes)
        val snapped = clamp(round(rawMinutes / snapMinutes) * snapMinutes, 0.0, maxMinutes.toDouble()).toLong()
        return dayStart + snapped * MINUTE_MS
    }

    fun tiltedCirclePoint(center: Vec3, radius: Double, tilt: Double, node: Double, phase: Double): Vec3 {
        val lx = radius * cos(phase)
        val lz = radius * sin(phase)
        val ty = -lz * sin(tilt)
        val tz = lz * cos(tilt)
        val cosN = cos(node)
        val sinN = sin(node)
        return Vec3(
            x = center.x + lx * cosN + tz * sinN,
            y = center.y + ty,
            z = center.z - lx * sinN + tz * cosN
        )
    }

    fun wrapAngle(angle: Double): Double {
        var a = angle % TAU
        if (a > PI) a -= TAU
        if (a < -PI) a += TAU
        return a
    }

    fun lerp(a: Double, b: Double, t: Double): Double = a + (b - a) * t

    fun lerpCamera(from: Camera, to: Camera, t: Double): Camera = Camera(
        yaw = from.yaw + wrapAngle(to.yaw - from.yaw) * t,
        pitch = lerp(from.pitch, to.pitch, t),
        distance = lerp(from.distance, to.distance, t),
        target = Vec3(
            x = lerp(from.target.x, to.target.x, t),
            y = lerp(from.target.y, to.target.y, t),
            z = lerp(from.target.z, to.target.z, t)
        )
    )

    fun easeOutCubic(t: Double): Double = 1.0 - (1.0 - t).pow(3.0)

    fun easeOutQuint(t: Double): Double = 1.0 - (1.0 - t).pow(5.0)

    fun easeInCubic(t: Double): Double = t * t * t

    fun presetCamera(preset: CameraPreset, nowAngle: Double, compactPortrait: Boolean = true): Camera {
        val yaw = nowAngle + 0.32
        return when (preset) {
            CameraPreset.TOP -> Camera(yaw = yaw, pitch = 1.24, distance = 3.65, target = ORIGIN)
            CameraPreset.SIDE -> Camera(yaw = yaw, pitch = 0.14, distance = 3.70, target = ORIGIN)
            CameraPreset.DEFAULT -> Camera(
                yaw = yaw,
                pitch = if (compactPortrait) 0.80 else 0.50,
                distance = DEFAULT_DISTANCE,
                target = ORIGIN
            )
        }
    }

    fun closeUpCamera(planetAngle: Double, radius: Double = ORBIT_RADIUS): Camera = Camera(
        yaw = planetAngle + 0.16,
        pitch = 0.32,
        distance = 1.08,
        target = orbitPoint(planetAngle, radius)
    )

    private val PLAY_KEYWORDS = Regex(
        "(绝区零|原神|崩铁|星铁|鸣潮|王者|吃鸡|steam|switch|ps5|xbox|游戏|开黑|打球|电影|影院|追剧|番剧|动漫|剧本杀|密室|ktv|唱k|聚餐|约饭|逛街|桌游|演唱会|漫展|livehouse|休闲|摸鱼)",
        RegexOption.IGNORE_CASE
    )
    private val WORK_KEYWORDS = Regex(
        "(周会|例会|晨会|站会|评审|需求|方案|汇报|面试|出差|客户|上线|发布|排期|对齐|开发|代码|bug|prd|ppt|项目|工作|加班|值班|合同|报销|商务|复试|实习)",
        RegexOption.IGNORE_CASE
    )
    private val STUDY_KEYWORDS = Regex(
        "(课程|数据结构|算法|高数|线代|实验|作业|论文|开题|组会|复习|预习|自习|图书馆|考试|测验|答辩|讲座|选课|教务|背单词|单词|刷题|阅读|读书|学习|英语|数学|物理|化学|复盘|笔记|教资|考研)",
        RegexOption.IGNORE_CASE
    )
    private val LIFE_KEYWORDS = Regex(
        "(跑步|健身|运动|瑜伽|游泳|散步|操场|早饭|早餐|午饭|午餐|晚饭|晚餐|吃饭|食堂|外卖|医院|体检|看病|牙科|理发|买菜|购物|快递|取件|寄件|家务|打扫|洗衣服|睡觉|午休|喝水|洗澡|通勤|接送|打车|地铁|高铁|航班)",
        RegexOption.IGNORE_CASE
    )

    fun classifyCategory(title: String, location: String = ""): PlanetCategory {
        val combined = "$title $location".trim()
        if (combined.isEmpty()) return PlanetCategory.OTHER
        if (PLAY_KEYWORDS.containsMatchIn(combined)) return PlanetCategory.PLAY
        if (WORK_KEYWORDS.containsMatchIn(combined)) return PlanetCategory.WORK
        if (STUDY_KEYWORDS.containsMatchIn(combined)) return PlanetCategory.STUDY
        if (LIFE_KEYWORDS.containsMatchIn(combined)) return PlanetCategory.LIFE
        return PlanetCategory.OTHER
    }

    fun hashString(text: String): Long {
        var h = 2166136261u
        for (i in text.indices) {
            h = h xor text[i].code.toUInt()
            h *= 16777619u
        }
        return h.toLong()
    }

    fun planetSizeOf(durationMs: Long): Double {
        val hours = max(0.25, durationMs.toDouble() / 3_600_000.0)
        return clamp(0.034 + 0.026 * sqrt(hours), 0.042, 0.088)
    }

    fun planetStateOf(startAt: Long, endAt: Long, now: Long, nextKeyStart: Long?): PlanetState {
        if (endAt <= now) return PlanetState.PAST
        if (startAt <= now) return PlanetState.CURRENT
        return if (nextKeyStart != null && startAt == nextKeyStart) PlanetState.NEXT else PlanetState.FUTURE
    }

    fun startOfDayOf(ts: Long, zone: ZoneId = ZoneId.systemDefault()): Long {
        val date = Instant.ofEpochMilli(ts).atZone(zone).toLocalDate()
        return date.atStartOfDay(zone).toInstant().toEpochMilli()
    }

    fun dayStartMillis(
        dayOffset: Int,
        today: LocalDate = LocalDate.now(),
        zone: ZoneId = ZoneId.systemDefault()
    ): Long = today.plusDays(dayOffset.toLong()).atStartOfDay(zone).toInstant().toEpochMilli()

    fun scheduleItemsToPlanetSources(
        events: List<ScheduleItem>,
        selectedDayOffset: Int,
        dayStart: Long,
        categoryOverrides: Map<String, PlanetCategory>,
        goals: List<GoalItem>
    ): List<PlanetSource> {
        return events
            .filter { it.dayOffset == selectedDayOffset }
            .map { evt ->
                val startAt = dayStart + evt.startMinute * MINUTE_MS
                val endAt = dayStart + max(evt.startMinute + 15, evt.endMinute) * MINUTE_MS
                val matchedGoal = goals.firstOrNull { g ->
                    evt.title.contains(g.title.take(4)) || g.title.contains(evt.title.take(4))
                }
                val isRecurring = evt.tag in setOf("课程", "习惯")
                PlanetSource(
                    key = evt.id,
                    title = evt.title,
                    startAt = startAt,
                    endAt = endAt,
                    location = evt.location,
                    sample = false,
                    category = categoryOverrides[evt.id],
                    isRecurring = isRecurring,
                    linkedGoalTitle = matchedGoal?.title,
                    tag = evt.tag
                )
            }
    }

    fun buildPlanets(
        sources: List<PlanetSource>,
        dayStart: Long,
        now: Long,
        isToday: Boolean = true
    ): List<PlanetModel> {
        val sorted = sources.sortedWith(compareBy<PlanetSource> { it.startAt }.thenBy { it.key })
        val todayStart = startOfDayOf(now)
        val isPastDay = !isToday && dayStart < todayStart
        val isFutureDay = !isToday && dayStart > todayStart
        val nextStart = when {
            isFutureDay -> sorted.firstOrNull()?.startAt
            isPastDay -> null
            else -> sorted.firstOrNull { it.startAt > now }?.startAt
        }
        val used = mutableListOf<Double>()
        val lanes = doubleArrayOf(0.0, 0.09, -0.09, 0.17, -0.17)

        return sorted.map { item ->
            val clampedStart = max(item.startAt, dayStart)
            val angle = angleOfRatio(dayRatio(clampedStart, dayStart))
            val crowded = used.count { other -> abs(wrapAngle(other - angle)) < MIN_LANE_GAP }
            used.add(angle)
            val lane = lanes[min(crowded, lanes.lastIndex)]
            val seed = hashString(item.key + item.title)
            val duration = max(15 * MINUTE_MS, item.endAt - item.startAt)
            val category = item.category ?: classifyCategory(item.title, item.location)
            val ringKind = when {
                !item.linkedGoalTitle.isNullOrBlank() -> PlanetRingKind.GOAL
                item.isRecurring -> PlanetRingKind.RECURRING
                else -> PlanetRingKind.NONE
            }
            val state = when {
                isPastDay -> PlanetState.PAST
                isFutureDay -> if (nextStart != null && item.startAt == nextStart) PlanetState.NEXT else PlanetState.FUTURE
                else -> planetStateOf(item.startAt, item.endAt, now, nextStart)
            }

            PlanetModel(
                key = item.key,
                title = item.title,
                startAt = item.startAt,
                endAt = item.endAt,
                location = item.location,
                sample = item.sample,
                tag = item.tag,
                isRecurring = item.isRecurring,
                linkedGoalTitle = item.linkedGoalTitle,
                angle = angle,
                orbitRadius = ORBIT_RADIUS + lane,
                size = planetSizeOf(duration),
                state = state,
                resolvedCategory = category,
                hue = CATEGORY_HUES[category] ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER),
                ringTilt = 0.35 + ((seed shr 8) % 100L).toDouble() / 220.0,
                ringKind = ringKind,
                hasRing = ringKind != PlanetRingKind.NONE,
                allowExpiry = item.allowExpiry
            )
        }
    }

    fun anchorPlanetKey(planets: List<PlanetModel>): String? {
        val live = planets.firstOrNull { it.state == PlanetState.CURRENT || it.state == PlanetState.NEXT }
        if (live != null) return live.key
        val future = planets.firstOrNull { it.state == PlanetState.FUTURE }
        if (future != null) return future.key
        return planets.lastOrNull()?.key
    }

    fun computeOrbitGaps(
        planets: List<PlanetSource>,
        dayStart: Long,
        now: Long,
        isToday: Boolean,
        minMinutes: Int = 25
    ): List<OrbitGap> {
        val todayStart = startOfDayOf(now)
        if (!isToday && dayStart < todayStart) return emptyList()
        val effectiveNow = if (isToday) {
            val grid = 15L * MINUTE_MS
            ceil(now.toDouble() / grid.toDouble()).toLong() * grid
        } else {
            dayStart
        }

        val windowStart = max(dayStart + 8L * HOUR_MS, effectiveNow)
        val windowEnd = dayStart + 24L * HOUR_MS
        if (windowStart >= windowEnd) return emptyList()

        val busy = planets
            .map { it.startAt to it.endAt }
            .filter { (s, e) -> e > windowStart && s < windowEnd }
            .sortedBy { it.first }

        val merged = mutableListOf<Pair<Long, Long>>()
        for ((s, e) in busy) {
            if (merged.isNotEmpty() && s <= merged.last().second) {
                val last = merged.last()
                merged[merged.lastIndex] = last.first to max(last.second, e)
            } else {
                merged.add(s to e)
            }
        }

        val minMs = minMinutes.toLong() * MINUTE_MS
        val blocks = mutableListOf<Pair<Long, Long>>()
        var cursor = windowStart
        for ((s, e) in merged) {
            if (s - cursor >= minMs) {
                blocks.add(cursor to s)
            }
            cursor = max(cursor, e)
        }
        if (windowEnd - cursor >= minMs) {
            blocks.add(cursor to windowEnd)
        }

        return blocks
            .filter { (s, e) -> e > s }
            .map { (s, e) ->
                OrbitGap(
                    startAt = s,
                    endAt = e,
                    startAngle = angleOfRatio(dayRatio(s, dayStart)),
                    endAngle = angleOfRatio(dayRatio(e, dayStart)),
                    minutes = ((e - s) / MINUTE_MS).toInt()
                )
            }
    }

    fun rectsOverlap(a: RectF2, b: RectF2, pad: Double = 0.0): Boolean =
        a.x < b.x + b.w + pad &&
            a.x + a.w + pad > b.x &&
            a.y < b.y + b.h + pad &&
            a.y + a.h + pad > b.y

    fun placeLabels(
        requests: List<LabelRequest>,
        bounds: RectF2,
        reserved: List<RectF2>,
        margin: Double = 6.0,
        preferredDirs: Map<String, Int>? = null
    ): List<LabelPlacement> {
        val placed = mutableListOf<RectF2>()
        val result = mutableListOf<LabelPlacement>()
        val ordered = requests.sortedBy { it.priority }

        for (req in ordered) {
            val ax = req.anchorX
            val ay = req.anchorY
            val gap = req.gap
            val w = req.width
            val h = req.height
            val candidates = arrayOf(
                RectF2(ax + gap + 8.0, ay - h / 2.0, w, h),
                RectF2(ax - gap - 8.0 - w, ay - h / 2.0, w, h),
                RectF2(ax - w / 2.0, ay + gap + 6.0, w, h),
                RectF2(ax - w / 2.0, ay - gap - 6.0 - h, w, h)
            )
            val prev = preferredDirs?.get(req.key)
            val order = if (prev != null && prev in 0..3) {
                (listOf(prev) + listOf(0, 1, 2, 3)).distinct()
            } else {
                listOf(0, 1, 2, 3)
            }

            var chosen: RectF2? = null
            var chosenDir = 0
            for (dirIndex in order) {
                val raw = candidates[dirIndex]
                val rect = RectF2(
                    x = clamp(raw.x, bounds.x + margin, max(bounds.x + margin, bounds.x + bounds.w - w - margin)),
                    y = clamp(raw.y, bounds.y + margin, max(bounds.y + margin, bounds.y + bounds.h - h - margin)),
                    w = w,
                    h = h
                )
                val blocked = reserved.any { rectsOverlap(rect, it, 4.0) } ||
                    placed.any { rectsOverlap(rect, it, 4.0) }
                if (!blocked) {
                    chosen = rect
                    chosenDir = dirIndex
                    break
                }
            }

            if (chosen != null) {
                placed.add(chosen)
                result.add(LabelPlacement(req.key, chosen.x, chosen.y, visible = true, dirIndex = chosenDir))
            } else {
                result.add(LabelPlacement(req.key, ax, ay, visible = false, dirIndex = prev ?: 0))
            }
        }
        return result
    }

    data class OrbitDropSlot(
        val startAt: Long,
        val endAt: Long,
        val angle: Double,
        val adjustedFromPast: Boolean
    )

    fun resolveOrbitDropSlot(
        rawStartAt: Long,
        durationMinutes: Int,
        dayStart: Long,
        nowMs: Long,
        isToday: Boolean,
        snapMinutes: Int = 15
    ): OrbitDropSlot {
        val durMin = durationMinutes.coerceIn(15, 180)
        val durMs = durMin.toLong() * MINUTE_MS
        val dayEnd = dayStart + DAY_MS
        if (!isToday) {
            val maxStart = max(dayStart, dayEnd - 15L * MINUTE_MS)
            val startAt = rawStartAt.coerceIn(dayStart, maxStart)
            val endAt = min(dayEnd, max(startAt + 15L * MINUTE_MS, startAt + durMs))
            return OrbitDropSlot(
                startAt = startAt,
                endAt = endAt,
                angle = angleOfRatio(dayRatio(startAt, dayStart)),
                adjustedFromPast = false
            )
        }

        val rawEnd = min(dayEnd, rawStartAt + durMs)
        if (rawStartAt >= dayStart && rawEnd > nowMs) {
            val startAt = min(rawStartAt, max(dayStart, dayEnd - 15L * MINUTE_MS))
            val endAt = max(rawEnd, nowMs + MINUTE_MS)
            return OrbitDropSlot(
                startAt = startAt,
                endAt = endAt,
                angle = angleOfRatio(dayRatio(startAt, dayStart)),
                adjustedFromPast = false
            )
        }

        val gridMs = max(1, snapMinutes).toLong() * MINUTE_MS
        val nextSlot = ceil(nowMs.toDouble() / gridMs.toDouble()).toLong() * gridMs
        val startAt: Long
        val endAt: Long
        if (nextSlot + 15L * MINUTE_MS <= dayEnd) {
            startAt = max(dayStart, nextSlot)
            endAt = min(dayEnd, max(startAt + 15L * MINUTE_MS, startAt + durMs))
        } else {
            startAt = max(dayStart, dayStart + ((nowMs - dayStart) / MINUTE_MS) * MINUTE_MS)
            endAt = startAt + durMs
        }
        return OrbitDropSlot(
            startAt = startAt,
            endAt = endAt,
            angle = angleOfRatio(dayRatio(startAt, dayStart)),
            adjustedFromPast = true
        )
    }

    fun planetCaptureRadiusPx(planetScreenR: Double, density: Float): Double =
        max(48.0 * density, planetScreenR * 2.85 + 14.0 * density)

    object PlanetExpiry {
        const val COLLAPSE_MS = 300.0
        const val EXPIRY_MS = 850.0
        const val ABSORB_MS = 1800.0
        const val DUST_END_MS = 1800.0

        data class ExpiryFrame(
            val collapse: Double,
            val scale: Double,
            val absorb: Double,
            val bodyAlpha: Double,
            val core: Double,
            val flare: Double,
            val ringAlpha: Double,
            val pulse: Double,
            val dust: Double,
            val ringScale: Double
        )

        data class BlackHolePullFrame(
            val progress: Double,
            val labelFade: Double,
            val tetherAlpha: Double,
            val infall: Double,
            val swirlAngle: Double,
            val radialFactor: Double,
            val stretch: Double,
            val heat: Double,
            val bodyScale: Double,
            val bodyAlpha: Double,
            val feedPulse: Double,
            val rippleProgress: Double,
            val done: Boolean
        )

        data class DustLight(
            val bright: Boolean,
            val opacity: Double,
            val glint: Double
        )

        fun hasExpired(planet: PlanetModel, now: Long, isToday: Boolean): Boolean =
            isToday && planet.allowExpiry && now >= planet.endAt

        private fun easeIn(t: Double): Double {
            var u = t
            for (i in 0 until 5) {
                if (u >= 1.0) break
                val x = u * (1.26 + u * (0.48 - 0.74 * u))
                u = clamp(u - (x - t) / (1.26 + u * (0.96 - 2.22 * u)), 0.0, 1.0)
            }
            return u * u * (3.0 - 2.0 * u)
        }

        private fun smoothstep(from: Double, to: Double, time: Double): Double {
            val t = clamp((time - from) / (to - from), 0.0, 1.0)
            return t * t * (3.0 - 2.0 * t)
        }

        fun blackHolePullFrame(elapsedMs: Double): BlackHolePullFrame {
            val e = clamp(elapsedMs, 0.0, ABSORB_MS)
            val progress = e / ABSORB_MS
            val labelFade = 1.0 - smoothstep(0.0, 260.0, e)
            val tetherAlpha = smoothstep(0.0, 180.0, e) * (1.0 - smoothstep(1050.0, 1450.0, e))
            val infall = easeInCubic(clamp((e - 140.0) / 1280.0, 0.0, 1.0))
            val swirlAngle = infall * 2.55
            val radialFactor = 1.0 - infall
            val stretch = 1.0 + sin(infall * PI) * 2.1
            val heat = smoothstep(0.25, 0.85, infall)
            val bodyScale = lerp(1.0, 0.14, smoothstep(0.55, 1.0, infall))
            val bodyAlpha = 1.0 - smoothstep(0.84, 1.0, infall)
            val feedPulse = smoothstep(0.45, 0.88, infall) * (1.0 - smoothstep(1380.0, ABSORB_MS, e))
            val rippleProgress = clamp((e - 1180.0) / (ABSORB_MS - 1180.0), 0.0, 1.0)
            return BlackHolePullFrame(
                progress = progress,
                labelFade = labelFade,
                tetherAlpha = tetherAlpha,
                infall = infall,
                swirlAngle = swirlAngle,
                radialFactor = radialFactor,
                stretch = stretch,
                heat = heat,
                bodyScale = bodyScale,
                bodyAlpha = bodyAlpha,
                feedPulse = feedPulse,
                rippleProgress = rippleProgress,
                done = elapsedMs >= ABSORB_MS
            )
        }

        fun spiralPointToOrigin(start: Vec3, infall: Double, swirlRadians: Double): Vec3 {
            val r0 = hypot(start.x, start.z)
            val a0 = atan2(start.x, start.z)
            val r = r0 * (1.0 - infall)
            val a = a0 + swirlRadians
            val y = start.y * (1.0 - infall) + sin(infall * PI) * 0.035
            return Vec3(r * sin(a), y, r * cos(a))
        }

        fun expiryFrame(elapsedMs: Double): ExpiryFrame {
            val charge = clamp(elapsedMs / COLLAPSE_MS, 0.0, 1.0)
            val collapse = easeIn(charge)
            val sinceRelease = elapsedMs - COLLAPSE_MS
            val pulse = clamp(sinceRelease / (EXPIRY_MS - COLLAPSE_MS), 0.0, 1.0)
            val ringAlpha = if (sinceRelease < 0.0) {
                0.0
            } else {
                (0.38 + 0.62 * smoothstep(0.0, 60.0, sinceRelease)) *
                    (1.0 - smoothstep(95.0, EXPIRY_MS - COLLAPSE_MS, sinceRelease))
            }
            return ExpiryFrame(
                collapse = collapse,
                scale = lerp(1.0, 0.82, collapse),
                absorb = smoothstep(0.0, COLLAPSE_MS, elapsedMs),
                bodyAlpha = 1.0 - easeOutCubic(clamp(sinceRelease / 115.0, 0.0, 1.0)),
                core = collapse * collapse * (1.0 - smoothstep(0.0, 260.0, sinceRelease)),
                flare = smoothstep(-45.0, 36.0, sinceRelease) * (1.0 - smoothstep(36.0, 240.0, sinceRelease)),
                ringAlpha = ringAlpha,
                pulse = pulse,
                dust = clamp(sinceRelease / (DUST_END_MS - COLLAPSE_MS), 0.0, 1.0),
                ringScale = lerp(0.82, 2.2, easeOutCubic(pulse))
            )
        }

        fun dustTravel(radius: Double, progress: Double): Double =
            clamp(radius * 7.4, 54.0, 250.0) * progress * (2.0 - progress)

        fun dustLight(progress: Double, index: Int): DustLight {
            val bright = index % 6 == 0
            val delay = ((index * 7) % 16) * 0.0025
            val end = if (bright) 1.0 else 0.69 + ((index * 5) % 13) * 0.022
            val life = clamp((progress - delay) / (end - delay), 0.0, 1.0)
            val glint = sin(PI * life).pow(2.0)
            return DustLight(
                bright = bright,
                opacity = smoothstep(0.0, 0.055, life) * (1.0 - smoothstep(if (bright) 0.68 else 0.5, 1.0, life)),
                glint = glint * (0.65 + 0.35 * cos(life * 14.0 + index * 2.4))
            )
        }

        fun projectedTangent(planet: PlanetModel, camera: Camera, viewport: Viewport): Double {
            val a = project(orbitPoint(planet.angle - 0.001, planet.orbitRadius), camera, viewport)
            val b = project(orbitPoint(planet.angle + 0.001, planet.orbitRadius), camera, viewport)
            return atan2(b.y - a.y, b.x - a.x)
        }
    }

    fun formatHourMinute(ts: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val zdt = Instant.ofEpochMilli(ts).atZone(zone)
        return "%02d:%02d".format(zdt.hour, zdt.minute)
    }

    fun formatDateShort(ts: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val d = Instant.ofEpochMilli(ts).atZone(zone).toLocalDate()
        return "${d.monthValue}月${d.dayOfMonth}日"
    }

    fun formatCountdown(ms: Long): String {
        val total = max(0L, ms / 1000L)
        val h = total / 3600L
        val m = (total % 3600L) / 60L
        val s = total % 60L
        return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
    }

    fun effectiveSatelliteDeadline(sat: SatelliteItem, planet: PlanetModel?): Long? =
        sat.deadlineAt ?: planet?.endAt

    fun hasSatelliteExpired(sat: SatelliteItem, planet: PlanetModel?, now: Long, isToday: Boolean): Boolean {
        if (!isToday || sat.doneAt != null || sat.absorbedAt != null) return false
        if (sat.deadlineAt != null) return now >= sat.deadlineAt
        if (planet != null) return PlanetExpiry.hasExpired(planet, now, isToday)
        return false
    }

    fun isSatelliteVisibleOnCanvas(sat: SatelliteItem, planet: PlanetModel?, now: Long, isToday: Boolean): Boolean {
        if (sat.doneAt != null || sat.absorbedAt != null) return false
        if (!hasSatelliteExpired(sat, planet, now, isToday)) return true
        val dl = effectiveSatelliteDeadline(sat, planet) ?: return false
        return now < dl + PlanetExpiry.ABSORB_MS.toLong()
    }

    fun nextTimelineRefreshAt(
        planets: List<PlanetModel>,
        satellites: List<SatelliteItem>,
        now: Long,
        isToday: Boolean
    ): Long {
        var next = now + 15_000L
        if (isToday) {
            val planetByKey = planets.associateBy { it.key }
            val absorbMs = PlanetExpiry.ABSORB_MS.toLong()
            for (p in planets) {
                if (p.startAt > now) next = min(next, p.startAt)
                if (p.allowExpiry) {
                    if (p.endAt > now) next = min(next, p.endAt)
                    val endAbsorb = p.endAt + absorbMs
                    if (endAbsorb > now) next = min(next, endAbsorb)
                }
            }
            for (sat in satellites) {
                if (sat.doneAt != null || sat.absorbedAt != null) continue
                val parent = planetByKey[sat.planetKey]
                val dl = if (sat.deadlineAt != null) {
                    sat.deadlineAt
                } else if (parent != null && parent.allowExpiry) {
                    parent.endAt
                } else {
                    null
                }
                if (dl != null) {
                    if (dl > now) next = min(next, dl)
                    val dlAbsorb = dl + absorbMs
                    if (dlAbsorb > now) next = min(next, dlAbsorb)
                }
            }
        }
        return max(now + 120L, next)
    }

    fun planetTimeline(
        planets: List<PlanetModel>,
        now: Long,
        isToday: Boolean
    ): Triple<List<PlanetModel>, List<PlanetModel>, PlanetModel?> {
        val visible = planets.filter { planet ->
            !PlanetExpiry.hasExpired(planet, now, isToday) || now < planet.endAt + PlanetExpiry.ABSORB_MS
        }
        val active = visible.filter { !PlanetExpiry.hasExpired(it, now, isToday) }
        val nextPlanet = active.firstOrNull { it.state == PlanetState.CURRENT }
            ?: active.firstOrNull { it.state == PlanetState.NEXT }
            ?: active.firstOrNull { it.state != PlanetState.PAST }
        return Triple(active, visible, nextPlanet)
    }

    fun Int.toPxFloat(density: Float): Float = (this * density)
    fun Double.roundToPxInt(): Int = roundToInt()
}
