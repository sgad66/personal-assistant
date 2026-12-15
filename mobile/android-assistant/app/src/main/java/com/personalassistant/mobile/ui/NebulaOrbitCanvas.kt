package com.personalassistant.mobile.ui

import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp as lerpColor
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.domain.NebulaOrbitMath
import com.personalassistant.mobile.domain.NebulaOrbitMath.Camera
import com.personalassistant.mobile.domain.NebulaOrbitMath.LabelRequest
import com.personalassistant.mobile.domain.NebulaOrbitMath.OrbitGap
import com.personalassistant.mobile.domain.NebulaOrbitMath.PlanetExpiry
import com.personalassistant.mobile.domain.NebulaOrbitMath.Projected
import com.personalassistant.mobile.domain.NebulaOrbitMath.RectF2
import com.personalassistant.mobile.domain.NebulaOrbitMath.TAU
import com.personalassistant.mobile.domain.NebulaOrbitMath.Vec3
import com.personalassistant.mobile.domain.NebulaOrbitMath.Viewport
import com.personalassistant.mobile.model.AsteroidItem
import com.personalassistant.mobile.model.CATEGORY_HUES
import com.personalassistant.mobile.model.CameraPreset
import com.personalassistant.mobile.model.NebulaSceneSignal
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetModel
import com.personalassistant.mobile.model.PlanetRingKind
import com.personalassistant.mobile.model.PlanetState
import com.personalassistant.mobile.model.SatelliteItem
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.ui.theme.LocalAppAppearance
import com.personalassistant.mobile.ui.theme.toCanvasTypeface
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

data class ReservedRectArea(
    val rect: RectF2,
    val center: Boolean = false
)

sealed interface AsteroidDragTarget {
    data object Belt : AsteroidDragTarget
    data class Orbit(
        val angle: Double,
        val startAt: Long,
        val endAt: Long,
        val adjustedFromPast: Boolean
    ) : AsteroidDragTarget
    data class Planet(val planetKey: String, val planetTitle: String) : AsteroidDragTarget
}

data class AsteroidDragHudState(
    val id: String,
    val title: String,
    val estimatedMinutes: Int,
    val x: Float,
    val y: Float,
    val target: AsteroidDragTarget
)

private data class StarDot(
    val x: Float,
    val y: Float,
    val r: Float,
    val layer: Int,
    val phase: Float,
    val speed: Float,
    val color: Color,
    val flare: Boolean
)

private data class DustMote(
    val p: Vec3,
    val r: Float,
    val color: Color
)

private data class BeltMote(
    val angle: Double,
    val radius: Double,
    val bobPhase: Double,
    val speed: Double,
    val r: Float,
    val color: Color
)

private data class Particle(
    var x: Float,
    var y: Float,
    var vx: Float,
    var vy: Float,
    var life: Float,
    val max: Float,
    val size: Float,
    val color: Color
)

private data class SatFlight(
    val startMs: Double,
    val from: Vec3,
    val planetKey: String
)

private data class CaptureFlight(
    val startMs: Double,
    val from: Vec3,
    val targetAngle: Double,
    val color: Color
)

private data class SatCaptureFlight(
    val startMs: Double,
    val from: Vec3,
    val planetKey: String,
    val color: Color
)

private data class CompletionWave(
    val planetKey: String,
    val startMs: Double
)

private data class SatScreen(
    val id: String,
    val title: String,
    val planetKey: String,
    val x: Double,
    val y: Double,
    val r: Double
)

private data class AsteroidScreen(
    val id: String,
    val title: String,
    val estimatedMinutes: Int,
    val x: Double,
    val y: Double,
    val r: Double,
    val depth: Double
)

private data class PlanetScreen(
    val key: String,
    val title: String,
    val x: Double,
    val y: Double,
    val r: Double,
    val depth: Double,
    val faded: Boolean,
    val visible: Boolean,
    val absorb: Double? = null
)

private data class DragAsteroidSession(
    val id: String,
    val title: String,
    val estimatedMinutes: Int,
    val startX: Float,
    val startY: Float,
    var currentX: Float,
    var currentY: Float,
    var moved: Boolean,
    var target: AsteroidDragTarget
)

private data class OverlayPos(
    val x: Int,
    val y: Int,
    val alpha: Float,
    val visible: Boolean
)

private data class LeaderLine(
    val x1: Float,
    val y1: Float,
    val x2: Float,
    val y2: Float
)

private const val FLIGHT_MS = 520.0
private const val CAPTURE_MS = 640.0
private const val ARRIVAL_MS = 900.0
private const val SAT_PERIOD_S = 44.0
private const val ASTEROID_ORBIT_SPEED = 0.14
private const val BELT_RING_SPEED = 0.055
private const val WAVE_MS = 1350.0

private fun mulberry32(seedInit: Long): () -> Float {
    var a = seedInit.toUInt()
    return {
        a += 0x6d2b79f5u
        var t = a
        t = (t xor (t shr 15)) * (t or 1u)
        t = t xor (t + (t xor (t shr 7)) * (t or 61u))
        ((t xor (t shr 14)).toDouble() / 4294967296.0).toFloat()
    }
}

private class NebulaSceneRuntime {
    var widthPx: Double = 1.0
    var heightPx: Double = 1.0
    var density: Float = 1f
    var viewport: Viewport = NebulaOrbitMath.makeViewport(1.0, 1.0, 1f)

    val stars: List<StarDot> = buildStars()
    val dust: List<DustMote> = buildDust()
    val beltMotes: List<BeltMote> = buildBeltMotes()
    val particles = mutableListOf<Particle>()

    var planets: List<PlanetModel> = emptyList()
    var satellites: List<SatelliteItem> = emptyList()
    var asteroids: List<AsteroidItem> = emptyList()
    var gaps: List<OrbitGap> = emptyList()
    var nowMs: Long = System.currentTimeMillis()
    var dayStart: Long = NebulaOrbitMath.dayStartMillis(0)
    var isToday: Boolean = true
    var beltOpen: Boolean = false
    var selectedAsteroidId: String? = null
    var focusKey: String? = null
    var customView: Boolean = false

    val knownPlanets = mutableSetOf<String>()
    val knownSatellites = mutableSetOf<String>()
    val knownAsteroids = mutableSetOf<String>()
    var hasData = false
    var lastDayStart = dayStart

    val arrivals = mutableMapOf<String, Double>()
    val satPhase = mutableMapOf<String, Double>()
    val astPhase = mutableMapOf<String, Double>()
    val astSpeedFactor = mutableMapOf<String, Double>()
    val flights = mutableMapOf<String, SatFlight>()
    val captureFlights = mutableMapOf<String, CaptureFlight>()
    val satCaptureFlights = mutableMapOf<String, SatCaptureFlight>()
    val satAbsorbStartWorld = mutableMapOf<String, Vec3>()
    val reportedAbsorbedSats = mutableSetOf<String>()
    val lastAsteroidWorld = mutableMapOf<String, Pair<Vec3, Double>>()
    val dropOrigins = mutableMapOf<String, Pair<Float, Float>>()
    var lastDropPoint: Triple<Float, Float, Double>? = null
    val goneSatellites = mutableSetOf<String>()
    val goneAsteroids = mutableSetOf<String>()
    val goneAsteroidTimes = mutableMapOf<String, Double>()
    val flashes = mutableMapOf<String, Double>()
    val energyBoosts = mutableMapOf<String, Double>()
    val waves = mutableListOf<CompletionWave>()
    var blackHoleFeed: Double = 0.0
    var blackHoleRipple: Double = 0.0
    var onSatelliteAbsorbedCallback: (String) -> Unit = {}

    var preset: CameraPreset = CameraPreset.DEFAULT
    var cam: Camera = NebulaOrbitMath.presetCamera(CameraPreset.DEFAULT, 0.0, compactPortrait = true)
    var targetCam: Camera = cam
    var tweenStartMs: Double = 0.0
    var tweenDurationMs: Double = 0.0
    var tweenFrom: Camera? = null
    var tweenTo: Camera? = null

    var velYaw = 0.0
    var velPitch = 0.0
    var isOrbitDragging = false
    var dragAsteroid: DragAsteroidSession? = null

    var hitPlanets: List<PlanetScreen> = emptyList()
    var hitSats: List<SatScreen> = emptyList()
    var hitAsteroids: List<AsteroidScreen> = emptyList()

    val planetLabelSizes = mutableMapOf<String, Pair<Double, Double>>()
    val astLabelSizes = mutableMapOf<String, Pair<Double, Double>>()
    val satLabelSizes = mutableMapOf<String, Pair<Double, Double>>()
    val preferredDirs = mutableMapOf<String, Int>()
    val leaderLines = mutableListOf<LeaderLine>()

    val planetLabelPos = mutableStateMapOf<String, OverlayPos>()
    val astLabelPos = mutableStateMapOf<String, OverlayPos>()
    val satLabelPos = mutableStateMapOf<String, OverlayPos>()
    var dragHud by mutableStateOf<AsteroidDragHudState?>(null)

    var lastSignalSeq = 0L
    var lastFrameNanos = 0L
    var animTimeMs = 0.0

