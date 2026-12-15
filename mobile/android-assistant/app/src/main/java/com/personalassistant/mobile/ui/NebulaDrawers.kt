package com.personalassistant.mobile.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.domain.NebulaOrbitMath
import com.personalassistant.mobile.domain.NebulaOrbitMath.OrbitGap
import com.personalassistant.mobile.model.AsteroidItem
import com.personalassistant.mobile.model.CATEGORY_HUES
import com.personalassistant.mobile.model.PlanetCategory
import com.personalassistant.mobile.model.PlanetModel
import com.personalassistant.mobile.model.PlanetRingKind
import com.personalassistant.mobile.model.PlanetState
import com.personalassistant.mobile.model.SatelliteItem
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.ui.theme.LocalAppAppearance
import kotlinx.coroutines.delay
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId

enum class DangoMood {
    HAPPY,
    THINKING,
    SLEEPY
}

@Composable
fun DangoMascot(
    mood: DangoMood,
    size: Dp = 38.dp,
    modifier: Modifier = Modifier
) {
    val bobTransition = rememberInfiniteTransition(label = "dango-bob")
    val dy by bobTransition.animateFloat(
        initialValue = -1.5f,
        targetValue = 1.5f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1900),
            repeatMode = RepeatMode.Reverse
        ),
        label = "dango-dy"
    )
    Canvas(
        modifier = modifier
            .size(size)
            .offset(y = dy.dp)
    ) {
        val w = this.size.width
        val h = this.size.height
        val u = w / 100f

        // Shadow
        drawOval(
            color = Color(0x28000000),
            topLeft = Offset(26f * u, 84f * u),
            size = Size(48f * u, 8.4f * u)
        )

        // Ears
        for (earX in floatArrayOf(30f, 70f)) {
            drawCircle(color = Color(0xFFFAF7F2), radius = 9.2f * u, center = Offset(earX * u, 29f * u))
            drawCircle(
                color = Color(0xFFD8D1C7),
                radius = 9.2f * u,
                center = Offset(earX * u, 29f * u),
                style = Stroke(width = 2.2f * u)
            )
            drawCircle(color = Color(0xFFF2CFC7), radius = 4.2f * u, center = Offset(earX * u, 29f * u))
        }

        // Body dome
        val bodyPath = Path().apply {
            moveTo(18f * u, 58f * u)
            cubicTo(18f * u, 35f * u, 31f * u, 24f * u, 50f * u, 24f * u)
            cubicTo(69f * u, 24f * u, 82f * u, 35f * u, 82f * u, 58f * u)
            cubicTo(82f * u, 75f * u, 70f * u, 83f * u, 50f * u, 83f * u)
            cubicTo(30f * u, 83f * u, 18f * u, 75f * u, 18f * u, 58f * u)
            close()
        }
        drawPath(
            path = bodyPath,
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFFFFFFFF), Color(0xFFFAF7F2), Color(0xFFF0EAE1)),
                start = Offset(20f * u, 16f * u),
                end = Offset(82f * u, 88f * u)
            )
        )
        drawPath(
            path = bodyPath,
            color = Color(0xFFD8D1C7),
            style = Stroke(width = 2.2f * u)
        )

        // Cheeks
        drawOval(
            brush = Brush.radialGradient(
                colors = listOf(Color(0x94EA8C7B), Color.Transparent),
                center = Offset(30.5f * u, 60f * u),
                radius = 7.5f * u
            ),
            topLeft = Offset(23f * u, 55.5f * u),
            size = Size(15f * u, 9f * u)
        )
        drawOval(
            brush = Brush.radialGradient(
                colors = listOf(Color(0x94EA8C7B), Color.Transparent),
                center = Offset(69.5f * u, 60f * u),
                radius = 7.5f * u
            ),
            topLeft = Offset(62f * u, 55.5f * u),
            size = Size(15f * u, 9f * u)
        )

        // Eyes & Mouth
        val eyeCol = Color(0xFF22201E)
        when (mood) {
            DangoMood.SLEEPY -> {
                val leftEye = Path().apply {
                    moveTo(32f * u, 52f * u)
                    quadraticTo(36.5f * u, 55.5f * u, 41f * u, 52f * u)
                }
                val rightEye = Path().apply {
                    moveTo(59f * u, 52f * u)
                    quadraticTo(63.5f * u, 55.5f * u, 68f * u, 52f * u)
                }
                drawPath(leftEye, eyeCol, style = Stroke(2.5f * u, cap = StrokeCap.Round))
                drawPath(rightEye, eyeCol, style = Stroke(2.5f * u, cap = StrokeCap.Round))
                drawCircle(Color(0xFFE06D53), 2.1f * u, Offset(50f * u, 61.5f * u))
            }
            DangoMood.THINKING -> {
                drawCircle(eyeCol, 3.5f * u, Offset(36.5f * u, 51f * u))
                drawCircle(Color.White, 1.2f * u, Offset(37.7f * u, 49.6f * u))
                val wink = Path().apply {
                    moveTo(59f * u, 51f * u)
                    quadraticTo(63.5f * u, 48.2f * u, 68f * u, 51f * u)
                }
                drawPath(wink, eyeCol, style = Stroke(2.4f * u, cap = StrokeCap.Round))
                val mouth = Path().apply {
                    moveTo(46.5f * u, 61.5f * u)
                    quadraticTo(50f * u, 59.8f * u, 53.5f * u, 61.5f * u)
                }
                drawPath(mouth, eyeCol, style = Stroke(2.2f * u, cap = StrokeCap.Round))
                drawCircle(Color(0xB8E06D53), 2.3f * u, Offset(79f * u, 24f * u))
                drawCircle(Color(0xB8E06D53), 3.4f * u, Offset(85f * u, 17.5f * u))
            }
            DangoMood.HAPPY -> {
                drawCircle(eyeCol, 3.7f * u, Offset(36.5f * u, 51f * u))
                drawCircle(Color.White, 1.25f * u, Offset(37.8f * u, 49.6f * u))
                drawCircle(eyeCol, 3.7f * u, Offset(63.5f * u, 51f * u))
                drawCircle(Color.White, 1.25f * u, Offset(64.8f * u, 49.6f * u))
                val smile = Path().apply {
                    moveTo(44.5f * u, 59.5f * u)
                    quadraticTo(47.2f * u, 63f * u, 50f * u, 59.8f * u)
                    quadraticTo(52.8f * u, 63f * u, 55.5f * u, 59.5f * u)
                }
                drawPath(smile, eyeCol, style = Stroke(2.2f * u, cap = StrokeCap.Round))
            }
        }
    }
}

