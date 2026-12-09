package com.personalassistant.konbini.data

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

data class QrPayload(
    val hosts: List<String>,
    val port: Int,
    val code: String,
    val desktopName: String
) {
    companion object {
        fun parse(raw: String): QrPayload? {
            val trimmed = raw.trim()
            if (!trimmed.startsWith("pa-sync://pair")) return null
            val uri = try {
                URI(trimmed)
            } catch (_: Exception) {
                return null
            }
            val query = uri.rawQuery ?: return null
            val params = mutableMapOf<String, String>()
            for (pair in query.split('&')) {
                val idx = pair.indexOf('=')
                if (idx <= 0) continue
                val key = decode(pair.substring(0, idx))
                val value = decode(pair.substring(idx + 1))
                params[key] = value
            }
            val hosts = (params["h"] ?: "")
                .split(',')
                .map { it.trim() }
                .filter { it.isNotEmpty() }
            val port = params["p"]?.toIntOrNull() ?: return null
            if (port !in 1..65535) return null
            val code = params["c"]?.trim() ?: return null
            if (code.length != 6 || code.any { !it.isDigit() }) return null
            if (hosts.isEmpty()) return null
            val desktopName = params["n"]?.trim().orEmpty().ifEmpty { "电脑" }
            return QrPayload(
                hosts = hosts,
                port = port,
                code = code,
                desktopName = desktopName
            )
        }

        private fun decode(s: String): String =
            URLDecoder.decode(s, StandardCharsets.UTF_8.name())
    }
}
