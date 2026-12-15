package com.personalassistant.mobile.model

import kotlinx.serialization.Serializable

@Serializable
enum class MonitorSourceKind(val label: String) {
    GITHUB("GitHub"),
    RSS("RSS 订阅"),
    WEBPAGE("网页变化")
}

@Serializable
enum class MonitorRepoEvent(val apiSegment: String, val label: String) {
    COMMITS("commits", "提交"),
    RELEASES("releases", "版本发布"),
    PULLS("pulls", "PR"),
    ISSUES("issues", "Issue")
}

@Serializable
data class MonitorUpdateItem(
    val id: String,
    val title: String,
    val link: String = "",
    val summary: String = "",
    val publishedAt: Long = 0L,
    val read: Boolean = false
)

@Serializable
data class MonitorSource(
    val id: String,
    val kind: MonitorSourceKind,
    val name: String,
    val url: String,
    val repoEvent: MonitorRepoEvent? = null,
    val keywords: List<String> = emptyList(),
    val updates: List<MonitorUpdateItem> = emptyList(),
    val seenIds: List<String> = emptyList(),
    val lastContentHash: String? = null,
    val lastExcerpt: String? = null,
    val received: Int = 0,
    val lastSyncAt: Long? = null,
    val lastError: String? = null,
    val unreadCount: Int = 0
)

enum class MonitorFilterSection(val label: String) {
    ALL("全部"),
    GITHUB("GitHub"),
    RSS("RSS 订阅"),
    WEBPAGE("网页"),
    DESKTOP("电脑监控")
}

data class DesktopMonitorFeed(
    val id: String,
    val name: String,
    val url: String,
    val repoEvent: String?,
    val keywords: List<String>,
    val received: Int,
    val lastSyncAt: Long?,
    val lastError: String?,
    val updates: List<MonitorUpdateItem>
)

data class DesktopWechatAccount(
    val id: String,
    val name: String,
    val alias: String?,
    val articleTitle: String?,
    val articleLink: String?,
    val articleTime: Long?,
    val directoryTime: Long?
)

data class DesktopEmailUpdate(
    val subject: String,
    val sender: String,
    val time: Long,
    val digestCategory: String?,
    val digestSummary: String?
)

data class DesktopWebsiteItem(
    val id: String,
    val name: String,
    val url: String,
    val lastSyncAt: Long?,
    val lastError: String?,
    val recentTitles: List<String>
)

data class DesktopPluginItem(
    val id: String,
    val name: String,
    val version: String,
    val enabled: Boolean,
    val lastSyncAt: Long?,
    val lastError: String?,
    val items: List<MonitorUpdateItem>
)

data class DesktopMonitorSnapshot(
    val fetchedAt: Long,
    val stationSummary: String,
    val feeds: List<DesktopMonitorFeed>,
    val wechatAccounts: List<DesktopWechatAccount>,
    val emailAccount: String?,
    val emailUpdates: List<DesktopEmailUpdate>,
    val websites: List<DesktopWebsiteItem>,
    val plugins: List<DesktopPluginItem>
)
