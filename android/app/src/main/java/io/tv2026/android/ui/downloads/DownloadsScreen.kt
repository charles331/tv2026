package io.tv2026.android.ui.downloads

import io.tv2026.android.ui.common.tvFocus
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import io.tv2026.android.core.download.DownloadEntity
import io.tv2026.android.core.download.DownloadKind
import io.tv2026.android.core.download.DownloadStatus
import io.tv2026.android.core.download.EngineStatus
import io.tv2026.android.core.download.Waiting
import io.tv2026.android.core.download.formatBytes
import io.tv2026.android.core.player.PlayKind
import io.tv2026.android.core.player.PlayRequest
import io.tv2026.android.ui.common.CenteredMessage
import io.tv2026.android.ui.common.appContainer
import io.tv2026.android.ui.player.PlayerActivity
import kotlinx.coroutines.launch

@Composable
fun DownloadsScreen() {
    val c = appContainer()
    val rows by remember { c.database.downloadDao().observeAll() }.collectAsStateWithLifecycle(emptyList())
    val status by c.downloads.status.collectAsStateWithLifecycle()
    val wifiOnly by c.settings.wifiOnly.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var confirmDelete by remember { mutableStateOf<DownloadEntity?>(null) }

    val active = rows.filter { it.status != DownloadStatus.COMPLETED }
    val done = rows.filter { it.status == DownloadStatus.COMPLETED }.sortedByDescending { it.updatedAt }

    Column(Modifier.fillMaxSize()) {
    Text(
        "Téléchargements",
        style = MaterialTheme.typography.headlineSmall,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp),
    )
    if (rows.isEmpty()) {
        CenteredMessage("Aucun téléchargement.\nUtilisez « Télécharger » sur la fiche d'un film ou d'un épisode.")
    } else {
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        banner(status, wifiOnly, active.isNotEmpty())?.let { msg ->
            item { Text(msg, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.tertiary) }
        }
        item { StorageLine(rows) }
        if (active.isNotEmpty()) {
            item { Section("File d'attente (${active.size})") }
            items(active, key = { it.id }) { row ->
                val i = active.indexOf(row)
                DownloadRow(row, status, onDelete = { confirmDelete = row }) {
                    if (row.status == DownloadStatus.PAUSED || row.status == DownloadStatus.FAILED) {
                        IconButton({ c.appScope.launch { c.downloads.resume(row.id) } }, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.1f)) { Icon(Icons.Default.Refresh, "Reprendre") }
                    } else {
                        IconButton({ c.appScope.launch { c.downloads.pause(row.id) } }, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.1f)) { Icon(Icons.Default.Pause, "Pause") }
                    }
                    if (i > 0) IconButton({ c.appScope.launch { c.downloads.moveUp(row.id) } }, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.1f)) { Icon(Icons.Default.KeyboardArrowUp, "Monter") }
                    if (i < active.lastIndex) IconButton({ c.appScope.launch { c.downloads.moveDown(row.id) } }, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.1f)) { Icon(Icons.Default.KeyboardArrowDown, "Descendre") }
                }
            }
        }
        if (done.isNotEmpty()) {
            item { Section("Téléchargés (${done.size})") }
            items(done, key = { it.id }) { row ->
                DownloadRow(row, status, onDelete = { confirmDelete = row }, onClick = { play(context, row) }) {
                    IconButton({ play(context, row) }, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.1f)) { Icon(Icons.Default.PlayArrow, "Lire") }
                }
            }
        }
    }

    }
    }

    confirmDelete?.let { row ->
        AlertDialog(
            onDismissRequest = { confirmDelete = null },
            title = { Text("Supprimer ?") },
            text = {
                Text(
                    if (row.status == DownloadStatus.COMPLETED) "« ${row.name} » sera supprimé de l'appareil (${formatBytes(row.receivedBytes)})."
                    else "Le téléchargement de « ${row.name} » sera annulé et la partie déjà reçue effacée.",
                )
            },
            confirmButton = {
                TextButton({ c.appScope.launch { c.downloads.delete(row.id) }; confirmDelete = null }, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.05f)) { Text("Supprimer") }
            },
            dismissButton = { TextButton({ confirmDelete = null }, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.05f)) { Text("Annuler") } },
        )
    }
}

