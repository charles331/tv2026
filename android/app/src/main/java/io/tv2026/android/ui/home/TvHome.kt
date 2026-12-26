package io.tv2026.android.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import io.tv2026.android.core.data.CatalogRepository
import io.tv2026.android.core.data.ContinueItem
import io.tv2026.android.core.db.LiveStreamEntity
import io.tv2026.android.core.db.MediaKind
import io.tv2026.android.core.db.SeriesEntity
import io.tv2026.android.core.db.SortOrder
import io.tv2026.android.core.db.VodStreamEntity
import io.tv2026.android.core.player.PlayKind
import io.tv2026.android.core.player.PlayRequest
import io.tv2026.android.ui.catalog.PosterCard
import io.tv2026.android.ui.catalog.PosterItem
import io.tv2026.android.ui.common.CenteredMessage
import io.tv2026.android.ui.common.Pill
import io.tv2026.android.ui.common.TvKeepFocusedVisible
import io.tv2026.android.ui.common.ZappProgress
import io.tv2026.android.ui.common.appContainer
import io.tv2026.android.ui.common.factory
import io.tv2026.android.ui.common.tvFocus
import io.tv2026.android.ui.live.livePlayRequest
import io.tv2026.android.ui.player.PlayerActivity
import io.tv2026.android.ui.theme.ZappColors
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** The catalogue rows of the TV's Accueil: read again when the catalogue changes. Null until read. */
@OptIn(ExperimentalCoroutinesApi::class)
class TvHomeViewModel(repo: CatalogRepository, frenchOnly: Flow<Boolean>) : ViewModel() {
    private val films = combine(repo.vodCount(), frenchOnly) { n, fr -> n to fr }.distinctUntilChanged()
    private fun <T> Flow<T>.kept(): StateFlow<T?> = stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val added: StateFlow<List<VodStreamEntity>?> = films.mapLatest { (_, fr) -> repo.firstFilms(SortOrder.RECENT, fr) }.kept()
    val rated: StateFlow<List<VodStreamEntity>?> = films.mapLatest { (_, fr) -> repo.firstFilms(SortOrder.RATING, fr) }.kept()
    val series: StateFlow<List<SeriesEntity>?> = combine(repo.seriesCount(), frenchOnly) { n, fr -> n to fr }.distinctUntilChanged()
        .mapLatest { (_, fr) -> repo.firstSeries(SortOrder.RECENT, fr) }.kept()
}

/** What the top of the page is about. */
private class Hero(
    val key: String, val eyebrow: String, val title: String, val image: String?, val meta: List<String>, val rating: Double?,
    val progress: Float, val action: String, val plot: suspend () -> String?, val onPlay: () -> Unit, val onInfo: () -> Unit,
)

/**
 * Accueil on TV, as in the Samsung / LG app: one title over its artwork (the last one started,
 * else one of the best rated), then rows.
 */
