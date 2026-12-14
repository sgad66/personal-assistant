package com.personalassistant.mobile

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.personalassistant.mobile.data.ConnectionStatus
import com.personalassistant.mobile.reminder.ReminderReceiver
import com.personalassistant.mobile.ui.MainScaffold
import com.personalassistant.mobile.ui.MainViewModel
import com.personalassistant.mobile.ui.PairingScreen
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.LocalHaptics
import com.personalassistant.mobile.ui.theme.PaMobileTheme
import com.personalassistant.mobile.widget.TimeWaterlineWidget

class MainActivity : ComponentActivity() {
    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        com.personalassistant.mobile.ui.Appearance.load(this)
        ReminderReceiver.ensureChannel(this)

        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }

        setContent {
            val vm: MainViewModel = viewModel()
            val state by vm.uiState.collectAsStateWithLifecycle()
            val showPairingOverlay by vm.showPairingOverlay.collectAsStateWithLifecycle()
            val hapticsEnabled by vm.hapticsEnabled.collectAsStateWithLifecycle()
            val currentHapticsEnabled by rememberUpdatedState(hapticsEnabled)
            val context = LocalContext.current
            val hapticEngine = remember(context) {
                AndroidHapticEngine(context) { currentHapticsEnabled }
            }
            val lifecycleOwner = LocalLifecycleOwner.current

            DisposableEffect(lifecycleOwner, vm) {
                val observer = LifecycleEventObserver { _, event ->
                    when (event) {
                        Lifecycle.Event.ON_START -> {
                            vm.setForeground(true)
                            vm.refreshLocalStores()
                            TimeWaterlineWidget.updateAll(this@MainActivity)
                        }
                        Lifecycle.Event.ON_STOP -> vm.setForeground(false)
                        else -> Unit
                    }
                }
                lifecycleOwner.lifecycle.addObserver(observer)
                onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
            }

            CompositionLocalProvider(LocalHaptics provides hapticEngine) {
                PaMobileTheme {
                    val needsOnboarding = state.conn == ConnectionStatus.Unpaired && !state.pairing.isPaired
                    if (needsOnboarding || showPairingOverlay) {
                        PairingScreen(
                            initialError = state.lastError,
                            onPair = { hosts, port, code, name, cb ->
                                vm.pair(hosts, port, code, name) { res ->
                                    if (res.isSuccess) vm.closePairing()
                                    cb(res)
                                }
                            },
                            onUseStandalone = { vm.enterStandalone() },
                            onDismiss = if (showPairingOverlay && !needsOnboarding) {
                                { vm.closePairing() }
                            } else null
                        )
                    } else {
                        MainScaffold(viewModel = vm)
                    }
                }
            }
        }
    }
}