private fun banner(st: EngineStatus, wifiOnly: Boolean, pending: Boolean): String? = when {
    !pending -> null
    st.waiting == Waiting.PLAYBACK -> "En pause pendant la lecture : le fournisseur n'autorise qu'une connexion."
    st.waiting == Waiting.NETWORK && wifiOnly -> "En attente d'un réseau Wi-Fi (réglage « Wi-Fi uniquement »)."
    st.waiting == Waiting.NETWORK -> "En attente du réseau."
    else -> null
}

private fun play(context: android.content.Context, row: DownloadEntity) {
    val kind = if (row.kind == DownloadKind.MOVIE) PlayKind.MOVIE else PlayKind.EPISODE
    val subtitle = if (row.kind == DownloadKind.EPISODE) row.fileName.substringBeforeLast('.') else null
    PlayerActivity.start(context, PlayRequest(kind, row.streamId, row.containerExtension, row.seriesName ?: row.name, subtitle, parentId = row.seriesId, image = row.image))
}

@Composable
private fun StorageLine(rows: List<DownloadEntity>) {
    val c = appContainer()
    val used = rows.filter { it.status == DownloadStatus.COMPLETED }.sumOf { it.receivedBytes }
    val free = remember(rows.size) { c.downloadRoot.apply { mkdirs() }.usableSpace }
    Text(
        "Sur l'appareil : ${formatBytes(used)} · ${formatBytes(free)} libres",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun Section(title: String) {
    Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
}

@Composable
private fun DownloadRow(
    row: DownloadEntity,
    st: EngineStatus,
    onDelete: () -> Unit,
    onClick: (() -> Unit)? = null,
    actions: @Composable () -> Unit,
) {
    Card(Modifier.fillMaxWidth().tvFocus(RoundedCornerShape(12.dp), zoom = 1f).let { if (onClick != null) it.clickable(onClick = onClick) else it }) {
        Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(48.dp).height(72.dp).clip(RoundedCornerShape(4.dp)).background(MaterialTheme.colorScheme.surfaceVariant)) {
                row.image?.let { AsyncImage(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
            }
            Spacer(Modifier.size(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(row.seriesName ?: row.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (row.kind == DownloadKind.EPISODE) {
                    Text(row.fileName.substringBeforeLast('.'), style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(
                    detail(row, st),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (row.status == DownloadStatus.FAILED) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                )
                if (row.status != DownloadStatus.COMPLETED) {
                    val p = row.progress
                    if (p != null) LinearProgressIndicator(progress = { p }, Modifier.fillMaxWidth())
                    else if (row.status == DownloadStatus.DOWNLOADING) LinearProgressIndicator(Modifier.fillMaxWidth())
                }
            }
            actions()
            IconButton(onDelete, modifier = Modifier.tvFocus(androidx.compose.foundation.shape.RoundedCornerShape(50), 1.1f)) { Icon(Icons.Default.Delete, "Supprimer") }
        }
    }
}

private fun detail(row: DownloadEntity, st: EngineStatus): String {
    val size = buildString {
        append(formatBytes(row.receivedBytes))
        row.totalBytes?.takeIf { row.status != DownloadStatus.COMPLETED }?.let { append(" / ").append(formatBytes(it)) }
    }
    return when (row.status) {
        DownloadStatus.DOWNLOADING ->
            if (st.runningId == row.id && st.bytesPerSecond > 0) "$size · ${formatBytes(st.bytesPerSecond)}/s" else size
        DownloadStatus.QUEUED -> if (row.receivedBytes > 0) "En file · $size déjà reçus" else "En file d'attente"
        DownloadStatus.RETRYING -> listOfNotNull(st.retryNotes[row.id] ?: "Nouvel essai bientôt", row.error).joinToString(" · ")
        DownloadStatus.PAUSED -> "En pause · $size"
        DownloadStatus.FAILED -> row.error ?: "Échec"
        DownloadStatus.COMPLETED -> size
    }
}