    val hourTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.SERIF, Typeface.NORMAL)
    }

    private fun buildStars(): List<StarDot> {
        val rand = mulberry32(7331L)
        val count = 165
        val tints = listOf(
            Color(0xFFFFFFFF),
            Color(0xFFCEE2FF),
            Color(0xFFFFEACC),
            Color(0xFFF4DAF2),
            Color(0xFFC6F4FF)
        )
        val list = MutableList(count) { i ->
            StarDot(
                x = rand(),
                y = rand(),
                r = if (rand() < 0.08f) 1.15f + rand() * 0.9f else 0.4f + rand() * 0.75f,
                layer = i % 3,
                phase = rand() * TAU.toFloat(),
                speed = 0.4f + rand() * 1.4f,
                color = tints[(rand() * tints.size).toInt().coerceIn(0, tints.lastIndex)],
                flare = false
            )
        }
        repeat(9) {
            val idx = (rand() * list.size).toInt().coerceIn(0, list.lastIndex)
            val s = list[idx]
            list[idx] = s.copy(flare = true, r = 1.4f + rand() * 0.8f)
        }
        return list
    }

    private fun buildDust(): List<DustMote> {
        val rand = mulberry32(99L)
        val tints = listOf(Color(0xFFE2D6FF), Color(0xFFFFC8E8), Color(0xFFBEF6FF))
        return List(140) {
            val a = rand() * TAU
            val r = 0.35 + sqrt(rand().toDouble()) * 1.48
            DustMote(
                p = Vec3(sin(a) * r, (rand() - 0.5) * 0.22 * (0.4 + r * 0.4), cos(a) * r),
                r = 0.45f + rand() * 0.95f,
                color = tints[(rand() * tints.size).toInt().coerceIn(0, tints.lastIndex)]
            )
        }
    }

    private fun buildBeltMotes(): List<BeltMote> {
        val rand = mulberry32(2026L)
        val tints = listOf(Color(0xFFA4E8FF), Color(0xFFD6C6FF), Color(0xFF98F4DC))
        return List(36) { i ->
            BeltMote(
                angle = (i.toDouble() / 36.0) * TAU + rand() * (TAU / 36.0),
                radius = 1.21 + rand() * 0.14,
                bobPhase = rand() * TAU,
                speed = ASTEROID_ORBIT_SPEED * (0.55 + rand() * 0.7),
                r = 0.65f + rand() * 0.95f,
                color = tints[(rand() * tints.size).toInt().coerceIn(0, tints.lastIndex)]
            )
        }
    }

    fun updateSize(w: Int, h: Int, newDensity: Float) {
        if (w <= 0 || h <= 0) return
        widthPx = w.toDouble()
        heightPx = h.toDouble()
        density = newDensity
        viewport = NebulaOrbitMath.makeViewport(widthPx, heightPx, density)
    }

    fun liveNow(): Long = if (isToday) System.currentTimeMillis() else nowMs

    fun nowAngle(): Double = NebulaOrbitMath.angleOfRatio(NebulaOrbitMath.dayRatio(liveNow(), dayStart))

    fun presetFor(targetPreset: CameraPreset): Camera {
        val base = NebulaOrbitMath.presetCamera(targetPreset, nowAngle(), compactPortrait = true)
        if (targetPreset != CameraPreset.TOP) return base
        val room = min(viewport.cy - 90.0, min(viewport.height - viewport.cy - 170.0, viewport.width / 2.0 - 20.0))
        val neededDist = if (room > 40.0) (viewport.focal * 1.44) / room else base.distance
        return base.copy(distance = max(base.distance, neededDist))
    }

    fun flyTo(to: Camera, durationMs: Double) {
        tweenFrom = cam
        tweenTo = to
        tweenStartMs = animTimeMs
        tweenDurationMs = durationMs
        targetCam = to
    }

    fun setData(
        newPlanets: List<PlanetModel>,
        newSatellites: List<SatelliteItem>,
        newAsteroids: List<AsteroidItem>,
        newGaps: List<OrbitGap>,
        newNowMs: Long,
        newDayStart: Long,
        newIsToday: Boolean,
        newSelectedAsteroidId: String?,
        newBeltOpen: Boolean
    ) {
        if (hasData) {
            val dropPt = lastDropPoint?.takeIf { animTimeMs - it.third < 1200.0 }
            newPlanets.forEach {
                if (it.key !in knownPlanets) {
                    arrivals[it.key] = animTimeMs
                    if (dropPt != null) dropOrigins[it.key] = dropPt.first to dropPt.second
                }
            }
            newSatellites.forEach {
                if (it.id !in knownSatellites) {
                    arrivals[it.id] = animTimeMs
                    if (dropPt != null) dropOrigins[it.id] = dropPt.first to dropPt.second
                }
            }
            newAsteroids.forEach { if (it.id !in knownAsteroids) arrivals[it.id] = animTimeMs }
        }
        if (hasData && newDayStart != lastDayStart) {
            goneSatellites.clear()
            goneAsteroids.clear()
            goneAsteroidTimes.clear()
            satAbsorbStartWorld.clear()
        }
        lastDayStart = newDayStart

        knownPlanets.clear(); knownPlanets.addAll(newPlanets.map { it.key })
        knownSatellites.clear(); knownSatellites.addAll(newSatellites.map { it.id })
        knownAsteroids.clear(); knownAsteroids.addAll(newAsteroids.map { it.id })

        arrivals.keys.retainAll { it in knownPlanets || it in knownSatellites || it in knownAsteroids }
        dropOrigins.keys.retainAll { it in knownPlanets || it in knownSatellites }
        goneSatellites.retainAll(knownSatellites)
        goneAsteroids.retainAll(knownAsteroids)
        goneAsteroidTimes.keys.retainAll(knownAsteroids)
        satAbsorbStartWorld.keys.retainAll(knownSatellites)
        reportedAbsorbedSats.retainAll(knownSatellites)
        astPhase.keys.retainAll(knownAsteroids)
        astSpeedFactor.keys.retainAll(knownAsteroids)

        planets = newPlanets
        satellites = newSatellites
        asteroids = newAsteroids
        gaps = newGaps
        nowMs = newNowMs
        dayStart = newDayStart
        isToday = newIsToday
        selectedAsteroidId = newSelectedAsteroidId
        beltOpen = newBeltOpen

        if (!hasData) {
            hasData = true
            val initCam = presetFor(CameraPreset.DEFAULT)
            cam = initCam
            targetCam = initCam
        }
    }

    fun burst(x: Float, y: Float, light: Color, base: Color, count: Int) {
        val rand = mulberry32((animTimeMs.toLong() xor count.toLong()) + particles.size.toLong())
        repeat(count) {
            val a = rand() * TAU.toFloat()
            val speed = 42f + rand() * 118f
            particles.add(
                Particle(
                    x = x,
                    y = y,
                    vx = cos(a) * speed,
                    vy = sin(a) * speed - 14f,
                    life = 0f,
                    max = 0.65f + rand() * 0.65f,
                    size = (1.1f + rand() * 2.1f) * density,
                    color = if (rand() < 0.5f) light else base
                )
            )
        }
    }

    fun meteorBurst(x: Float, y: Float, color: Color) {
        val angle = (-PI * 0.25).toFloat()
        for (i in 0 until 14) {
            val speed = 95f + i * 18f
            particles.add(
                Particle(
                    x = x - cos(angle) * i * 2.5f,
                    y = y - sin(angle) * i * 2.5f,
                    vx = cos(angle) * speed,
                    vy = sin(angle) * speed,
                    life = 0f,
                    max = 0.45f + (14 - i) * 0.025f,
                    size = (1.2f + (14 - i) * 0.14f) * density,
                    color = color
                )
            )
        }
    }

    fun completeSatelliteVisual(id: String, onFinished: (String) -> Unit) {
        val sat = satellites.firstOrNull { it.id == id } ?: return
        if (id in flights || id in goneSatellites) return
        val world = satelliteWorld(sat)
        if (world == null) {
            goneSatellites.add(id)
            onFinished(id)
            return
        }
        flights[id] = SatFlight(startMs = animTimeMs, from = world, planetKey = sat.planetKey)
    }

    fun completeAsteroidVisual(id: String, onFinished: (String) -> Unit) {
        val ast = asteroids.firstOrNull { it.id == id } ?: return
        if (id in goneAsteroids) return
        val world = asteroidWorld(ast)
        val p = NebulaOrbitMath.project(world, cam, viewport)
        if (p.visible) {
            val hue = CATEGORY_HUES[ast.category] ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER)
            meteorBurst(p.x.toFloat(), p.y.toFloat(), hue.lightColor)
            burst(p.x.toFloat(), p.y.toFloat(), Color.White, hue.baseColor, 14)
        }
        goneAsteroids.add(id)
        onFinished(id)
    }

    fun captureAsteroidToOrbitVisual(id: String, targetAngle: Double) {
        val ast = asteroids.firstOrNull { it.id == id }
        val world = ast?.let { asteroidWorld(it) } ?: lastAsteroidWorld[id]?.first ?: return
        val hue = ast?.let { CATEGORY_HUES[it.category] } ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER)
        captureFlights[id] = CaptureFlight(
            startMs = animTimeMs,
            from = world,
            targetAngle = targetAngle,
            color = hue.baseColor
        )
    }

    fun captureAsteroidToPlanetVisual(id: String, planetKey: String) {
        val ast = asteroids.firstOrNull { it.id == id }
        val fromDrop = lastDropPoint?.takeIf { animTimeMs - it.third < 1200.0 }?.let {
            NebulaOrbitMath.screenToOrbitPlane(it.first.toDouble(), it.second.toDouble(), cam, viewport)
        }
        val world = ast?.let { asteroidWorld(it) } ?: lastAsteroidWorld[id]?.first ?: fromDrop ?: return
        val hue = ast?.let { CATEGORY_HUES[it.category] } ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER)
        satCaptureFlights[id] = SatCaptureFlight(
            startMs = animTimeMs,
            from = world,
            planetKey = planetKey,
            color = hue.lightColor
        )
    }

    fun satelliteBands(planet: PlanetModel): Pair<Double, Double> {
        val seed = NebulaOrbitMath.hashString(planet.key)
        val tilt = 0.45 + ((seed shr 4) % 60L).toDouble() / 100.0
        val node = ((seed shr 12) % 628L).toDouble() / 100.0
        return tilt to node
    }

    fun satellitesOf(key: String): List<SatelliteItem> =
        satellites.filter { it.planetKey == key && it.id !in goneSatellites }

    fun satelliteWorld(sat: SatelliteItem): Vec3? {
        val planet = planets.firstOrNull { it.key == sat.planetKey } ?: return null
        val siblings = satellitesOf(planet.key)
        val index = max(0, siblings.indexOfFirst { it.id == sat.id })
        val (tilt, node) = satelliteBands(planet)
        val band = index % 2
        val radius = planet.size * (2.2 + band * 0.8)
        val phase = satPhase[sat.id] ?: ((index.toDouble() / max(1, siblings.size)) * TAU)
        return NebulaOrbitMath.tiltedCirclePoint(
            NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius),
            radius,
            tilt + band * 0.22,
            node,
            phase
        )
    }

    fun asteroidOrbitParams(ast: AsteroidItem): Triple<Double, Double, Double> {
        val seed = NebulaOrbitMath.hashString(ast.id + ast.title)
        val radius = 1.24 + ((seed shr 8) % 100L).toDouble() / 1250.0
        val bobPhase = (seed % 7L).toDouble()
        val speedMult = 0.86 + ((seed shr 4) % 34L).toDouble() / 100.0
        return Triple(radius, bobPhase, speedMult)
    }

    fun initialAsteroidAngle(ast: AsteroidItem): Double {
        val seed = NebulaOrbitMath.hashString(ast.id + ast.title)
        val active = asteroids.filter { it.id !in goneAsteroids }
        val index = max(0, active.indexOfFirst { it.id == ast.id })
        val count = max(1, active.size)
        return (index.toDouble() / count) * TAU + ((seed % 100L).toDouble() / 100.0) * (TAU / max(5, count)) * 0.45
    }

    fun asteroidWorld(ast: AsteroidItem): Vec3 {
        val (radius, bobPhase, _) = asteroidOrbitParams(ast)
        val angle = astPhase[ast.id] ?: initialAsteroidAngle(ast)
        val bob = sin(angle * 2.0 + bobPhase) * 0.042
        return Vec3(radius * sin(angle), bob, radius * cos(angle))
    }

    fun resolveAsteroidDropTarget(sx: Float, sy: Float, durationMinutes: Int): AsteroidDragTarget {
        val visiblePlanets = hitPlanets.filter { it.visible }
        var closestPlanet: PlanetScreen? = null
        var closestDist = Double.MAX_VALUE
        for (p in visiblePlanets) {
            val dist = hypot(p.x - sx, p.y - sy)
            val capR = NebulaOrbitMath.planetCaptureRadiusPx(p.r, density)
            if (dist <= capR && dist < closestDist) {
                closestDist = dist
                closestPlanet = p
            }
        }
        if (closestPlanet != null) {
            return AsteroidDragTarget.Planet(closestPlanet.key, closestPlanet.title)
        }
        val hitPlane = NebulaOrbitMath.screenToOrbitPlane(sx.toDouble(), sy.toDouble(), cam, viewport)
        if (hitPlane != null) {
            val r = hypot(hitPlane.x, hitPlane.z)
            if (r in NebulaOrbitMath.ORBIT_DROP_MIN_RADIUS..NebulaOrbitMath.ORBIT_DROP_MAX_RADIUS) {
                val angle = NebulaOrbitMath.angleFromOrbitXZ(hitPlane.x, hitPlane.z)
                val rawStartAt = NebulaOrbitMath.angleToDayTimestamp(angle, dayStart, 15)
                val slot = NebulaOrbitMath.resolveOrbitDropSlot(
                    rawStartAt = rawStartAt,
                    durationMinutes = durationMinutes,
                    dayStart = dayStart,
                    nowMs = liveNow(),
                    isToday = isToday
                )
                return AsteroidDragTarget.Orbit(
                    angle = slot.angle,
                    startAt = slot.startAt,
                    endAt = slot.endAt,
                    adjustedFromPast = slot.adjustedFromPast
                )
            }
        }
        return AsteroidDragTarget.Belt
    }

    fun hitSatellite(x: Float, y: Float): String? {
        var best: String? = null
        var bestD = Double.MAX_VALUE
        val thresholdMin = 18.0 * density
        for (s in hitSats) {
            val d = hypot(s.x - x, s.y - y)
            if (d < max(thresholdMin, s.r + 10.0 * density) && d < bestD) {
                best = s.id
                bestD = d
            }
        }
        return best
    }

    fun hitAsteroid(x: Float, y: Float): AsteroidScreen? {
        var best: AsteroidScreen? = null
        var bestD = Double.MAX_VALUE
        val thresholdMin = 24.0 * density
        for (a in hitAsteroids) {
            val d = hypot(a.x - x, a.y - y)
            if (d < max(thresholdMin, a.r + 14.0 * density) && d < bestD) {
                best = a
                bestD = d
            }
        }
        return best
    }

    fun hitPlanet(x: Float, y: Float): String? {
        val sorted = hitPlanets.filter { it.visible }.sortedBy { it.depth }
        val thresholdMin = 22.0 * density
        for (p in sorted) {
            if (hypot(p.x - x, p.y - y) <= max(thresholdMin, p.r + 10.0 * density)) {
                return p.key
            }
        }
        return null
    }

    fun stepSimulation(
        frameNanos: Long,
        onSatelliteFlightDone: (String) -> Unit
    ) {
        if (lastFrameNanos == 0L) {
            lastFrameNanos = frameNanos
        }
        val dt = ((frameNanos - lastFrameNanos) / 1_000_000_000.0).coerceIn(0.001, 0.05)
        lastFrameNanos = frameNanos
        animTimeMs += dt * 1000.0
        val t = animTimeMs

        val f = tweenFrom
        val to = tweenTo
        if (f != null && to != null && tweenDurationMs > 0.0) {
            val k = NebulaOrbitMath.clamp((t - tweenStartMs) / tweenDurationMs, 0.0, 1.0)
            cam = NebulaOrbitMath.lerpCamera(f, to, NebulaOrbitMath.easeOutQuint(k))
            targetCam = cam
            if (k >= 1.0) {
                tweenFrom = null
                tweenTo = null
            }
        } else {
            if (!isOrbitDragging && (abs(velYaw) > 1e-4 || abs(velPitch) > 1e-4)) {
                targetCam = targetCam.copy(
                    yaw = targetCam.yaw + velYaw * dt,
                    pitch = NebulaOrbitMath.clamp(targetCam.pitch + velPitch * dt, 0.05, 1.40)
                )
                val damp = exp(-dt * 6.5)
                velYaw *= damp
                velPitch *= damp
                if (abs(velYaw) < 1e-4) velYaw = 0.0
                if (abs(velPitch) < 1e-4) velPitch = 0.0
            }
            val k = 1.0 - exp(-dt * 16.0)
            cam = NebulaOrbitMath.lerpCamera(cam, targetCam, k)
        }

        val idle = !isOrbitDragging && focusKey == null && tweenTo == null && !customView && dragAsteroid == null
        if (idle) {
            cam = cam.copy(yaw = targetCam.yaw + sin(t * 0.00016) * 0.014)
        }

        val satSpeed = TAU / SAT_PERIOD_S
        for (sat in satellites) {
            val cur = satPhase[sat.id]
            if (cur == null) {
                val siblings = satellitesOf(sat.planetKey)
                val index = max(0, siblings.indexOfFirst { it.id == sat.id })
                satPhase[sat.id] = (index.toDouble() / max(1, siblings.size)) * TAU +
                    (NebulaOrbitMath.hashString(sat.id) % 100L).toDouble() / 100.0
            } else if (sat.id !in flights) {
                satPhase[sat.id] = cur + satSpeed * dt * (1.0 + (NebulaOrbitMath.hashString(sat.id) % 7L).toDouble() / 20.0)
            }
        }

        for (ast in asteroids) {
            if (ast.id in goneAsteroids) {
                val goneAt = goneAsteroidTimes[ast.id]
                if (goneAt != null && t - goneAt > 450.0) {
                    goneAsteroids.remove(ast.id)
                    goneAsteroidTimes.remove(ast.id)
                } else {
                    continue
                }
            }
            if (ast.id !in astPhase) {
                astPhase[ast.id] = initialAsteroidAngle(ast)
            }
            val prevFactor = astSpeedFactor[ast.id] ?: 1.0
            val paused = selectedAsteroidId == ast.id || dragAsteroid?.id == ast.id
            val factor = NebulaOrbitMath.lerp(prevFactor, if (paused) 0.0 else 1.0, 1.0 - exp(-dt * 10.0))
            astSpeedFactor[ast.id] = factor
            if (factor > 1e-4) {
                val (_, _, speedMult) = asteroidOrbitParams(ast)
                val cur = astPhase[ast.id] ?: initialAsteroidAngle(ast)
                astPhase[ast.id] = (cur + ASTEROID_ORBIT_SPEED * speedMult * factor * dt) % TAU
            }
            lastAsteroidWorld[ast.id] = asteroidWorld(ast) to t
        }
        lastAsteroidWorld.entries.removeIf { it.key !in knownAsteroids && t - it.value.second > 3000.0 }

        val nowTs = liveNow()
        val planetByKey = planets.associateBy { it.key }
        for (sat in satellites) {
            if (sat.id in reportedAbsorbedSats || sat.doneAt != null || sat.absorbedAt != null) continue
            val parent = planetByKey[sat.planetKey]
            val satDl = NebulaOrbitMath.effectiveSatelliteDeadline(sat, parent)
            if (satDl != null && NebulaOrbitMath.hasSatelliteExpired(sat, parent, nowTs, isToday)) {
                val elapsed = (nowTs - satDl).toDouble()
                if (elapsed >= PlanetExpiry.ABSORB_MS) {
                    reportedAbsorbedSats.add(sat.id)
                    satAbsorbStartWorld.remove(sat.id)
                    if (sat.deadlineAt != null) {
                        onSatelliteAbsorbedCallback(sat.id)
                    }
                }
            }
        }

        val finishedSats = mutableListOf<String>()
        flights.forEach { (id, flight) ->
            val k = NebulaOrbitMath.clamp((t - flight.startMs) / FLIGHT_MS, 0.0, 1.0)
            if (k >= 1.0) finishedSats.add(id)
        }
        finishedSats.forEach { id ->
            val flight = flights.remove(id)
            goneSatellites.add(id)
            if (flight != null && flight.planetKey in knownPlanets) {
                val planet = planets.firstOrNull { it.key == flight.planetKey }
                if (planet != null && !PlanetExpiry.hasExpired(planet, liveNow(), isToday)) {
                    energyBoosts[flight.planetKey] = t
                    val p = NebulaOrbitMath.project(
                        NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius),
                        cam,
                        viewport
                    )
                    if (p.visible) {
                        burst(p.x.toFloat(), p.y.toFloat(), planet.hue.lightColor, planet.hue.baseColor, 22)
                    }
                    if (satellitesOf(planet.key).isEmpty()) {
                        flashes[planet.key] = t
                        waves.add(CompletionWave(planet.key, t))
                    }
                }
            }
            onSatelliteFlightDone(id)
        }

        val doneCaptures = mutableListOf<String>()
        captureFlights.forEach { (id, flight) ->
            val k = NebulaOrbitMath.clamp((t - flight.startMs) / CAPTURE_MS, 0.0, 1.0)
            if (k >= 1.0) {
                val dest = NebulaOrbitMath.orbitPoint(flight.targetAngle)
                val p = NebulaOrbitMath.project(dest, cam, viewport)
                if (p.visible) burst(p.x.toFloat(), p.y.toFloat(), Color.White, flight.color, 18)
                doneCaptures.add(id)
            }
        }
        doneCaptures.forEach { captureFlights.remove(it) }

        val doneSatCaptures = mutableListOf<String>()
        satCaptureFlights.forEach { (id, flight) ->
            val k = NebulaOrbitMath.clamp((t - flight.startMs) / CAPTURE_MS, 0.0, 1.0)
            if (k >= 1.0) {
                val planet = planets.firstOrNull { it.key == flight.planetKey }
                if (planet != null) {
                    val dest = NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius)
                    val p = NebulaOrbitMath.project(dest, cam, viewport)
                    if (p.visible) burst(p.x.toFloat(), p.y.toFloat(), Color.White, flight.color, 18)
                }
                doneSatCaptures.add(id)
            }
        }
        doneSatCaptures.forEach { satCaptureFlights.remove(it) }

        val it = particles.iterator()
        while (it.hasNext()) {
            val pt = it.next()
            pt.life += dt.toFloat()
            if (pt.life >= pt.max) {
                it.remove()
            } else {
                val damp = (1.0 - dt * 1.8).toFloat()
                pt.vx *= damp
                pt.vy *= damp
                pt.x += pt.vx * dt.toFloat()
                pt.y += pt.vy * dt.toFloat()
            }
        }
    }
}

