package com.personalassistant.mobile.capture

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class CaptureContentClassifierTest {
    private fun cal(year: Int, month: Int, day: Int, hour: Int, minute: Int = 0): Long {
        return Calendar.getInstance().apply {
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    @Test
    fun classifiesWechatMeetingNoticeAsSchedule() {
        val now = cal(2026, 12, 7, 10, 0)
        val res = CaptureContentClassifier.classify(
            "微信群通知：明天下午3点产品研发对齐会，地点3号会议室",
            emptyList(),
            now
        )
        assertEquals(CaptureCategory.SCHEDULE, res.category)
        assertNotNull(res.schedule)
    }

    @Test
    fun classifiesHighSpeedRailTicketAsSchedule() {
        val now = cal(2026, 12, 7, 9, 0)
        val res = CaptureContentClassifier.classify(
            "明天 14:25 G1234 北京南站→上海虹桥站 检票口12A",
            emptyList(),
            now
        )
        assertEquals(CaptureCategory.SCHEDULE, res.category)
        assertTrue(res.schedule?.isTicket == true)
    }

    @Test
    fun classifiesXiaohongshuGuideIntoFocusCloud() {
        val now = cal(2026, 12, 7, 10, 0)
        val res = CaptureContentClassifier.classify(
            "小红书 《英雄联盟》贾克斯上单对线攻略：一级学E抢线，六级卡被动三环换血",
            emptyList(),
            now
        )
        assertEquals(CaptureCategory.GUIDE_FOCUS, res.category)
        assertNotNull(res.knowledge)
        assertEquals("小红书攻略", res.knowledge?.sourceTag)
        assertTrue(res.knowledge!!.keywords.any { it.contains("英雄联盟") })
    }
}
