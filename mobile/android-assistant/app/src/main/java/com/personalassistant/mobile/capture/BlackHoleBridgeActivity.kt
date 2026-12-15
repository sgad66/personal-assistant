package com.personalassistant.mobile.capture

import android.content.ClipboardManager
import android.content.ContentResolver
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.LocalStore
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.ui.BlackHoleDrop
import com.personalassistant.mobile.ui.theme.PaAndroidTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Zero-chrome transparent bridge activity for:
 * 1) Reading clipboard with foreground focus when the user taps the floating small black hole.
 * 2) Android system text-selection menu ("时屿黑洞" via ACTION_PROCESS_TEXT) — floats the pure
 *    small black hole directly over the underlying app without switching away.
 */
class BlackHoleBridgeActivity : ComponentActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var clipboardMode = false
    private var clipboardHandled = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT)
        )
        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT >= 34) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, 0, 0)
        } else {
            overridePendingTransition(0, 0)
        }
        when (intent?.action) {
            ACTION_GRAB_CLIPBOARD -> {
                clipboardMode = true
                // Wait for onWindowFocusChanged(true) so Android 10+ grants clipboard read access,
                // with a short safety timeout so an unfocused translucent bridge never lingers.
                scope.launch {
                    delay(1_500)
                    if (!clipboardHandled) finishQuietly()
                }
            }
            Intent.ACTION_PROCESS_TEXT -> {
                val selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim().orEmpty()
                if (selected.isBlank()) {
                    finishQuietly()
                    return
                }
                showTextPortal(selected.take(8000))
            }
            else -> finishQuietly()
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (clipboardMode && hasFocus && !clipboardHandled) {
            clipboardHandled = true
            val nonce = intent?.getStringExtra(EXTRA_NONCE)
            scope.launch {
                val (photo, text) = readClipboard()
                ScreenshotWatchService.deliverClipboard(nonce, photo, text)
                finishQuietly()
            }
        }
    }

    private suspend fun readClipboard(): Pair<Bitmap?, String?> {
        val manager = getSystemService(ClipboardManager::class.java) ?: return null to null
        val clip = runCatching { manager.primaryClip }.getOrNull() ?: return null to null
        if (clip.itemCount <= 0) return null to null
        val item = clip.getItemAt(0)
        val uri = item.uri
        if (uri != null && uri.scheme == ContentResolver.SCHEME_CONTENT) {
            val mime = contentResolver.getType(uri).orEmpty()
            if (mime.startsWith("image/") || clip.description?.hasMimeType("image/*") == true) {
                val photo = withContext(Dispatchers.IO) {
                    runCatching { ScreenshotReader.load(contentResolver, uri) }.getOrNull()
                }
                if (photo != null) return photo to null
            }
        }
        val text = runCatching { item.coerceToText(this)?.toString()?.trim() }.getOrNull()
        return null to text?.takeIf { it.isNotBlank() }
    }

    private fun showTextPortal(selectedText: String) {
        val store = LocalStore(applicationContext)
        setContent {
            PaAndroidTheme {
                val book by store.captures.collectAsState(initial = CaptureBook())
                val status by CaptureConnection.relay.status.collectAsState()
                val mode = if (status == WanStatus.CONNECTED) {
                    if (book.shareMode == ShareMode.IMAGE) ShareMode.OCR else book.shareMode
                } else ShareMode.LOCAL
                Box(
                    Modifier
                        .fillMaxSize()
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = ::finishQuietly
                        )
                ) {
                    Box(
                        Modifier
                            .align(Alignment.BottomEnd)
                            .padding(end = 8.dp, bottom = 128.dp)
                    ) {
                        BlackHoleDrop(
                            text = selectedText,
                            mode = mode,
                            close = ::finishQuietly,
                            submitText = { text, chosen ->
                                val effective = if (chosen == ShareMode.IMAGE) ShareMode.OCR else chosen
                                ScreenshotWatchService.launchDrop(this@BlackHoleBridgeActivity, ScreenshotWatchService.Drop.Text(text, effective))
                                finishQuietly()
                            }
                        )
                    }
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun finishQuietly() {
        finish()
        if (Build.VERSION.SDK_INT >= 34) {
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        } else {
            overridePendingTransition(0, 0)
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        internal const val ACTION_GRAB_CLIPBOARD = "com.personalassistant.mobile.GRAB_BLACK_HOLE_CLIPBOARD"
        internal const val EXTRA_NONCE = "nonce"
    }
}
