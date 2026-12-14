package com.personalassistant.mobile.ui
import org.junit.Assert.*
import org.junit.Test

class AppearanceTest {
    @Test fun boardOrderKeepsEveryKnownModuleExactlyOnce() {
        assertEquals(listOf("feed","cloud","notes","calendar"), moduleOrder("feed,other,cloud,feed"))
        assertEquals(modules.keys.toList(), moduleOrder(""))
    }
}