@Composable
fun NebulaClockCore(
    hidden: Boolean,
    selectedDayStart: Long,
    dayOffset: Int,
    planets: List<PlanetModel>,
    nextPlanet: PlanetModel?,
    openSats: Int,
    openAsteroids: Int,
    doneToday: Int,
    canOpenDemo: Boolean,
    onFlyToNext: () -> Unit,
    onPrevDay: () -> Unit,
    onNextDay: () -> Unit,
    onToday: () -> Unit,
    onOpenDemo: () -> Unit,
    modifier: Modifier = Modifier
) {
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1000L)
            nowMs = System.currentTimeMillis()
        }
    }

    val zdt = remember(nowMs) { Instant.ofEpochMilli(nowMs).atZone(ZoneId.systemDefault()) }
    val hours = zdt.hour
    val mins = zdt.minute
    val secs = zdt.second
    val mood = when {
        hours >= 23 || hours < 6 -> DangoMood.SLEEPY
        nextPlanet?.state == PlanetState.CURRENT -> DangoMood.THINKING
        else -> DangoMood.HAPPY
    }
    val remainingPlanets = planets.count { it.state != PlanetState.PAST }
    val displayDate = remember(selectedDayStart) {
        Instant.ofEpochMilli(selectedDayStart).atZone(ZoneId.systemDefault()).toLocalDate()
    }
    val dayPrefix = when (dayOffset) {
        0 -> "今天 · "
        -1 -> "昨天 · "
        1 -> "明天 · "
        else -> ""
    }
    val weekdayFull = when (displayDate.dayOfWeek) {
        DayOfWeek.MONDAY -> "星期一"
        DayOfWeek.TUESDAY -> "星期二"
        DayOfWeek.WEDNESDAY -> "星期三"
        DayOfWeek.THURSDAY -> "星期四"
        DayOfWeek.FRIDAY -> "星期五"
        DayOfWeek.SATURDAY -> "星期六"
        DayOfWeek.SUNDAY -> "星期日"
    }
    val ritualText = when {
        dayOffset != 0 -> "${planets.size} 颗行星 · $openSats 颗卫星 · $openAsteroids 颗小行星"
        hours < 11 -> "今日 · ${planets.size} 颗行星 · $openSats 颗卫星 · $openAsteroids 颗小行星"
        hours >= 20 -> "晚间 · 已清 $doneToday 项 · 余 $remainingPlanets 颗行星"
        else -> "余 $remainingPlanets 颗行星 · $openSats 颗卫星 · $openAsteroids 颗小行星"
    }

    val isLive = dayOffset == 0 && nextPlanet?.state == PlanetState.CURRENT
    val liveProgress = if (dayOffset == 0 && nextPlanet != null && nextPlanet.state == PlanetState.CURRENT) {
        ((nowMs - nextPlanet.startAt).toFloat() / (nextPlanet.endAt - nextPlanet.startAt).coerceAtLeast(1L).toFloat())
            .coerceIn(0f, 1f)
    } else {
        0f
    }

    AnimatedVisibility(
        visible = !hidden,
        enter = fadeIn(tween(240)) + scaleIn(tween(240), initialScale = 0.94f),
        exit = fadeOut(tween(180)) + scaleOut(tween(180), targetScale = 0.94f),
        modifier = modifier
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier
                .widthIn(max = 360.dp)
                .padding(horizontal = 6.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                DangoMascot(mood = mood, size = 26.dp)

                Row(verticalAlignment = Alignment.Bottom) {
                    val appearance = LocalAppAppearance.current
                    Text(
                        text = "%02d:%02d".format(hours, mins),
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Light,
                        fontFamily = appearance.clockFontFamily,
                        color = AppColors.TextPrimary,
                        letterSpacing = 0.8.sp
                    )
                    Text(
                        text = "%02d".format(secs),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Normal,
                        fontFamily = appearance.timeFontFamily,
                        color = AppColors.Primary.copy(alpha = 0.85f),
                        modifier = Modifier.padding(start = 2.dp, bottom = 3.dp)
                    )
                }

                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(20.dp)
                        .clip(CircleShape)
                        .clickable(onClick = onPrevDay)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
                        contentDescription = "前一天",
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(15.dp)
                    )
                }
                Text(
                    text = "$dayPrefix${displayDate.monthValue}月${displayDate.dayOfMonth}日",
                    fontSize = 11.5.sp,
                    color = AppColors.TextSecondary,
                    maxLines = 1
                )
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(20.dp)
                        .clip(CircleShape)
                        .clickable(onClick = onNextDay)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                        contentDescription = "后一天",
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(15.dp)
                    )
                }
                if (dayOffset != 0) {
                    Surface(
                        color = AppColors.PrimarySoft,
                        shape = RoundedCornerShape(999.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable(onClick = onToday)
                    ) {
                        Text(
                            text = "回今天",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.Primary,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }
            }

            // Next / Current Planet pill
            val pillClickable = nextPlanet != null || canOpenDemo
            Surface(
                color = Color(0xBA121A34),
                shape = RoundedCornerShape(999.dp),
                border = BorderStroke(
                    width = 1.dp,
                    color = if (isLive) AppColors.Success.copy(alpha = 0.55f) else AppColors.CardBorderStrong
                ),
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .then(
                        if (pillClickable) {
                            Modifier.clickable {
                                if (nextPlanet != null) onFlyToNext() else onOpenDemo()
                            }
                        } else {
                            Modifier
                        }
                    )
            ) {
                Box {
                    if (isLive && liveProgress > 0f) {
                        Box(
                            modifier = Modifier
                                .matchParentSize()
                                .fillMaxWidth(liveProgress)
                                .background(AppColors.Success.copy(alpha = 0.14f))
                        )
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 5.dp)
                    ) {
                        when {
                            nextPlanet == null && canOpenDemo -> {
                                Text(
                                    text = "今天暂无日程 · 开启演示星系",
                                    fontSize = 11.5.sp,
                                    color = AppColors.Primary
                                )
                            }
                            nextPlanet == null -> {
                                Text(
                                    text = if (dayOffset == 0) "今天的轨道已经走完" else "这一天暂无待办行星",
                                    fontSize = 11.5.sp,
                                    color = AppColors.TextMuted
                                )
                            }
                            dayOffset != 0 -> {
                                val timeFont = LocalAppAppearance.current.timeFontFamily
                                Text(
                                    text = NebulaOrbitMath.formatHourMinute(nextPlanet.startAt),
                                    fontSize = 11.sp,
                                    fontFamily = timeFont,
                                    color = nextPlanet.hue.lightColor
                                )
                                Text(
                                    text = nextPlanet.title,
                                    fontSize = 11.5.sp,
                                    color = AppColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.widthIn(max = 132.dp)
                                )
                                Text(
                                    text = if (dayOffset > 0) "首颗" else "回顾",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AppColors.Primary
                                )
                            }
                            nextPlanet.state == PlanetState.CURRENT -> {
                                val timeFont = LocalAppAppearance.current.timeFontFamily
                                Box(
                                    modifier = Modifier
                                        .size(6.dp)
                                        .clip(CircleShape)
                                        .background(AppColors.Success)
                                )
                                Text(
                                    text = "进行中",
                                    fontSize = 11.sp,
                                    color = AppColors.Success,
                                    fontWeight = FontWeight.Medium
                                )
                                Text(
                                    text = nextPlanet.title,
                                    fontSize = 11.5.sp,
                                    color = AppColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.widthIn(max = 110.dp)
                                )
                                Text(
                                    text = "还剩 ${NebulaOrbitMath.formatCountdown(nextPlanet.endAt - nowMs)}",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    fontFamily = timeFont,
                                    color = AppColors.TextPrimary
                                )
                            }
                            else -> {
                                val timeFont = LocalAppAppearance.current.timeFontFamily
                                Text(
                                    text = NebulaOrbitMath.formatHourMinute(nextPlanet.startAt),
                                    fontSize = 11.sp,
                                    fontFamily = timeFont,
                                    color = nextPlanet.hue.lightColor
                                )
                                Text(
                                    text = nextPlanet.title,
                                    fontSize = 11.5.sp,
                                    color = AppColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.widthIn(max = 120.dp)
                                )
                                Text(
                                    text = NebulaOrbitMath.formatCountdown(nextPlanet.startAt - nowMs),
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    fontFamily = timeFont,
                                    color = AppColors.Primary
                                )
                            }
                        }
                    }
                }
            }

            Text(
                text = ritualText,
                fontSize = 10.5.sp,
                color = AppColors.TextSecondary.copy(alpha = 0.86f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
fun AsteroidBeltPanel(
    asteroids: List<AsteroidItem>,
    gaps: List<OrbitGap>,
    anchorPlanet: PlanetModel?,
    onClose: () -> Unit,
    onAddAsteroid: (String) -> Unit,
    onSelectAsteroid: (String) -> Unit,
    onAutoScheduleSingle: (String) -> Unit,
    onAutoScheduleAll: () -> Unit,
    onAttachToPlanet: (String, String) -> Unit,
    onRemoveAsteroid: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var draft by remember { mutableStateOf("") }

    Surface(
        color = Color(0xEB0E152B),
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
        shadowElevation = 12.dp,
        modifier = modifier
            .fillMaxWidth()
            .widthIn(max = 360.dp)
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = "碎片待办 · 小行星带",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary
                    )
                    Text(
                        text = "点击选中打卡，或在星空中拖入主轨道 / 行星旁",
                        fontSize = 11.sp,
                        color = AppColors.TextSecondary
                    )
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(26.dp)
                        .clip(CircleShape)
                        .background(AppColors.SubtleSurface)
                        .clickable(onClick = onClose)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "收起",
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(14.dp)
                    )
                }
            }

            // Quick add row
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(AppColors.SubtleSurface)
                        .padding(horizontal = 11.dp, vertical = 8.dp)
                ) {
                    if (draft.isEmpty()) {
                        Text(
                            text = "加一颗随手小事（如：取快递 15分钟）",
                            fontSize = 12.sp,
                            color = AppColors.TextMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    BasicTextField(
                        value = draft,
                        onValueChange = { draft = it },
                        singleLine = true,
                        textStyle = LocalTextStyle.current.copy(fontSize = 12.5.sp, color = AppColors.TextPrimary),
                        cursorBrush = SolidColor(AppColors.Primary),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(
                            onDone = {
                                if (draft.isNotBlank()) {
                                    onAddAsteroid(draft)
                                    draft = ""
                                }
                            }
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                val canAdd = draft.isNotBlank()
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(if (canAdd) AppColors.Primary else AppColors.SubtleSurface)
                        .clickable(enabled = canAdd) {
                            onAddAsteroid(draft)
                            draft = ""
                        }
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Add,
                        contentDescription = "添加",
                        tint = if (canAdd) AppColors.OnPrimary else AppColors.TextMuted,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }

            if (asteroids.isEmpty()) {
                Text(
                    text = "外围星域很安静，没有积压的碎片小事。",
                    fontSize = 12.sp,
                    color = AppColors.TextMuted,
                    modifier = Modifier.padding(vertical = 8.dp)
                )
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 220.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    asteroids.forEach { ast ->
                        val hue = CATEGORY_HUES[ast.category] ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(AppColors.SubtleSurface.copy(alpha = 0.6f))
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(7.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable { onSelectAsteroid(ast.id) }
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(7.dp)
                                        .rotate(45f)
                                        .background(hue.baseColor)
                                )
                                Text(
                                    text = ast.title,
                                    fontSize = 12.5.sp,
                                    color = AppColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f, fill = false)
                                )
                                if (ast.estimatedMinutes != null) {
                                    Text(
                                        text = "${ast.estimatedMinutes}m",
                                        fontSize = 10.5.sp,
                                        color = AppColors.TextMuted
                                    )
                                }
                            }
                            if (gaps.isNotEmpty()) {
                                SmallPillAction(text = "入轨", color = AppColors.Success) {
                                    onAutoScheduleSingle(ast.id)
                                }
                            }
                            if (anchorPlanet != null) {
                                SmallPillAction(text = "变卫星", color = AppColors.PrimaryAccent) {
                                    onAttachToPlanet(ast.id, anchorPlanet.key)
                                }
                            }
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = "移除",
                                tint = AppColors.TextMuted,
                                modifier = Modifier
                                    .size(15.dp)
                                    .clickable { onRemoveAsteroid(ast.id) }
                            )
                        }
                    }
                }

                val hasGaps = gaps.isNotEmpty()
                Surface(
                    color = if (hasGaps) Color(0x305CE1B8) else AppColors.SubtleSurface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, if (hasGaps) AppColors.Success.copy(alpha = 0.55f) else AppColors.CardBorder),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(enabled = hasGaps, onClick = onAutoScheduleAll)
                ) {
                    Text(
                        text = if (hasGaps) "一键见缝插针（今日有 ${gaps.size} 段空档）" else "今日暂无连续空档",
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (hasGaps) AppColors.Success else AppColors.TextMuted,
                        modifier = Modifier.padding(vertical = 9.dp, horizontal = 12.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun PlanetDetailSheet(
    planet: PlanetModel,
    satellites: List<SatelliteItem>,
    onClose: () -> Unit,
    onChangeCategory: (PlanetCategory) -> Unit,
    onCompleteSatellite: (String) -> Unit,
    onAddSatellite: (String, Long?) -> Unit,
    onUpdateSatelliteDeadline: (String, Long?) -> Unit,
    onDelay30m: () -> Unit,
    onAiReschedule: () -> Unit,
    onCancelPlanet: () -> Unit,
    modifier: Modifier = Modifier
) {
    var choreDraft by remember { mutableStateOf("") }
    var deadlineOffsetMin by remember(planet.key) { mutableStateOf<Int?>(null) }
    var confirmCancel by remember(planet.key) { mutableStateOf(false) }

    val stateSuffix = when (planet.state) {
        PlanetState.PAST -> " · 已过去"
        PlanetState.CURRENT -> " · 进行中"
        PlanetState.NEXT -> " · 下一颗"
        PlanetState.FUTURE -> ""
    }

    Surface(
        color = Color(0xEC0E152B),
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, planet.hue.baseColor.copy(alpha = 0.45f)),
        shadowElevation = 14.dp,
        modifier = modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .padding(14.dp)
                .heightIn(max = 310.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(18.dp)
                        .clip(CircleShape)
                        .background(
                            Brush.radialGradient(
                                colors = listOf(planet.hue.lightColor, planet.hue.baseColor, planet.hue.deepColor)
                            )
                        )
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = planet.title,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "${NebulaOrbitMath.formatHourMinute(planet.startAt)} – ${NebulaOrbitMath.formatHourMinute(planet.endAt)}$stateSuffix",
                        fontSize = 11.5.sp,
                        fontFamily = LocalAppAppearance.current.timeFontFamily,
                        color = AppColors.TextSecondary
                    )
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(26.dp)
                        .clip(CircleShape)
                        .background(AppColors.SubtleSurface)
                        .clickable(onClick = onClose)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "返回轨道",
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(14.dp)
                    )
                }
            }

            // Category picker
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                PlanetCategory.entries.forEach { cat ->
                    val hue = CATEGORY_HUES.getValue(cat)
                    val active = planet.resolvedCategory == cat
                    Surface(
                        color = if (active) hue.baseColor.copy(alpha = 0.22f) else AppColors.SubtleSurface.copy(alpha = 0.7f),
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, if (active) hue.baseColor else AppColors.CardBorder),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { onChangeCategory(cat) }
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
                                    .background(hue.baseColor)
                            )
                            Text(
                                text = cat.label,
                                fontSize = 11.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (active) AppColors.TextPrimary else AppColors.TextSecondary
                            )
                        }
                    }
                }
            }

            if (planet.hasRing) {
                Surface(
                    color = AppColors.LavenderSoft,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = if (planet.ringKind == PlanetRingKind.GOAL) {
                            "◎ 关联目标：${planet.linkedGoalTitle}"
                        } else {
                            "↻ 周期性 / 重复日程"
                        },
                        fontSize = 11.5.sp,
                        color = AppColors.PrimaryAccent,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Text(
                    text = "地点：${planet.location.ifBlank { "未填写" }}",
                    fontSize = 11.5.sp,
                    color = AppColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                if (planet.sample) {
                    Text(text = "示例行星", fontSize = 11.5.sp, color = AppColors.PrimaryAccent)
                }
            }

            // Satellites section
            Text(
                text = "卫星 ${satellites.size} · 到截止后被黑洞吸收",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextSecondary
            )
            if (satellites.isEmpty()) {
                Text(
                    text = "这颗行星周围很清爽。",
                    fontSize = 11.5.sp,
                    color = AppColors.TextMuted
                )
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    satellites.forEach { sat ->
                        val deadlineText = sat.deadlineAt?.let {
                            "截止 ${NebulaOrbitMath.formatHourMinute(it)}"
                        } ?: "随行星 ${NebulaOrbitMath.formatHourMinute(planet.endAt)}"
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(9.dp))
                                .background(AppColors.SubtleSurface.copy(alpha = 0.65f))
                                .clickable { onCompleteSatellite(sat.id) }
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(14.dp)
                                    .clip(CircleShape)
                                    .border(1.5.dp, planet.hue.baseColor, CircleShape)
                            )
                            Text(
                                text = sat.title,
                                fontSize = 12.5.sp,
                                color = AppColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            Surface(
                                color = if (sat.deadlineAt != null) AppColors.WarningSoft else AppColors.SubtleSurface,
                                shape = RoundedCornerShape(999.dp),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable {
                                        val now = System.currentTimeMillis()
                                        val nextDeadline = when {
                                            sat.deadlineAt == null -> now + 1L * NebulaOrbitMath.MINUTE_MS
                                            sat.deadlineAt - now <= 2L * NebulaOrbitMath.MINUTE_MS -> now + 15L * NebulaOrbitMath.MINUTE_MS
                                            sat.deadlineAt - now <= 20L * NebulaOrbitMath.MINUTE_MS -> now + 30L * NebulaOrbitMath.MINUTE_MS
                                            else -> null
                                        }
                                        onUpdateSatelliteDeadline(sat.id, nextDeadline)
                                    }
                            ) {
                                Text(
                                    text = deadlineText,
                                    fontSize = 10.sp,
                                    fontFamily = LocalAppAppearance.current.timeFontFamily,
                                    color = if (sat.deadlineAt != null) AppColors.Warning else AppColors.TextMuted,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                )
                            }
                            Text(
                                text = "完成",
                                fontSize = 10.5.sp,
                                color = planet.hue.lightColor
                            )
                        }
                    }
                }
            }

            // Add satellite row
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .background(AppColors.SubtleSurface)
                        .padding(horizontal = 10.dp, vertical = 7.dp)
                ) {
                    if (choreDraft.isEmpty()) {
                        Text(
                            text = "加一颗前置准备 / 子任务卫星…",
                            fontSize = 12.sp,
                            color = AppColors.TextMuted
                        )
                    }
                    BasicTextField(
                        value = choreDraft,
                        onValueChange = { choreDraft = it },
                        singleLine = true,
                        textStyle = LocalTextStyle.current.copy(fontSize = 12.sp, color = AppColors.TextPrimary),
                        cursorBrush = SolidColor(AppColors.Primary),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(
                            onDone = {
                                if (choreDraft.isNotBlank()) {
                                    val dl = deadlineOffsetMin?.let {
                                        System.currentTimeMillis() + it * NebulaOrbitMath.MINUTE_MS
                                    }
                                    onAddSatellite(choreDraft, dl)
                                    choreDraft = ""
                                }
                            }
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                val canAdd = choreDraft.isNotBlank()
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(if (canAdd) planet.hue.baseColor else AppColors.SubtleSurface)
                        .clickable(enabled = canAdd) {
                            val dl = deadlineOffsetMin?.let {
                                System.currentTimeMillis() + it * NebulaOrbitMath.MINUTE_MS
                            }
                            onAddSatellite(choreDraft, dl)
                            choreDraft = ""
                        }
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Add,
                        contentDescription = "添加卫星",
                        tint = if (canAdd) AppColors.OnPrimary else AppColors.TextMuted,
                        modifier = Modifier.size(15.dp)
                    )
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = "卫星截止：",
                    fontSize = 10.5.sp,
                    color = AppColors.TextMuted
                )
                listOf<Pair<Int?, String>>(
                    null to "随行星",
                    1 to "1分钟后",
                    15 to "15分钟后",
                    30 to "30分钟后"
                ).forEach { (mins, label) ->
                    val active = deadlineOffsetMin == mins
                    Surface(
                        color = if (active) AppColors.WarningSoft else AppColors.SubtleSurface.copy(alpha = 0.7f),
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, if (active) AppColors.Warning else AppColors.CardBorder),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { deadlineOffsetMin = mins }
                    ) {
                        Text(
                            text = label,
                            fontSize = 10.5.sp,
                            color = if (active) AppColors.Warning else AppColors.TextSecondary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                }
            }

            if (!planet.sample) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    SmallDetailButton(text = "顺延 30m", color = AppColors.Primary, modifier = Modifier.weight(1f)) {
                        onDelay30m()
                    }
                    SmallDetailButton(text = "AI 改期", color = AppColors.PrimaryAccent, modifier = Modifier.weight(1f)) {
                        onAiReschedule()
                    }
                    SmallDetailButton(
                        text = if (confirmCancel) "确认取消？" else "取消",
                        color = AppColors.NowRose,
                        modifier = Modifier.weight(1f)
                    ) {
                        if (!confirmCancel) confirmCancel = true else onCancelPlanet()
                    }
                }
            }
        }
    }
}

