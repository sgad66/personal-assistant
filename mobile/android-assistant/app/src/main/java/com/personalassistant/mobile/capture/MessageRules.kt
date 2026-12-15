package com.personalassistant.mobile.capture

import kotlinx.serialization.Serializable
import java.security.MessageDigest
import java.text.Normalizer

enum class SenderMode(val label: String) { ONLY("只看名单"), EXCEPT("排除名单"), ALL("全部") }

@Serializable
data class MessageRules(
    val wechat: Boolean = false,
    val qq: Boolean = false,
    val mode: SenderMode = SenderMode.ONLY,
    val names: String = "",
    val autoAdd: Boolean = true,
    val desktop: Boolean = true,
    val changedAt: Long = 0L
) {
    fun appName(pkg: String): String? = when {
        pkg == "com.tencent.mm" && wechat -> "微信"
        pkg == "com.tencent.mobileqq" && qq -> "QQ"
        else -> null
    }

    val senders: Set<String> get() = names.split(',', '，', '、', '\n', ';', '；')
        .map(::normalized).filter { it.isNotBlank() }.toSet()

    fun accepts(sender: String): Boolean {
        val key = normalized(sender)
        if (key.isBlank() || key in placeholder || key.length > 100) return false
        if (mode == SenderMode.ALL) return true
        if (senders.isEmpty()) return false
        return (key in senders) == (mode == SenderMode.ONLY)
    }

    private fun normalized(name: String) = Normalizer.normalize(name, Normalizer.Form.NFKC).trim().lowercase()

    companion object {
        private val placeholder = setOf("微信", "qq", "wechat", "新消息", "消息", "我", "你", "me", "未知联系人")
    }
}

data class ChatNotice(val app: String, val sender: String, val body: String, val time: Long) {
    val fingerprint: String get() {
        val bytes = "$app\u0000$sender\u0000$body".toByteArray()
        return java.util.Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes))
    }
}

object MessageReader {
    private val count = Regex("""\s*[(（]\d+\s*(?:条)?(?:新消息|消息)?[)）]\s*$""")
    private val badge = Regex("""^\s*[\[【]\d+\s*条(?:新消息|消息)?[\]】]\s*""")
    private val named = Regex("""^([^:\n：]{1,60})[：:]\s*(.+)$""", RegexOption.DOT_MATCHES_ALL)
    private val hidden = Regex("""^(?:你?[收接]到(?:了)?|有)?\s*(?:[一\d]+条)?(?:微信|QQ)?(?:新)?消息[。.!！]?$|^(?:内容已隐藏|通知内容已隐藏|点击查看|消息已隐藏|新通知|对方撤回了一条消息|[\[【](?:语音|视频|表情|图片|动画表情|文件|红包|转账|通话)[\]】])$""")
    private val privateCode = Regex("""验证码|动态口令|登录码|校验码|安全码|短信口令|支付密码|登录密码|\bOTP\b""", RegexOption.IGNORE_CASE)
    private val nonSender = Regex("""^(?:主题|会议|时间|日期|地点|安排|备注|通知|提醒|截止|明天|今天|上午|下午|晚上|https?)$""")
    private val clock = Regex("""(?:^|\D)\d{1,2}[:：]\d{2}(?!\d)""")
    private val groupTitle = Regex("""(?:群|群聊|讨论组|群组)(?:[（(]\d+[人]?[）)])?$""")

    fun read(
        rules: MessageRules, pkg: String, title: String, text: String, time: Long,
        person: String? = null, group: Boolean = false
    ): ChatNotice? {
        val app = rules.appName(pkg) ?: return null
        var body = text.trim().replaceFirst(badge, "")
        var sender = person?.trim() ?: title.replace(count, "").trim()
        if (person == null) {
            val match = named.matchEntire(body)
            val prefix = match?.groupValues?.get(1)?.trim()
            val generic = sender.lowercase() in setOf("微信", "qq", "wechat", "", "新消息")
            // Flat Chinese group banners use "sender: message". Never treat the
            // conversation title itself as the author of a known group message.
            val needsAuthor = group || generic || groupTitle.containsMatchIn(sender)
            val looksLikeName = prefix != null && !nonSender.matches(prefix) &&
                clock.find(body)?.range?.first?.let { it >= prefix.length } != false
            if (prefix != null && looksLikeName && (needsAuthor || prefix == sender)) {
                sender = prefix
                body = match.groupValues[2].trim()
            } else if (needsAuthor || looksLikeName) return null // ambiguous title or quoted author
        }
        if (!rules.accepts(sender) || body.isBlank() || body.length > 8000 || hidden.matches(body) ||
            privateCode.containsMatchIn(body) || body.contains("条新消息") ||
            body.contains("条未读消息") || body.startsWith("你收到了一条")) return null
        return ChatNotice(app, sender, body, time)
    }
}
