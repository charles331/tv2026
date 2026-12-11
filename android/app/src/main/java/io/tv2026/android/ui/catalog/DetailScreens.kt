package io.tv2026.android.ui.catalog

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.clickable
import androidx.compose.ui.Alignment
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import io.tv2026.android.core.db.MediaKind
import io.tv2026.android.core.download.DownloadKind
import io.tv2026.android.core.download.DownloadRequest
import io.tv2026.android.core.download.DownloadStatus
import io.tv2026.android.ui.downloads.DownloadButton
import io.tv2026.android.ui.downloads.DownloadIconButton
import io.tv2026.android.ui.downloads.rememberDownload
import io.tv2026.android.ui.downloads.rememberEnqueue
import io.tv2026.android.core.player.PlayKind
import io.tv2026.android.core.player.PlayRequest
import io.tv2026.android.ui.player.PlayerActivity
import io.tv2026.android.ui.player.formatTime
import io.tv2026.android.core.model.SeriesInfo
import io.tv2026.android.core.model.VodInfo
import io.tv2026.android.ui.common.CenteredMessage
import io.tv2026.android.ui.common.appContainer
import io.tv2026.android.ui.common.formatDuration
import io.tv2026.android.ui.common.userMessage

/** Loading / error / data, for the one-shot detail fetches. */
sealed interface Load<out T> {
    data object Loading : Load<Nothing>
    data class Error(val message: String) : Load<Nothing>
    data class Ready<T>(val data: T) : Load<T>
}

@Composable
private fun <T> rememberLoad(key: Any, fetch: suspend () -> T): Load<T> {
    var state by remember(key) { mutableStateOf<Load<T>>(Load.Loading) }
    LaunchedEffect(key) {
        state = try {
            Load.Ready(fetch())
        } catch (e: Exception) {
            Load.Error(e.userMessage())
        }
    }
    return state
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DetailScaffold(title: String, onBack: () -> Unit, content: @Composable (Modifier) -> Unit) {
    // Nested in the main Scaffold, which already applies the system-bar insets.
    Scaffold(
        contentWindowInsets = WindowInsets(0),
        topBar = {
            TopAppBar(
                title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour") } },
                windowInsets = WindowInsets(0),
            )
        },
    ) { padding -> content(Modifier.padding(padding)) }
}

@Composable
private fun PlayButtons(resumeMs: Long?, onPlay: () -> Unit, download: @Composable () -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = onPlay) {
            Icon(Icons.Default.PlayArrow, null)
            Text(if (resumeMs != null) "Reprendre à ${formatTime(resumeMs)}" else "Lire")
        }
        download()
    }
}

@Composable
fun MovieDetailScreen(streamId: Long, onBack: () -> Unit) {
    val repo = appContainer().catalog
    val load = rememberLoad(streamId) { repo.vodInfo(streamId) }
    val title = (load as? Load.Ready)?.data?.name ?: ""
    DetailScaffold(title, onBack) { mod ->
        when (load) {
            Load.Loading -> CenteredMessage("Chargement…", mod, loading = true)
            is Load.Error -> CenteredMessage(load.message, mod)
            is Load.Ready -> MovieBody(load.data, mod)
        }
    }
}

@Composable
private fun MovieBody(info: VodInfo, modifier: Modifier) {
    val context = LocalContext.current
    val progressDao = appContainer().database.progressDao()
    val resume by remember(info.streamId) { progressDao.observe(MediaKind.MOVIE, info.streamId) }.collectAsStateWithLifecycle(null)
    LazyColumn(modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Poster(info.posterUrl, Modifier.width(130.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(info.name, style = MaterialTheme.typography.titleLarge)
                    info.title?.takeIf { it != info.name }?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                    Meta(listOfNotNull(info.year?.toString(), formatDuration(info.durationSecs), info.genre))
                    info.rating?.takeIf { it > 0 }?.let { Text("★ %.1f".format(it)) }
                    info.director?.let { Meta(listOf("Réalisation : $it")) }
                }
            }
        }
        item {
            val dl = rememberDownload(DownloadKind.MOVIE, info.streamId)
            PlayButtons(
                resume?.positionMs,
                onPlay = { PlayerActivity.start(context, PlayRequest(PlayKind.MOVIE, info.streamId, info.containerExtension, info.name)) },
            ) {
                DownloadButton(dl) {
                    DownloadRequest(DownloadKind.MOVIE, info.streamId, info.name, info.containerExtension, image = info.posterUrl)
                }
            }
            if (dl?.status == DownloadStatus.COMPLETED) Meta(listOf("Lecture depuis le fichier téléchargé, sans connexion."))
        }
        info.plot?.let { item { Text(it, style = MaterialTheme.typography.bodyMedium) } }
        info.cast?.let { item { Meta(listOf("Avec : $it")) } }
        info.trailer?.let { url ->
            item {
                OutlinedButton(onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }) {
                    Text("Bande-annonce")
                }
            }
        }
    }
}