@Composable
fun AsteroidDetailSheet(
    asteroid: AsteroidItem,
    gaps: List<OrbitGap>,
    attachTargets: List<PlanetModel>,
    onClose: () -> Unit,
    onChangeCategory: (PlanetCategory) -> Unit,
    onChangeDuration: (Int) -> Unit,
    onComplete: () -> Unit,
    onAutoSchedule: () -> Unit,
    onAttachToPlanet: (String) -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier
) {
    val hue = CATEGORY_HUES[asteroid.category] ?: CATEGORY_HUES.getValue(PlanetCategory.OTHER)
    Surface(
        color = Color(0xEC0E152B),
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, hue.baseColor.copy(alpha = 0.5f)),
        shadowElevation = 14.dp,
        modifier = modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .padding(14.dp)
                .heightIn(max = 310.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(14.dp)
                        .rotate(45f)
                        .background(hue.baseColor)
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = asteroid.title,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "外围小行星 · 约 ${asteroid.estimatedMinutes ?: 30} 分钟",
                        fontSize = 11.5.sp,
                        color = AppColors.TextSecondary
                    )
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(26.dp)
                        .clip(CircleShape)
                        .background(AppColors.SubtleSurface)
                        .clickable(onClick = onClose)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "关闭",
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(14.dp)
                    )
                }
            }

            // Category picker
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                PlanetCategory.entries.forEach { cat ->
                    val catHue = CATEGORY_HUES.getValue(cat)
                    val active = asteroid.category == cat
                    Surface(
                        color = if (active) catHue.baseColor.copy(alpha = 0.22f) else AppColors.SubtleSurface.copy(alpha = 0.7f),
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, if (active) catHue.baseColor else AppColors.CardBorder),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { onChangeCategory(cat) }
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
                                    .background(catHue.baseColor)
                            )
                            Text(
                                text = cat.label,
                                fontSize = 11.sp,
                                color = if (active) AppColors.TextPrimary else AppColors.TextSecondary
                            )
                        }
                    }
                }
            }

            // Duration options
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(text = "预计耗时", fontSize = 11.5.sp, color = AppColors.TextSecondary)
                Spacer(modifier = Modifier.width(4.dp))
                listOf(15, 30, 45, 60).forEach { mins ->
                    val active = (asteroid.estimatedMinutes ?: 30) == mins
                    Surface(
                        color = if (active) AppColors.PrimarySoft else AppColors.SubtleSurface,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (active) AppColors.Primary else AppColors.CardBorder),
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onChangeDuration(mins) }
                    ) {
                        Text(
                            text = "${mins}m",
                            fontSize = 11.sp,
                            fontFamily = LocalAppAppearance.current.timeFontFamily,
                            color = if (active) AppColors.Primary else AppColors.TextSecondary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }
            }

            // Complete CTA
            Surface(
                color = Color(0x335CE1B8),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, AppColors.Success.copy(alpha = 0.65f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(onClick = onComplete)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                    modifier = Modifier.padding(vertical = 9.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = AppColors.Success,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "完成打卡（流星消散）",
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.Success
                    )
                }
            }

            // Convert / Schedule buttons
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = "转化 / 安排", fontSize = 11.5.sp, color = AppColors.TextSecondary)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    if (gaps.isNotEmpty()) {
                        SmallPillAction(text = "↗ 排入最近空档", color = AppColors.Success, onClick = onAutoSchedule)
                    }
                    attachTargets.forEach { p ->
                        SmallPillAction(text = "◎ 挂到「${p.title}」", color = AppColors.PrimaryAccent) {
                            onAttachToPlanet(p.key)
                        }
                    }
                }
                Text(
                    text = "提示：也可以直接按住星空中的小行星拖进 24 小时主轨道",
                    fontSize = 10.5.sp,
                    color = AppColors.TextMuted
                )
            }

            SmallDetailButton(text = "移除小行星", color = AppColors.NowRose, onClick = onRemove)
        }
    }
}

@Composable
private fun SmallPillAction(
    text: String,
    color: Color,
    onClick: () -> Unit
) {
    Surface(
        color = color.copy(alpha = 0.14f),
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f)),
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .clickable(onClick = onClick)
    ) {
        Text(
            text = text,
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium,
            color = color,
            maxLines = 1,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
        )
    }
}

@Composable
private fun SmallDetailButton(
    text: String,
    color: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Surface(
        color = color.copy(alpha = 0.14f),
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f)),
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 7.dp, horizontal = 10.dp)) {
            Text(
                text = text,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                color = color,
                maxLines = 1
            )
        }
    }
}
