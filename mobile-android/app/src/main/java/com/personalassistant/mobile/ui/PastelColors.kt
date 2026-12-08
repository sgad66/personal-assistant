package com.personalassistant.mobile.ui

import androidx.compose.ui.graphics.Color

data class PastelColor(
    val key: String,
    val bg: Color,
    val fg: Color,
    val border: Color
)

object PastelColors {
    val lightPalette: List<PastelColor> = listOf(
        PastelColor("pink", Color(0xFFFFE6EE), Color(0xFF7A2E46), Color(0xFFFFB3C6)),
        PastelColor("mint", Color(0xFFE3F7EF), Color(0xFF205E47), Color(0xFF9BE0C7)),
        PastelColor("butter", Color(0xFFFFF5D6), Color(0xFF6E5010), Color(0xFFF6D57A)),
        PastelColor("lavender", Color(0xFFEFEAFF), Color(0xFF46338A), Color(0xFFC9B8FA)),
        PastelColor("sky", Color(0xFFE3F2FF), Color(0xFF1D4F7A), Color(0xFFA3D3FB)),
        PastelColor("peach", Color(0xFFFFECE0), Color(0xFF7A3E1E), Color(0xFFFFC19E))
    )

    val darkPalette: List<PastelColor> = listOf(
        PastelColor("pink", Color(0xFF4E2A3A), Color(0xFFFFD9E5), Color(0xFF9E5673)),
        PastelColor("mint", Color(0xFF22473B), Color(0xFFC9F5E5), Color(0xFF4F9A82)),
        PastelColor("butter", Color(0xFF4C3E1E), Color(0xFFFFEBB0), Color(0xFFA38541)),
        PastelColor("lavender", Color(0xFF382E5E), Color(0xFFE4DAFF), Color(0xFF7763B8)),
        PastelColor("sky", Color(0xFF223D54), Color(0xFFCFE9FF), Color(0xFF4E82AD)),
        PastelColor("peach", Color(0xFF4E3125), Color(0xFFFFE0CE), Color(0xFFA16850))
    )

    fun indexOf(id: String): Int {
        var h = 0x811C9DC5.toInt()
        for (c in id) {
            h = h xor c.code
            h *= 16777619
        }
        return (h.toUInt() % 6u).toInt()
    }

    fun of(id: String, darkTheme: Boolean = false): PastelColor {
        val idx = indexOf(id)
        return (if (darkTheme) darkPalette else lightPalette)[idx]
    }
}
