package com.personalassistant.mobile.net

import com.personalassistant.mobile.model.WanChatMsg
import com.personalassistant.mobile.model.WanPeer
import com.personalassistant.mobile.model.WanStatus
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

sealed class WanIncomingEvent {
    data class ChatReceived(val message: WanChatMsg) : WanIncomingEvent()
    data class ChatAcked(val msgId: String) : WanIncomingEvent()
    data class StatePushed(val revision: Int, val reason: String) : WanIncomingEvent()
}

private data class RelayEndpoint(
    val label: String,
    val isNtfy: Boolean,
    val url: String
)

class WanRelayClient(
    val deviceId: String = "and_${UUID.randomUUID().toString().replace("-", "").take(12)}",
    var deviceName: String = "我的安卓手机"
) {
    private val relays = listOf(
        RelayEndpoint("EMQX 跨网中继", false, "wss://broker.emqx.io:8084/mqtt"),
        RelayEndpoint("HiveMQ 备用中继", false, "wss://broker.hivemq.com:8884/mqtt"),
        RelayEndpoint("Ntfy 443 穿透中继", true, "https://ntfy.sh")
    )

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
    private val json = Json { ignoreUnknownKeys = true }

    private val _status = MutableStateFlow(WanStatus.DISABLED)
    val status: StateFlow<WanStatus> = _status.asStateFlow()

    private val _activeRelay = MutableStateFlow<String?>(null)
    val activeRelay: StateFlow<String?> = _activeRelay.asStateFlow()

    private val _lastError = MutableStateFlow<String?>(null)
    val lastError: StateFlow<String?> = _lastError.asStateFlow()

    private val _peers = MutableStateFlow<List<WanPeer>>(emptyList())
    val peers: StateFlow<List<WanPeer>> = _peers.asStateFlow()

    private val _events = MutableSharedFlow<WanIncomingEvent>(extraBufferCapacity = 64)
    val events: SharedFlow<WanIncomingEvent> = _events.asSharedFlow()

    private val pendingRpc = ConcurrentHashMap<String, CompletableDeferred<Pair<Int, String>>>()
    private val peerMap = ConcurrentHashMap<String, WanPeer>()
    private val seenIds = ArrayDeque<String>()
    private val seenSet = HashSet<String>()

    @Volatile
    private var enabled = false

    @Volatile
    private var keys: WanKeys? = null

    @Volatile
    private var socket: WebSocket? = null

    @Volatile
    private var generation = 0

    @Volatile
    private var relayIndex = 0
    private var packetIdSeq = 1
    private var pingJob: Job? = null
    private var presenceJob: Job? = null
    private var reconnectJob: Job? = null

    fun connect(rawPairCode: String) {
        keys = WanCrypto.deriveWanKeys(rawPairCode)
        enabled = true
        _lastError.value = null
        relayIndex = 0
        peerMap.clear()
        _peers.value = emptyList()
        teardownSocket()
        connectCurrentRelay()
    }

    fun disconnect() {
        enabled = false
        generation += 1
        teardownSocket()
        peerMap.clear()
        _peers.value = emptyList()
        _status.value = WanStatus.DISABLED
        _activeRelay.value = null
        _lastError.value = null
    }

    fun sendChat(text: String): WanChatMsg {
        val now = System.currentTimeMillis()
        val msgId = UUID.randomUUID().toString()
        val msg = WanChatMsg(
            msgId = msgId,
            fromId = deviceId,
            fromName = deviceName,
            fromRole = "android",
            text = text,
            sentAt = now,
            delivered = false
        )
        val payload = buildJsonObject {
            put("kind", "chat")
            put("msgId", msgId)
            put("fromId", deviceId)
            put("fromName", deviceName)
            put("fromRole", "android")
            put("text", text)
            put("sentAt", now)
        }.toString()
        scope.launch { publishPlainJson(payload) }
        return msg
    }

    suspend fun requestRpc(
        method: String,
        path: String,
        body: String? = null,
        timeoutMs: Long = 10_000L
    ): Pair<Int, String> {
        val reqId = UUID.randomUUID().toString()
        val deferred = CompletableDeferred<Pair<Int, String>>()
        pendingRpc[reqId] = deferred
        try {
            val frame = buildJsonObject {
                put("kind", "rpc_req")
                put("reqId", reqId)
                put("fromId", deviceId)
                put("method", method)
                put("path", path)
                if (body != null) put("body", body)
            }.toString()
            publishPlainJson(frame)
            return withTimeout(timeoutMs) { deferred.await() }
        } finally {
            pendingRpc.remove(reqId)
        }
    }

    private fun connectCurrentRelay() {
        val currentKeys = keys ?: return
        if (!enabled) return
        val gen = ++generation
        val relay = relays[relayIndex % relays.size]
        _status.value = if (_status.value == WanStatus.CONNECTED || _status.value == WanStatus.RECONNECTING) {
            WanStatus.RECONNECTING
        } else {
            WanStatus.CONNECTING
        }
        _activeRelay.value = relay.label

        val wsUrl = if (relay.isNtfy) "wss://ntfy.sh/${currentKeys.topic}/ws" else relay.url
        val reqBuilder = Request.Builder().url(wsUrl)
        if (!relay.isNtfy) {
            reqBuilder.header("Sec-WebSocket-Protocol", "mqtt")
        }

        val ws = client.newWebSocket(reqBuilder.build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (gen != generation) return
                if (!relay.isNtfy) {
                    val clientId = "paa_${deviceId.takeLast(8)}_${UUID.randomUUID().toString().take(4)}"
                    webSocket.send(MqttWsCodec.encodeConnect(clientId, 25).toByteString())
                } else {
                    onRelayReady(gen, relay.label, isNtfy = true)
                }
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                if (gen != generation) return
                if (relay.isNtfy) {
                    handleNtfyText(bytes.utf8())
                    return
                }
                for (pkt in MqttWsCodec.decodePackets(bytes.toByteArray())) {
                    when (pkt) {
                        is MqttPacket.ConnAck -> {
                            if (pkt.returnCode == 0) {
                                packetIdSeq = (packetIdSeq % 65534) + 1
                                webSocket.send(
                                    MqttWsCodec.encodeSubscribe(packetIdSeq, currentKeys.topic, 0).toByteString()
                                )
                                onRelayReady(gen, relay.label, isNtfy = false)
                            } else {
                                _lastError.value = "中继拒绝连接 (${pkt.returnCode})"
                                scheduleFailover(gen)
                            }
                        }
                        is MqttPacket.Publish -> handleEncryptedPayload(String(pkt.payload))
                        else -> Unit
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (gen != generation) return
                if (relay.isNtfy) {
                    handleNtfyText(text)
                } else {
                    handleEncryptedPayload(text)
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (gen != generation || !enabled) return
                _lastError.value = "${relay.label}: ${t.message ?: "连接中断"}"
                scheduleFailover(gen)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (gen != generation || !enabled) return
                scheduleFailover(gen)
            }
        })
        socket = ws
    }

    private fun onRelayReady(gen: Int, label: String, isNtfy: Boolean) {
        if (gen != generation) return
        _status.value = WanStatus.CONNECTED
        _activeRelay.value = label
        _lastError.value = null

        pingJob?.cancel()
        if (!isNtfy) {
            pingJob = scope.launch {
                while (enabled && gen == generation) {
                    delay(25_000L)
                    socket?.send(MqttWsCodec.encodePingReq().toByteString())
                }
            }
        }

        presenceJob?.cancel()
        presenceJob = scope.launch {
            while (enabled && gen == generation) {
                prunePeers()
                sendPresence()
                delay(15_000L)
            }
        }
    }

    private fun scheduleFailover(gen: Int) {
        if (gen != generation || !enabled) return
        teardownSocket()
        _status.value = WanStatus.RECONNECTING
        relayIndex = (relayIndex + 1) % relays.size
        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            delay(2_500L)
            if (enabled) connectCurrentRelay()
        }
    }

    private fun teardownSocket() {
        pingJob?.cancel()
        presenceJob?.cancel()
        reconnectJob?.cancel()
        pingJob = null
        presenceJob = null
        reconnectJob = null
        socket?.close(1000, "switch")
        socket = null
    }

    private fun handleNtfyText(raw: String) {
        try {
            val obj = json.parseToJsonElement(raw).jsonObject
            if (obj["event"]?.jsonPrimitive?.content == "message") {
                val msg = obj["message"]?.jsonPrimitive?.content ?: return
                handleEncryptedPayload(msg)
            }
        } catch (_: Exception) {
        }
    }

    private fun handleEncryptedPayload(rawEnvelope: String) {
        val currentKeys = keys ?: return
        val (env, ptJson) = WanCrypto.decryptEnvelope(rawEnvelope, currentKeys) ?: return
        if (!rememberSeen(env.id)) return

        val obj = try {
            json.parseToJsonElement(ptJson).jsonObject
        } catch (_: Exception) {
            return
        }
        val fromId = obj["fromId"]?.jsonPrimitive?.content
        if (fromId == deviceId) return

        when (obj["kind"]?.jsonPrimitive?.content) {
            "presence" -> handlePresence(obj)
            "chat" -> handleChat(obj)
            "chat_ack" -> {
                val msgId = obj["msgId"]?.jsonPrimitive?.content ?: return
                scope.launch { _events.emit(WanIncomingEvent.ChatAcked(msgId)) }
            }
            "rpc_res" -> {
                val reqId = obj["reqId"]?.jsonPrimitive?.content ?: return
                val status = obj["status"]?.jsonPrimitive?.intOrNull ?: 500
                val body = obj["body"]?.jsonPrimitive?.content ?: "{}"
                pendingRpc.remove(reqId)?.complete(status to body)
            }
            "state_push" -> {
                val rev = obj["revision"]?.jsonPrimitive?.intOrNull ?: 0
                val reason = obj["reason"]?.jsonPrimitive?.content ?: "update"
                scope.launch { _events.emit(WanIncomingEvent.StatePushed(rev, reason)) }
            }
        }
    }

    private fun handlePresence(obj: JsonObject) {
        val id = obj["fromId"]?.jsonPrimitive?.content ?: return
        val name = obj["fromName"]?.jsonPrimitive?.content ?: "电脑端"
        val role = obj["role"]?.jsonPrimitive?.content ?: "desktop"
        peerMap[id] = WanPeer(id, name, role, System.currentTimeMillis())
        _peers.value = peerMap.values.sortedByDescending { it.lastSeenAt }
    }

    private fun handleChat(obj: JsonObject) {
        val msgId = obj["msgId"]?.jsonPrimitive?.content ?: return
        val fromId = obj["fromId"]?.jsonPrimitive?.content ?: return
        val fromName = obj["fromName"]?.jsonPrimitive?.content ?: "电脑端"
        val fromRole = obj["fromRole"]?.jsonPrimitive?.content ?: "desktop"
        val text = obj["text"]?.jsonPrimitive?.content ?: return
        val sentAt = obj["sentAt"]?.jsonPrimitive?.longOrNull ?: System.currentTimeMillis()

        peerMap[fromId] = WanPeer(fromId, fromName, fromRole, System.currentTimeMillis())
        _peers.value = peerMap.values.sortedByDescending { it.lastSeenAt }

        val chatMsg = WanChatMsg(msgId, fromId, fromName, fromRole, text, sentAt, delivered = true)
        scope.launch {
            _events.emit(WanIncomingEvent.ChatReceived(chatMsg))
            val ackJson = buildJsonObject {
                put("kind", "chat_ack")
                put("msgId", msgId)
                put("fromId", deviceId)
                put("ackAt", System.currentTimeMillis())
            }.toString()
            publishPlainJson(ackJson)
        }
    }

    private suspend fun sendPresence() {
        val payload = buildJsonObject {
            put("kind", "presence")
            put("fromId", deviceId)
            put("fromName", deviceName)
            put("role", "android")
            put("revision", 0)
            put("sentAt", System.currentTimeMillis())
        }.toString()
        publishPlainJson(payload)
    }

    private fun publishPlainJson(plainJson: String) {
        val currentKeys = keys ?: return
        val env = WanCrypto.encryptEnvelope(plainJson, currentKeys)
        rememberSeen(env.id)
        val encoded = WanCrypto.encodeEnvelopeJson(env)
        val relay = relays[relayIndex % relays.size]

        if (relay.isNtfy) {
            try {
                val req = Request.Builder()
                    .url("https://ntfy.sh/${currentKeys.topic}")
                    .post(encoded.toRequestBody("text/plain; charset=utf-8".toMediaType()))
                    .build()
                client.newCall(req).execute().close()
            } catch (_: Exception) {
            }
            return
        }

        socket?.send(MqttWsCodec.encodePublish(currentKeys.topic, encoded.toByteArray(), 0).toByteString())
    }

    private fun prunePeers() {
        val now = System.currentTimeMillis()
        var changed = false
        val it = peerMap.entries.iterator()
        while (it.hasNext()) {
            if (now - it.next().value.lastSeenAt > 45_000L) {
                it.remove()
                changed = true
            }
        }
        if (changed) {
            _peers.value = peerMap.values.sortedByDescending { it.lastSeenAt }
        }
    }

    @Synchronized
    private fun rememberSeen(id: String): Boolean {
        if (!seenSet.add(id)) return false
        seenIds.addLast(id)
        while (seenIds.size > 300) {
            val oldest = seenIds.removeFirst()
            seenSet.remove(oldest)
        }
        return true
    }
}
