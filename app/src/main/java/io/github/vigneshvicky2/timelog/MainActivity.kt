package io.github.vigneshvicky2.timelog

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.vigneshvicky2.timelog.ui.EntranceScope
import io.github.vigneshvicky2.timelog.ui.HomeScreen
import io.github.vigneshvicky2.timelog.ui.SetupScreen
import io.github.vigneshvicky2.timelog.ui.TimelogTheme

class MainActivity : ComponentActivity() {
    private val notifPermission = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) {}

    /** Update (and reminder) notifications need permission on Android 13+: ask once, after the splash. */
    private fun askNotificationsOnce() {
        if (android.os.Build.VERSION.SDK_INT < 33) return
        if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) return
        val prefs = getSharedPreferences("timelog", MODE_PRIVATE)
        if (prefs.getBoolean("askedNotifications", false)) return
        prefs.edit().putBoolean("askedNotifications", true).apply()
        notifPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val vmMain = androidx.lifecycle.ViewModelProvider(this)[TimelogViewModel::class.java]
        val quickLaunch = intent?.action == io.github.vigneshvicky2.timelog.reminder.Reminders.ACTION_LOG
        if (quickLaunch && savedInstanceState == null) handleLog(vmMain)
        io.github.vigneshvicky2.timelog.update.UpdateNotifier.schedule(this)
        if (intent?.action == io.github.vigneshvicky2.timelog.update.UpdateNotifier.ACTION_UPDATE && savedInstanceState == null) handleUpdate(intent)
        if (savedInstanceState == null) handleAuth(intent, vmMain)
        setContent {
            TimelogTheme {
                val vm: TimelogViewModel = viewModel()
                Surface(color = MaterialTheme.colorScheme.surface) { androidx.compose.foundation.layout.Box { AnimatedContent(
                    targetState = vm.configured,
                    transitionSpec = {
                        (fadeIn(tween(500)) + scaleIn(tween(500), initialScale = 0.92f)) togetherWith
                            (fadeOut(tween(300)) + scaleOut(tween(300), targetScale = 1.05f))
                    },
                    label = "root",
                ) { ready -> EntranceScope { if (ready) HomeScreen(vm) else SetupScreen(vm) } }
                    io.github.vigneshvicky2.timelog.ui.IssuePeekHost(vm)
                    var splash by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(savedInstanceState == null && !quickLaunch) }
                    // Hold update prompts and "What's new" until the splash has finished.
                    androidx.compose.runtime.LaunchedEffect(splash) { if (!splash) { vm.onSplashDone(); if (vm.configured) askNotificationsOnce() } }
                    if (splash) io.github.vigneshvicky2.timelog.ui.SplashOverlay(onDone = { splash = false })
                    else io.github.vigneshvicky2.timelog.update.UpdateHost(viewModel())
                } }
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        if (intent.action == io.github.vigneshvicky2.timelog.reminder.Reminders.ACTION_LOG) {
            handleLog(androidx.lifecycle.ViewModelProvider(this)[TimelogViewModel::class.java])
        }
        if (intent.action == io.github.vigneshvicky2.timelog.update.UpdateNotifier.ACTION_UPDATE) handleUpdate(intent)
        handleAuth(intent, androidx.lifecycle.ViewModelProvider(this)[TimelogViewModel::class.java])
    }

    /** Back from Sign in with Atlassian in the browser: stint://auth?code=… */
    private fun handleAuth(intent: android.content.Intent?, vm: TimelogViewModel) {
        val data = intent?.data ?: return
        if (intent.action != android.content.Intent.ACTION_VIEW) return
        if (data.scheme != io.github.vigneshvicky2.timelog.data.AtlassianAuth.SCHEME || data.host != "auth") return
        vm.finishAtlassianSignIn(data)
        intent.data = null // don't replay it on rotation
    }

    /** Opened from the "update available" notification: show the update prompt (and download on "Update now"). */
    private fun handleUpdate(intent: android.content.Intent) {
        androidx.lifecycle.ViewModelProvider(this)[io.github.vigneshvicky2.timelog.update.UpdateViewModel::class.java]
            .openFromNotification(intent.getBooleanExtra(io.github.vigneshvicky2.timelog.update.UpdateNotifier.EXTRA_DOWNLOAD, false))
    }

    /** Opened from the "Log time" shortcut, widget or reminder: go straight to Add time. */
    private fun handleLog(vm: TimelogViewModel) {
        io.github.vigneshvicky2.timelog.reminder.Reminders.dismiss(this)
        vm.requestQuickLog()
    }
}
