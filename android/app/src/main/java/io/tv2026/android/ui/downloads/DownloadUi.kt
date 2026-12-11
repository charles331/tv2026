package io.tv2026.android.ui.downloads

import io.tv2026.android.ui.common.tvFocus
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.DownloadDone
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.tv2026.android.core.download.DownloadEntity
import io.tv2026.android.core.download.DownloadKind
import io.tv2026.android.core.download.DownloadRequest
import io.tv2026.android.core.download.DownloadStatus
import io.tv2026.android.ui.common.appContainer
import kotlinx.coroutines.launch

/** Live download row for one title (null when never queued). */
@Composable
fun rememberDownload(kind: DownloadKind, streamId: Long): DownloadEntity? {
    val dao = appContainer().database.downloadDao()
    val row by remember(kind, streamId) { dao.observe(kind, streamId) }.collectAsStateWithLifecycle(null)
    return row
}

/**
 * Returns an `enqueue(request)` function. The first time, it also asks for the
 * notification permission (Android 13+) so the progress notification shows;
 * a refusal does not block the download.
 */
@Composable
fun rememberEnqueue(): (DownloadRequest) -> Unit {
    val c = appContainer()
    val context = LocalContext.current
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    return remember(c) {
        { req ->
            if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
            c.appScope.launch { c.downloads.enqueue(req) }
        }
    }
}

/** Short state label, shared by the detail screens and the list. */
fun downloadLabel(row: DownloadEntity?): String = when (row?.status) {
    null -> "Télécharger"
    DownloadStatus.QUEUED -> "En file d'attente"
    DownloadStatus.DOWNLOADING -> row.progress?.let { "Téléchargement ${(it * 100).toInt()} %" } ?: "Téléchargement…"
    DownloadStatus.RETRYING -> "Nouvel essai bientôt"
    DownloadStatus.PAUSED -> "En pause"
    DownloadStatus.COMPLETED -> "Téléchargé"
    DownloadStatus.FAILED -> "Échec — réessayer"
}

/** Movie detail button: download, or show where it is in the queue. */
@Composable
fun DownloadButton(row: DownloadEntity?, request: () -> DownloadRequest) {
    val enqueue = rememberEnqueue()
    val c = appContainer()
    val actionable = row == null || row.status == DownloadStatus.FAILED || row.status == DownloadStatus.PAUSED
    OutlinedButton(
        onClick = {
            when {
                row == null -> enqueue(request())
                actionable -> c.appScope.launch { c.downloads.resume(row.id) }
            }
        },
        enabled = actionable, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.05f)
    ) {
        StateIcon(row)
        Text(downloadLabel(row))
    }
}

/** Compact variant for episode rows. */
@Composable
fun DownloadIconButton(row: DownloadEntity?, modifier: Modifier = Modifier, request: () -> DownloadRequest) {
    val enqueue = rememberEnqueue()
    val c = appContainer()
    IconButton(
        onClick = {
            when (row?.status) {
                null -> enqueue(request())
                DownloadStatus.FAILED, DownloadStatus.PAUSED -> c.appScope.launch { c.downloads.resume(row.id) }
                else -> Unit
            }
        }, modifier = modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.1f)
    ) { StateIcon(row) }
}

@Composable
private fun StateIcon(row: DownloadEntity?) {
    when (row?.status) {
        null -> Icon(Icons.Default.Download, "Télécharger")
        DownloadStatus.COMPLETED -> Icon(Icons.Default.DownloadDone, "Téléchargé", tint = MaterialTheme.colorScheme.primary)
        DownloadStatus.FAILED -> Icon(Icons.Default.ErrorOutline, "Échec", tint = MaterialTheme.colorScheme.error)
        DownloadStatus.PAUSED -> Icon(Icons.Default.Pause, "En pause")
        else -> Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            val p = row.progress
            if (p != null && row.status == DownloadStatus.DOWNLOADING) {
                CircularProgressIndicator(progress = { p }, Modifier.size(20.dp), strokeWidth = 2.dp)
            } else {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            }
        }
    }
}
