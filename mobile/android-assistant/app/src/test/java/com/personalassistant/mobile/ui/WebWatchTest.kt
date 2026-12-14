package com.personalassistant.mobile.ui
import org.junit.Assert.*
import org.junit.Test

class WebWatchTest {
    @Test fun ignoresScriptChangesButDetectsTextChanges() {
        val html = "<title>通知</title><script>1</script><p>上午</p>"
        val site = siteSummary(html, "site")
        assertEquals(site, siteSummary(html.replace("1","2"), "site"))
        assertNotEquals(site.hash, siteSummary(html.replace("上午","下午"), "site").hash)
    }
}