@Composable
fun NebulaOrbitCanvas(
    planets: List<PlanetModel>,
    satellites: List<SatelliteItem>,
    asteroids: List<AsteroidItem>,
    gaps: List<OrbitGap>,
    nowMs: Long,
    dayStart: Long,
    isToday: Boolean,
    focusedPlanetKey: String?,
    selectedAsteroidId: String?,
    beltOpen: Boolean,
    reservedAreas: List<ReservedRectArea>,
    sceneSignal: NebulaSceneSignal?,
    onClickPlanet: (String) -> Unit,
    onClickAsteroid: (String) -> Unit,
    onBackgroundClick: () -> Unit,
    onSatelliteDone: (String) -> Unit,
    onSatelliteAbsorbed: (String) -> Unit,
    onAsteroidDone: (String) -> Unit,
    onAsteroidDropToOrbit: (String, Long) -> Unit,
    onAsteroidDropToPlanet: (String, String) -> Unit,
    onViewCustomChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    val density = LocalDensity.current.density
    val appearance = LocalAppAppearance.current
    val runtime = remember { NebulaSceneRuntime() }
    var frameTick by remember { mutableLongStateOf(0L) }

    LaunchedEffect(appearance.fontPreset) {
        runtime.hourTextPaint.typeface = appearance.fontPreset.toCanvasTypeface()
    }

    val currentOnClickPlanet by rememberUpdatedState(onClickPlanet)
    val currentOnClickAsteroid by rememberUpdatedState(onClickAsteroid)
    val currentOnBackgroundClick by rememberUpdatedState(onBackgroundClick)
    val currentOnSatelliteDone by rememberUpdatedState(onSatelliteDone)
    val currentOnSatelliteAbsorbed by rememberUpdatedState(onSatelliteAbsorbed)
    val currentOnAsteroidDone by rememberUpdatedState(onAsteroidDone)
    val currentOnAsteroidDropToOrbit by rememberUpdatedState(onAsteroidDropToOrbit)
    val currentOnAsteroidDropToPlanet by rememberUpdatedState(onAsteroidDropToPlanet)
    val currentOnViewCustomChange by rememberUpdatedState(onViewCustomChange)
    runtime.onSatelliteAbsorbedCallback = currentOnSatelliteAbsorbed

    runtime.setData(
        newPlanets = planets,
        newSatellites = satellites,
        newAsteroids = asteroids,
        newGaps = gaps,
        newNowMs = nowMs,
        newDayStart = dayStart,
        newIsToday = isToday,
        newSelectedAsteroidId = selectedAsteroidId,
        newBeltOpen = beltOpen
    )

    LaunchedEffect(sceneSignal) {
        if (sceneSignal == null || sceneSignal.seq <= runtime.lastSignalSeq) return@LaunchedEffect
        runtime.lastSignalSeq = sceneSignal.seq
        when (sceneSignal) {
            is NebulaSceneSignal.ChoosePreset -> {
                runtime.focusKey = null
                runtime.preset = sceneSignal.preset
                runtime.customView = false
                runtime.flyTo(runtime.presetFor(sceneSignal.preset), 650.0)
            }
            is NebulaSceneSignal.ResetView -> {
                runtime.focusKey = null
                runtime.customView = false
                runtime.flyTo(runtime.presetFor(runtime.preset), 620.0)
            }
            is NebulaSceneSignal.FocusPlanet -> {
                runtime.focusKey = sceneSignal.key
                val planet = runtime.planets.firstOrNull { it.key == sceneSignal.key }
                if (planet != null) {
                    runtime.flyTo(NebulaOrbitMath.closeUpCamera(planet.angle, planet.orbitRadius), 720.0)
                }
            }
            is NebulaSceneSignal.ClearFocus -> {
                if (runtime.focusKey != null) {
                    runtime.focusKey = null
                    runtime.flyTo(runtime.presetFor(runtime.preset), 640.0)
                }
            }
            is NebulaSceneSignal.CompleteSatellite -> {
                runtime.completeSatelliteVisual(sceneSignal.id, currentOnSatelliteDone)
            }
            is NebulaSceneSignal.CompleteAsteroid -> {
                runtime.completeAsteroidVisual(sceneSignal.id, currentOnAsteroidDone)
            }
            is NebulaSceneSignal.CaptureAsteroid -> {
                runtime.captureAsteroidToOrbitVisual(sceneSignal.asteroidId, sceneSignal.targetAngle)
            }
            is NebulaSceneSignal.CaptureAsteroidToPlanet -> {
                runtime.captureAsteroidToPlanetVisual(sceneSignal.asteroidId, sceneSignal.planetKey)
            }
        }
    }

    LaunchedEffect(Unit) {
        while (true) {
            withFrameNanos { nanos ->
                runtime.stepSimulation(nanos, onSatelliteFlightDone = { id -> currentOnSatelliteDone(id) })
                frameTick = nanos
            }
        }
    }

    val satCountByPlanet = remember(satellites) {
        satellites.groupingBy { it.planetKey }.eachCount()
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .onSizeChanged { sz ->
                runtime.updateSize(sz.width, sz.height, density)
            }
            .pointerInput(Unit) {
                awaitEachGesture {
                    var dragStartX = 0f
                    var dragStartY = 0f
                    var dragStartYaw = runtime.targetCam.yaw
                    var dragStartPitch = runtime.targetCam.pitch
                    var lastDragX = 0f
                    var lastDragY = 0f
                    var lastDragMs = System.nanoTime()
                    var dragged = false
                    var pinchStartDist = 0.0
                    var pinchStartCamDist = runtime.targetCam.distance
                    var pointerInitialized = false

                    while (true) {
                        val event = awaitPointerEvent()
                        val pressed = event.changes.filter { it.pressed }

                        if (pressed.isEmpty()) {
                            val upChange = event.changes.firstOrNull()
                            val upX = upChange?.position?.x ?: lastDragX
                            val upY = upChange?.position?.y ?: lastDragY

                            val astDrag = runtime.dragAsteroid
                            if (astDrag != null) {
                                runtime.dragAsteroid = null
                                runtime.dragHud = null
                                if (!astDrag.moved) {
                                    currentOnClickAsteroid(astDrag.id)
                                } else {
                                    when (val tgt = astDrag.target) {
                                        is AsteroidDragTarget.Orbit -> {
                                            val pt = NebulaOrbitMath.project(
                                                NebulaOrbitMath.orbitPoint(tgt.angle),
                                                runtime.cam,
                                                runtime.viewport
                                            )
                                            if (pt.visible) {
                                                runtime.burst(
                                                    pt.x.toFloat(),
                                                    pt.y.toFloat(),
                                                    Color(0xFFFFE9FF),
                                                    Color(0xFFB99BFF),
                                                    20
                                                )
                                            }
                                            runtime.lastDropPoint = Triple(upX, upY, runtime.animTimeMs)
                                            runtime.goneAsteroids.add(astDrag.id)
                                            runtime.goneAsteroidTimes[astDrag.id] = runtime.animTimeMs
                                            currentOnAsteroidDropToOrbit(astDrag.id, tgt.startAt)
                                        }
                                        is AsteroidDragTarget.Planet -> {
                                            if (runtime.hitPlanets.any { it.key == tgt.planetKey }) {
                                                runtime.lastDropPoint = Triple(upX, upY, runtime.animTimeMs)
                                                runtime.goneAsteroids.add(astDrag.id)
                                                runtime.goneAsteroidTimes[astDrag.id] = runtime.animTimeMs
                                                currentOnAsteroidDropToPlanet(astDrag.id, tgt.planetKey)
                                            }
                                        }
                                        AsteroidDragTarget.Belt -> Unit
                                    }
                                }
                                break
                            }

                            runtime.isOrbitDragging = false
                            if (!dragged && pinchStartDist == 0.0) {
                                val satId = runtime.hitSatellite(upX, upY)
                                if (satId != null) {
                                    runtime.completeSatelliteVisual(satId, currentOnSatelliteDone)
                                } else {
                                    val ast = runtime.hitAsteroid(upX, upY)
                                    if (ast != null) {
                                        currentOnClickAsteroid(ast.id)
                                    } else {
                                        val planetKey = runtime.hitPlanet(upX, upY)
                                        if (planetKey != null) {
                                            currentOnClickPlanet(planetKey)
                                        } else {
                                            currentOnBackgroundClick()
                                        }
                                    }
                                }
                            }
                            break
                        }

                        if (pressed.size >= 2) {
                            if (runtime.dragAsteroid != null) {
                                runtime.dragAsteroid = null
                                runtime.dragHud = null
                            }
                            val p0 = pressed[0].position
                            val p1 = pressed[1].position
                            val dist = hypot((p0.x - p1.x).toDouble(), (p0.y - p1.y).toDouble())
                            if (pinchStartDist == 0.0) {
                                pinchStartDist = max(1.0, dist)
                                pinchStartCamDist = runtime.targetCam.distance
                            } else if (dist > 0.0) {
                                runtime.tweenFrom = null
                                runtime.tweenTo = null
                                if (runtime.focusKey == null && !runtime.customView) {
                                    runtime.customView = true
                                    currentOnViewCustomChange(true)
                                }
                                val minD = if (runtime.focusKey != null) 0.55 else 1.45
                                runtime.targetCam = runtime.targetCam.copy(
                                    distance = NebulaOrbitMath.clamp(
                                        (pinchStartCamDist * pinchStartDist) / dist,
                                        minD,
                                        6.2
                                    )
                                )
                            }
                            dragged = true
                            pressed.forEach { if (it.positionChanged()) it.consume() }
                            continue
                        }

                        val c = pressed[0]
                        if (!pointerInitialized) {
                            pointerInitialized = true
                            val p = c.position
                            val hitAst = runtime.hitAsteroid(p.x, p.y)
                            if (hitAst != null) {
                                runtime.dragAsteroid = DragAsteroidSession(
                                    id = hitAst.id,
                                    title = hitAst.title,
                                    estimatedMinutes = hitAst.estimatedMinutes,
                                    startX = p.x,
                                    startY = p.y,
                                    currentX = p.x,
                                    currentY = p.y,
                                    moved = false,
                                    target = AsteroidDragTarget.Belt
                                )
                            } else {
                                runtime.velYaw = 0.0
                                runtime.velPitch = 0.0
                                dragStartX = p.x
                                dragStartY = p.y
                                lastDragX = p.x
                                lastDragY = p.y
                                lastDragMs = System.nanoTime()
                                dragStartYaw = runtime.targetCam.yaw
                                dragStartPitch = runtime.targetCam.pitch
                                dragged = false
                            }
                            continue
                        }

                        val p = c.position
                        val astDrag = runtime.dragAsteroid
                        if (astDrag != null) {
                            astDrag.currentX = p.x
                            astDrag.currentY = p.y
                            val distMoved = hypot(p.x - astDrag.startX, p.y - astDrag.startY)
                            if (!astDrag.moved && distMoved > 8f * density) {
                                astDrag.moved = true
                            }
                            if (astDrag.moved) {
                                astDrag.target = runtime.resolveAsteroidDropTarget(p.x, p.y, astDrag.estimatedMinutes)
                                runtime.dragHud = AsteroidDragHudState(
                                    id = astDrag.id,
                                    title = astDrag.title,
                                    estimatedMinutes = astDrag.estimatedMinutes,
                                    x = p.x,
                                    y = p.y,
                                    target = astDrag.target
                                )
                                c.consume()
                            }
                            continue
                        }

                        val dx = p.x - dragStartX
                        val dy = p.y - dragStartY
                        if (!dragged && hypot(dx, dy) > 6f * density) {
                            dragged = true
                            runtime.isOrbitDragging = true
                        }
                        if (dragged) {
                            runtime.tweenFrom = null
                            runtime.tweenTo = null
                            if (runtime.focusKey == null && !runtime.customView) {
                                runtime.customView = true
                                currentOnViewCustomChange(true)
                            }
                            val nowNanos = System.nanoTime()
                            val dtSec = max(0.004, (nowNanos - lastDragMs) / 1_000_000_000.0)
                            val sensYaw = 0.0062 / density.toDouble()
                            val sensPitch = 0.0048 / density.toDouble()
                            val stepYaw = -(p.x - lastDragX) * sensYaw
                            val stepPitch = (p.y - lastDragY) * sensPitch
                            runtime.velYaw = NebulaOrbitMath.lerp(
                                runtime.velYaw,
                                NebulaOrbitMath.clamp(stepYaw / dtSec, -4.5, 4.5),
                                0.45
                            )
                            runtime.velPitch = NebulaOrbitMath.lerp(
                                runtime.velPitch,
                                NebulaOrbitMath.clamp(stepPitch / dtSec, -3.0, 3.0),
                                0.45
                            )
                            lastDragX = p.x
                            lastDragY = p.y
                            lastDragMs = nowNanos
                            runtime.targetCam = runtime.targetCam.copy(
                                yaw = dragStartYaw - dx * sensYaw,
                                pitch = NebulaOrbitMath.clamp(dragStartPitch + dy * sensPitch, 0.05, 1.40)
                            )
                            c.consume()
                        }
                    }
                }
            }
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            @Suppress("UNUSED_EXPRESSION")
            frameTick

            renderNebulaFrame(
                scope = this,
                runtime = runtime,
                reservedAreas = reservedAreas,
                focusedPlanetKey = focusedPlanetKey,
                density = density,
                fontScale = appearance.fontScale.scale
            )
        }

        // Floating Planet Pill Labels
        runtime.planets.forEach { planet ->
            val pos = runtime.planetLabelPos[planet.key]
            val satCount = satCountByPlanet[planet.key] ?: 0
            val visible = pos != null && pos.visible && planet.key != focusedPlanetKey
            Surface(
                color = if (planet.state == PlanetState.CURRENT) Color(0xD919264A) else Color(0xC8101730),
                shape = RoundedCornerShape(999.dp),
                border = BorderStroke(
                    width = 1.dp,
                    color = if (planet.state == PlanetState.CURRENT) {
                        planet.hue.baseColor.copy(alpha = 0.65f)
                    } else {
                        Color(0x30C8DCFF)
                    }
                ),
                modifier = Modifier
                    .graphicsLayer {
                        translationX = (pos?.x ?: -1000).toFloat()
                        translationY = (pos?.y ?: -1000).toFloat()
                        alpha = if (visible) pos!!.alpha else 0f
                    }
                    .onSizeChanged { sz ->
                        runtime.planetLabelSizes[planet.key] = sz.width.toDouble() to sz.height.toDouble()
                    }
                    .clip(RoundedCornerShape(999.dp))
                    .then(if (visible) Modifier.clickable { currentOnClickPlanet(planet.key) } else Modifier)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(width = 3.dp, height = 10.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(planet.hue.baseColor)
                    )
                    Text(
                        text = NebulaOrbitMath.formatHourMinute(planet.startAt),
                        fontSize = 10.5.sp,
                        fontFamily = appearance.timeFontFamily,
                        fontWeight = FontWeight.Medium,
                        color = planet.hue.lightColor
                    )
                    Text(
                        text = planet.title,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        color = if (planet.state == PlanetState.PAST) AppColors.TextSecondary else AppColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (satCount > 0) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(planet.hue.baseColor.copy(alpha = 0.24f))
                                .padding(horizontal = 5.dp, vertical = 1.dp)
                        ) {
                            Text(
                                text = satCount.toString(),
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = planet.hue.lightColor
                            )
                        }
                    }
                }
            }
        }

        // Outer Asteroid Belt Pill Labels
        if (focusedPlanetKey == null) {
            asteroids.forEach { ast ->
                val pos = runtime.astLabelPos[ast.id]
                val hue = CATEGORY_HUES[ast.category] ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER)
                val isSelected = selectedAsteroidId == ast.id
                val visible = pos != null && pos.visible
                Surface(
                    color = if (isSelected) Color(0xEB1B2852) else Color(0xBD0D142B),
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(
                        width = if (isSelected) 1.2.dp else 0.8.dp,
                        color = if (isSelected) Color.White.copy(alpha = 0.72f) else hue.baseColor.copy(alpha = 0.45f)
                    ),
                    modifier = Modifier
                        .graphicsLayer {
                            translationX = (pos?.x ?: -1000).toFloat()
                            translationY = (pos?.y ?: -1000).toFloat()
                            alpha = if (visible) pos!!.alpha else 0f
                        }
                        .onSizeChanged { sz ->
                            runtime.astLabelSizes[ast.id] = sz.width.toDouble() to sz.height.toDouble()
                        }
                        .clip(RoundedCornerShape(999.dp))
                        .then(if (visible) Modifier.clickable { currentOnClickAsteroid(ast.id) } else Modifier)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .rotate(45f)
                                .background(hue.baseColor)
                        )
                        Text(
                            text = ast.title,
                            fontSize = 10.5.sp,
                            color = AppColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        // Focused Planet Radial Satellite Chips
        if (focusedPlanetKey != null) {
            val focusedHue = planets.firstOrNull { it.key == focusedPlanetKey }?.hue
                ?: CATEGORY_HUES.getValue(PlanetCategory.STUDY)
            satellites.filter { it.planetKey == focusedPlanetKey && it.id !in runtime.goneSatellites }.forEach { sat ->
                val pos = runtime.satLabelPos[sat.id]
                val visible = pos != null && pos.visible
                Surface(
                    color = Color(0xDC151F3E),
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(1.dp, focusedHue.baseColor.copy(alpha = 0.55f)),
                    modifier = Modifier
                        .graphicsLayer {
                            translationX = (pos?.x ?: -1000).toFloat()
                            translationY = (pos?.y ?: -1000).toFloat()
                            alpha = if (visible) pos!!.alpha else 0f
                        }
                        .onSizeChanged { sz ->
                            runtime.satLabelSizes[sat.id] = sz.width.toDouble() to sz.height.toDouble()
                        }
                        .clip(RoundedCornerShape(999.dp))
                        .then(
                            if (visible) {
                                Modifier.clickable { runtime.completeSatelliteVisual(sat.id, currentOnSatelliteDone) }
                            } else {
                                Modifier
                            }
                        )
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(focusedHue.lightColor)
                        )
                        Text(
                            text = sat.title,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        // Floating Drag HUD
        val hud = runtime.dragHud
        if (hud != null) {
            val subText = when (val tgt = hud.target) {
                is AsteroidDragTarget.Orbit ->
                    if (tgt.adjustedFromPast) {
                        "已顺延至未来时段 · ${NebulaOrbitMath.formatHourMinute(tgt.startAt)}（${hud.estimatedMinutes}分钟）"
                    } else {
                        "松手入轨 · ${NebulaOrbitMath.formatHourMinute(tgt.startAt)}（${hud.estimatedMinutes}分钟）"
                    }
                is AsteroidDragTarget.Planet ->
                    "松手成为「${tgt.planetTitle}」的卫星"
                AsteroidDragTarget.Belt ->
                    "拖到主轨道定时，或拖到行星卫星环变卫星"
            }
            val borderColor = when (hud.target) {
                is AsteroidDragTarget.Orbit -> AppColors.Success
                is AsteroidDragTarget.Planet -> AppColors.PrimaryAccent
                AsteroidDragTarget.Belt -> AppColors.CardBorderStrong
            }
            Surface(
                color = Color(0xEC111831),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, borderColor),
                shadowElevation = 8.dp,
                modifier = Modifier.offset {
                    val halfW = (96f * density).roundToInt()
                    val upY = (70f * density).roundToInt()
                    IntOffset(
                        x = (hud.x.roundToInt() - halfW).coerceIn(12, max(12, runtime.widthPx.toInt() - halfW * 2 - 12)),
                        y = (hud.y.roundToInt() - upY).coerceAtLeast(16)
                    )
                }
            ) {
                Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
                    Text(
                        text = hud.title,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = subText,
                        fontSize = 11.sp,
                        color = borderColor
                    )
                }
            }
        }
    }
}

private fun renderNebulaFrame(
    scope: DrawScope,
    runtime: NebulaSceneRuntime,
    reservedAreas: List<ReservedRectArea>,
    focusedPlanetKey: String?,
    density: Float,
    fontScale: Float
) {
    val w = scope.size.width
    val h = scope.size.height
    if (w <= 1f || h <= 1f) return
    val t = runtime.animTimeMs
    val cam = runtime.cam
    val vp = runtime.viewport

    scope.drawRect(
        brush = Brush.verticalGradient(
            colors = listOf(AppColors.BgDeep, AppColors.BgCanvas, Color(0xFF040712))
        )
    )
    val drift = t * 0.00018
    val yawShift = sin(cam.yaw).toFloat()
    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(Color(0x36162A6C), Color(0x182C3288), Color.Transparent),
            center = Offset(w * (0.28f - yawShift * 0.05f) + sin(drift).toFloat() * 14f, h * 0.28f),
            radius = max(w, h) * 0.56f
        ),
        center = Offset(w * (0.28f - yawShift * 0.05f), h * 0.28f),
        radius = max(w, h) * 0.56f,
        blendMode = BlendMode.Plus
    )
    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(Color(0x286848BA), Color(0x14985698), Color.Transparent),
            center = Offset(w * (0.76f - yawShift * 0.07f), h * 0.66f + cos(drift).toFloat() * 12f),
            radius = max(w, h) * 0.48f
        ),
        center = Offset(w * (0.76f - yawShift * 0.07f), h * 0.66f),
        radius = max(w, h) * 0.48f,
        blendMode = BlendMode.Plus
    )
    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(Color(0x242686B2), Color.Transparent),
            center = Offset(w * 0.55f, h * 0.46f),
            radius = max(w, h) * 0.42f
        ),
        center = Offset(w * 0.55f, h * 0.46f),
        radius = max(w, h) * 0.42f,
        blendMode = BlendMode.Plus
    )

    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(Color.Transparent, Color(0x98030510)),
            center = Offset(w * 0.5f, vp.cy.toFloat()),
            radius = hypot(w, h) * 0.68f
        ),
        center = Offset(w * 0.5f, vp.cy.toFloat()),
        radius = hypot(w, h) * 0.68f
    )

    val twinkleTime = t.toFloat() * 0.001f
    for (star in runtime.stars) {
        val yawOffset = ((cam.yaw / TAU) * w * 0.05 * (star.layer + 1)).toFloat()
        var sx = (star.x * w - yawOffset) % w
        if (sx < 0f) sx += w
        val sy = star.y * h
        val twinkle = 0.55f + 0.45f * sin(twinkleTime * star.speed + star.phase)
        val alpha = (0.35f + star.layer * 0.2f) * twinkle
        scope.drawCircle(
            color = star.color.copy(alpha = alpha),
            radius = star.r * density * 0.85f,
            center = Offset(sx, sy)
        )
        if (star.flare) {
            val glowR = star.r * 3.6f * density
            scope.drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(star.color.copy(alpha = 0.18f * twinkle), Color.Transparent),
                    center = Offset(sx, sy),
                    radius = glowR
                ),
                center = Offset(sx, sy),
                radius = glowR
            )
            val len = (5.0f + star.r * 4.5f * twinkle) * density * 0.7f
            scope.drawLine(
                color = star.color.copy(alpha = 0.40f * twinkle),
                start = Offset(sx - len, sy),
                end = Offset(sx + len, sy),
                strokeWidth = 0.8f * density
            )
            scope.drawLine(
                color = star.color.copy(alpha = 0.40f * twinkle),
                start = Offset(sx, sy - len),
                end = Offset(sx, sy + len),
                strokeWidth = 0.8f * density
            )
        }
    }

    val centerRect = reservedAreas.firstOrNull { it.center }?.rect
    val originP = NebulaOrbitMath.project(NebulaOrbitMath.ORIGIN, cam, vp)
    val depthNear = cam.distance - 1.35
    val depthFar = cam.distance + 1.35
    fun fogOf(depth: Double): Double = NebulaOrbitMath.clamp((depth - depthNear) / (depthFar - depthNear), 0.0, 1.0)

    drawOrbitPlane(scope, cam, vp, originP, density)

    for (mote in runtime.dust) {
        val p = NebulaOrbitMath.project(mote.p, cam, vp)
        if (!p.visible) continue
        val fog = fogOf(p.depth)
        val sz = max(0.6f, (mote.r * p.scale * 0.0016).toFloat())
        scope.drawCircle(
            color = mote.color.copy(alpha = (0.48 * (1.0 - fog * 0.75)).toFloat()),
            radius = sz,
            center = Offset(p.x.toFloat(), p.y.toFloat())
        )
    }

    if (runtime.asteroids.any { it.id !in runtime.goneAsteroids } || runtime.dragAsteroid != null) {
        drawAsteroidBeltRing(scope, runtime, cam, vp, ::fogOf, t, density)
    }

    val nowAngle = if (runtime.isToday) runtime.nowAngle() else if (runtime.dayStart < System.currentTimeMillis()) TAU else 0.0
    drawOrbitPath(scope, cam, vp, ::fogOf, nowAngle, density)

    if (runtime.dragAsteroid?.moved == true || runtime.selectedAsteroidId != null || runtime.beltOpen) {
        drawOrbitGaps(scope, runtime.gaps, cam, vp, ::fogOf, t, density)
    }

    drawHourMarks(scope, runtime.hourTextPaint, cam, vp, ::fogOf, reservedAreas, density, fontScale)

    val drawables = mutableListOf<Pair<Double, () -> Unit>>()
    val planetScreens = mutableListOf<PlanetScreen>()
    val planetPulls = mutableMapOf<String, PlanetExpiry.BlackHolePullFrame>()
    val satScreens = mutableListOf<SatScreen>()
    val asteroidScreens = mutableListOf<AsteroidScreen>()
    val nowTs = runtime.liveNow()
    val planetByKey = runtime.planets.associateBy { it.key }
    var maxFeed = 0.0
    var maxRipple = 0.0

    for (planet in runtime.planets) {
        var pull: PlanetExpiry.BlackHolePullFrame? = null
        if (PlanetExpiry.hasExpired(planet, nowTs, runtime.isToday)) {
            val pf = PlanetExpiry.blackHolePullFrame((nowTs - planet.endAt).toDouble())
            pull = pf
            planetPulls[planet.key] = pf
            runtime.arrivals.remove(planet.key)
            if (pf.done) continue
            maxFeed = max(maxFeed, pf.feedPulse)
            maxRipple = max(maxRipple, pf.rippleProgress)
        }

        val baseWorld = NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius)
        val world = if (pull != null) {
            PlanetExpiry.spiralPointToOrigin(baseWorld, pull.infall, pull.swirlAngle)
        } else {
            baseWorld
        }
        var p = NebulaOrbitMath.project(world, cam, vp)
        if (!p.visible) {
            planetScreens.add(
                PlanetScreen(
                    planet.key,
                    planet.title,
                    p.x,
                    p.y,
                    0.0,
                    p.depth,
                    faded = true,
                    visible = false,
                    absorb = pull?.let { 1.0 - it.labelFade }
                )
            )
            continue
        }
        var r = max(6.0 * density, planet.size * p.scale)
        val arrivedAt = runtime.arrivals[planet.key]
        if (arrivedAt != null && pull == null) {
            val arrival = NebulaOrbitMath.clamp((t - arrivedAt) / ARRIVAL_MS, 0.0, 1.0)
            val k = NebulaOrbitMath.easeOutCubic(arrival)
            val dropOrigin = runtime.dropOrigins[planet.key]
            val fromX = dropOrigin?.first?.toDouble() ?: (vp.width / 2.0)
            val fromY = dropOrigin?.second?.toDouble() ?: (vp.height - 64.0 * density)
            p = p.copy(
                x = NebulaOrbitMath.lerp(fromX, p.x, k),
                y = NebulaOrbitMath.lerp(fromY, p.y, k) - sin(k * PI) * vp.height * 0.12
            )
            r *= NebulaOrbitMath.lerp(0.35, 1.0, k)
            if (arrival >= 1.0) {
                runtime.arrivals.remove(planet.key)
                runtime.dropOrigins.remove(planet.key)
            }
        }

        val fog = fogOf(p.depth)
        val faded = centerRect != null && NebulaOrbitMath.rectsOverlap(
            RectF2(p.x - r, p.y - r, r * 2.0, r * 2.0),
            centerRect,
            6.0
        )
        val remaining = pull?.bodyAlpha ?: 1.0
        if (remaining > 0.0) {
            planetScreens.add(
                PlanetScreen(
                    planet.key,
                    planet.title,
                    p.x,
                    p.y,
                    r,
                    p.depth,
                    faded,
                    visible = true,
                    absorb = pull?.let { 1.0 - it.labelFade }
                )
            )
            if (pull == null) {
                val satCount = runtime.satellitesOf(planet.key).size + runtime.flights.values.count { it.planetKey == planet.key }
                if (satCount > 0) {
                    pushSatelliteOrbit(scope, drawables, runtime, planet, baseWorld, cam, vp, fog, faded, remaining, focusedPlanetKey == planet.key, density)
                }
            }
            if (planet.hasRing && pull == null) {
                pushPlanetRing(scope, drawables, planet, world, cam, vp, fog, faded, r, t, null)
            }
        }

        val projP = p
        val dropTargeted = pull == null &&
            runtime.dragAsteroid?.moved == true &&
            (runtime.dragAsteroid?.target as? AsteroidDragTarget.Planet)?.planetKey == planet.key
        drawables.add(p.depth to {
            if (pull != null) {
                drawBlackHoleTidalStream(
                    scope = scope,
                    startWorld = baseWorld,
                    pull = pull,
                    cam = cam,
                    vp = vp,
                    originP = originP,
                    baseColor = planet.hue.baseColor,
                    lightColor = planet.hue.lightColor,
                    orbRadius = (r * pull.bodyScale).toFloat(),
                    density = density
                )
            } else {
                drawPlanet(
                    scope = scope,
                    runtime = runtime,
                    planet = planet,
                    p = projP,
                    r = r.toFloat(),
                    originP = originP,
                    fog = fog,
                    faded = faded,
                    t = t,
                    nowTs = nowTs,
                    dropTargeted = dropTargeted,
                    exit = null,
                    density = density
                )
            }
        })
    }

    for (sat in runtime.satellites) {
        if (sat.id in runtime.goneSatellites || sat.doneAt != null || sat.absorbedAt != null) continue
        val flight = runtime.flights[sat.id]
        val planet = planetByKey[sat.planetKey]
        val satDeadline = NebulaOrbitMath.effectiveSatelliteDeadline(sat, planet)
        val satExpired = flight == null && NebulaOrbitMath.hasSatelliteExpired(sat, planet, nowTs, runtime.isToday)

        if (satExpired && satDeadline != null) {
            val pull = PlanetExpiry.blackHolePullFrame((nowTs - satDeadline).toDouble())
            runtime.arrivals.remove(sat.id)
            if (pull.done) {
                runtime.satAbsorbStartWorld.remove(sat.id)
                continue
            }
            val fallbackWorld = planet?.let { NebulaOrbitMath.orbitPoint(it.angle, it.orbitRadius) }
                ?: NebulaOrbitMath.orbitPoint(0.0, NebulaOrbitMath.ORBIT_RADIUS)
            val startWorld = runtime.satAbsorbStartWorld.getOrPut(sat.id) {
                runtime.satelliteWorld(sat) ?: fallbackWorld
            }
            maxFeed = max(maxFeed, pull.feedPulse * 0.85)
            maxRipple = max(maxRipple, pull.rippleProgress)
            val world = PlanetExpiry.spiralPointToOrigin(startWorld, pull.infall, pull.swirlAngle)
            val p = NebulaOrbitMath.project(world, cam, vp)
            if (!p.visible) continue
            val r = max(4.2 * density, 0.020 * p.scale)
            val baseCol = planet?.hue?.baseColor ?: Color(0xFFB396FF)
            val lightCol = planet?.hue?.lightColor ?: Color(0xFFF0E9FF)
            drawables.add(p.depth to {
                drawBlackHoleTidalStream(
                    scope = scope,
                    startWorld = startWorld,
                    pull = pull,
                    cam = cam,
                    vp = vp,
                    originP = originP,
                    baseColor = baseCol,
                    lightColor = lightCol,
                    orbRadius = (r * pull.bodyScale).toFloat(),
                    density = density
                )
            })
            continue
        } else {
            runtime.satAbsorbStartWorld.remove(sat.id)
        }

        if (planet == null) continue
        val parentPull = planetPulls[planet.key]
        if (parentPull != null && parentPull.done) continue

        var world: Vec3?
        var shrink = 1.0
        if (flight != null) {
            val k = NebulaOrbitMath.clamp((t - flight.startMs) / FLIGHT_MS, 0.0, 1.0)
            val target = NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius)
            val e = NebulaOrbitMath.easeInCubic(k)
            world = Vec3(
                x = NebulaOrbitMath.lerp(flight.from.x, target.x, e),
                y = NebulaOrbitMath.lerp(flight.from.y, target.y, e) + sin(k * PI) * planet.size * 1.2,
                z = NebulaOrbitMath.lerp(flight.from.z, target.z, e)
            )
            shrink = 1.0 - k * 0.8
        } else {
            world = runtime.satelliteWorld(sat)
        }
        if (world == null) continue
        var p = NebulaOrbitMath.project(world, cam, vp)
        if (!p.visible) continue
        val arrivedAt = runtime.arrivals[sat.id]
        if (arrivedAt != null && flight == null) {
            val k = NebulaOrbitMath.easeOutCubic(NebulaOrbitMath.clamp((t - arrivedAt) / 620.0, 0.0, 1.0))
            val dropOrigin = runtime.dropOrigins[sat.id]
            val fromX = dropOrigin?.first?.toDouble() ?: (vp.width / 2.0)
            val fromY = dropOrigin?.second?.toDouble() ?: (vp.height - 64.0 * density)
            p = p.copy(
                x = NebulaOrbitMath.lerp(fromX, p.x, k),
                y = NebulaOrbitMath.lerp(fromY, p.y, k)
            )
            if (k >= 1.0) {
                runtime.arrivals.remove(sat.id)
                runtime.dropOrigins.remove(sat.id)
            }
        }
        val r = max(4.8 * density, 0.021 * p.scale) * shrink
        val fog = fogOf(p.depth)
        val faded = centerRect != null && NebulaOrbitMath.rectsOverlap(RectF2(p.x - r, p.y - r, r * 2, r * 2), centerRect, 4.0)
        if (flight == null && !faded && parentPull == null) {
            satScreens.add(SatScreen(sat.id, sat.title, sat.planetKey, p.x, p.y, r))
        }
        val projP = p
        val satPhaseVal = runtime.satPhase[sat.id] ?: 0.0
        drawables.add(p.depth to {
            drawSatellite(scope, runtime, sat, projP, r.toFloat(), planet, fog, faded, flight != null, satPhaseVal, cam, vp, density)
        })
    }

    runtime.blackHoleFeed = NebulaOrbitMath.lerp(runtime.blackHoleFeed, maxFeed, 0.28)
    runtime.blackHoleRipple = maxRipple
    pushBlackHole(scope, drawables, originP, cam, vp, t, runtime.blackHoleFeed, runtime.blackHoleRipple, density)

    for (ast in runtime.asteroids) {
        if (ast.id in runtime.goneAsteroids) continue
        if (runtime.dragAsteroid?.moved == true && runtime.dragAsteroid?.id == ast.id) continue
        val world = runtime.asteroidWorld(ast)
        var p = NebulaOrbitMath.project(world, cam, vp)
        if (!p.visible) continue
        val arrivedAt = runtime.arrivals[ast.id]
        if (arrivedAt != null) {
            val k = NebulaOrbitMath.easeOutCubic(NebulaOrbitMath.clamp((t - arrivedAt) / 720.0, 0.0, 1.0))
            p = p.copy(
                x = NebulaOrbitMath.lerp(vp.width / 2.0, p.x, k),
                y = NebulaOrbitMath.lerp(vp.height - 64.0 * density, p.y, k)
            )
            if (k >= 1.0) runtime.arrivals.remove(ast.id)
        }
        val r = NebulaOrbitMath.clamp(0.022 * p.scale, 6.0 * density, 10.5 * density)
        val fog = fogOf(p.depth)
        val faded = centerRect != null && NebulaOrbitMath.rectsOverlap(RectF2(p.x - r, p.y - r, r * 2, r * 2), centerRect, 4.0)
        if (!faded) {
            asteroidScreens.add(
                AsteroidScreen(ast.id, ast.title, ast.estimatedMinutes ?: 30, p.x, p.y, r, p.depth)
            )
        }
        val selected = runtime.selectedAsteroidId == ast.id
        val speedFactor = runtime.astSpeedFactor[ast.id] ?: 1.0
        val phase = runtime.astPhase[ast.id] ?: runtime.initialAsteroidAngle(ast)
        val (orbR, bobPhase, _) = runtime.asteroidOrbitParams(ast)
        val projP = p
        drawables.add(p.depth to {
            drawAsteroid(scope, ast, projP, r.toFloat(), originP, fog, selected, faded, t, cam, vp, phase, orbR, bobPhase, speedFactor, density)
        })
    }

    runtime.captureFlights.forEach { (_, flight) ->
        val k = NebulaOrbitMath.clamp((t - flight.startMs) / CAPTURE_MS, 0.0, 1.0)
        val dest = NebulaOrbitMath.orbitPoint(flight.targetAngle)
        val e = NebulaOrbitMath.easeOutCubic(k)
        val world = Vec3(
            x = NebulaOrbitMath.lerp(flight.from.x, dest.x, e),
            y = NebulaOrbitMath.lerp(flight.from.y, dest.y, e) + sin(k * PI) * 0.22,
            z = NebulaOrbitMath.lerp(flight.from.z, dest.z, e)
        )
        val p = NebulaOrbitMath.project(world, cam, vp)
        if (p.visible) {
            drawables.add(p.depth to {
                drawCaptureComet(scope, p, flight.color, (1.0 - k * 0.3).toFloat(), density)
            })
        }
    }

    runtime.satCaptureFlights.forEach { (_, flight) ->
        val planet = planetByKey[flight.planetKey] ?: return@forEach
        val k = NebulaOrbitMath.clamp((t - flight.startMs) / CAPTURE_MS, 0.0, 1.0)
        val dest = NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius)
        val e = NebulaOrbitMath.easeOutCubic(k)
        val world = Vec3(
            x = NebulaOrbitMath.lerp(flight.from.x, dest.x, e),
            y = NebulaOrbitMath.lerp(flight.from.y, dest.y, e) + sin(k * PI) * 0.16,
            z = NebulaOrbitMath.lerp(flight.from.z, dest.z, e)
        )
        val p = NebulaOrbitMath.project(world, cam, vp)
        if (p.visible) {
            drawables.add(p.depth to {
                drawCaptureComet(scope, p, flight.color, (1.0 - k * 0.25).toFloat(), density)
            })
        }
    }

    if (runtime.isToday) {
        val na = runtime.nowAngle()
        val nowP = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(na), cam, vp)
        if (nowP.visible) {
            drawables.add(nowP.depth to { drawNowComet(scope, cam, vp, na, nowP, t, density) })
        }
    }

    drawables.sortByDescending { it.first }
    drawables.forEach { it.second() }

    drawCompletionWaves(scope, runtime, cam, vp, t, density)
    drawDragOverlay(scope, runtime, cam, vp, density)

    for (pt in runtime.particles) {
        val k = 1f - pt.life / pt.max
        scope.drawCircle(
            color = pt.color.copy(alpha = (k * 0.9f).coerceIn(0f, 1f)),
            radius = pt.size * (0.5f + k * 0.5f),
            center = Offset(pt.x, pt.y),
            blendMode = BlendMode.Plus
        )
    }

    runtime.hitPlanets = if (planetPulls.isNotEmpty()) planetScreens.filter { it.key !in planetPulls } else planetScreens
    runtime.hitSats = satScreens
    runtime.hitAsteroids = asteroidScreens

    layoutOverlayLabels(runtime, planetScreens, asteroidScreens, satScreens, reservedAreas, ::fogOf, focusedPlanetKey, t, density)
    for (line in runtime.leaderLines) {
        scope.drawLine(
            brush = Brush.linearGradient(
                colors = listOf(Color(0x73E2D6FF), Color(0x24E2D6FF)),
                start = Offset(line.x1, line.y1),
                end = Offset(line.x2, line.y2)
            ),
            start = Offset(line.x1, line.y1),
            end = Offset(line.x2, line.y2),
            strokeWidth = 1f * density
        )
    }
}

