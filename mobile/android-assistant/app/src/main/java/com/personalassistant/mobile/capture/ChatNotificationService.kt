package com.personalassistant.mobile.capture

import android.app.Notification
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import com.personalassistant.mobile.data.LocalStore
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.net.WanCrypto
import com.personalassistant.mobile.net.WanRelayClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

object CaptureConnection {
    val relay by lazy { WanRelayClient() }
    fun granted(context: Context): Boolean =
        context.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(
            ComponentName(context, ChatNotificationService::class.java)
        )
}

class ChatNotificationService : NotificationListenerService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val queue = Channel<Pair<MessageRules, ChatNotice>>(capacity = 64)
    private val store by lazy { LocalStore(applicationContext) }
    private val relay get() = CaptureConnection.relay
    private val assistant by lazy { CaptureAssistant(applicationContext, relay) }
    private var rules = MessageRules()
    private var bound = false

    override fun onCreate() {
        super.onCreate()
        scope.launch { store.captures.collect { rules = it.rules } }
        scope.launch {
            for ((policy, msg) in queue) {
                try {
                    process(policy, msg)
                } catch (cancel: CancellationException) {
                    throw cancel
                } catch (_: Exception) {
                    // A malformed or withdrawn banner must not terminate the listener.
                }
            }
        }
    }

    override fun onListenerConnected() { bound = true }
    override fun onListenerDisconnected() { bound = false }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val policy = rules
        val pkg = sbn.packageName
        if (!bound || policy.appName(pkg) == null || sbn.isOngoing || sbn.postTime < policy.changedAt) return
        val n = sbn.notification
        postedChats(policy, pkg, sbn.postTime, n).forEach { queue.trySend(policy to it) }
    }

    private suspend fun process(policy: MessageRules, msg: ChatNotice) {
        suspend fun allowed(): Boolean {
            if (!bound || !CaptureConnection.granted(this)) return false
            val current = store.captures.first()
            return current.rules == policy && !current.alreadyRead(msg)
        }
        if (!allowed()) return
        if (policy.desktop && relay.status.value == WanStatus.DISABLED) {
            val config = store.load()
            if (config.wanAutoConnect && WanCrypto.isValidWanPairCode(config.pairCode) &&
                relay.status.value == WanStatus.DISABLED && allowed()) {
                relay.connect(config.pairCode)
            }
        }
        if (policy.desktop && relay.status.value == WanStatus.CONNECTING) {
            withTimeoutOrNull(4000) { relay.status.first { it == WanStatus.CONNECTED } }
        }
        val answer = assistant.analyze(msg.body, false, msg.time, policy.desktop, stillAllowed = { allowed() })
        if (!allowed()) return
        store.changeCaptures { current, events ->
            if (current.rules != policy) current else current.receive(msg, answer, events, System.currentTimeMillis())
        }
    }

    override fun onDestroy() {
        bound = false
        scope.cancel()
        queue.cancel()
        super.onDestroy()
    }
}

internal fun postedChats(policy: MessageRules, pkg: String, posted: Long, n: Notification): List<ChatNotice> = buildList {
    if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0 || n.category == Notification.CATEGORY_CALL) return@buildList
    runCatching {
        val extras = n.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n)
        val group = style?.isGroupConversation == true || extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE) != null
        if (style != null && style.messages.isNotEmpty()) {
            // MessagingStyle repeats earlier items when a new message arrives.
            for (item in style.messages.takeLast(10)) {
                val sender = item.person?.name?.toString() ?: continue // own inline reply
                val sent = item.timestamp.takeIf { it > 0 } ?: posted
                if (sent < policy.changedAt || sent < posted - 90_000L || sent > posted + 30_000L) continue
                MessageReader.read(policy, pkg, title, item.text?.toString().orEmpty(), sent, sender, group)
                    ?.let { add(it) }
            }
        } else {
            val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.takeIf { it.isNotBlank() }
                ?: extras.getCharSequence(Notification.EXTRA_TEXT) ?: return@buildList
            MessageReader.read(policy, pkg, title, text.toString(), posted, group = group)
                ?.let { add(it) }
        }
    }
}
