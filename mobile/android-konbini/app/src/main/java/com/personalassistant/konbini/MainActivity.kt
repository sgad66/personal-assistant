package com.personalassistant.konbini

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import com.personalassistant.konbini.tactile.AndroidKonbiniFeedback
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.ui.KonbiniApp
import com.personalassistant.konbini.ui.KonbiniViewModel
import com.personalassistant.konbini.ui.theme.KonbiniTheme

class MainActivity : ComponentActivity() {
    private val viewModel: KonbiniViewModel by viewModels()
    private lateinit var feedback: AndroidKonbiniFeedback

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        feedback = AndroidKonbiniFeedback(
            context = applicationContext,
            isHapticsEnabled = { viewModel.isHapticsEnabled() },
            isSoundEnabled = { viewModel.isSoundEnabled() }
        )
        viewModel.attachFeedback(feedback)
        handleShareIntent(intent)

        setContent {
            CompositionLocalProvider(LocalKonbiniFeedback provides feedback) {
                KonbiniTheme {
                    KonbiniApp(viewModel = viewModel)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleShareIntent(intent)
    }

    private fun handleShareIntent(intent: Intent?) {
        if (intent?.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            val shared = intent.getStringExtra(Intent.EXTRA_TEXT)
            if (!shared.isNullOrBlank()) {
                viewModel.ingestSharedText(shared)
            }
        }
    }
}