private fun drawOrbitPlane(
    scope: DrawScope,
    cam: Camera,
    vp: Viewport,
    originP: Projected,
    density: Float
) {
    val pts = (0..64).map { i -> NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint((i / 64.0) * TAU, 1.32), cam, vp) }
    if (pts.none { !it.visible }) {
        val radius = pts.maxOf { hypot(it.x - originP.x, it.y - originP.y) }.toFloat().coerceAtLeast(10f)
        val path = Path().apply {
            pts.forEachIndexed { idx, p ->
                if (idx == 0) moveTo(p.x.toFloat(), p.y.toFloat())
                else lineTo(p.x.toFloat(), p.y.toFloat())
            }
            close()
        }
        scope.drawPath(
            path = path,
            brush = Brush.radialGradient(
                colorStops = arrayOf(
                    0.0f to Color(0x16688AF5),
                    0.55f to Color(0x085268D2),
                    1.0f to Color.Transparent
                ),
                center = Offset(originP.x.toFloat(), originP.y.toFloat()),
                radius = radius
            )
        )
    }
}

private fun drawAsteroidBeltRing(
    scope: DrawScope,
    runtime: NebulaSceneRuntime,
    cam: Camera,
    vp: Viewport,
    fogOf: (Double) -> Double,
    t: Double,
    density: Float
) {
    val steps = 64
    val elapsed = t * 0.001
    val ringOffset = elapsed * BELT_RING_SPEED

    for (boundaryR in doubleArrayOf(1.225, 1.335)) {
        var prevB = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(0.0, boundaryR), cam, vp)
        for (i in 1..steps) {
            val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint((i.toDouble() / steps) * TAU, boundaryR), cam, vp)
            if (p.visible && prevB.visible) {
                val fog = fogOf((p.depth + prevB.depth) / 2.0)
                val a = NebulaOrbitMath.lerp(0.12, 0.03, fog).toFloat()
                scope.drawLine(
                    color = Color(0xFF9CD8FF).copy(alpha = a),
                    start = Offset(prevB.x.toFloat(), prevB.y.toFloat()),
                    end = Offset(p.x.toFloat(), p.y.toFloat()),
                    strokeWidth = 0.65f * density
                )
            }
            prevB = p
        }
    }

    val dash = PathEffect.dashPathEffect(floatArrayOf(2f * density, 7f * density), 0f)
    var prev = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(ringOffset, 1.28), cam, vp)
    for (i in 1..steps) {
        val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(ringOffset + (i.toDouble() / steps) * TAU, 1.28), cam, vp)
        if (p.visible && prev.visible) {
            val fog = fogOf((p.depth + prev.depth) / 2.0)
            val a = NebulaOrbitMath.lerp(0.22, 0.05, fog).toFloat()
            scope.drawLine(
                color = Color(0xFF94DCFF).copy(alpha = a),
                start = Offset(prev.x.toFloat(), prev.y.toFloat()),
                end = Offset(p.x.toFloat(), p.y.toFloat()),
                strokeWidth = 0.9f * density,
                pathEffect = dash
            )
        }
        prev = p
    }

    for (mote in runtime.beltMotes) {
        val angle = mote.angle + elapsed * mote.speed
        val y = sin(angle * 2.0 + mote.bobPhase) * 0.035
        val p = NebulaOrbitMath.project(Vec3(mote.radius * sin(angle), y, mote.radius * cos(angle)), cam, vp)
        if (!p.visible) continue
        val fog = fogOf(p.depth)
        val sz = NebulaOrbitMath.clamp(mote.r * p.scale * 0.0022, 0.8 * density, 2.4 * density).toFloat()
        scope.drawCircle(
            color = mote.color.copy(alpha = NebulaOrbitMath.lerp(0.56, 0.14, fog).toFloat()),
            radius = sz,
            center = Offset(p.x.toFloat(), p.y.toFloat())
        )
    }
}

