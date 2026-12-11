package io.tv2026.android.core.data

import io.tv2026.android.core.model.Episode
import io.tv2026.android.core.model.Season
import io.tv2026.android.core.model.SeriesInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class EpisodesTest {
    private fun ep(id: Long, season: Int, num: Int) =
        Episode(id, "E$num", season, num, "mp4", null, null, null, null)

    // Provider order is not guaranteed: seasons and episodes deliberately shuffled.
    private val info = SeriesInfo(
        seriesId = 7, name = "Test", plot = null, cast = null, director = null, genre = null, year = null, rating = null,
        cover = null, backdropUrls = emptyList(), trailer = null,
        seasons = listOf(
            Season(2, null, listOf(ep(21, 2, 1), ep(22, 2, 2))),
            Season(1, null, listOf(ep(12, 1, 2), ep(11, 1, 1), ep(13, 1, 3))),
        ),
    )

    @Test fun viewingOrder() = assertEquals(listOf(11L, 12, 13, 21, 22), info.episodesInOrder().map { it.episodeId })
    @Test fun nextInSeason() = assertEquals(12L, info.episodeAfter(11)?.episodeId)
    @Test fun nextSeasonAfterTheLastEpisode() = assertEquals(21L, info.episodeAfter(13)?.episodeId)
    @Test fun noneAfterTheLastOne() = assertNull(info.episodeAfter(22))
    @Test fun noneForAnUnknownEpisode() = assertNull(info.episodeAfter(99))
}