@Composable
internal fun TvHomeScreen(
    resume: List<ContinueItem>, latest: ContinueItem?, trendingFilms: List<VodStreamEntity>, trendingSeries: List<SeriesEntity>,
    onOpenMovie: (Long) -> Unit, onOpenSeries: (Long) -> Unit,
    /** "Ce soir à la TV", null when there is nothing on. */
    tonight: (@Composable () -> Unit)?,
) {
    val container = appContainer()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val vm: TvHomeViewModel = viewModel(factory = factory { TvHomeViewModel(container.catalog, container.settings.frenchOnly) })
    val added by vm.added.collectAsStateWithLifecycle()
    val rated by vm.rated.collectAsStateWithLifecycle()
    val series by vm.series.collectAsStateWithLifecycle()
    val recents by produceState(emptyList<LiveStreamEntity>()) {
        value = runCatching { container.database.liveDao().recents().mapNotNull { container.catalog.live(it.streamId) } }.getOrDefault(emptyList())
    }

    val best = rated?.firstOrNull() ?: added?.firstOrNull()
    val hero = when {
        latest != null -> Hero(
            "${latest.kind}:${latest.id}", if (latest.upNext) "À suivre" else "Reprendre la lecture", latest.title, latest.image,
            listOfNotNull(latest.subtitle?.takeIf { it.isNotBlank() }, remaining(latest)), null, latest.progress,
            if (latest.upNext) "Lire la suite" else "Reprendre",
            plot = {
                val series = latest.parentId
                if (latest.kind == MediaKind.MOVIE) container.catalog.vodInfo(latest.id).plot
                else series?.let { container.catalog.seriesInfo(it).plot }
            },
            onPlay = { PlayerActivity.start(context, latest.request()) },
            onInfo = { openContinue(context, latest, onOpenMovie, onOpenSeries) },
        )
        best != null -> Hero(
            "best:${best.streamId}", if (rated.isNullOrEmpty()) "Ajouté récemment" else "Parmi les mieux notés",
            best.displayName.ifEmpty { best.name }, best.streamIcon, listOfNotNull(best.year?.toString()), best.rating, 0f, "Lecture",
            plot = { container.catalog.vodInfo(best.streamId).plot },
            onPlay = { PlayerActivity.start(context, PlayRequest(PlayKind.MOVIE, best.streamId, best.containerExtension, best.name, image = best.streamIcon)) },
            onInfo = { onOpenMovie(best.streamId) },
        )
        else -> null
    }
    if (hero == null) {
        // Null: still reading, nothing to say yet.
        if (rated != null && added != null) CenteredMessage("Rien à afficher pour l'instant.\nLancez « Tout mettre à jour » dans les Réglages.")
        return
    }

    val list = rememberLazyListState()
    val removeFocus = remember { mutableMapOf<String, FocusRequester>() }
    Box(Modifier.fillMaxSize()) {
        Backdrop(hero.image)
        // Room above a focused card for the title of its row.
        TvKeepFocusedVisible(before = 52.dp) {
            LazyColumn(Modifier.fillMaxSize(), list, contentPadding = PaddingValues(bottom = 40.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                item(key = "hero") {
                    // Coming back up to its buttons shows it whole, not just the buttons.
                    HeroBlock(hero, Modifier.onFocusChanged { if (it.hasFocus) scope.launch { list.animateScrollToItem(0) } })
                }
                if (resume.isNotEmpty()) item(key = "resume") {
                    HomeRow("Reprendre") {
                        items(resume, key = { "${it.kind}:${it.id}" }) { item ->
                            val key = "${item.kind}:${item.id}"
                            ContinueCard(
                                item, onPlay = { openContinue(context, item, onOpenMovie, onOpenSeries) },
                                onRemove = {
                                    // The focus moves to a neighbour before this card goes.
                                    val i = resume.indexOf(item)
                                    (resume.getOrNull(i + 1) ?: resume.getOrNull(i - 1))
                                        ?.let { removeFocus["${it.kind}:${it.id}"] }?.let { runCatching { it.requestFocus() } }
                                    scope.launch { container.home.removeContinue(item) }
                                },
                                removeFocus = removeFocus.getOrPut(key) { FocusRequester() }, focusKey = "c:$key",
                                modifier = Modifier.width(190.dp), wide = true,
                            )
                        }
                    }
                }
                if (recents.isNotEmpty()) item(key = "channels") {
                    HomeRow("Chaînes récentes") {
                        items(recents, key = { it.streamId }) { ch -> ChannelCard(ch) { PlayerActivity.start(context, livePlayRequest(ch)) } }
                    }
                }
                tonight?.let { item(key = "tonight") { it() } }
                films("Tendances films", "tm", trendingFilms, onOpenMovie)
                shows("Tendances séries", "ts", trendingSeries, onOpenSeries)
                films("Ajoutés récemment", "add", added.orEmpty(), onOpenMovie)
                films("Les mieux notés", "best", rated.orEmpty(), onOpenMovie)
                shows("Séries", "ser", series.orEmpty(), onOpenSeries)
            }
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.films(title: String, key: String, list: List<VodStreamEntity>, onOpen: (Long) -> Unit) {
    if (list.isEmpty()) return
    item(key = key) {
        HomeRow(title) {
            items(list, key = { it.streamId }) { v ->
                Box(Modifier.width(112.dp)) {
                    PosterCard(PosterItem(v.streamId, v.displayName.ifEmpty { v.name }, v.streamIcon, v.rating, v.year, v.versionCount), focusKey = "$key:${v.streamId}") { onOpen(v.streamId) }
                }
            }
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.shows(title: String, key: String, list: List<SeriesEntity>, onOpen: (Long) -> Unit) {
    if (list.isEmpty()) return
    item(key = key) {
        HomeRow(title) {
            items(list, key = { it.seriesId }) { s ->
                Box(Modifier.width(112.dp)) {
                    PosterCard(PosterItem(s.seriesId, s.displayName.ifEmpty { s.name }, s.cover, s.rating, s.year, s.versionCount), focusKey = "$key:${s.seriesId}") { onOpen(s.seriesId) }
                }
            }
        }
    }
}

/** The artwork behind the top of the page, fading into the background. */
@Composable
private fun Backdrop(image: String?) {
    if (image == null) return
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.align(Alignment.TopEnd).fillMaxWidth(0.76f).height(380.dp)) {
            AsyncImage(image, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alignment = androidx.compose.ui.BiasAlignment(0f, -0.4f))
            Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to ZappColors.Ink, 0.25f to ZappColors.Ink.copy(alpha = 0.82f), 0.8f to ZappColors.Ink.copy(alpha = 0.15f))))
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Transparent, 1f to ZappColors.Ink)))
        }
    }
}