private fun drawOrbitPath(
    scope: DrawScope,
    cam: Camera,
    vp: Viewport,
    fogOf: (Double) -> Double,
    nowAngle: Double,
    density: Float
) {
    val steps = 72

    var prevInner = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(0.0, 0.945), cam, vp)
    for (i in 1..steps) {
        val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint((i.toDouble() / steps) * TAU, 0.945), cam, vp)
        if (p.visible && prevInner.visible) {
            val fog = fogOf((p.depth + prevInner.depth) / 2.0)
            scope.drawLine(
                color = Color(0xFFC4D8FF).copy(alpha = NebulaOrbitMath.lerp(0.16, 0.04, fog).toFloat()),
                start = Offset(prevInner.x.toFloat(), prevInner.y.toFloat()),
                end = Offset(p.x.toFloat(), p.y.toFloat()),
                strokeWidth = 0.65f * density
            )
        }
        prevInner = p
    }

    var prevBloom = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(0.0), cam, vp)
    for (i in 1..steps) {
        val angle = (i.toDouble() / steps) * TAU
        val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle), cam, vp)
        if (p.visible && prevBloom.visible) {
            val fog = fogOf((p.depth + prevBloom.depth) / 2.0)
            val passed = angle <= nowAngle
            val bloomAlpha = NebulaOrbitMath.lerp(0.11, 0.025, fog).toFloat()
            val col = if (passed) Color(0xFFECBCD8).copy(alpha = bloomAlpha * 0.8f) else Color(0xFFC6DAFF).copy(alpha = bloomAlpha)
            scope.drawLine(
                color = col,
                start = Offset(prevBloom.x.toFloat(), prevBloom.y.toFloat()),
                end = Offset(p.x.toFloat(), p.y.toFloat()),
                strokeWidth = NebulaOrbitMath.lerp(4.8, 2.0, fog).toFloat() * density,
                cap = StrokeCap.Round,
                blendMode = BlendMode.Plus
            )
        }
        prevBloom = p
    }

    var prev = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(0.0), cam, vp)
    for (i in 1..steps) {
        val angle = (i.toDouble() / steps) * TAU
        val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle), cam, vp)
        if (p.visible && prev.visible) {
            val fog = fogOf((p.depth + prev.depth) / 2.0)
            val passed = angle <= nowAngle
            val alpha = NebulaOrbitMath.lerp(0.64, 0.16, fog).toFloat()
            val col = if (passed) Color(0xFFECBCD8).copy(alpha = alpha * 0.78f) else Color(0xFFC6DAFF).copy(alpha = alpha)
            scope.drawLine(
                color = col,
                start = Offset(prev.x.toFloat(), prev.y.toFloat()),
                end = Offset(p.x.toFloat(), p.y.toFloat()),
                strokeWidth = NebulaOrbitMath.lerp(1.55, 0.75, fog).toFloat() * density,
                cap = StrokeCap.Round
            )
        }
        prev = p
    }
}

private fun drawOrbitGaps(
    scope: DrawScope,
    gaps: List<OrbitGap>,
    cam: Camera,
    vp: Viewport,
    fogOf: (Double) -> Double,
    t: Double,
    density: Float
) {
    if (gaps.isEmpty()) return
    val pulse = 0.48 + sin(t * 0.005) * 0.18
    for (gap in gaps) {
        val span = gap.endAngle - gap.startAngle
        if (span <= 0.01) continue
        val segments = max(4, ceil((span / TAU) * 48.0).toInt())
        var prev = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(gap.startAngle), cam, vp)
        for (i in 1..segments) {
            val a = gap.startAngle + (i.toDouble() / segments) * span
            val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(a), cam, vp)
            if (p.visible && prev.visible) {
                val fog = fogOf((p.depth + prev.depth) / 2.0)
                val alpha = (pulse * NebulaOrbitMath.lerp(0.85, 0.30, fog)).toFloat()
                scope.drawLine(
                    color = Color(0xFF72E6C4).copy(alpha = alpha),
                    start = Offset(prev.x.toFloat(), prev.y.toFloat()),
                    end = Offset(p.x.toFloat(), p.y.toFloat()),
                    strokeWidth = NebulaOrbitMath.lerp(4.2, 2.2, fog).toFloat() * density,
                    cap = StrokeCap.Round,
                    blendMode = BlendMode.Plus
                )
            }
            prev = p
        }
    }
}

private fun drawHourMarks(
    scope: DrawScope,
    paint: Paint,
    cam: Camera,
    vp: Viewport,
    fogOf: (Double) -> Double,
    reserved: List<ReservedRectArea>,
    density: Float,
    fontScale: Float
) {
    for (h in 0 until 24) {
        val angle = (h / 24.0) * TAU
        val major = h % 6 == 0
        val pInner = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle, if (major) 0.945 else 0.97), cam, vp)
        val pOuter = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle, if (major) 1.032 else 1.0), cam, vp)
        if (pInner.visible && pOuter.visible) {
            val fog = fogOf((pInner.depth + pOuter.depth) / 2.0)
            scope.drawLine(
                color = Color(0xFFDAE4FF).copy(alpha = NebulaOrbitMath.lerp(if (major) 0.78 else 0.36, 0.12, fog).toFloat()),
                start = Offset(pInner.x.toFloat(), pInner.y.toFloat()),
                end = Offset(pOuter.x.toFloat(), pOuter.y.toFloat()),
                strokeWidth = (if (major) 1.2f else 0.75f) * density
            )
        }
        if (!major) continue
        val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle), cam, vp)
        if (p.visible) {
            val fog = fogOf(p.depth)
            scope.drawCircle(
                color = Color(0xFFECF4FF).copy(alpha = NebulaOrbitMath.lerp(0.92, 0.25, fog).toFloat()),
                radius = 1.9f * density,
                center = Offset(p.x.toFloat(), p.y.toFloat())
            )
        }
        val lp = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle, 1.12), cam, vp)
        if (!lp.visible) continue
        val boxW = 36.0 * density
        val boxH = 16.0 * density
        val box = RectF2(lp.x - boxW / 2.0, lp.y - boxH / 2.0, boxW, boxH)
        if (box.x < 4.0 || box.y < 4.0 || box.x + box.w > vp.width - 4.0 || box.y + box.h > vp.height - 4.0) continue
        if (reserved.any { NebulaOrbitMath.rectsOverlap(box, it.rect, 2.0) }) continue
        val fog = fogOf(lp.depth)
        paint.textSize = NebulaOrbitMath.lerp(11.0, 9.0, fog).toFloat() * density * fontScale.coerceIn(0.88f, 1.18f)
        val alphaInt = (NebulaOrbitMath.lerp(0.76, 0.24, fog) * 255).roundToInt().coerceIn(0, 255)
        paint.color = android.graphics.Color.argb(alphaInt, 218, 228, 255)
        scope.drawContext.canvas.nativeCanvas.drawText(
            "%02d:00".format(h),
            lp.x.toFloat(),
            lp.y.toFloat() + paint.textSize * 0.35f,
            paint
        )
    }
}

