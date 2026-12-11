package io.tv2026.android.core.data

import io.tv2026.android.core.model.Episode
import io.tv2026.android.core.model.SeriesInfo
import io.tv2026.android.core.player.PlayKind
import io.tv2026.android.core.player.PlayRequest

/** All episodes in viewing order: seasons by number, then episodes by number. */
fun SeriesInfo.episodesInOrder(): List<Episode> =
    seasons.sortedBy { it.seasonNumber }.flatMap { s -> s.episodes.sortedBy { it.episodeNum } }

/** The episode after [episodeId] (next in the season, else first of the next season), or null. */
fun SeriesInfo.episodeAfter(episodeId: Long): Episode? {
    val all = episodesInOrder()
    val i = all.indexOfFirst { it.episodeId == episodeId }
    return if (i < 0) null else all.getOrNull(i + 1)
}

/** "S1 É3 · Titre". */
fun Episode.label(): String = "S$season É$episodeNum · $title"

fun SeriesInfo.playRequest(ep: Episode) =
    PlayRequest(PlayKind.EPISODE, ep.episodeId, ep.containerExtension, name, ep.label(), parentId = seriesId, image = cover)
