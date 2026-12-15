package com.personalassistant.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.DateRange
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material.icons.rounded.AddPhotoAlternate
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.domain.NebulaInputEngine
import com.personalassistant.mobile.domain.NebulaIntent
import com.personalassistant.mobile.domain.NebulaOrbitMath
import com.personalassistant.mobile.domain.NebulaOrbitMath.RectF2
import com.personalassistant.mobile.model.CameraPreset
import com.personalassistant.mobile.model.NebulaInputPreferKind
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetState
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.viewmodel.MainUiState
import kotlinx.coroutines.delay
import java.time.LocalDate

private val STAR_POINTS = listOf(
    0.08f to 0.06f, 0.22f to 0.12f, 0.38f to 0.04f, 0.56f to 0.09f, 0.74f to 0.05f, 0.91f to 0.14f,
    0.14f to 0.24f, 0.45f to 0.21f, 0.67f to 0.28f, 0.86f to 0.31f, 0.05f to 0.42f, 0.31f to 0.48f,
    0.58f to 0.43f, 0.79f to 0.52f, 0.94f to 0.58f, 0.17f to 0.65f, 0.42f to 0.71f, 0.69f to 0.68f,
    0.88f to 0.78f, 0.11f to 0.84f, 0.34f to 0.91f, 0.61f to 0.87f, 0.82f to 0.94f
)

@Composable
fun NebulaBackdrop(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        drawRect(
            brush = Brush.verticalGradient(
                colors = listOf(AppColors.BgDeep, AppColors.BgCanvas, AppColors.BgDeep)
            )
        )
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color(0x28354690), Color(0x0F1C2758), Color.Transparent),
                center = Offset(size.width * 0.5f, size.height * 0.16f),
                radius = size.width * 0.78f
            ),
            center = Offset(size.width * 0.5f, size.height * 0.16f),
            radius = size.width * 0.78f
        )
        STAR_POINTS.forEachIndexed { idx, (rx, ry) ->
            val r = if (idx % 4 == 0) 1.5f else 1.0f
            val alpha = if (idx % 3 == 0) 0.48f else 0.26f
            drawCircle(
                color = Color(0xFFDCE6FF).copy(alpha = alpha),
                radius = r,
                center = Offset(size.width * rx, size.height * ry)
            )
        }
    }
}

