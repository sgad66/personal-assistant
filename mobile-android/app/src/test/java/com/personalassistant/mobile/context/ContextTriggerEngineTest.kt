package com.personalassistant.mobile.context

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class ContextTriggerEngineTest {
    private fun cal(year: Int, month: Int, day: Int, hour: Int, minute: Int = 0): Long {
        return Calendar.getInstance().apply {
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    @Test
    fun parsesLocationLeaveAndEveningHomeWifiTriggers() {
        val now = cal(2026, 4, 15, 10, 0)
        val leave = ContextTriggerParser.parse("我离开公司的时候提醒我拿快递", now)
        assertNotNull(leave)
        assertEquals(ContextTriggerKind.PLACE_LEAVE, leave!!.kind)
        assertEquals("公司", leave.placeLabel)
        assertTrue(leave.reminderText.contains("拿快递"))

        val homeWifi = ContextTriggerParser.parse("我晚上到家连上 Wi-Fi 后提醒我给家里打电话", now)
        assertNotNull(homeWifi)
        assertEquals(ContextTriggerKind.WIFI_CONNECT, homeWifi!!.kind)
        assertEquals("家", homeWifi.placeLabel)
        assertTrue(homeWifi.eveningOnly)
    }

    @Test
    fun evaluatesLocationExitHysteresisAndWifiEveningWindow() {
        val morning = cal(2026, 4, 15, 9, 0)
        val evening = cal(2026, 4, 15, 20, 30)
        val office = PlaceAnchor(label = "公司", latitude = 31.2304, longitude = 121.4737, radiusMeters = 180f)
        val home = PlaceAnchor(label = "家", wifiSsid = "Home_5G")

        val leaveTrigger = ContextTriggerParser.parse("我离开公司的时候提醒我拿快递", morning)!!
        val wifiTrigger = ContextTriggerParser.parse("我晚上到家连上 Wi-Fi 后提醒我给家里打电话", morning)!!

        // Enter inside office geofence first
        val (insideOffice, fired1) = ContextTriggerEvaluator.evaluateLocationTransition(
            listOf(leaveTrigger),
            listOf(office),
            emptyMap(),
            31.2304,
            121.4737,
            evening
        )
        assertEquals(true, insideOffice["公司"])
        assertEquals(0, fired1.size)

        // Move ~350m away -> outside exit hysteresis -> PLACE_LEAVE fires!
        val (afterLeave, fired2) = ContextTriggerEvaluator.evaluateLocationTransition(
            listOf(leaveTrigger),
            listOf(office),
            insideOffice,
            31.2336,
            121.4737,
            evening
        )
        assertEquals(false, afterLeave["公司"])
        assertEquals(1, fired2.size)

        // Connecting to Home_5G in the morning must NOT fire eveningOnly trigger; evening DOES fire!
        assertEquals(
            0,
            ContextTriggerEvaluator.evaluateWifiChange(listOf(wifiTrigger), listOf(home), null, "\"Home_5G\"", morning).size
        )
        assertEquals(
            1,
            ContextTriggerEvaluator.evaluateWifiChange(listOf(wifiTrigger), listOf(home), null, "\"Home_5G\"", evening).size
        )
    }
}