@Composable
private fun HeroBlock(hero: Hero, modifier: Modifier) {
    // The provider's summary, asked for once per title; nothing is shown when it has none.
    var plot by remember(hero.key) { mutableStateOf<String?>(null) }
    LaunchedEffect(hero.key) { plot = runCatching { hero.plot() }.getOrNull()?.takeIf { it.isNotBlank() } }
    Row(
        modifier.fillMaxWidth().heightIn(min = 320.dp).padding(start = 20.dp, end = 76.dp, top = 48.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(32.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Text(hero.eyebrow, style = MaterialTheme.typography.labelLarge, color = ZappColors.Butter)
            Text(hero.title, style = MaterialTheme.typography.displaySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                hero.meta.forEach { Text(it, style = MaterialTheme.typography.bodyMedium, color = ZappColors.Soft, maxLines = 1) }
                hero.rating?.takeIf { it > 0 }?.let { Text("★ %.1f".format(it), style = MaterialTheme.typography.labelLarge, color = ZappColors.Butter) }
            }
            if (hero.progress > 0f) ZappProgress(hero.progress, Modifier.width(280.dp))
            plot?.let { Text(it, Modifier.widthIn(max = 420.dp), style = MaterialTheme.typography.bodyMedium, color = ZappColors.Soft, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Button(hero.onPlay, Modifier.tvFocus(Pill, 1.05f)) {
                    Icon(Icons.Default.PlayArrow, null)
                    Text(hero.action, Modifier.padding(start = 6.dp))
                }
                OutlinedButton(
                    hero.onInfo, Modifier.tvFocus(Pill, 1.05f),
                    colors = androidx.compose.material3.ButtonDefaults.outlinedButtonColors(containerColor = ZappColors.Overlay.copy(alpha = 0.85f), contentColor = ZappColors.Chalk),
                ) { Text("Plus d'infos") }
            }
        }
        if (hero.image != null) AsyncImage(
            hero.image, null, Modifier.size(150.dp, 225.dp).clip(RoundedCornerShape(11.dp)).background(ZappColors.Overlay), contentScale = ContentScale.Crop,
        )
    }
}

@Composable
private fun ChannelCard(ch: LiveStreamEntity, onWatch: () -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Row(
        Modifier.width(220.dp).height(54.dp).tvFocus(shape, 1.05f).clip(shape).background(ZappColors.Raised).clickable(onClick = onWatch).padding(horizontal = 11.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.width(46.dp).fillMaxHeight().padding(vertical = 11.dp).clip(RoundedCornerShape(6.dp)).background(ZappColors.Overlay)) {
            ch.icon?.let { AsyncImage(it, null, Modifier.fillMaxSize().padding(3.dp), contentScale = ContentScale.Fit) }
        }
        Text(ch.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
