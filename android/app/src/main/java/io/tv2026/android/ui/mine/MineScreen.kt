package io.tv2026.android.ui.mine

import io.tv2026.android.ui.common.TvTitle
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import io.tv2026.android.core.db.CatalogKind
import io.tv2026.android.ui.common.CenteredMessage
import io.tv2026.android.ui.common.LocalTvMode
import io.tv2026.android.ui.common.TvKeepFocusedVisible
import io.tv2026.android.ui.common.ZappChip
import io.tv2026.android.ui.common.appContainer
import io.tv2026.android.ui.common.factory
import io.tv2026.android.ui.common.rememberTvChipRow
import io.tv2026.android.ui.common.tvChipRow
import io.tv2026.android.ui.common.tvSelectedChip
import io.tv2026.android.ui.downloads.DownloadsScreen
import io.tv2026.android.ui.home.ContinueCard
import io.tv2026.android.ui.home.HomeViewModel
import io.tv2026.android.ui.home.ListCard
import io.tv2026.android.ui.home.openContinue
import kotlinx.coroutines.launch

enum class MineSection(val label: String) { STARTED("En cours"), LIST("Ma liste"), DOWNLOADS("Téléchargés") }

/** "Mes titres": what was started, "Ma liste" and the downloads, in one place. */
@Composable
fun MineScreen(section: MineSection, onSection: (MineSection) -> Unit, onOpenMovie: (Long) -> Unit, onOpenSeries: (Long) -> Unit) {
    val chips = rememberTvChipRow()
    val tv = LocalTvMode.current
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = if (tv) 12.dp else 8.dp).tvChipRow(chips),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            MineSection.entries.forEach { s ->
                ZappChip(s == section, { onSection(s) }, s.label, Modifier.tvSelectedChip(chips, s == section))
            }
        }
        Box(Modifier.weight(1f)) {
            when (section) {
                MineSection.STARTED -> Started(onOpenMovie, onOpenSeries)
                MineSection.LIST -> MyListGrid(onOpenMovie, onOpenSeries)
                MineSection.DOWNLOADS -> DownloadsScreen()
            }
        }
    }
}

/** TV: "Ma liste" and "Bibliothèque" (the downloads) have their own entry in the menu. */
@Composable
fun TvMyListScreen(onOpenMovie: (Long) -> Unit, onOpenSeries: (Long) -> Unit) = Column(Modifier.fillMaxSize()) {
    TvTitle("Ma liste", Modifier.padding(vertical = 12.dp))
    MyListGrid(onOpenMovie, onOpenSeries)
}

@Composable
fun TvLibraryScreen() = Column(Modifier.fillMaxSize()) {
    TvTitle("Bibliothèque", Modifier.padding(vertical = 12.dp))
    DownloadsScreen()
}

@Composable
private fun mineViewModel(): HomeViewModel {
    val c = appContainer()
    return viewModel(factory = factory { HomeViewModel(c.home, c.newEpisodes, c.myList) })
}

@Composable
private fun Started(onOpenMovie: (Long) -> Unit, onOpenSeries: (Long) -> Unit) {
    val home = appContainer().home
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val itemsOrNull by mineViewModel().resume.collectAsStateWithLifecycle()
    val list = itemsOrNull ?: return
    if (list.isEmpty()) return CenteredMessage("Les films et séries commencés apparaîtront ici, pour reprendre où vous en étiez.")
    CardGrid(list, { "${it.kind}:${it.id}" }) { item, focus, leave ->
        ContinueCard(
            item, onPlay = { openContinue(context, item, onOpenMovie, onOpenSeries) },
            onRemove = { leave(); scope.launch { home.removeContinue(item) } },
            removeFocus = focus, focusKey = "c:${item.kind}:${item.id}", modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun MyListGrid(onOpenMovie: (Long) -> Unit, onOpenSeries: (Long) -> Unit) {
    val myList = appContainer().myList
    val scope = rememberCoroutineScope()
    val itemsOrNull by mineViewModel().myList.collectAsStateWithLifecycle()
    val list = itemsOrNull ?: return
    if (list.isEmpty()) return CenteredMessage("Votre liste est vide.\nUtilisez « Ma liste » sur la fiche d'un film ou d'une série.")
    CardGrid(list, { "${it.entry.kind}:${it.entry.id}" }) { item, focus, leave ->
        val e = item.entry
        val film = e.kind == CatalogKind.VOD
        ListCard(
            e.title, e.image, if (film) "Film" else "Série", progress = 0f, newEpisodes = 0, playIcon = false,
            onPlay = { if (film) onOpenMovie(e.id) else onOpenSeries(e.id) },
            onRemove = { leave(); scope.launch { myList.remove(e.kind, e.id) } },
            removeFocus = focus, focusKey = "l:${e.kind}:${e.id}", modifier = Modifier.fillMaxWidth(), versions = item.versions,
        )
    }
}

/** [card]: its focus requester, and what to call before removing it (the remote's focus moves to a neighbour). */
@Composable
private fun <T : Any> CardGrid(list: List<T>, key: (T) -> String, card: @Composable (T, FocusRequester, () -> Unit) -> Unit) {
    val focus = remember { mutableMapOf<String, FocusRequester>() }
    val tv = LocalTvMode.current
    TvKeepFocusedVisible {
        LazyVerticalGrid(
            GridCells.Adaptive(if (tv) 130.dp else 104.dp),
            Modifier.fillMaxSize(),
            contentPadding = if (tv) PaddingValues(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 48.dp) else PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            items(list, key = key) { item ->
                card(item, focus.getOrPut(key(item)) { FocusRequester() }) {
                    val i = list.indexOf(item)
                    (list.getOrNull(i + 1) ?: list.getOrNull(i - 1))?.let { focus[key(it)] }?.let { runCatching { it.requestFocus() } }
                }
            }
        }
    }
}