@Composable
fun SeriesDetailScreen(seriesId: Long, onBack: () -> Unit) {
    val repo = appContainer().catalog
    val load = rememberLoad(seriesId) { repo.seriesInfo(seriesId) }
    val title = (load as? Load.Ready)?.data?.name ?: ""
    DetailScaffold(title, onBack) { mod ->
        when (load) {
            Load.Loading -> CenteredMessage("Chargement…", mod, loading = true)
            is Load.Error -> CenteredMessage(load.message, mod)
            is Load.Ready -> SeriesBody(load.data, mod)
        }
    }
}

@Composable
private fun SeriesBody(info: SeriesInfo, modifier: Modifier) {
    val context = LocalContext.current
    val progressDao = appContainer().database.progressDao()
    val progress by remember(info.seriesId) { progressDao.observeAll(MediaKind.EPISODE) }.collectAsStateWithLifecycle(emptyList())
    val resumeById = progress.associate { it.mediaId to it }
    var seasonIndex by rememberSaveable(info.seriesId) { mutableIntStateOf(0) }
    val season = info.seasons.getOrNull(seasonIndex)
    LazyColumn(modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Poster(info.cover, Modifier.width(130.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(info.name, style = MaterialTheme.typography.titleLarge)
                    Meta(listOfNotNull(info.year?.toString(), info.genre, "${info.seasons.size} saison(s)"))
                    info.rating?.takeIf { it > 0 }?.let { Text("★ %.1f".format(it)) }
                }
            }
        }
        info.plot?.let { item { Text(it, style = MaterialTheme.typography.bodyMedium) } }
        if (info.seasons.isEmpty()) {
            item { Meta(listOf("Aucun épisode disponible.")) }
        } else {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(info.seasons.size) { i ->
                        FilterChip(i == seasonIndex, { seasonIndex = i }, { Text("Saison ${info.seasons[i].seasonNumber}") })
                    }
                }
            }
            season?.takeIf { it.episodes.isNotEmpty() }?.let { s ->
                item {
                    val enqueue = rememberEnqueue()
                    OutlinedButton(onClick = { s.episodes.forEach { enqueue(episodeRequest(info, it)) } }) {
                        Icon(Icons.Default.Download, null)
                        Text("Télécharger la saison ${s.seasonNumber} (${s.episodes.size})")
                    }
                }
            }
            items(season?.episodes ?: emptyList(), key = { it.episodeId }) { ep ->
                Column(
                    Modifier.fillMaxWidth().clickable {
                        PlayerActivity.start(
                            context,
                            PlayRequest(PlayKind.EPISODE, ep.episodeId, ep.containerExtension, info.name,
                                "S${ep.season} É${ep.episodeNum} · ${ep.title}"),
                        )
                    },
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.PlayArrow, null, tint = MaterialTheme.colorScheme.primary)
                        Text("${ep.episodeNum}. ${ep.title}", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                        DownloadIconButton(rememberDownload(DownloadKind.EPISODE, ep.episodeId)) {
                            episodeRequest(info, ep)
                        }
                    }
                    Meta(listOfNotNull(
                        formatDuration(ep.durationSecs),
                        ep.containerExtension.uppercase(),
                        resumeById[ep.episodeId]?.let { "reprise à ${formatTime(it.positionMs)}" },
                    ))
                    ep.plot?.let { Text(it, style = MaterialTheme.typography.bodySmall, maxLines = 3, overflow = TextOverflow.Ellipsis) }
                    HorizontalDivider(Modifier.padding(top = 8.dp))
                }
            }
        }
    }
}

private fun episodeRequest(info: SeriesInfo, ep: io.tv2026.android.core.model.Episode) = DownloadRequest(
    kind = DownloadKind.EPISODE, streamId = ep.episodeId, name = "${info.name} S${ep.season}É${ep.episodeNum}",
    containerExtension = ep.containerExtension, image = info.cover, seriesId = info.seriesId,
    seriesName = info.name, season = ep.season, episodeNum = ep.episodeNum, episodeTitle = ep.title,
)

@Composable
private fun Poster(url: String?, modifier: Modifier) {
    Box(modifier.aspectRatio(2f / 3f).clip(RoundedCornerShape(8.dp)).background(MaterialTheme.colorScheme.surfaceVariant)) {
        if (url != null) AsyncImage(url, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
    }
}

@Composable
private fun Meta(parts: List<String>) {
    if (parts.isNotEmpty()) {
        Text(parts.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
