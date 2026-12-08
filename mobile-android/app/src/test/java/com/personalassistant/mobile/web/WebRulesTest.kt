package com.personalassistant.mobile.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WebRulesTest {

    @Test
    fun ssrfGuardBlocksPrivateAndUnsafeUrls() {
        assertTrue(WebRules.isSafeFetchUrl("https://www.bilibili.com/"))
        assertFalse(WebRules.isSafeFetchUrl("http://127.0.0.1:8080/api"))
        assertFalse(WebRules.isSafeFetchUrl("http://localhost:38517/snapshot"))
        assertFalse(WebRules.isSafeFetchUrl("http://192.168.1.1/admin"))
        assertFalse(WebRules.isSafeFetchUrl("http://169.254.169.254/latest"))
        assertFalse(WebRules.isSafeFetchUrl("file:///etc/passwd"))
        assertFalse(WebRules.isSafeFetchUrl("javascript:alert(1)"))
    }

    @Test
    fun openWebIntentDetectsSitesAndDirectUrls() {
        val bili = WebRules.detectOpenWebIntent("帮我打开 B 站")
        assertNotNull(bili)
        assertEquals("https://www.bilibili.com/", bili?.url)

        val direct = WebRules.detectOpenWebIntent("访问 https://github.com/trending")
        assertNotNull(direct)
        assertEquals("https://github.com/trending", direct?.url)

        val searchOpen = WebRules.detectOpenWebIntent("打开网页搜索 金铲铲 S19 史密奇")
        assertNotNull(searchOpen)
        assertTrue(searchOpen!!.url.contains("cn.bing.com/search?q="))

        assertNull(WebRules.detectOpenWebIntent("明天上午九点开产品评审会"))
    }

    @Test
    fun searchTriggerMatchesGameAndLiveQueriesButSkipsSchedules() {
        val (shouldGame, queryGame) = WebRules.shouldTriggerWebSearch("《金铲铲之战》S19 史密奇的解锁条件是什么？")
        assertTrue(shouldGame)
        assertTrue(queryGame.contains("史密奇"))

        val (shouldExplicit, queryExplicit) = WebRules.shouldTriggerWebSearch("联网搜一下今天上海天气")
        assertTrue(shouldExplicit)
        assertEquals("今天上海天气", queryExplicit)

        val (shouldSchedule, _) = WebRules.shouldTriggerWebSearch("提醒我明天上午十点开会")
        assertFalse(shouldSchedule)
    }

    @Test
    fun parsersExtractBingDuckDuckGoAndReadableText() {
        val bing = WebRules.parseBingHtml(
            """
            <ol id="b_results">
              <li class="b_algo">
                <h2><a href="https://jcc.qq.com/guide">S19 攻略站 &amp; 资料</a></h2>
                <div class="b_caption"><p>最新解锁条件说明。</p></div>
              </li>
            </ol>
            """.trimIndent()
        )
        assertEquals(1, bing.size)
        assertEquals("S19 攻略站 & 资料", bing[0].title)
        assertEquals("https://jcc.qq.com/guide", bing[0].url)

        val (title, text) = WebRules.extractReadableHtmlText(
            "<html><head><title>Wiki 页面</title><script>bad()</script></head><body><p>正文核心数据</p></body></html>"
        )
        assertEquals("Wiki 页面", title)
        assertTrue(text.contains("正文核心数据"))
        assertFalse(text.contains("bad()"))
    }
}