@Composable
fun TodayScreen(
    state: MainUiState,
    onScreenshot: () -> Unit,
    onOpenFullWeek: () -> Unit,
    onOpenPcBridge: () -> Unit,
    onPrevDay: () -> Unit,
    onNextDay: () -> Unit,
    onToday: () -> Unit,
    onFocusPlanet: (String) -> Unit,
    onClearFocus: () -> Unit,
    onSelectAsteroid: (String?) -> Unit,
    onToggleBelt: () -> Unit,
    onClearAllOverlays: () -> Unit,
    onChoosePreset: (CameraPreset) -> Unit,
    onResetView: () -> Unit,
    onCustomViewChange: (Boolean) -> Unit,
    onToggleDemoSandbox: () -> Unit,
    onUpdateInput: (String) -> Unit,
    onTogglePreferKind: (NebulaInputPreferKind) -> Unit,
    onCycleQuickHint: () -> Unit,
    onSubmitInput: (String) -> Unit,
    onAddSatellite: (String, String, Long?) -> Unit,
    onUpdateSatelliteDeadline: (String, Long?) -> Unit,
    onCompleteSatellite: (String) -> Unit,
    onRequestCompleteSatellite: (String) -> Unit,
    onSatelliteAbsorbed: (String) -> Unit,
    onAddAsteroid: (String) -> Unit,
    onUpdateAsteroid: (String, PlanetCategory?, Int?) -> Unit,
    onCompleteAsteroid: (String) -> Unit,
    onRequestCompleteAsteroid: (String) -> Unit,
    onRemoveAsteroid: (String) -> Unit,
    onDropAsteroidToOrbit: (String, Long) -> Unit,
    onDropAsteroidToPlanet: (String, String) -> Unit,
    onAutoSchedule: (List<String>?) -> Unit,
    onChangeCategoryOverride: (String, PlanetCategory) -> Unit,
    onDelayFocusedPlanet: (Int) -> Unit,
    onAiRescheduleFocused: (String) -> Unit,
    onCancelFocusedPlanet: (String) -> Unit,
    onTriggerToastAction: () -> Unit,
    modifier: Modifier = Modifier
) {
    BackHandler(
        enabled = state.beltOpen || state.selectedAsteroidId != null || state.focusedPlanetKey != null
    ) {
        onClearAllOverlays()
    }

    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }

    val today = remember(nowMs) { LocalDate.now() }
    val isToday = state.selectedDayOffset == 0
    val selectedDayStart = remember(state.selectedDayOffset, today) {
        NebulaOrbitMath.dayStartMillis(state.selectedDayOffset, today)
    }

    val activeSources = remember(state.demoSandbox, state.events, state.selectedDayOffset, selectedDayStart, state.categoryOverrides, state.goals) {
        val demo = state.demoSandbox
        if (demo != null) {
            demo.planets.map { src ->
                val over = state.categoryOverrides[src.key]
                if (over != null) src.copy(category = over) else src
            }
        } else {
            NebulaOrbitMath.scheduleItemsToPlanetSources(
                events = state.events,
                selectedDayOffset = state.selectedDayOffset,
                dayStart = selectedDayStart,
                categoryOverrides = state.categoryOverrides,
                goals = state.goals
            )
        }
    }

    val allDayPlanets = remember(activeSources, selectedDayStart, nowMs, isToday) {
        NebulaOrbitMath.buildPlanets(activeSources, selectedDayStart, nowMs, isToday)
    }
    val planetByKey = remember(allDayPlanets) {
        allDayPlanets.associateBy { it.key }
    }

    val rawSatellites = remember(state.demoSandbox, state.satellites) {
        state.demoSandbox?.satellites ?: state.satellites
    }

    val timelineRefreshAt = remember(allDayPlanets, rawSatellites, nowMs, isToday) {
        NebulaOrbitMath.nextTimelineRefreshAt(allDayPlanets, rawSatellites, nowMs, isToday)
    }
    LaunchedEffect(timelineRefreshAt, nowMs) {
        val waitMs = (timelineRefreshAt - System.currentTimeMillis()).coerceIn(120L, 15_000L)
        delay(waitMs)
        nowMs = System.currentTimeMillis()
    }

    val (activePlanets, canvasPlanets, nextPlanet) = remember(allDayPlanets, nowMs, isToday) {
        NebulaOrbitMath.planetTimeline(allDayPlanets, nowMs, isToday)
    }

    val canvasSatellites = remember(rawSatellites, planetByKey, nowMs, isToday) {
        rawSatellites.filter { NebulaOrbitMath.isSatelliteVisibleOnCanvas(it, planetByKey[it.planetKey], nowMs, isToday) }
    }

    val activeSatellites = remember(rawSatellites, planetByKey, nowMs, isToday) {
        rawSatellites.filter {
            it.doneAt == null &&
                it.absorbedAt == null &&
                !NebulaOrbitMath.hasSatelliteExpired(it, planetByKey[it.planetKey], nowMs, isToday)
        }
    }

    val activeAsteroids = remember(state.demoSandbox, state.asteroids) {
        val list = state.demoSandbox?.asteroids ?: state.asteroids
        list.filter { it.doneAt == null }
    }

    val gaps = remember(activePlanets, selectedDayStart, nowMs, isToday) {
        NebulaOrbitMath.computeOrbitGaps(
            planets = activePlanets.map {
                com.personalassistant.mobile.model.PlanetSource(
                    key = it.key,
                    title = it.title,
                    startAt = it.startAt,
                    endAt = it.endAt
                )
            },
            dayStart = selectedDayStart,
            now = nowMs,
            isToday = isToday
        )
    }

    val anchorKey = remember(activePlanets) { NebulaOrbitMath.anchorPlanetKey(activePlanets) }
    val focusedPlanet = remember(state.focusedPlanetKey, activePlanets) {
        state.focusedPlanetKey?.let { key -> activePlanets.firstOrNull { it.key == key } }
    }
    val anchorTitle = remember(focusedPlanet, anchorKey, activePlanets) {
        focusedPlanet?.title ?: activePlanets.firstOrNull { it.key == anchorKey }?.title
    }
    val selectedAsteroid = remember(state.selectedAsteroidId, activeAsteroids) {
        state.selectedAsteroidId?.let { id -> activeAsteroids.firstOrNull { it.id == id } }
    }
    val focusedSats = remember(focusedPlanet, activeSatellites) {
        if (focusedPlanet == null) emptyList()
        else activeSatellites.filter { it.planetKey == focusedPlanet.key }
    }
    val attachTargets = remember(activePlanets) {
        activePlanets.filter { it.state != PlanetState.PAST }.ifEmpty { activePlanets }.take(3)
    }
    val doneToday = remember(allDayPlanets, state.satellites, state.asteroids, nowMs) {
        val expiredPlanets = allDayPlanets.count { it.state == PlanetState.PAST }
        val doneSats = state.satellites.count { it.doneAt != null }
        val doneAsts = state.asteroids.count { it.doneAt != null }
        expiredPlanets + doneSats + doneAsts
    }

    val intent = remember(state.nebulaInputText, state.focusedPlanetKey, state.preferInputKind, today) {
        NebulaInputEngine.classifyNebulaInput(
            raw = state.nebulaInputText,
            nowMs = System.currentTimeMillis(),
            today = today,
            focusedPlanetKey = state.focusedPlanetKey,
            preferKind = state.preferInputKind
        )
    }
    val preview = remember(intent, today, anchorTitle) {
        NebulaInputEngine.previewText(intent, today, anchorTitle)
    }

    var topBarRect by remember { mutableStateOf<RectF2?>(null) }
    var coreRect by remember { mutableStateOf<RectF2?>(null) }
    var bottomRect by remember { mutableStateOf<RectF2?>(null) }
    var drawerRect by remember { mutableStateOf<RectF2?>(null) }

    val reservedAreas = remember(
        topBarRect,
        coreRect,
        bottomRect,
        drawerRect,
        state.focusedPlanetKey,
        state.beltOpen,
        state.selectedAsteroidId
    ) {
        buildList {
            topBarRect?.let { add(ReservedRectArea(it)) }
            if (state.focusedPlanetKey == null && !state.beltOpen) {
                coreRect?.let { add(ReservedRectArea(it, center = false)) }
            }
            bottomRect?.let { add(ReservedRectArea(it)) }
            if (state.beltOpen || state.focusedPlanetKey != null || state.selectedAsteroidId != null) {
                drawerRect?.let { add(ReservedRectArea(it)) }
            }
        }
    }

    Box(modifier = modifier.fillMaxSize()) {
        // Layer 1: Full-bleed interactive 3D Nebula Orbit Scene
        NebulaOrbitCanvas(
            planets = canvasPlanets,
            satellites = canvasSatellites,
            asteroids = activeAsteroids,
            gaps = gaps,
            nowMs = nowMs,
            dayStart = selectedDayStart,
            isToday = isToday,
            focusedPlanetKey = focusedPlanet?.key,
            selectedAsteroidId = state.selectedAsteroidId,
            beltOpen = state.beltOpen,
            reservedAreas = reservedAreas,
            sceneSignal = state.sceneSignal,
            onClickPlanet = onFocusPlanet,
            onClickAsteroid = { onSelectAsteroid(it) },
            onBackgroundClick = onClearAllOverlays,
            onSatelliteDone = onCompleteSatellite,
            onSatelliteAbsorbed = onSatelliteAbsorbed,
            onAsteroidDone = onCompleteAsteroid,
            onAsteroidDropToOrbit = onDropAsteroidToOrbit,
            onAsteroidDropToPlanet = onDropAsteroidToPlanet,
            onViewCustomChange = onCustomViewChange
        )

        // Layer 2: Top bar (Top-left Full Week button + Top-right Asteroid Belt & PC Interconnection)
        Row(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 8.dp)
                .onGloballyPositioned { coords ->
                    val pos = coords.positionInParent()
                    topBarRect = RectF2(
                        pos.x.toDouble(),
                        pos.y.toDouble(),
                        coords.size.width.toDouble(),
                        coords.size.height.toDouble()
                    )
                },
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                color = Color(0xC8101730),
                shape = RoundedCornerShape(999.dp),
                border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .clickable(onClick = onOpenFullWeek)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.DateRange,
                        contentDescription = "查看全周日程表",
                        tint = AppColors.Primary,
                        modifier = Modifier.size(14.dp)
                    )
                    Text(
                        text = "全周",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium,
                        color = AppColors.TextPrimary,
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    color = if (state.beltOpen) Color(0xEB1B2852) else Color(0xC8101730),
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(
                        width = 1.dp,
                        color = if (state.beltOpen) AppColors.Primary else AppColors.CardBorderStrong
                    ),
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable(onClick = onToggleBelt)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(AppColors.Success)
                        )
                        Text(
                            text = "小行星带",
                            fontSize = 11.5.sp,
                            color = AppColors.TextPrimary,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = "${activeAsteroids.size}",
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.Success,
                            maxLines = 1,
                            softWrap = false
                        )
                    }
                }

                PcBridgeChip(
                    status = state.wanStatus,
                    peerCount = state.wanPeers.size,
                    unreadCount = state.unreadPcCount,
                    onClick = onOpenPcBridge
                )
            }
        }

        // Layer 3: Top Header Clock Core leaving central Black Hole unobstructed
        NebulaClockCore(
            hidden = focusedPlanet != null || state.beltOpen,
            selectedDayStart = selectedDayStart,
            dayOffset = state.selectedDayOffset,
            planets = activePlanets,
            nextPlanet = nextPlanet,
            openSats = activeSatellites.size,
            openAsteroids = activeAsteroids.size,
            doneToday = doneToday,
            canOpenDemo = state.demoSandbox == null,
            onFlyToNext = {
                if (nextPlanet != null) onFocusPlanet(nextPlanet.key)
            },
            onPrevDay = onPrevDay,
            onNextDay = onNextDay,
            onToday = onToday,
            onOpenDemo = onToggleDemoSandbox,
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 48.dp, start = 14.dp, end = 14.dp)
                .onGloballyPositioned { coords ->
                    val pos = coords.positionInParent()
                    coreRect = RectF2(
                        pos.x.toDouble(),
                        pos.y.toDouble(),
                        coords.size.width.toDouble(),
                        coords.size.height.toDouble()
                    )
                }
        )

        // Layer 4: Top-right expandable Asteroid Belt Panel
        AnimatedVisibility(
            visible = state.beltOpen,
            enter = fadeIn(tween(180)) + slideInVertically(tween(200)) { -it / 4 },
            exit = fadeOut(tween(140)) + slideOutVertically(tween(160)) { -it / 4 },
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 48.dp, start = 14.dp, end = 14.dp)
                .onGloballyPositioned { coords ->
                    val pos = coords.positionInParent()
                    drawerRect = RectF2(
                        pos.x.toDouble(),
                        pos.y.toDouble(),
                        coords.size.width.toDouble(),
                        coords.size.height.toDouble()
                    )
                }
        ) {
            AsteroidBeltPanel(
                asteroids = activeAsteroids,
                gaps = gaps,
                anchorPlanet = focusedPlanet ?: nextPlanet ?: activePlanets.lastOrNull(),
                onClose = onToggleBelt,
                onAddAsteroid = onAddAsteroid,
                onSelectAsteroid = { onSelectAsteroid(it) },
                onAutoScheduleSingle = { id -> onAutoSchedule(listOf(id)) },
                onAutoScheduleAll = { onAutoSchedule(null) },
                onAttachToPlanet = onDropAsteroidToPlanet,
                onRemoveAsteroid = onRemoveAsteroid
            )
        }

        // Layer 5: Bottom Stack (Drawers + Toast + View Presets + Quick Command Capsule)
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .imePadding()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            // Planet Focus or Asteroid Detail Sheet
            if (focusedPlanet != null) {
                PlanetDetailSheet(
                    planet = focusedPlanet,
                    satellites = focusedSats,
                    onClose = onClearFocus,
                    onChangeCategory = { cat -> onChangeCategoryOverride(focusedPlanet.key, cat) },
                    onCompleteSatellite = onRequestCompleteSatellite,
                    onAddSatellite = { title, deadlineAt -> onAddSatellite(title, focusedPlanet.key, deadlineAt) },
                    onUpdateSatelliteDeadline = onUpdateSatelliteDeadline,
                    onDelay30m = { onDelayFocusedPlanet(30) },
                    onAiReschedule = {
                        val title = focusedPlanet.title
                        onClearFocus()
                        onAiRescheduleFocused("把「$title」改到")
                    },
                    onCancelPlanet = { onCancelFocusedPlanet(focusedPlanet.key) },
                    modifier = Modifier.onGloballyPositioned { coords ->
                        val pos = coords.positionInParent()
                        drawerRect = RectF2(
                            pos.x.toDouble(),
                            pos.y.toDouble(),
                            coords.size.width.toDouble(),
                            coords.size.height.toDouble()
                        )
                    }
                )
            } else if (selectedAsteroid != null) {
                AsteroidDetailSheet(
                    asteroid = selectedAsteroid,
                    gaps = gaps,
                    attachTargets = attachTargets,
                    onClose = { onSelectAsteroid(null) },
                    onChangeCategory = { cat -> onUpdateAsteroid(selectedAsteroid.id, cat, null) },
                    onChangeDuration = { mins -> onUpdateAsteroid(selectedAsteroid.id, null, mins) },
                    onComplete = { onRequestCompleteAsteroid(selectedAsteroid.id) },
                    onAutoSchedule = {
                        val id = selectedAsteroid.id
                        onSelectAsteroid(null)
                        onAutoSchedule(listOf(id))
                    },
                    onAttachToPlanet = { pKey ->
                        val id = selectedAsteroid.id
                        onSelectAsteroid(null)
                        onDropAsteroidToPlanet(id, pKey)
                    },
                    onRemove = {
                        val id = selectedAsteroid.id
                        onSelectAsteroid(null)
                        onRemoveAsteroid(id)
                    },
                    modifier = Modifier.onGloballyPositioned { coords ->
                        val pos = coords.positionInParent()
                        drawerRect = RectF2(
                            pos.x.toDouble(),
                            pos.y.toDouble(),
                            coords.size.width.toDouble(),
                            coords.size.height.toDouble()
                        )
                    }
                )
            }

            // Inline Toast
            val toast = state.nebulaToast
            AnimatedVisibility(
                visible = toast != null,
                enter = fadeIn(tween(180)) + slideInVertically(tween(200)) { it / 2 },
                exit = fadeOut(tween(150)) + slideOutVertically(tween(160)) { it / 2 }
            ) {
                if (toast != null) {
                    Surface(
                        color = Color(0xEB131B36),
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(
                            1.dp,
                            if (toast.isWarn) AppColors.Warning.copy(alpha = 0.6f) else AppColors.CardBorderStrong
                        ),
                        shadowElevation = 6.dp,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        ) {
                            Text(
                                text = toast.text,
                                fontSize = 12.sp,
                                color = if (toast.isWarn) AppColors.Warning else AppColors.TextPrimary,
                                modifier = Modifier.weight(1f)
                            )
                            if (toast.actionLabel != null) {
                                Text(
                                    text = toast.actionLabel,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AppColors.Primary,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable(onClick = onTriggerToastAction)
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .onGloballyPositioned { coords ->
                        val pos = coords.positionInParent()
                        bottomRect = RectF2(
                            pos.x.toDouble(),
                            pos.y.toDouble(),
                            coords.size.width.toDouble(),
                            coords.size.height.toDouble()
                        )
                    },
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                // View Presets Strip
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    CameraPreset.entries.forEach { preset ->
                        val selected = state.cameraPreset == preset && focusedPlanet == null && !state.customView
                        ViewPresetPill(
                            label = preset.label,
                            selected = selected,
                            onClick = { onChoosePreset(preset) }
                        )
                    }
                    ViewPresetPill(
                        label = "近看下一颗",
                        selected = focusedPlanet != null && focusedPlanet.key == nextPlanet?.key,
                        onClick = {
                            if (nextPlanet != null) onFocusPlanet(nextPlanet.key)
                        }
                    )
                    if (state.customView && focusedPlanet == null) {
                        ViewPresetPill(
                            label = "归位",
                            selected = false,
                            accent = AppColors.Warning,
                            onClick = onResetView
                        )
                    }
                    ViewPresetPill(
                        label = if (state.demoSandbox != null) "退出演示" else "演示星系",
                        selected = state.demoSandbox != null,
                        accent = AppColors.PrimaryAccent,
                        onClick = onToggleDemoSandbox
                    )
                }

                // Bottom Nebula Quick Command Capsule
                Surface(
                    color = Color(0xDE0E152C),
                    shape = RoundedCornerShape(22.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                    shadowElevation = 10.dp,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (preview != null) {
                            val badgeColor = when (intent) {
                                is NebulaIntent.Planet -> CATEGORY_HUES_COLOR(intent.category)
                                is NebulaIntent.AutoSchedule -> AppColors.Success
                                is NebulaIntent.Satellite -> AppColors.PrimaryAccent
                                is NebulaIntent.Asteroid -> CATEGORY_HUES_COLOR(intent.category)
                                else -> AppColors.Primary
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = preview,
                                    fontSize = 11.sp,
                                    color = badgeColor,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f)
                                )
                                if (intent is NebulaIntent.Asteroid || intent is NebulaIntent.Satellite) {
                                    Surface(
                                        color = badgeColor.copy(alpha = 0.16f),
                                        shape = RoundedCornerShape(999.dp),
                                        modifier = Modifier
                                            .padding(start = 8.dp)
                                            .clip(RoundedCornerShape(999.dp))
                                            .clickable {
                                                onTogglePreferKind(
                                                    if (intent is NebulaIntent.Asteroid) {
                                                        NebulaInputPreferKind.SATELLITE
                                                    } else {
                                                        NebulaInputPreferKind.ASTEROID
                                                    }
                                                )
                                            }
                                    ) {
                                        Text(
                                            text = if (intent is NebulaIntent.Asteroid) "改作卫星" else "改入小行星带",
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = badgeColor,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                        )
                                    }
                                }
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .padding(vertical = 4.dp),
                                contentAlignment = Alignment.CenterStart
                            ) {
                                if (state.nebulaInputText.isEmpty()) {
                                    Text(
                                        text = "记下日程、卫星或碎片待办…",
                                        fontSize = 13.5.sp,
                                        color = AppColors.TextMuted
                                    )
                                }
                                BasicTextField(
                                    value = state.nebulaInputText,
                                    onValueChange = onUpdateInput,
                                    singleLine = true,
                                    textStyle = LocalTextStyle.current.copy(
                                        fontSize = 13.5.sp,
                                        color = AppColors.TextPrimary
                                    ),
                                    cursorBrush = SolidColor(AppColors.Primary),
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                                    keyboardActions = KeyboardActions(
                                        onSend = {
                                            if (state.nebulaInputText.isNotBlank()) {
                                                onSubmitInput(state.nebulaInputText)
                                            }
                                        }
                                    ),
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }

                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.size(36.dp).clip(CircleShape)
                                    .background(AppColors.WarningSoft).clickable(onClick = onScreenshot)
                            ) {
                                Icon(Icons.Rounded.AddPhotoAlternate, "选择截图", tint = AppColors.Warning,
                                    modifier = Modifier.size(20.dp))
                            }

                            // Cycle three-body quick hint button
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .size(32.dp)
                                    .clip(CircleShape)
                                    .background(AppColors.SubtleSurface)
                                    .clickable(onClick = onCycleQuickHint)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.AutoAwesome,
                                    contentDescription = "填入三体示例口令",
                                    tint = AppColors.PrimaryAccent,
                                    modifier = Modifier.size(16.dp)
                                )
                            }

                            val canSend = state.nebulaInputText.isNotBlank()
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .size(34.dp)
                                    .clip(CircleShape)
                                    .background(if (canSend) AppColors.Primary else AppColors.SubtleSurface)
                                    .clickable(enabled = canSend) { onSubmitInput(state.nebulaInputText) }
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.ArrowUpward,
                                    contentDescription = "入轨",
                                    tint = if (canSend) AppColors.OnPrimary else AppColors.TextMuted,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun CATEGORY_HUES_COLOR(category: PlanetCategory): Color =
    com.personalassistant.mobile.model.CATEGORY_HUES.getValue(category).baseColor

@Composable
private fun ViewPresetPill(
    label: String,
    selected: Boolean,
    accent: Color = AppColors.Primary,
    onClick: () -> Unit
) {
    Surface(
        color = if (selected) accent.copy(alpha = 0.22f) else Color(0xBD101730),
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(
            width = 1.dp,
            color = if (selected) accent.copy(alpha = 0.72f) else AppColors.CardBorder
        ),
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .clickable(onClick = onClick)
    ) {
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            color = if (selected) AppColors.TextPrimary else AppColors.TextSecondary,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
        )
    }
}

@Composable
private fun PcBridgeChip(
    status: WanStatus,
    peerCount: Int,
    unreadCount: Int,
    onClick: () -> Unit
) {
    val dotColor = when (status) {
        WanStatus.CONNECTED -> if (peerCount > 0) AppColors.Success else AppColors.Primary
        WanStatus.CONNECTING, WanStatus.RECONNECTING -> AppColors.Warning
        WanStatus.ERROR -> AppColors.NowRose
        WanStatus.DISABLED -> AppColors.TextMuted
    }
    val label = when {
        status == WanStatus.CONNECTED && peerCount > 0 -> "电脑在线"
        status == WanStatus.CONNECTED -> "跨网就绪"
        status == WanStatus.CONNECTING || status == WanStatus.RECONNECTING -> "连接中"
        else -> "电脑互联"
    }

    Surface(
        color = Color(0xC8101730),
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(dotColor)
            )
            Icon(
                imageVector = Icons.Rounded.LaptopMac,
                contentDescription = null,
                tint = AppColors.TextSecondary,
                modifier = Modifier.size(13.dp)
            )
            Text(
                text = label,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Medium,
                color = AppColors.TextPrimary,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis
            )
            if (unreadCount > 0) {
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(AppColors.Primary)
                        .padding(horizontal = 5.dp, vertical = 1.dp)
                ) {
                    Text(
                        text = unreadCount.toString(),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.OnPrimary
                    )
                }
            }
        }
    }
}
