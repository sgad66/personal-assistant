package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.MonitorRepoEvent
import com.personalassistant.mobile.model.MonitorSource
import com.personalassistant.mobile.model.MonitorSourceKind
import com.personalassistant.mobile.model.MonitorUpdateItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class MonitorFeedParserTest {

    @Test
    fun `parseGitHubRepoInput accepts owner repo and github urls and rejects invalid paths`() {
        val (name1, url1) = MonitorFeedParser.parseGitHubRepoInput("microsoft/vscode", MonitorRepoEvent.COMMITS)
        assertEquals("microsoft/vscode · 提交", name1)
        assertEquals("https://api.github.com/repos/microsoft/vscode/commits?per_page=5", url1)

        val (name2, url2) = MonitorFeedParser.parseGitHubRepoInput("https://github.com/kotlin/kotlinx.coroutines.git/", MonitorRepoEvent.PULLS)
        assertEquals("kotlin/kotlinx.coroutines · PR", name2)
        assertEquals("https://api.github.com/repos/kotlin/kotlinx.coroutines/pulls?state=open&per_page=20", url2)

        assertThrows(IllegalArgumentException::class.java) {
            MonitorFeedParser.parseGitHubRepoInput("../secret", MonitorRepoEvent.COMMITS)
        }
        assertThrows(IllegalArgumentException::class.java) {
            MonitorFeedParser.parseGitHubRepoInput("onlyone", MonitorRepoEvent.RELEASES)
        }
    }

    @Test
    fun `validatePublicHttpUrl upgrades feed scheme and blocks private or local urls`() {
        assertEquals(
            "https://example.org/rss.xml",
            MonitorFeedParser.validatePublicHttpUrl("feed://example.org/rss.xml")
        )

        val rejected = listOf(
            "http://localhost:8080/feed",
            "http://127.0.0.1/feed",
            "http://192.168.1.10/rss",
            "http://10.0.0.5/rss",
            "file:///etc/passwd",
            "ftp://example.org/file"
        )
        for (url in rejected) {
            assertThrows("Expected rejection for $url", IllegalArgumentException::class.java) {
                MonitorFeedParser.validatePublicHttpUrl(url)
            }
        }

        assertThrows(IllegalArgumentException::class.java) {
            MonitorFeedParser.validatePublicHttpUrl("https://mp.weixin.qq.com/s/abc123", rejectWechatArticle = true)
        }
    }

    @Test
    fun `parseGitHubEntries parses commits releases open pulls and excludes PRs from issues`() {
        val commitsJson = """
            [
              {"sha":"c1","html_url":"https://github.com/a/b/commit/c1","commit":{"message":"feat: add monitor\n\ndetails here","committer":{"date":"2026-12-14T10:00:00Z"}}}
            ]
        """.trimIndent()
        val commits = MonitorFeedParser.parseGitHubEntries(commitsJson, MonitorRepoEvent.COMMITS)
        assertEquals(1, commits.size)
        assertEquals("feat: add monitor", commits[0].title)
        assertEquals("details here", commits[0].summary)

        val pullsJson = """
            [
              {"id":1,"number":42,"title":"Open PR","state":"open","html_url":"https://github.com/a/b/pull/42","updated_at":"2026-12-14T11:00:00Z"},
              {"id":2,"number":43,"title":"Closed PR","state":"closed","html_url":"https://github.com/a/b/pull/43","updated_at":"2026-12-14T09:00:00Z"}
            ]
        """.trimIndent()
        val pulls = MonitorFeedParser.parseGitHubEntries(pullsJson, MonitorRepoEvent.PULLS)
        assertEquals(1, pulls.size)
        assertEquals("#42 Open PR", pulls[0].title)

        val issuesJson = """
            [
              {"id":10,"number":7,"title":"Real Issue","html_url":"https://github.com/a/b/issues/7","created_at":"2026-12-14T08:00:00Z"},
              {"id":11,"number":8,"title":"Actually PR","html_url":"https://github.com/a/b/pull/8","pull_request":{"url":"x"}}
            ]
        """.trimIndent()
        val issues = MonitorFeedParser.parseGitHubEntries(issuesJson, MonitorRepoEvent.ISSUES)
        assertEquals(1, issues.size)
        assertEquals("#7 Real Issue", issues[0].title)
    }

    @Test
    fun `parseFeedEntries handles RSS Atom and JSON feeds`() {
        val rss = """
            <rss><channel>
              <item>
                <title><![CDATA[北邮教务通知 &amp; 安排]]></title>
                <link>https://example.org/notice/1</link>
                <guid>guid-1</guid>
                <description><![CDATA[<p>请按时提交 <b>实验报告</b>。</p>]]></description>
                <pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate>
              </item>
            </channel></rss>
        """.trimIndent()
        val rssItems = MonitorFeedParser.parseFeedEntries(rss)
        assertEquals(1, rssItems.size)
        assertEquals("北邮教务通知 & 安排", rssItems[0].title)
        assertEquals("https://example.org/notice/1", rssItems[0].link)
        assertEquals("请按时提交 实验报告 。", rssItems[0].summary)
        assertTrue(rssItems[0].publishedAt > 0L)

        val atom = """
            <feed>
              <entry>
                <id>tag:atom:1</id>
                <title>Atom Release</title>
                <link rel="self" href="https://example.org/atom.xml"/>
                <link rel="alternate" href="https://example.org/posts/1"/>
                <updated>2026-12-14T12:00:00Z</updated>
              </entry>
            </feed>
        """.trimIndent()
        val atomItems = MonitorFeedParser.parseFeedEntries(atom)
        assertEquals(1, atomItems.size)
        assertEquals("https://example.org/posts/1", atomItems[0].link)

        val jsonFeed = """
            {"items":[{"id":"j1","title":"JSON Entry","url":"https://example.org/j1","summary":"Hello","date_published":"2026-12-14T12:30:00Z"}]}
        """.trimIndent()
        val jsonItems = MonitorFeedParser.parseFeedEntries(jsonFeed)
        assertEquals(1, jsonItems.size)
        assertEquals("JSON Entry", jsonItems[0].title)
    }

    @Test
    fun `webpage snapshot ignores script and style noise and detects body text changes`() {
        val html1 = """
            <html><head><title>学院公告</title><style>.a{color:red}</style></head>
            <body><script>var token = 111;</script><h1>期末考试安排</h1><p>12月20日提交</p></body></html>
        """.trimIndent()
        val htmlSameTextDifferentScript = """
            <html><head><title>学院公告</title><style>.a{color:blue}</style></head>
            <body><script>var token = 999;</script><h1>期末考试安排</h1><p>12月20日提交</p></body></html>
        """.trimIndent()
        val htmlChanged = """
            <html><head><title>学院公告</title></head>
            <body><h1>期末考试安排</h1><p>12月22日提交（已延期）</p></body></html>
        """.trimIndent()

        val snap1 = MonitorFeedParser.extractWebpageSnapshot(html1, "https://example.org/notice")
        val snap2 = MonitorFeedParser.extractWebpageSnapshot(htmlSameTextDifferentScript, "https://example.org/notice")
        val snap3 = MonitorFeedParser.extractWebpageSnapshot(htmlChanged, "https://example.org/notice")

        assertEquals(snap1.contentHash, snap2.contentHash)
        assertNotEquals(snap1.contentHash, snap3.contentHash)

        val initialSrc = MonitorSource(
            id = "w1",
            kind = MonitorSourceKind.WEBPAGE,
            name = "学院公告",
            url = "https://example.org/notice"
        )
        val (afterBase, new0) = MonitorFeedParser.applyWebpageCheckResult(initialSrc, snap1, 1000L)
        assertEquals(0, new0)
        assertEquals(1, afterBase.updates.size)
        assertTrue(afterBase.updates[0].title.startsWith("已建立基线"))

        val (afterSame, newSame) = MonitorFeedParser.applyWebpageCheckResult(afterBase, snap2, 2000L)
        assertEquals(0, newSame)
        assertEquals(0, afterSame.unreadCount)

        val (afterChange, newChange) = MonitorFeedParser.applyWebpageCheckResult(afterSame, snap3, 3000L)
        assertEquals(1, newChange)
        assertEquals(1, afterChange.unreadCount)
        assertEquals(1, afterChange.received)
        assertTrue(afterChange.updates[0].title.startsWith("页面内容更新"))
    }

    @Test
    fun `applyFeedCheckResult filters keywords keeps latest commit and preserves PR read status`() {
        val rssSource = MonitorSource(
            id = "r1",
            kind = MonitorSourceKind.RSS,
            name = "Test Feed",
            url = "https://example.org/rss.xml",
            keywords = listOf("奖学金", "考试")
        )
        val fetched1 = listOf(
            MonitorUpdateItem("u1", "关于奖学金评选的通知", "https://example.org/1"),
            MonitorUpdateItem("u2", "食堂菜单更新", "https://example.org/2")
        )
        val (synced1, count1) = MonitorFeedParser.applyFeedCheckResult(rssSource, fetched1, 1000L)
        assertEquals(0, count1) // initial baseline
        assertEquals(1, synced1.updates.size)
        assertEquals("u1", synced1.updates[0].id)

        val fetched2 = listOf(
            MonitorUpdateItem("u3", "期末考试日程表", "https://example.org/3"),
            MonitorUpdateItem("u1", "关于奖学金评选的通知", "https://example.org/1")
        )
        val (synced2, count2) = MonitorFeedParser.applyFeedCheckResult(synced1, fetched2, 2000L)
        assertEquals(1, count2)
        assertEquals(1, synced2.unreadCount)
        assertEquals(2, synced2.updates.size)

        val prSource = MonitorSource(
            id = "g1",
            kind = MonitorSourceKind.GITHUB,
            name = "org/repo · PR",
            url = "https://api.github.com/repos/org/repo/pulls?state=open&per_page=20",
            repoEvent = MonitorRepoEvent.PULLS,
            updates = listOf(MonitorUpdateItem("pr1", "#1 Fix", "https://github.com/org/repo/pull/1", read = true)),
            seenIds = listOf("pr1"),
            lastSyncAt = 1000L
        )
        val fetchedPr = listOf(
            MonitorUpdateItem("pr1", "#1 Fix", "https://github.com/org/repo/pull/1"),
            MonitorUpdateItem("pr2", "#2 Feature", "https://github.com/org/repo/pull/2")
        )
        val (syncedPr, countPr) = MonitorFeedParser.applyFeedCheckResult(prSource, fetchedPr, 2000L)
        assertEquals(1, countPr)
        assertTrue(syncedPr.updates.first { it.id == "pr1" }.read)
        assertFalse(syncedPr.updates.first { it.id == "pr2" }.read)
    }

    @Test
    fun `parseDesktopMonitorSnapshot parses desktop view payload`() {
        val payload = """
            {
              "station": {"intervalMinutes": 60, "notification": "station"},
              "feeds": [
                {
                  "id": "f1",
                  "name": "microsoft/vscode · 版本发布",
                  "url": "https://api.github.com/repos/microsoft/vscode/releases",
                  "repoEvent": "releases",
                  "keywords": [],
                  "received": 2,
                  "lastSyncAt": 1700000000000,
                  "updates": [{"title": "v1.99", "link": "https://github.com/microsoft/vscode/releases/1", "time": 1700000000000}]
                }
              ],
              "wechatAccounts": [
                {
                  "id": "weread:bupt",
                  "name": "北京邮电大学",
                  "article": {"ok": true, "title": "校园最新通知", "link": "https://mp.weixin.qq.com/s/abc", "time": 1700000000000}
                }
              ],
              "email": {"account": "user@example.com", "updates": [{"subject": "课程通知", "sender": "老师", "time": 1700000000000, "digest": {"category": "通知", "summary": "周五提交"}}]},
              "websites": [{"id": "w1", "name": "北邮门户", "url": "https://example.org", "recentTitles": ["选课通知"]}],
              "plugins": [{"id": "p1", "name": "自定义插件", "version": "1.0.0", "enabled": true, "items": [{"id": "i1", "title": "条目 1", "link": "https://example.org/1", "time": 1700000000000}]}]
            }
        """.trimIndent()

        val snap = MonitorFeedParser.parseDesktopMonitorSnapshot(payload, 5000L)
        assertEquals("每 1 小时 · 仅站内更新", snap.stationSummary)
        assertEquals(1, snap.feeds.size)
        assertEquals(1, snap.wechatAccounts.size)
        assertEquals("校园最新通知", snap.wechatAccounts[0].articleTitle)
        assertEquals("user@example.com", snap.emailAccount)
        assertEquals(1, snap.emailUpdates.size)
        assertEquals("通知", snap.emailUpdates[0].digestCategory)
        assertEquals(1, snap.websites.size)
        assertEquals(1, snap.plugins.size)
    }
}
