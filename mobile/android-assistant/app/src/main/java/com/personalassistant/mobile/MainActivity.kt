package com.personalassistant.mobile

import android.graphics.Color
import android.content.Intent
import android.net.Uri
import androidx.core.content.IntentCompat
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import com.personalassistant.mobile.model.AppFontPreset
import com.personalassistant.mobile.capture.ScreenshotWatchService
import com.personalassistant.mobile.model.AppFontScale
import com.personalassistant.mobile.ui.MainApp
import com.personalassistant.mobile.ui.theme.PaAndroidTheme
import com.personalassistant.mobile.viewmodel.MainViewModel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()

    override fun onResume() {
        super.onResume()
        viewModel.refreshCaptures()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) receiveScreenshot(intent)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        setContent {
            val appearanceFlow = remember(viewModel) {
                viewModel.uiState
                    .map { it.fontPreset to it.fontScale }
                    .distinctUntilChanged()
            }
            val appearancePair by appearanceFlow.collectAsState(
                initial = AppFontPreset.DEFAULT to AppFontScale.STANDARD
            )
            PaAndroidTheme(
                fontPreset = appearancePair.first,
                fontScale = appearancePair.second
            ) {
                MainApp(viewModel = viewModel)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        receiveScreenshot(intent)
    }

    private fun receiveScreenshot(intent: Intent) {
        if (intent.action == ScreenshotWatchService.ACTION_PICK_IMAGE) {
            viewModel.capture.requestPickImage()
            return
        }
        ScreenshotWatchService.takeDrop(intent)?.let { drop ->
            when (drop) {
                is ScreenshotWatchService.Drop.Image -> viewModel.capture.accept(drop.bitmap, drop.mode)
                is ScreenshotWatchService.Drop.Text -> viewModel.capture.acceptText(drop.text, drop.mode)
            }
            return
        }
        if (intent.action != Intent.ACTION_SEND) return
        val mime = intent.type.orEmpty()
        if (mime.startsWith("image/")) {
            val uri = runCatching {
                IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                    ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
            }.getOrNull()
            if (uri?.scheme == "content") viewModel.capture.open(uri)
        } else if (mime.startsWith("text/")) {
            val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)
                ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()
            if (!sharedText.isNullOrBlank()) viewModel.capture.openText(sharedText)
        }
    }
}