private fun pushBlackHole(
    scope: DrawScope,
    drawables: MutableList<Pair<Double, () -> Unit>>,
    originP: Projected,
    cam: Camera,
    vp: Viewport,
    t: Double,
    feed: Double,
    ripple: Double,
    density: Float
) {
    if (!originP.visible) return
    val feedF = feed.toFloat().coerceIn(0f, 1.4f)
    val rippleF = ripple.toFloat().coerceIn(0f, 1f)
    val horizonR = max(24f * density, (NebulaOrbitMath.BLACK_HOLE_HORIZON_WORLD * originP.scale).toFloat()) * (1f + feedF * 0.06f)
    val ox = originP.x.toFloat()
    val oy = originP.y.toFloat()
    val pitchTilt = cos(cam.pitch).toFloat().coerceIn(0.12f, 1f)
    val pulse = (1.0 + sin(t * 0.0018) * 0.025).toFloat()

    // Build 3D projected accretion disk segments split into behind-horizon vs front-of-horizon
    data class DiskSeg(
        val ax: Float,
        val ay: Float,
        val bx: Float,
        val by: Float,
        val color: Color,
        val width: Float
    )
    val backSegs = mutableListOf<DiskSeg>()
    val frontSegs = mutableListOf<DiskSeg>()
    val rings = 4
    val steps = 56
    val spinBase = t * (0.0010 + feed * 0.0018)

    for (ringIdx in 0 until rings) {
        val frac = ringIdx.toDouble() / (rings - 1).toDouble()
        val worldR = NebulaOrbitMath.lerp(
            NebulaOrbitMath.BLACK_HOLE_DISK_INNER,
            NebulaOrbitMath.BLACK_HOLE_DISK_OUTER,
            frac
        )
        val spinSpeed = (1.5 - frac * 0.8) * spinBase
        val baseWidth = NebulaOrbitMath.lerp(3.2, 1.4, frac).toFloat() * density * (1f + feedF * 0.25f)
        val ringBaseColor = lerpColor(
            Color(0xFFFFE5B8),
            lerpColor(Color(0xFFFF8F4A), Color(0xFF8C6EFF), frac.toFloat()),
            (frac * 0.92).toFloat()
        )
        var prevPt: Projected? = null
        var prevA = 0.0
        for (i in 0..steps) {
            val a = (i.toDouble() / steps) * TAU
            val wobbleY = sin(a * 2.0 + 0.4) * 0.018 * worldR
            val wp = Vec3(worldR * sin(a), wobbleY, worldR * cos(a))
            val proj = NebulaOrbitMath.project(wp, cam, vp)
            val prev = prevPt
            if (prev != null && prev.visible && proj.visible) {
                val midA = (prevA + a) * 0.5
                val midDepth = (prev.depth + proj.depth) * 0.5
                val swirl = 0.52 + 0.48 * sin(midA * 3.0 - spinSpeed + ringIdx * 1.3)
                val doppler = 0.80 + 0.35 * sin(midA - cam.yaw)
                val alpha = ((0.68 - frac * 0.34) * swirl * doppler * (1.0 + feed * 0.35)).toFloat().coerceIn(0.06f, 0.95f)
                val seg = DiskSeg(
                    ax = prev.x.toFloat(),
                    ay = prev.y.toFloat(),
                    bx = proj.x.toFloat(),
                    by = proj.y.toFloat(),
                    color = ringBaseColor.copy(alpha = alpha),
                    width = baseWidth * (0.85f + 0.3f * swirl.toFloat())
                )
                if (midDepth > originP.depth) backSegs.add(seg) else frontSegs.add(seg)
            }
            prevPt = proj
            prevA = a
        }
    }

    // Layer 1: Back gravitational shadow, Einstein lensing arches & back accretion disk
    drawables.add((originP.depth + 0.015) to {
        val shadowR = (horizonR * 4.4f * pulse).coerceAtLeast(1f)
        scope.drawCircle(
            brush = Brush.radialGradient(
                colorStops = arrayOf(
                    0.0f to Color(0xFA010104),
                    0.26f to Color(0xDD040510),
                    0.52f to Color(0x52120E28),
                    0.78f to Color(0x223E2A68),
                    1.0f to Color.Transparent
                ),
                center = Offset(ox, oy),
                radius = shadowR
            ),
            center = Offset(ox, oy),
            radius = shadowR
        )

        if (pitchTilt > 0.22f) {
            val archStrength = ((pitchTilt - 0.22f) / 0.78f).coerceIn(0f, 1f) * (0.55f + feedF * 0.35f)
            val archW = horizonR * 2.45f
            val upperH = horizonR * (1.08f + 0.38f * pitchTilt)
            val lowerH = horizonR * (0.96f + 0.26f * pitchTilt)
            val upperPath = Path().apply {
                moveTo(ox - archW * 0.56f, oy - horizonR * 0.12f)
                cubicTo(
                    ox - archW * 0.36f, oy - upperH * 1.38f,
                    ox + archW * 0.36f, oy - upperH * 1.38f,
                    ox + archW * 0.56f, oy - horizonR * 0.12f
                )
            }
            scope.drawPath(
                path = upperPath,
                color = Color(0xFFFFB870).copy(alpha = (0.34f * archStrength).coerceIn(0f, 0.9f)),
                style = Stroke(width = max(2.2f * density, horizonR * 0.16f), cap = StrokeCap.Round),
                blendMode = BlendMode.Plus
            )
            scope.drawPath(
                path = upperPath,
                color = Color(0xFFFFF2D6).copy(alpha = (0.52f * archStrength).coerceIn(0f, 0.95f)),
                style = Stroke(width = max(1.0f * density, horizonR * 0.055f), cap = StrokeCap.Round),
                blendMode = BlendMode.Plus
            )
            val lowerPath = Path().apply {
                moveTo(ox - archW * 0.48f, oy + horizonR * 0.18f)
                cubicTo(
                    ox - archW * 0.28f, oy + lowerH * 1.26f,
                    ox + archW * 0.28f, oy + lowerH * 1.26f,
                    ox + archW * 0.48f, oy + horizonR * 0.18f
                )
            }
            scope.drawPath(
                path = lowerPath,
                color = Color(0xFF9F88FF).copy(alpha = (0.28f * archStrength).coerceIn(0f, 0.85f)),
                style = Stroke(width = max(1.8f * density, horizonR * 0.12f), cap = StrokeCap.Round),
                blendMode = BlendMode.Plus
            )
        }

        for (seg in backSegs) {
            scope.drawLine(
                color = seg.color,
                start = Offset(seg.ax, seg.ay),
                end = Offset(seg.bx, seg.by),
                strokeWidth = seg.width,
                cap = StrokeCap.Round,
                blendMode = BlendMode.Plus
            )
        }
    })

    // Layer 2: Event Horizon pitch-black core & incandescent photon ring
    drawables.add(originP.depth to {
        val coronaR = (horizonR * (1.68f + feedF * 0.35f) * pulse).coerceAtLeast(1f)
        scope.drawCircle(
            brush = Brush.radialGradient(
                colorStops = arrayOf(
                    0.52f to Color(0x00FFAA66),
                    0.66f to Color(0xFFFFC884).copy(alpha = (0.62f + feedF * 0.28f).coerceIn(0f, 1f)),
                    0.78f to Color(0xFFFF8844).copy(alpha = (0.30f + feedF * 0.22f).coerceIn(0f, 1f)),
                    0.92f to Color(0xFF8B6BFF).copy(alpha = (0.16f + feedF * 0.14f).coerceIn(0f, 1f)),
                    1.0f to Color.Transparent
                ),
                center = Offset(ox, oy),
                radius = coronaR
            ),
            center = Offset(ox, oy),
            radius = coronaR,
            blendMode = BlendMode.Plus
        )
        scope.drawCircle(
            color = Color(0xFF010105),
            radius = horizonR,
            center = Offset(ox, oy)
        )
        scope.drawCircle(
            color = Color(0xFFFFD699).copy(alpha = (0.72f + feedF * 0.25f).coerceIn(0f, 1f)),
            radius = horizonR * 1.03f,
            center = Offset(ox, oy),
            style = Stroke(width = max(1.8f * density, horizonR * 0.08f))
        )
        scope.drawCircle(
            color = Color(0xFFFFF4DC).copy(alpha = (0.68f + feedF * 0.28f).coerceIn(0f, 1f)),
            radius = horizonR * 0.99f,
            center = Offset(ox, oy),
            style = Stroke(width = max(0.9f * density, horizonR * 0.032f))
        )
    })

    // Layer 3: Front accretion disk crossing in front of the event horizon + absorption shockwave
    drawables.add((originP.depth - 0.015) to {
        for (seg in frontSegs) {
            scope.drawLine(
                color = seg.color,
                start = Offset(seg.ax, seg.ay),
                end = Offset(seg.bx, seg.by),
                strokeWidth = seg.width,
                cap = StrokeCap.Round,
                blendMode = BlendMode.Plus
            )
        }
        if (rippleF > 0f) {
            val rr = (horizonR * (1.05f + rippleF * 1.75f)).coerceAtLeast(1f)
            val ra = ((1f - rippleF) * 0.85f).coerceIn(0f, 1f)
            scope.drawCircle(
                color = Color(0xFFFFD898).copy(alpha = ra),
                radius = rr,
                center = Offset(ox, oy),
                style = Stroke(width = max(1.2f * density, (1f - rippleF * 0.6f) * 3.2f * density)),
                blendMode = BlendMode.Plus
            )
            scope.drawCircle(
                color = Color(0xFFB396FF).copy(alpha = ra * 0.65f),
                radius = rr * 1.09f,
                center = Offset(ox, oy),
                style = Stroke(width = max(1.0f * density, (1f - rippleF * 0.6f) * 1.8f * density)),
                blendMode = BlendMode.Plus
            )
        }
    })
}

private fun drawBlackHoleTidalStream(
    scope: DrawScope,
    startWorld: Vec3,
    pull: PlanetExpiry.BlackHolePullFrame,
    cam: Camera,
    vp: Viewport,
    originP: Projected,
    baseColor: Color,
    lightColor: Color,
    orbRadius: Float,
    density: Float
) {
    val headWorld = PlanetExpiry.spiralPointToOrigin(startWorld, pull.infall, pull.swirlAngle)
    val headP = NebulaOrbitMath.project(headWorld, cam, vp)
    val hotColor = lerpColor(baseColor, Color(0xFFFFB266), pull.heat.toFloat())
    val coreColor = lerpColor(lightColor, Color(0xFFFFF0D4), pull.heat.toFloat())

    if (pull.tetherAlpha > 0.01) {
        val segs = 10
        val startT = pull.infall
        val endT = NebulaOrbitMath.clamp(pull.infall + 0.34, pull.infall, 1.0)
        var prevPt: Projected? = null
        for (i in 0..segs) {
            val f = i.toDouble() / segs.toDouble()
            val inf = NebulaOrbitMath.lerp(startT, endT, f)
            val swirl = inf * 2.55
            val wp = PlanetExpiry.spiralPointToOrigin(startWorld, inf, swirl)
            val proj = NebulaOrbitMath.project(wp, cam, vp)
            val prev = prevPt
            if (prev != null && prev.visible && proj.visible) {
                val alpha = (pull.tetherAlpha * (1.0 - f * 0.65) * 0.85).toFloat().coerceIn(0f, 1f)
                val sw = max(0.8f * density, (orbRadius * 0.55f * (1f - f.toFloat() * 0.65f)).coerceAtLeast(1.1f * density))
                scope.drawLine(
                    color = hotColor.copy(alpha = alpha),
                    start = Offset(prev.x.toFloat(), prev.y.toFloat()),
                    end = Offset(proj.x.toFloat(), proj.y.toFloat()),
                    strokeWidth = sw,
                    cap = StrokeCap.Round,
                    blendMode = BlendMode.Plus
                )
            }
            prevPt = proj
        }
    }

    if (headP.visible && pull.bodyAlpha > 0.01 && orbRadius > 0.5f) {
        val px = headP.x.toFloat()
        val py = headP.y.toFloat()
        val bodyAlpha = pull.bodyAlpha.toFloat().coerceIn(0f, 1f)
        val glowR = (orbRadius * 2.8f).coerceAtLeast(1f)
        scope.drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(hotColor.copy(alpha = 0.72f * bodyAlpha), Color.Transparent),
                center = Offset(px, py),
                radius = glowR
            ),
            center = Offset(px, py),
            radius = glowR,
            blendMode = BlendMode.Plus
        )
        val dirDeg = if (originP.visible) {
            Math.toDegrees(atan2(originP.y - headP.y, originP.x - headP.x)).toFloat()
        } else {
            0f
        }
        val stretchX = orbRadius * pull.stretch.toFloat()
        val stretchY = (orbRadius * (0.92f / sqrt(pull.stretch.toFloat().coerceAtLeast(1f)))).coerceAtLeast(1.2f * density)
        scope.rotate(degrees = dirDeg, pivot = Offset(px, py)) {
            drawOval(
                brush = Brush.radialGradient(
                    colorStops = arrayOf(
                        0.0f to Color.White.copy(alpha = bodyAlpha),
                        0.45f to coreColor.copy(alpha = bodyAlpha),
                        1.0f to hotColor.copy(alpha = bodyAlpha)
                    ),
                    center = Offset(px, py),
                    radius = stretchX.coerceAtLeast(1f)
                ),
                topLeft = Offset(px - stretchX, py - stretchY),
                size = Size((stretchX * 2f).coerceAtLeast(1f), (stretchY * 2f).coerceAtLeast(1f))
            )
        }
    }
}

private fun tiltedSegments(
    center: Vec3,
    radius: Double,
    tilt: Double,
    node: Double,
    cam: Camera,
    vp: Viewport,
    centerDepth: Double,
    steps: Int = 40
): Pair<List<Pair<Projected, Projected>>, List<Pair<Projected, Projected>>> {
    val back = mutableListOf<Pair<Projected, Projected>>()
    val front = mutableListOf<Pair<Projected, Projected>>()
    var prev = NebulaOrbitMath.project(NebulaOrbitMath.tiltedCirclePoint(center, radius, tilt, node, 0.0), cam, vp)
    for (i in 1..steps) {
        val p = NebulaOrbitMath.project(NebulaOrbitMath.tiltedCirclePoint(center, radius, tilt, node, (i.toDouble() / steps) * TAU), cam, vp)
        if (p.visible && prev.visible) {
            if ((p.depth + prev.depth) / 2.0 > centerDepth) back.add(prev to p)
            else front.add(prev to p)
        }
        prev = p
    }
    return back to front
}

private fun strokeSegments(
    scope: DrawScope,
    segments: List<Pair<Projected, Projected>>,
    color: Color,
    strokeWidth: Float
) {
    for ((a, b) in segments) {
        scope.drawLine(
            color = color,
            start = Offset(a.x.toFloat(), a.y.toFloat()),
            end = Offset(b.x.toFloat(), b.y.toFloat()),
            strokeWidth = strokeWidth,
            cap = StrokeCap.Round
        )
    }
}

private fun pushPlanetRing(
    scope: DrawScope,
    drawables: MutableList<Pair<Double, () -> Unit>>,
    planet: PlanetModel,
    world: Vec3,
    cam: Camera,
    vp: Viewport,
    fog: Double,
    faded: Boolean,
    screenR: Double,
    t: Double,
    exit: PlanetExpiry.ExpiryFrame?
) {
    val centerDepth = NebulaOrbitMath.project(world, cam, vp).depth
    val node = (NebulaOrbitMath.hashString(planet.title) % 314L).toDouble() / 100.0
    val inner = tiltedSegments(world, planet.size * 1.56, planet.ringTilt, node, cam, vp, centerDepth)
    val mid = tiltedSegments(world, planet.size * 1.82, planet.ringTilt, node, cam, vp, centerDepth)
    val outer = tiltedSegments(world, planet.size * 2.08, planet.ringTilt, node, cam, vp, centerDepth)
    val dim = ((exit?.let { 1.0 - it.absorb } ?: if (planet.state == PlanetState.PAST) 0.45 else 1.0) *
        (1.0 - fog * 0.6) * (if (faded) 0.3 else 1.0)).toFloat()
    val width = NebulaOrbitMath.clamp(screenR * 0.14, 1.0, 3.4).toFloat()
    val isGoal = planet.ringKind == PlanetRingKind.GOAL
    val shimmer = if (isGoal) (0.85 + sin(t * 0.0025) * 0.15).toFloat() else 1f
    val innerCol = if (isGoal) Color(0xFFF8D698) else planet.hue.lightColor
    val outerCol = if (isGoal) Color(0xFFECAED6) else planet.hue.glowColor()

    drawables.add((centerDepth + 1e-4) to {
        strokeSegments(scope, mid.first, outerCol.copy(alpha = 0.22f * dim * shimmer), width * 1.6f)
        strokeSegments(scope, inner.first, innerCol.copy(alpha = 0.68f * dim * shimmer), width)
        strokeSegments(scope, outer.first, outerCol.copy(alpha = 0.42f * dim * shimmer), width * 0.55f)
    })
    drawables.add((centerDepth - 1e-4) to {
        strokeSegments(scope, mid.second, outerCol.copy(alpha = 0.22f * dim * shimmer), width * 1.6f)
        strokeSegments(scope, inner.second, innerCol.copy(alpha = 0.68f * dim * shimmer), width)
        strokeSegments(scope, outer.second, outerCol.copy(alpha = 0.42f * dim * shimmer), width * 0.55f)
    })
}

private fun pushSatelliteOrbit(
    scope: DrawScope,
    drawables: MutableList<Pair<Double, () -> Unit>>,
    runtime: NebulaSceneRuntime,
    planet: PlanetModel,
    world: Vec3,
    cam: Camera,
    vp: Viewport,
    fog: Double,
    faded: Boolean,
    remaining: Double,
    focused: Boolean,
    density: Float
) {
    val centerDepth = NebulaOrbitMath.project(world, cam, vp).depth
    val (tilt, node) = runtime.satelliteBands(planet)
    val band0 = tiltedSegments(world, planet.size * 2.2, tilt, node, cam, vp, centerDepth)
    val band1 = if (runtime.satellitesOf(planet.key).size > 1) {
        tiltedSegments(world, planet.size * 3.0, tilt + 0.22, node, cam, vp, centerDepth)
    } else {
        emptyList<Pair<Projected, Projected>>() to emptyList()
    }
    val alpha = ((if (focused) 0.52 else 0.34) * (1.0 - fog * 0.55) * (if (faded) 0.3 else 1.0) * remaining).toFloat()
    val w0 = (if (focused) 1.3f else 0.95f) * density
    val w1 = (if (focused) 1.05f else 0.8f) * density
    drawables.add((centerDepth + 2e-4) to {
        strokeSegments(scope, band0.first, planet.hue.glowColor(alpha), w0)
        strokeSegments(scope, band1.first, planet.hue.glowColor(alpha * 0.8f), w1)
    })
    drawables.add((centerDepth - 2e-4) to {
        strokeSegments(scope, band0.second, planet.hue.glowColor(alpha), w0)
        strokeSegments(scope, band1.second, planet.hue.glowColor(alpha * 0.8f), w1)
    })
}

