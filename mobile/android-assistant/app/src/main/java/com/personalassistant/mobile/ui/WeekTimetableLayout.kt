package com.personalassistant.mobile.ui

import com.personalassistant.mobile.model.ScheduleItem
import kotlin.math.max

data class PositionedBlock(
    val event: ScheduleItem,
    val startMinuteClamped: Int,
    val endMinuteClamped: Int,
    val laneIndex: Int,
    val laneCount: Int
)

object WeekTimetableLayout {
    const val START_HOUR = 0
    const val END_HOUR = 24
    const val HOUR_HEIGHT_DP = 56
    const val MIN_BLOCK_HEIGHT_DP = 46

    fun minuteToOffsetDp(minuteOfDay: Int): Float {
        val startMin = START_HOUR * 60
        val endMin = END_HOUR * 60
        val clamped = minuteOfDay.coerceIn(startMin, endMin)
        return ((clamped - startMin) / 60f) * HOUR_HEIGHT_DP
    }

    fun centeredScrollYDp(minuteOfDay: Int, viewportHeightDp: Float): Float {
        val totalHeightDp = (END_HOUR - START_HOUR) * HOUR_HEIGHT_DP.toFloat()
        val maxScroll = (totalHeightDp - viewportHeightDp).coerceAtLeast(0f)
        return (minuteToOffsetDp(minuteOfDay) - viewportHeightDp / 2f).coerceIn(0f, maxScroll)
    }

    fun centeredScrollXDp(
        colIndex: Int,
        colWidthDp: Float,
        viewportWidthDp: Float,
        colCount: Int = 7
    ): Float {
        val totalWidthDp = colCount * colWidthDp
        val maxScroll = (totalWidthDp - viewportWidthDp).coerceAtLeast(0f)
        val safeCol = colIndex.coerceIn(0, (colCount - 1).coerceAtLeast(0))
        val colCenter = safeCol * colWidthDp + colWidthDp / 2f
        return (colCenter - viewportWidthDp / 2f).coerceIn(0f, maxScroll)
    }

    fun layoutDayBlocks(events: List<ScheduleItem>): List<PositionedBlock> {
        if (events.isEmpty()) return emptyList()
        val sorted = events.sortedWith(compareBy({ it.startMinute }, { it.endMinute }))
        val minBound = START_HOUR * 60
        val maxBound = END_HOUR * 60

        val clusters = mutableListOf<MutableList<ScheduleItem>>()
        var currentCluster = mutableListOf<ScheduleItem>()
        var clusterEnd = -1
        for (evt in sorted) {
            val s = evt.startMinute.coerceIn(minBound, maxBound - 15)
            val e = max(s + 30, evt.endMinute).coerceAtMost(maxBound)
            if (currentCluster.isEmpty() || s < clusterEnd) {
                currentCluster.add(evt)
                clusterEnd = max(clusterEnd, e)
            } else {
                clusters.add(currentCluster)
                currentCluster = mutableListOf(evt)
                clusterEnd = e
            }
        }
        if (currentCluster.isNotEmpty()) clusters.add(currentCluster)

        val result = mutableListOf<PositionedBlock>()
        for (cluster in clusters) {
            val laneEnds = mutableListOf<Int>()
            val assigned = mutableListOf<Triple<ScheduleItem, Int, Pair<Int, Int>>>()
            for (evt in cluster) {
                val s = evt.startMinute.coerceIn(minBound, maxBound - 15)
                val e = max(s + 30, evt.endMinute).coerceAtMost(maxBound)
                var lane = laneEnds.indexOfFirst { it <= s }
                if (lane < 0) {
                    lane = laneEnds.size
                    laneEnds.add(e)
                } else {
                    laneEnds[lane] = e
                }
                assigned.add(Triple(evt, lane, s to e))
            }
            val totalLanes = max(1, laneEnds.size)
            for ((evt, lane, range) in assigned) {
                result.add(
                    PositionedBlock(
                        event = evt,
                        startMinuteClamped = range.first,
                        endMinuteClamped = range.second,
                        laneIndex = lane,
                        laneCount = totalLanes
                    )
                )
            }
        }
        return result
    }
}
