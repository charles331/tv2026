package io.tv2026.android.core.download

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import io.tv2026.android.R
import io.tv2026.android.Tv2026App
import io.tv2026.android.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.launch

/**
 * Keeps the process alive (and the CPU/Wi-Fi awake) while the queue has work.
 * The transfers themselves run in [DownloadManager]; this only hosts them and
 * shows the progress notification. Stops itself when the queue is idle.
 */
class DownloadService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var watch: Job? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannel(this)
        val started = runCatching {
            ServiceCompat.startForeground(
                this, NOTIF_ID, build(getString(R.string.dl_notif_starting), null, true),
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0,
            )
        }.isSuccess
        if (!started) { stopSelf(); return START_NOT_STICKY }
        acquireLocks()
        if (watch == null) watch = scope.launch { observe() }
        return START_NOT_STICKY
    }

    @OptIn(kotlinx.coroutines.FlowPreview::class)
    private suspend fun observe() {
        val c = (application as Tv2026App).container
        combine(c.downloads.status, c.database.downloadDao().observeAll()) { st, rows -> st to rows }
            .debounce(500)
            .collect { (st, rows) ->
                val pending = rows.filter { it.status == DownloadStatus.QUEUED || it.status == DownloadStatus.RETRYING || it.status == DownloadStatus.DOWNLOADING }
                if (pending.isEmpty()) {
                    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
                    stopSelf()
                    return@collect
                }
                val running = rows.firstOrNull { it.id == st.runningId }
                val title = running?.name ?: getString(R.string.dl_notif_waiting)
                val text = when {
                    running != null -> buildString {
                        append(formatBytes(running.receivedBytes))
                        running.totalBytes?.let { append(" / ").append(formatBytes(it)) }
                        if (st.bytesPerSecond > 0) append(" · ").append(formatBytes(st.bytesPerSecond)).append("/s")
                        if (pending.size > 1) append(" · ").append(getString(R.string.dl_notif_more, pending.size - 1))
                    }
                    st.waiting == Waiting.PLAYBACK -> getString(R.string.dl_waiting_playback)
                    st.waiting == Waiting.NETWORK -> getString(R.string.dl_waiting_network)
                    else -> getString(R.string.dl_notif_queued, pending.size)
                }
                notify(build(title, text, running == null, running?.progress))
            }
    }

    private fun build(title: String, text: String?, indeterminate: Boolean, progress: Float? = null): Notification {
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN, MainActivity.OPEN_DOWNLOADS)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title)
            .setContentText(text)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(open)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setProgress(1000, ((progress ?: 0f) * 1000).toInt(), indeterminate || progress == null)
            .build()
    }

    @SuppressLint("MissingPermission")
    private fun notify(n: Notification) {
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, n)
    }

    @SuppressLint("WakelockTimeout")
    private fun acquireLocks() {
        if (wakeLock == null) {
            wakeLock = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tv2026:downloads").apply { setReferenceCounted(false); acquire() }
        }
        if (wifiLock == null) {
            @Suppress("DEPRECATION")
            wifiLock = applicationContext.getSystemService(WifiManager::class.java)
                .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "tv2026:downloads").apply { setReferenceCounted(false); acquire() }
        }
    }

    /** Android 15: dataSync services get ~6 h a day. Hand back the connection and stop cleanly. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        (application as Tv2026App).container.downloads.holdUntilForeground()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        scope.cancel()
        runCatching { wakeLock?.release() }
        runCatching { wifiLock?.release() }
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "downloads"
        private const val NOTIF_ID = 4201

        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java)) }
        }

        private fun ensureChannel(context: Context) {
            val nm = context.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(CHANNEL) == null) {
                nm.createNotificationChannel(
                    NotificationChannel(CHANNEL, context.getString(R.string.dl_channel), NotificationManager.IMPORTANCE_LOW),
                )
            }
        }
    }
}
