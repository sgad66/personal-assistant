package com.personalassistant.mobile.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.model.GoalItem
import com.personalassistant.mobile.model.GoalMilestone
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.viewmodel.MainUiState

@Composable
fun GoalsScreen(
    state: MainUiState,
    onToggleMilestone: (goalId: String, milestoneId: String) -> Unit,
    modifier: Modifier = Modifier
) {
    val collapsedMap = remember { mutableStateMapOf<String, Boolean>() }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 92.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "goals-header") {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "目标推进",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary
                )
                val totalNodes = state.goals.sumOf { it.milestones.size }
                val doneNodes = state.goals.sumOf { it.doneCount }
                Text(
                    text = "推进中 ${state.goals.size} 个目标 · 已完成阶段节点 $doneNodes/$totalNodes",
                    fontSize = 12.5.sp,
                    color = AppColors.TextSecondary
                )
            }
        }

        if (state.goals.isEmpty()) {
            item(key = "goals-empty") {
                Surface(
                    color = AppColors.CardSurface,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            text = "暂无长期目标",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary
                        )
                        Text(
                            text = "点右下角「一句话安排」输入「新目标：…」，或在星云日程页连接电脑同步桌面端目标。",
                            fontSize = 12.5.sp,
                            lineHeight = 18.sp,
                            color = AppColors.TextSecondary
                        )
                    }
                }
            }
        } else {
            items(state.goals, key = { it.id }) { goal ->
                val collapsed = collapsedMap[goal.id] ?: false
                GoalCard(
                    goal = goal,
                    collapsed = collapsed,
                    highlighted = state.highlightedId == goal.id,
                    onToggleCollapse = { collapsedMap[goal.id] = !collapsed },
                    onToggleMilestone = { milestoneId -> onToggleMilestone(goal.id, milestoneId) }
                )
            }
        }
    }
}

@Composable
private fun GoalCard(
    goal: GoalItem,
    collapsed: Boolean,
    highlighted: Boolean,
    onToggleCollapse: () -> Unit,
    onToggleMilestone: (String) -> Unit
) {
    val animatedProgress by animateFloatAsState(
        targetValue = (goal.progressPercent / 100f).coerceIn(0f, 1f),
        animationSpec = tween(durationMillis = 360),
        label = "goal-progress"
    )
    val borderColor by animateColorAsState(
        targetValue = if (highlighted) AppColors.Primary else AppColors.CardBorder,
        animationSpec = tween(300),
        label = "goal-border"
    )

    Surface(
        color = AppColors.CardSurface,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, borderColor),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggleCollapse),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Surface(color = AppColors.PrimarySoft, shape = RoundedCornerShape(999.dp)) {
                            Text(
                                text = goal.categoryLabel,
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Medium,
                                color = AppColors.Primary,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                            )
                        }
                        Text(
                            text = goal.cycleLabel,
                            fontSize = 11.5.sp,
                            color = AppColors.TextSecondary
                        )
                    }
                    Text(
                        text = goal.title,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary
                    )
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = "${goal.progressPercent}%",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (goal.progressPercent >= 100) AppColors.Success else AppColors.Primary
                    )
                    Icon(
                        imageVector = if (collapsed) Icons.Rounded.KeyboardArrowDown else Icons.Rounded.KeyboardArrowUp,
                        contentDescription = null,
                        tint = AppColors.TextMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(AppColors.SubtleSurface)
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(animatedProgress)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(999.dp))
                        .background(if (goal.progressPercent >= 100) AppColors.Success else AppColors.Primary)
                )
            }

            AnimatedVisibility(
                visible = !collapsed,
                enter = expandVertically(tween(200)),
                exit = shrinkVertically(tween(180))
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    goal.milestones.forEach { milestone ->
                        MilestoneRow(
                            milestone = milestone,
                            onClick = { onToggleMilestone(milestone.id) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MilestoneRow(
    milestone: GoalMilestone,
    onClick: () -> Unit
) {
    val scale by animateFloatAsState(
        targetValue = if (milestone.done) 1f else 0.96f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
        label = "milestone-scale"
    )

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 6.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .scale(scale)
                .size(18.dp)
                .clip(RoundedCornerShape(5.dp))
                .background(if (milestone.done) AppColors.Success else Color.Transparent)
                .border(
                    width = 1.5.dp,
                    color = if (milestone.done) AppColors.Success else AppColors.TextMuted,
                    shape = RoundedCornerShape(5.dp)
                )
        ) {
            if (milestone.done) {
                Icon(
                    imageVector = Icons.Rounded.Check,
                    contentDescription = null,
                    tint = AppColors.OnPrimary,
                    modifier = Modifier.size(12.dp)
                )
            }
        }

        Spacer(modifier = Modifier.width(10.dp))

        Text(
            text = milestone.title,
            fontSize = 13.sp,
            color = if (milestone.done) AppColors.TextMuted else AppColors.TextPrimary,
            textDecoration = if (milestone.done) TextDecoration.LineThrough else TextDecoration.None,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
        )
    }
}