private fun drawPlanet(
    scope: DrawScope,
    runtime: NebulaSceneRuntime,
    planet: PlanetModel,
    p: Projected,
    r: Float,
    originP: Projected,
    fog: Double,
    faded: Boolean,
    t: Double,
    nowTs: Long,
    dropTargeted: Boolean,
    exit: PlanetExpiry.ExpiryFrame?,
    density: Float
) {
    val px = p.x.toFloat()
    val py = p.y.toFloat()
    val hue = planet.hue
    val state = if (exit != null) PlanetState.CURRENT else planet.state
    val past = state == PlanetState.PAST
    val lit = state == PlanetState.NEXT || state == PlanetState.CURRENT

    val flashAt = runtime.flashes[planet.key]
    var flash = 0.0
    if (flashAt != null) {
        val k = (t - flashAt) / 1300.0
        if (k >= 1.0) runtime.flashes.remove(planet.key)
        else flash = sin(k * PI)
    }
    val boostAt = runtime.energyBoosts[planet.key]
    var boost = 0.0
    if (boostAt != null) {
        val k = (t - boostAt) / 2200.0
        if (k >= 1.0) runtime.energyBoosts.remove(planet.key)
        else boost = 1.0 - k
    }

    val alpha = ((if (past) 0.5 else 1.0) * (1.0 - fog * 0.45) * (if (faded) 0.28 else 1.0) * (exit?.bodyAlpha ?: 1.0)).toFloat()
    val breathe = sin(t * 0.0018 + planet.angle * 3.0)

    var lx = (originP.x - p.x).toFloat()
    var ly = (originP.y - p.y).toFloat()
    val len = hypot(lx, ly)
    if (len < 1f) {
        lx = -0.55f
        ly = -0.83f
    } else {
        lx /= len
        ly /= len
    }

    // Halo
    val haloR = (r * (if (lit) 3.6 + breathe * 0.25 else 2.3) + (flash + boost * 0.6) * r * 1.8).toFloat()
    val extraLight = if (exit != null) -exit.collapse * alpha * 0.38 else flash * 0.5 + boost * 0.3
    val haloA = ((if (lit) 0.5 else if (past) 0.12 else 0.28) * alpha + extraLight).toFloat().coerceIn(0f, 1f)
    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(hue.glowColor(haloA), Color.Transparent),
            center = Offset(px, py),
            radius = max(r * 0.51f, haloR)
        ),
        center = Offset(px, py),
        radius = haloR,
        blendMode = BlendMode.Plus
    )

    // Clipped Sphere Body
    val spherePath = Path().apply {
        addOval(androidx.compose.ui.geometry.Rect(px - r, py - r, px + r, py + r))
    }
    scope.clipPath(spherePath) {
        scope.drawCircle(
            brush = Brush.radialGradient(
                colorStops = arrayOf(
                    0.0f to hue.lightColor.copy(alpha = alpha),
                    0.32f to hue.baseColor.copy(alpha = alpha),
                    0.82f to hue.deepColor.copy(alpha = alpha),
                    1.0f to Color(0xFF060918).copy(alpha = alpha)
                ),
                center = Offset(px + lx * r * 0.44f, py + ly * r * 0.44f),
                radius = r * 1.24f
            ),
            radius = r * 1.3f,
            center = Offset(px, py)
        )

        // Terminator shadow
        scope.drawCircle(
            brush = Brush.radialGradient(
                colorStops = arrayOf(
                    0.0f to Color(0x85040716),
                    0.65f to Color(0x33040716),
                    1.0f to Color.Transparent
                ),
                center = Offset(px - lx * r * 0.55f, py - ly * r * 0.55f),
                radius = r * 1.15f
            ),
            radius = r * 1.15f,
            center = Offset(px - lx * r * 0.55f, py - ly * r * 0.55f)
        )

        // Subsurface caustic glow on dark rim
        scope.drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(hue.glowColor(0.34f * alpha), Color.Transparent),
                center = Offset(px - lx * r * 0.5f, py - ly * r * 0.5f),
                radius = r * 0.72f
            ),
            radius = r * 0.72f,
            center = Offset(px - lx * r * 0.5f, py - ly * r * 0.5f),
            blendMode = BlendMode.Plus
        )

        val veil = (fog * 0.42 + if (past) 0.32 else 0.0).toFloat()
        if (veil > 0.01f) {
            scope.drawRect(
                color = Color(0xFF121636).copy(alpha = (veil * alpha).coerceIn(0f, 1f)),
                topLeft = Offset(px - r, py - r),
                size = Size(r * 2f, r * 2f)
            )
        }
        if (exit != null) {
            scope.drawCircle(
                brush = Brush.radialGradient(
                    colorStops = arrayOf(
                        0.0f to Color(0xFFDAFBFF),
                        0.38f to Color(0xFF408AFA),
                        0.77f to Color(0xFF081445),
                        0.93f to Color(0xFF0C2866),
                        1.0f to Color(0xFF91F8FF)
                    ),
                    center = Offset(px, py),
                    radius = r
                ),
                radius = r,
                center = Offset(px, py),
                alpha = (alpha * exit.collapse).toFloat().coerceIn(0f, 1f)
            )
        }
    }

    // Two-layered Fresnel sunlit rim + specular glint
    val lightDeg = Math.toDegrees(atan2(ly.toDouble(), lx.toDouble())).toFloat()
    val sweepDeg = 140f
    val w1 = max(1.6f * density, r * 0.14f)
    val rimR1 = (r - w1 * 0.45f).coerceAtLeast(1f)
    scope.drawArc(
        color = hue.glowColor((if (past) 0.22f else 0.45f) * alpha),
        startAngle = lightDeg - sweepDeg / 2f,
        sweepAngle = sweepDeg,
        useCenter = false,
        topLeft = Offset(px - rimR1, py - rimR1),
        size = Size(rimR1 * 2f, rimR1 * 2f),
        style = Stroke(width = w1, cap = StrokeCap.Round)
    )
    val w2 = max(0.8f * density, r * 0.055f)
    val rimR2 = (r - w2 / 2f).coerceAtLeast(1f)
    scope.drawArc(
        color = Color.White.copy(alpha = (if (past) 0.28f else 0.72f) * alpha),
        startAngle = lightDeg - 62f,
        sweepAngle = 124f,
        useCenter = false,
        topLeft = Offset(px - rimR2, py - rimR2),
        size = Size(rimR2 * 2f, rimR2 * 2f),
        style = Stroke(width = w2, cap = StrokeCap.Round)
    )

    val glintOffset = r * (1.0 - (exit?.absorb ?: 0.0)).toFloat()
    val sx = px + lx * glintOffset * 0.42f
    val sy = py + ly * glintOffset * 0.42f
    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(Color.White.copy(alpha = (if (past) 0.32f else 0.78f) * alpha), Color.Transparent),
            center = Offset(sx, sy),
            radius = max(1f, r * 0.34f)
        ),
        center = Offset(sx, sy),
        radius = r * 0.34f
    )
    scope.drawCircle(
        color = Color.White.copy(alpha = (if (past) 0.38f else 0.92f) * alpha),
        radius = max(0.9f * density, r * 0.08f),
        center = Offset(px + lx * glintOffset * 0.46f, py + ly * glintOffset * 0.46f)
    )

    if (state == PlanetState.CURRENT && !faded) {
        val ringAlpha = (1.0 - (exit?.absorb ?: 0.0)).toFloat()
        val k = NebulaOrbitMath.clamp((nowTs - planet.startAt).toDouble() / max(1L, planet.endAt - planet.startAt).toDouble(), 0.0, 1.0).toFloat()
        val rr = r * 1.5f
        scope.drawCircle(
            color = hue.glowColor(0.22f * ringAlpha),
            radius = rr,
            center = Offset(px, py),
            style = Stroke(width = 2f * density)
        )
        scope.drawArc(
            color = Color.White.copy(alpha = 0.88f * ringAlpha),
            startAngle = -90f,
            sweepAngle = k * 360f,
            useCenter = false,
            topLeft = Offset(px - rr, py - rr),
            size = Size(rr * 2f, rr * 2f),
            style = Stroke(width = 2f * density, cap = StrokeCap.Round)
        )
    } else if (state == PlanetState.NEXT && !faded) {
        val rr = r * (1.56f + breathe.toFloat() * 0.08f)
        scope.drawCircle(
            color = hue.glowColor((0.4 + breathe * 0.14).toFloat().coerceIn(0f, 1f)),
            radius = rr,
            center = Offset(px, py),
            style = Stroke(width = 1.2f * density)
        )
    }

    if (dropTargeted) {
        val rr = r * 2.15f + sin(t * 0.008).toFloat() * 3f * density
        scope.drawCircle(
            color = Color(0xEB72E6C4),
            radius = rr,
            center = Offset(px, py),
            style = Stroke(
                width = 2f * density,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f * density, 4f * density), 0f)
            )
        )
    }
}

private fun drawExpiry(
    scope: DrawScope,
    planet: PlanetModel,
    p: Projected,
    r: Float,
    cam: Camera,
    vp: Viewport,
    exit: PlanetExpiry.ExpiryFrame,
    alpha: Float,
    density: Float
) {
    if (exit.ringAlpha > 0.0) {
        val world = NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius)
        val radius = (r / p.scale) * exit.ringScale
        val steps = NebulaOrbitMath.clamp(ceil(r * exit.ringScale), 44.0, 112.0).toInt()
        val ring = tiltedSegments(world, radius, 0.0, 0.0, cam, vp, p.depth, steps)
        val segments = ring.first + ring.second
        val ringA = (alpha * exit.ringAlpha).toFloat().coerceIn(0f, 1f)
        strokeSegments(scope, segments, Color(0xFF5F3AFF).copy(alpha = 0.08f * ringA), NebulaOrbitMath.clamp(r * 0.48, 5.0, 15.0).toFloat())
        strokeSegments(scope, segments, Color(0xFF2965FF).copy(alpha = 0.16f * ringA), 4.6f * density)
        strokeSegments(scope, segments, Color(0xFF3CA6FF).copy(alpha = 0.28f * ringA), 2.2f * density)
        strokeSegments(scope, ring.first, Color(0xFFA2A6FF).copy(alpha = 0.68f * ringA), 0.8f * density)
        strokeSegments(scope, ring.second, Color(0xFFB8F8FF).copy(alpha = ringA), 1.0f * density)
    }

    val px = p.x.toFloat()
    val py = p.y.toFloat()
    val span = NebulaOrbitMath.clamp(r.toDouble(), 12.0, 56.0).toFloat()
    if (exit.core > 0.0) {
        scope.drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color(0xFF2A9EFF).copy(alpha = (alpha * exit.core * 0.65).toFloat()), Color.Transparent),
                center = Offset(px, py),
                radius = span * 1.8f
            ),
            center = Offset(px, py),
            radius = span * 1.8f,
            blendMode = BlendMode.Plus
        )
    }
    if (exit.flare > 0.0) {
        val flareA = (alpha * exit.flare).toFloat().coerceIn(0f, 1f)
        val reach = span * (1.2f + 3.4f * sqrt(exit.flare.toFloat()))
        scope.drawLine(
            color = Color(0xFFB9FBFF).copy(alpha = flareA),
            start = Offset(px - reach, py),
            end = Offset(px + reach, py),
            strokeWidth = 2.2f * density,
            blendMode = BlendMode.Plus
        )
        scope.drawLine(
            color = Color(0xFF8DEFFF).copy(alpha = flareA * 0.88f),
            start = Offset(px, py - span * 1.6f),
            end = Offset(px, py + span * 1.6f),
            strokeWidth = 1.6f * density,
            blendMode = BlendMode.Plus
        )
    }

    if (exit.dust > 0.0) {
        val tang = PlanetExpiry.projectedTangent(planet, cam, vp).toFloat()
        val rand = mulberry32(NebulaOrbitMath.hashString(planet.key))
        val drift = PlanetExpiry.dustTravel(r.toDouble(), exit.dust).toFloat()
        val offset = rand() * TAU.toFloat()
        val count = 16
        for (i in 0 until count) {
            val phase = offset + i * 2.399963f
            val distance = r * exit.scale.toFloat() * sqrt((i + 0.5f) / count)
            val dl = PlanetExpiry.dustLight(exit.dust, i)
            val speed = if (dl.bright) 0.5f + i * 0.05f + rand() * 0.06f else 0.36f + 0.76f * rand()
            val sz = (if (dl.bright) 1.2f + rand() * 0.4f else 0.6f + rand() * 0.7f) * density
            if (dl.opacity <= 0.001) continue
            val lx = cos(phase) * distance + drift * speed
            val ly = sin(phase) * distance
            val wx = px + lx * cos(tang) - ly * sin(tang)
            val wy = py + lx * sin(tang) + ly * cos(tang)
            val col = if (dl.bright) Color(0xFF84EFFF) else if (i % 2 == 1) Color(0xFF7AAFFF) else Color(0xFFBAA6FF)
            scope.drawCircle(
                color = col.copy(alpha = (alpha * dl.opacity).toFloat().coerceIn(0f, 1f)),
                radius = sz + dl.glint.toFloat() * 0.6f * density,
                center = Offset(wx, wy),
                blendMode = BlendMode.Plus
            )
        }
    }
}

private fun drawSatellite(
    scope: DrawScope,
    runtime: NebulaSceneRuntime,
    sat: SatelliteItem,
    p: Projected,
    r: Float,
    planet: PlanetModel,
    fog: Double,
    faded: Boolean,
    flying: Boolean,
    satPhaseVal: Double,
    cam: Camera,
    vp: Viewport,
    density: Float
) {
    val px = p.x.toFloat()
    val py = p.y.toFloat()
    val alpha = ((1.0 - fog * 0.50) * (if (faded) 0.25 else 1.0) *
        (if (planet.state == PlanetState.PAST) 0.78 else 1.0)).toFloat()

    if (!flying && !faded) {
        val siblings = runtime.satellitesOf(planet.key)
        val index = max(0, siblings.indexOfFirst { it.id == sat.id })
        val (tilt, node) = runtime.satelliteBands(planet)
        val band = index % 2
        val orbitR = planet.size * (2.2 + band * 0.8)
        val planetCenter = NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius)
        val steps = 6
        var prev = NebulaOrbitMath.project(
            NebulaOrbitMath.tiltedCirclePoint(planetCenter, orbitR, tilt + band * 0.22, node, satPhaseVal - steps * 0.08),
            cam,
            vp
        )
        for (i in steps - 1 downTo 0) {
            val ph = satPhaseVal - i * 0.08
            val pt = if (i == 0) p else NebulaOrbitMath.project(
                NebulaOrbitMath.tiltedCirclePoint(planetCenter, orbitR, tilt + band * 0.22, node, ph),
                cam,
                vp
            )
            if (pt.visible && prev.visible) {
                val k = 1f - i.toFloat() / steps
                scope.drawLine(
                    color = planet.hue.glowColor((0.46f * k * k * alpha).coerceIn(0f, 1f)),
                    start = Offset(prev.x.toFloat(), prev.y.toFloat()),
                    end = Offset(pt.x.toFloat(), pt.y.toFloat()),
                    strokeWidth = (0.7f + k * 1.8f) * density,
                    cap = StrokeCap.Round,
                    blendMode = BlendMode.Plus
                )
            }
            prev = pt
        }
    }

    val glowR = (r * 3.4f).coerceAtLeast(1f)
    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(planet.hue.glowColor((if (flying) 0.88f else 0.58f) * alpha), Color.Transparent),
            center = Offset(px, py),
            radius = glowR
        ),
        center = Offset(px, py),
        radius = glowR,
        blendMode = BlendMode.Plus
    )
    scope.drawCircle(
        brush = Brush.radialGradient(
            colorStops = arrayOf(
                0.0f to Color.White.copy(alpha = alpha),
                0.55f to planet.hue.lightColor.copy(alpha = alpha),
                1.0f to planet.hue.baseColor.copy(alpha = alpha)
            ),
            center = Offset(px - r * 0.3f, py - r * 0.3f),
            radius = max(1f, r)
        ),
        center = Offset(px, py),
        radius = r
    )
    scope.drawCircle(
        color = Color.White.copy(alpha = 0.65f * alpha),
        radius = r,
        center = Offset(px, py),
        style = Stroke(width = 0.75f * density)
    )
}

