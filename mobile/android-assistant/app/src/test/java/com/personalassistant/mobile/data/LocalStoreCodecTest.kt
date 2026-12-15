package com.personalassistant.mobile.data

import com.personalassistant.mobile.model.AppFontPreset
import com.personalassistant.mobile.model.AppFontScale
import com.personalassistant.mobile.model.LocalDataSummary
import com.personalassistant.mobile.model.MonitorRepoEvent
import com.personalassistant.mobile.model.MonitorSource
import com.personalassistant.mobile.model.MonitorSourceKind
import com.personalassistant.mobile.model.MonitorUpdateItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalStoreCodecTest {

    @Test
    fun `first launch raw null seeds sample data with nebulaSeeded true`() {
        val state = LocalStoreCodec.decodeOrSeedState(raw = null, nowMs = 1_700_000_000_000L)
        assertTrue(state.events.isNotEmpty())
        assertTrue(state.todos.isNotEmpty())
        assertTrue(state.goals.isNotEmpty())
        assertTrue(state.satellites.isNotEmpty())
        assertTrue(state.asteroids.isNotEmpty())
        assertTrue(state.nebulaSeeded)
    }

    @Test
    fun `emptyClearedState stays completely empty after round-trip encode and decode`() {
        val cleared = LocalStoreCodec.emptyClearedState()
        val encoded = LocalStoreCodec.encodeState(cleared)
        val decoded = LocalStoreCodec.decodeOrSeedState(encoded, nowMs = 1_700_000_000_000L)

        assertTrue(decoded.events.isEmpty())
        assertTrue(decoded.todos.isEmpty())
        assertTrue(decoded.goals.isEmpty())
        assertTrue(decoded.satellites.isEmpty())
        assertTrue(decoded.asteroids.isEmpty())
        assertTrue(decoded.categoryOverrides.isEmpty())
        assertTrue(decoded.wanMessages.isEmpty())
        assertEquals("", decoded.pairCode)
        assertFalse(decoded.wanAutoConnect)
        assertTrue(decoded.nebulaSeeded)
    }

    @Test
    fun `font preset and scale storage keys round-trip and fallback cleanly`() {
        for (preset in AppFontPreset.entries) {
            assertEquals(preset, AppFontPreset.fromStorageKey(preset.storageKey))
            assertEquals(preset, AppFontPreset.fromStorageKey(preset.name.lowercase()))
        }
        assertEquals(AppFontPreset.DEFAULT, AppFontPreset.fromStorageKey(null))
        assertEquals(AppFontPreset.DEFAULT, AppFontPreset.fromStorageKey("unknown_preset"))

        for (scale in AppFontScale.entries) {
            assertEquals(scale, AppFontScale.fromStorageKey(scale.storageKey))
            assertEquals(scale, AppFontScale.fromStorageKey(scale.name.lowercase()))
        }
        assertEquals(AppFontScale.STANDARD, AppFontScale.fromStorageKey(null))
        assertEquals(AppFontScale.STANDARD, AppFontScale.fromStorageKey("invalid_scale"))
    }

    @Test
    fun `LocalDataSummary tracks counts hasAnyData and formatParts accurately`() {
        val empty = LocalDataSummary(0, 0, 0, 0, 0, 0, 0, hasPairCode = false, categoryOverrideCount = 0)
        assertFalse(empty.hasAnyData)
        assertTrue(empty.formatParts().isEmpty())

        val pairOnly = empty.copy(hasPairCode = true)
        assertTrue(pairOnly.hasAnyData)
        assertEquals(listOf("电脑配对配置"), pairOnly.formatParts())

        val rich = LocalDataSummary(3, 2, 1, 4, 2, 1, 5, hasPairCode = true, categoryOverrideCount = 1)
        assertTrue(rich.hasAnyData)
        assertEquals(18, rich.totalRecordCount)
        assertEquals(
            listOf("日程 3 条", "待办 2 条", "目标 1 个", "卫星 4 颗", "小行星 2 颗", "监控源 1 个", "电脑消息 5 条", "电脑配对配置"),
            rich.formatParts()
        )
    }

    @Test
    fun `monitor sources encode and decode round-trip and tolerate corrupt json`() {
        val sources = listOf(
            MonitorSource(
                id = "mon_1",
                kind = MonitorSourceKind.GITHUB,
                name = "microsoft/vscode · 发布",
                url = "https://api.github.com/repos/microsoft/vscode/releases?per_page=10",
                repoEvent = MonitorRepoEvent.RELEASES,
                keywords = listOf("1.99"),
                updates = listOf(MonitorUpdateItem("rel_1", "v1.99.0", "https://github.com/microsoft/vscode/releases/1", "notes", 123456L)),
                seenIds = listOf("rel_1"),
                received = 1,
                lastSyncAt = 123456L,
                unreadCount = 1
            )
        )
        val encoded = LocalStoreCodec.encodeMonitorSources(sources)
        val decoded = LocalStoreCodec.decodeMonitorSources(encoded)
        assertEquals(sources, decoded)

        assertTrue(LocalStoreCodec.decodeMonitorSources(null).isEmpty())
        assertTrue(LocalStoreCodec.decodeMonitorSources("{not-json").isEmpty())
    }
}
