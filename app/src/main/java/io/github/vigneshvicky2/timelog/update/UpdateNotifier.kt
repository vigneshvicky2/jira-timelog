package io.github.vigneshvicky2.timelog.update

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import io.github.vigneshvicky2.timelog.MainActivity
import io.github.vigneshvicky2.timelog.R

/**
 * Checks GitHub Releases in the background every few hours and posts one notification per new
 * version, so an update is noticed even when Stint isn't opened. Tapping it opens the update prompt;
 * "Update now" also starts the download.
 */
object UpdateNotifier {
    private const val CHANNEL = "app_updates"
    private const val NOTIFICATION_ID = 7101
    private const val CHECK_REQUEST = 4301
    private const val INTERVAL = 6 * AlarmManager.INTERVAL_HOUR
    const val ACTION_UPDATE = "io.github.vigneshvicky2.timelog.OPEN_UPDATE"
    const val EXTRA_DOWNLOAD = "download"

    private fun prefs(context: Context) = context.getSharedPreferences("timelog", Context.MODE_PRIVATE)

    /** (Re)arms the repeating background check. Inexact, so Android batches it with other wake-ups. */
    fun schedule(context: Context) {
        val am = context.getSystemService(AlarmManager::class.java)
        am.setInexactRepeating(
            AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + INTERVAL, INTERVAL, checkIntent(context),
        )
    }

    private fun checkIntent(context: Context) = PendingIntent.getBroadcast(
        context, CHECK_REQUEST, Intent(context, UpdateCheckReceiver::class.java),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Blocking: asks GitHub for the latest release and notifies once if it's newer than the installed app. */
    fun checkAndNotify(context: Context) {
        val installed = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: return
        val release = runCatching { UpdateViewModel.fetchLatestRelease() }.getOrNull() ?: return
        if (!UpdateViewModel.newer(release.version, installed)) return
        if (prefs(context).getString("notifiedVersion", null) == release.version) return
        if (show(context, release)) prefs(context).edit().putString("notifiedVersion", release.version).apply()
    }

    /** Posts the "update available" notification; false when notifications aren't allowed. */
    fun show(context: Context, release: Release): Boolean {
        val nm = context.getSystemService(NotificationManager::class.java)
        // Android 13+ needs the runtime permission; below that only the app-level switch matters
        if (!nm.areNotificationsEnabled()) return false
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Tells you when a new version of Stint is available"
            }
        )
        val summary = release.notes.lineSequence()
            .map { it.trim().removePrefix("- ").removePrefix("* ").trim() }
            .firstOrNull { it.isNotEmpty() } ?: "Tap to see what's new and update."
        fun open(request: Int, download: Boolean) = PendingIntent.getActivity(
            context, request,
            Intent(context, MainActivity::class.java).setAction(ACTION_UPDATE).putExtra(EXTRA_DOWNLOAD, download)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Stint ${release.version} is available")
            .setContentText(summary)
            .setStyle(Notification.BigTextStyle().bigText(summary))
            .setColor(0xFFFF6B35.toInt())
            .setContentIntent(open(10, download = false))
            .addAction(Notification.Action.Builder(null as android.graphics.drawable.Icon?, "Update now", open(11, download = true)).build())
            .setAutoCancel(true)
            .build()
        nm.notify(NOTIFICATION_ID, n)
        return true
    }

    fun dismiss(context: Context) = context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)

    /** After updating, the notification for this (or an older) version is stale: remove it. */
    fun clearIfInstalled(context: Context, installed: String) {
        val notified = prefs(context).getString("notifiedVersion", null) ?: return
        if (!UpdateViewModel.newer(notified, installed)) dismiss(context)
    }
}

/** The repeating background update check. Runs the network call off the main thread. */
class UpdateCheckReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        Thread {
            try {
                UpdateNotifier.checkAndNotify(context.applicationContext)
            } finally {
                pending.finish()
            }
        }.start()
    }
}
