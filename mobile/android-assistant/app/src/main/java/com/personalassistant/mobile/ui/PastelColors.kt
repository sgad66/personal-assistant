package com.personalassistant.mobile.ui

import androidx.compose.ui.graphics.Color

data class PastelColor(
    val key: String,
    val bg: Color,
    val fg: Color,
    val border: Color
)

object PastelColors {
    // Neutral, low-saturation tints: the UI only keeps paper white + ink + one accent.
    val lightPalette: List<PastelColor> = listOf(
        PastelColor("pink", Color(0xFFF6F5F1), Color(0xFF191816), Color(0x1F191816)),
        PastelColor("mint", Color(0xFFF4F2ED), Color(0xFF191816), Color(0x1F191816)),
        PastelColor("butter", Color(0xFFF6F5F1), Color(0xFF4A4742), Color(0x1F191816)),
        PastelColor("lavender", Color(0xFFF4F2ED), Color(0xFF4A4742), Color(0x1F191816)),
        PastelColor("sky", Color(0xFFF6F5F1), Color(0xFF191816), Color(0x24191816)),
        PastelColor("peach", Color(0xFFF4F2ED), Color(0xFF191816), Color(0x24191816))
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
