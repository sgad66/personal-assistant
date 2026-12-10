package com.personalassistant.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class PastelColorsTest {
    @Test
    fun matchesTypeScriptFnv1aIndices() {
        assertEquals(0, PastelColors.indexOf("evt-1"))
        assertEquals(5, PastelColors.indexOf("seed-0"))
        assertEquals(0, PastelColors.indexOf("seed-1"))
        assertEquals(1, PastelColors.indexOf("seed-2"))
        assertEquals(2, PastelColors.indexOf("seed-3"))
        assertEquals(1, PastelColors.indexOf("seed-4"))
        assertEquals(2, PastelColors.indexOf("seed-5"))
        assertEquals(2, PastelColors.indexOf("项目周会"))
    }
}