private fun drawAsteroid(
    scope: DrawScope,
    ast: AsteroidItem,
    p: Projected,
    r: Float,
    originP: Projected,
    fog: Double,
    selected: Boolean,
    faded: Boolean,
    t: Double,
    cam: Camera,
    vp: Viewport,
    phase: Double,
    orbitRadius: Double,
    bobPhase: Double,
    speedFactor: Double,
    density: Float
) {
    val px = p.x.toFloat()
    val py = p.y.toFloat()
    val hue = CATEGORY_HUES[ast.category] ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER)
    val alpha = ((1.0 - fog * 0.45) * if (faded) 0.28 else 1.0).toFloat()
    val seed = NebulaOrbitMath.hashString(ast.id)
    val dir = ((seed % 2L) * 2L - 1L).toDouble()
    val rotRad = (seed % 628L).toDouble() / 100.0 + t * 0.0003 * dir

    if (speedFactor > 0.06 && !faded) {
        val steps = 8
        val tailA0 = phase - steps * 0.022 * speedFactor
        var prev = NebulaOrbitMath.project(
            Vec3(orbitRadius * sin(tailA0), sin(tailA0 * 2.0 + bobPhase) * 0.042, orbitRadius * cos(tailA0)),
            cam,
            vp
        )
        for (i in steps - 1 downTo 0) {
            val a = phase - i * 0.022 * speedFactor
            val pt = if (i == 0) p else NebulaOrbitMath.project(
                Vec3(orbitRadius * sin(a), sin(a * 2.0 + bobPhase) * 0.042, orbitRadius * cos(a)),
                cam,
                vp
            )
            if (pt.visible && prev.visible) {
                val k = 1f - i.toFloat() / steps
                scope.drawLine(
                    color = hue.glowColor((0.42f * k * k * alpha * speedFactor.toFloat()).coerceIn(0f, 1f)),
                    start = Offset(prev.x.toFloat(), prev.y.toFloat()),
                    end = Offset(pt.x.toFloat(), pt.y.toFloat()),
                    strokeWidth = (0.7f + k * 2.0f) * density,
                    cap = StrokeCap.Round,
                    blendMode = BlendMode.Plus
                )
            }
            prev = pt
        }
    }

    val glowR = r * if (selected) 4.0f else 2.7f
    scope.drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(hue.glowColor((if (selected) 0.72f else 0.36f) * alpha), Color.Transparent),
            center = Offset(px, py),
            radius = max(1f, glowR)
        ),
        center = Offset(px, py),
        radius = glowR,
        blendMode = BlendMode.Plus
    )

    var lx = if (originP.visible) (originP.x - p.x).toFloat() else -0.6f
    var ly = if (originP.visible) (originP.y - p.y).toFloat() else -0.8f
    val len = hypot(lx, ly)
    if (len < 1f) {
        lx = -0.6f
        ly = -0.8f
    } else {
        lx /= len
        ly /= len
    }

    val sides = 6 + (seed % 2L).toInt()
    val verts = List(sides) { i ->
        val a = (i.toDouble() / sides) * TAU
        val rad = r * (0.76f + (((seed shr (i * 3)) and 7L).toFloat() / 7f) * 0.38f)
        Offset((cos(a) * rad).toFloat(), (sin(a) * rad).toFloat())
    }
    val polyPath = Path().apply {
        verts.forEachIndexed { i, v ->
            if (i == 0) moveTo(px + v.x, py + v.y) else lineTo(px + v.x, py + v.y)
        }
        close()
    }
    scope.rotate(degrees = Math.toDegrees(rotRad).toFloat(), pivot = Offset(px, py)) {
        drawPath(
            path = polyPath,
            brush = Brush.radialGradient(
                colorStops = arrayOf(
                    0.0f to Color.White.copy(alpha = alpha),
                    0.24f to hue.lightColor.copy(alpha = alpha),
                    0.68f to hue.baseColor.copy(alpha = alpha),
                    1.0f to hue.deepColor.copy(alpha = alpha)
                ),
                center = Offset(px + lx * r * 0.25f, py + ly * r * 0.25f),
                radius = max(1f, r * 1.15f)
            )
        )
        drawPath(
            path = polyPath,
            color = if (selected) Color.White.copy(alpha = alpha) else hue.baseColor.copy(alpha = alpha),
            style = Stroke(width = (if (selected) 1.7f else 1.1f) * density)
        )
    }

    if (selected) {
        val pulse = sin(t * 0.005).toFloat() * 1.8f * density
        scope.drawCircle(
            color = Color.White.copy(alpha = 0.85f),
            radius = r + 6f * density + pulse,
            center = Offset(px, py),
            style = Stroke(width = 1.4f * density)
        )
        scope.drawCircle(
            color = hue.glowColor(0.55f),
            radius = r + 10f * density + pulse,
            center = Offset(px, py),
            style = Stroke(
                width = 1f * density,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(3f * density, 3f * density), 0f)
            )
        )
    }
}

private fun drawCaptureComet(scope: DrawScope, p: Projected, color: Color, alpha: Float, density: Float) {
    val px = p.x.toFloat()
    val py = p.y.toFloat()
    val r = 16f * density
    scope.drawCircle(
        brush = Brush.radialGradient(
            colorStops = arrayOf(
                0.0f to Color.White.copy(alpha = 0.95f * alpha),
                0.4f to color.copy(alpha = alpha),
                1.0f to Color.Transparent
            ),
            center = Offset(px, py),
            radius = r
        ),
        center = Offset(px, py),
        radius = r,
        blendMode = BlendMode.Plus
    )
}

private fun drawNowComet(
    scope: DrawScope,
    cam: Camera,
    vp: Viewport,
    angle: Double,
    head: Projected,
    t: Double,
    density: Float
) {
    val tail = 28
    var prev = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle - tail * 0.009), cam, vp)
    for (i in tail - 1 downTo 0) {
        val p = if (i == 0) head else NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(angle - i * 0.009), cam, vp)
        if (p.visible && prev.visible) {
            val k = 1f - i.toFloat() / tail
            val red = NebulaOrbitMath.lerp(182.0, 240.0, k.toDouble()).roundToInt()
            val green = NebulaOrbitMath.lerp(222.0, 248.0, k.toDouble()).roundToInt()
            scope.drawLine(
                color = Color(red / 255f, green / 255f, 1f, 0.46f * k * k),
                start = Offset(prev.x.toFloat(), prev.y.toFloat()),
                end = Offset(p.x.toFloat(), p.y.toFloat()),
                strokeWidth = (0.6f + k * 2.5f) * density,
                cap = StrokeCap.Round,
                blendMode = BlendMode.Plus
            )
        }
        prev = p
    }
    val hx = head.x.toFloat()
    val hy = head.y.toFloat()
    val pulse = (1.0 + sin(t * 0.004) * 0.16).toFloat()
    val glowR = 16f * density * pulse
    scope.drawCircle(
        brush = Brush.radialGradient(
            colorStops = arrayOf(
                0.0f to Color(0xF5ECFAFF),
                0.28f to Color(0x7A94E0FF),
                1.0f to Color.Transparent
            ),
            center = Offset(hx, hy),
            radius = glowR
        ),
        center = Offset(hx, hy),
        radius = glowR,
        blendMode = BlendMode.Plus
    )
    val flareR = 8f * density * (0.94f + sin(t * 0.004).toFloat() * 0.06f)
    scope.drawLine(Color(0xE0E8F8FF), Offset(hx - flareR, hy), Offset(hx + flareR, hy), 0.9f * density)
    scope.drawLine(Color(0xE0E8F8FF), Offset(hx, hy - flareR), Offset(hx, hy + flareR), 0.9f * density)
    scope.drawCircle(Color.White, 2.6f * density, Offset(hx, hy))
}

private fun drawCompletionWaves(
    scope: DrawScope,
    runtime: NebulaSceneRuntime,
    cam: Camera,
    vp: Viewport,
    t: Double,
    density: Float
) {
    if (runtime.waves.isEmpty()) return
    val keep = mutableListOf<CompletionWave>()
    for (wave in runtime.waves) {
        val k = (t - wave.startMs) / WAVE_MS
        if (k >= 1.0) continue
        keep.add(wave)
        val planet = runtime.planets.firstOrNull { it.key == wave.planetKey } ?: continue
        val p = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(planet.angle, planet.orbitRadius), cam, vp)
        if (!p.visible) continue
        val baseR = max(6.0 * density, planet.size * p.scale)
        val radius = (baseR * (1.3 + NebulaOrbitMath.easeOutCubic(k) * 3.4)).toFloat()
        scope.drawCircle(
            color = planet.hue.glowColor(((1.0 - k) * 0.78).toFloat().coerceIn(0f, 1f)),
            radius = radius,
            center = Offset(p.x.toFloat(), p.y.toFloat()),
            style = Stroke(width = (2.4f * (1f - k.toFloat() * 0.6f)) * density),
            blendMode = BlendMode.Plus
        )
    }
    runtime.waves.clear()
    runtime.waves.addAll(keep)
}

private fun drawDragOverlay(
    scope: DrawScope,
    runtime: NebulaSceneRuntime,
    cam: Camera,
    vp: Viewport,
    density: Float
) {
    val drag = runtime.dragAsteroid ?: return
    if (!drag.moved) return
    val tgt = drag.target
    if (tgt is AsteroidDragTarget.Planet) {
        val targetPlanet = runtime.hitPlanets.firstOrNull { it.key == tgt.planetKey && it.visible }
        if (targetPlanet != null) {
            val px = targetPlanet.x.toFloat()
            val py = targetPlanet.y.toFloat()
            val satRingR = max(28f * density, (targetPlanet.r * 2.25).toFloat())
            scope.drawLine(
                color = Color(0x99BBA8FB),
                start = Offset(drag.currentX, drag.currentY),
                end = Offset(px, py),
                strokeWidth = 1.5f * density,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f * density, 4f * density), 0f)
            )
            scope.drawCircle(
                color = Color(0xCCBBA8FB),
                radius = satRingR,
                center = Offset(px, py),
                style = Stroke(
                    width = 1.8f * density,
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(5f * density, 4f * density), 0f)
                )
            )
        }
    } else if (tgt is AsteroidDragTarget.Orbit) {
        val targetP = NebulaOrbitMath.project(NebulaOrbitMath.orbitPoint(tgt.angle), cam, vp)
        if (targetP.visible) {
            val tx = targetP.x.toFloat()
            val ty = targetP.y.toFloat()
            scope.drawLine(
                color = Color(0x8C72E6C4),
                start = Offset(drag.currentX, drag.currentY),
                end = Offset(tx, ty),
                strokeWidth = 1.4f * density,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f * density, 4f * density), 0f)
            )
            val r = NebulaOrbitMath.clamp(0.05 * targetP.scale, 10.0 * density, 22.0 * density).toFloat() * 2f
            scope.drawCircle(
                brush = Brush.radialGradient(
                    colorStops = arrayOf(
                        0.0f to Color(0xF2DCFFF5),
                        0.5f to Color(0x8072E6C4),
                        1.0f to Color.Transparent
                    ),
                    center = Offset(tx, ty),
                    radius = r
                ),
                center = Offset(tx, ty),
                radius = r,
                blendMode = BlendMode.Plus
            )
        }
    }
    scope.drawCircle(
        brush = Brush.radialGradient(
            colorStops = arrayOf(
                0.0f to Color(0xF2FFFFFF),
                0.45f to Color(0xA6A77BFF),
                1.0f to Color.Transparent
            ),
            center = Offset(drag.currentX, drag.currentY),
            radius = 18f * density
        ),
        center = Offset(drag.currentX, drag.currentY),
        radius = 18f * density,
        blendMode = BlendMode.Plus
    )
}

private fun layoutOverlayLabels(
    runtime: NebulaSceneRuntime,
    planetScreens: List<PlanetScreen>,
    asteroidScreens: List<AsteroidScreen>,
    satScreens: List<SatScreen>,
    reserved: List<ReservedRectArea>,
    fogOf: (Double) -> Double,
    focusedPlanetKey: String?,
    t: Double,
    density: Float
) {
    val requests = mutableListOf<LabelRequest>()
    for (s in planetScreens) {
        val sz = runtime.planetLabelSizes[s.key] ?: (104.0 * density to 24.0 * density)
        if (!s.visible || s.faded || s.key == focusedPlanetKey) continue
        requests.add(
            LabelRequest(
                key = s.key,
                anchorX = s.x,
                anchorY = s.y,
                gap = s.r,
                width = sz.first,
                height = sz.second,
                priority = s.depth
            )
        )
    }

    if (focusedPlanetKey == null) {
        for (a in asteroidScreens) {
            val sz = runtime.astLabelSizes[a.id] ?: (88.0 * density to 22.0 * density)
            val boosted = if (a.id == runtime.selectedAsteroidId) 20.0 else 0.0
            requests.add(
                LabelRequest(
                    key = "ast:${a.id}",
                    anchorX = a.x,
                    anchorY = a.y,
                    gap = a.r,
                    width = sz.first,
                    height = sz.second,
                    priority = a.depth + 40.0 - boosted
                )
            )
        }
    }

    val placements = NebulaOrbitMath.placeLabels(
        requests = requests,
        bounds = RectF2(0.0, 0.0, runtime.widthPx, runtime.heightPx),
        reserved = reserved.map { it.rect },
        margin = 6.0 * density,
        preferredDirs = runtime.preferredDirs
    )
    val byKey = placements.associateBy { it.key }
    for (p in placements) {
        if (p.visible) runtime.preferredDirs[p.key] = p.dirIndex
    }

    for (planet in runtime.planets) {
        val pl = byKey[planet.key]
        val screen = planetScreens.firstOrNull { it.key == planet.key }
        val absorb = screen?.absorb ?: 0.0
        val nextPos = if (pl == null || !pl.visible || screen == null) {
            OverlayPos(-1000, -1000, 0f, false)
        } else {
            val fog = fogOf(screen.depth)
            val opacity = ((1.0 - fog * 0.4) * (1.0 - absorb)).toFloat().coerceIn(0f, 1f)
            OverlayPos(pl.x.roundToInt(), pl.y.roundToInt(), opacity, true)
        }
        val prev = runtime.planetLabelPos[planet.key]
        if (prev == null || prev.visible != nextPos.visible ||
            abs(prev.x - nextPos.x) >= 1 || abs(prev.y - nextPos.y) >= 1 ||
            abs(prev.alpha - nextPos.alpha) > 0.04f
        ) {
            runtime.planetLabelPos[planet.key] = nextPos
        }
    }

    for (ast in runtime.asteroids) {
        val pl = byKey["ast:${ast.id}"]
        val screen = asteroidScreens.firstOrNull { it.id == ast.id }
        val nextPos = if (focusedPlanetKey != null || pl == null || !pl.visible || screen == null) {
            OverlayPos(-1000, -1000, 0f, false)
        } else {
            val fog = fogOf(screen.depth)
            OverlayPos(pl.x.roundToInt(), pl.y.roundToInt(), (0.92 - fog * 0.35).toFloat().coerceIn(0f, 1f), true)
        }
        val prev = runtime.astLabelPos[ast.id]
        if (prev == null || prev.visible != nextPos.visible ||
            abs(prev.x - nextPos.x) >= 1 || abs(prev.y - nextPos.y) >= 1
        ) {
            runtime.astLabelPos[ast.id] = nextPos
        }
    }

    // Radial satellite chips when focused
    runtime.leaderLines.clear()
    val focused = focusedPlanetKey?.let { key -> planetScreens.firstOrNull { it.key == key && it.visible } }
    val tweenReady = focused != null &&
        (runtime.tweenTo == null || (t - runtime.tweenStartMs) / max(1.0, runtime.tweenDurationMs) > 0.45)

    if (focused == null || !tweenReady) {
        runtime.satLabelPos.keys.forEach { k ->
            val prev = runtime.satLabelPos[k]
            if (prev?.visible == true) runtime.satLabelPos[k] = OverlayPos(-1000, -1000, 0f, false)
        }
        return
    }

    val activeSats = satScreens.filter { it.planetKey == focused.key }
    val placed = mutableListOf<RectF2>()
    placed.addAll(reserved.map { it.rect })
    placed.add(
        RectF2(
            focused.x - focused.r * 1.15,
            focused.y - focused.r * 1.15,
            focused.r * 2.3,
            focused.r * 2.3
        )
    )

    for (sat in activeSats) {
        val sz = runtime.satLabelSizes[sat.id] ?: (96.0 * density to 24.0 * density)
        val w = max(72.0 * density, sz.first)
        val h = max(24.0 * density, sz.second)
        val dx = sat.x - focused.x
        val dy = sat.y - focused.y
        val dist = max(1.0, hypot(dx, dy))
        val nx = dx / dist
        val ny = dy / dist
        var cx = sat.x + nx * 16.0 * density - (if (nx < 0.0) w else 0.0)
        var cy = sat.y + ny * 12.0 * density - h / 2.0

        val minX = 10.0 * density
        val maxX = max(minX, runtime.widthPx - w - 10.0 * density)
        val minY = 56.0 * density
        val maxY = max(minY, runtime.heightPx - h - 180.0 * density)

        for (step in 0 until 8) {
            val box = RectF2(
                NebulaOrbitMath.clamp(cx, minX, maxX),
                NebulaOrbitMath.clamp(cy, minY, maxY),
                w,
                h
            )
            if (placed.none { NebulaOrbitMath.rectsOverlap(box, it, 6.0 * density) }) {
                cx = box.x
                cy = box.y
                placed.add(box)
                break
            }
            if (step % 2 == 0) cy += if (ny >= 0.0) h + 6.0 * density else -(h + 6.0 * density)
            else cx -= w * 0.45
            cx = NebulaOrbitMath.clamp(cx, minX, maxX)
            cy = NebulaOrbitMath.clamp(cy, minY, maxY)
            if (step == 7) placed.add(RectF2(cx, cy, w, h))
        }

        val anchorX = when {
            sat.x < cx -> cx
            sat.x > cx + w -> cx + w
            else -> cx + w / 2.0
        }
        val anchorY = cy + h / 2.0
        runtime.leaderLines.add(LeaderLine(sat.x.toFloat(), sat.y.toFloat(), anchorX.toFloat(), anchorY.toFloat()))
        val nextPos = OverlayPos(cx.roundToInt(), cy.roundToInt(), 1f, true)
        val prev = runtime.satLabelPos[sat.id]
        if (prev == null || prev.visible != nextPos.visible ||
            abs(prev.x - nextPos.x) >= 1 || abs(prev.y - nextPos.y) >= 1
        ) {
            runtime.satLabelPos[sat.id] = nextPos
        }
    }
}
