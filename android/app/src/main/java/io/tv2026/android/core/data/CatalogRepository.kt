package io.tv2026.android.core.data

import androidx.paging.Pager
import androidx.paging.PagingConfig
import androidx.paging.PagingData
import io.tv2026.android.core.db.CatalogDao
import io.tv2026.android.core.db.CatalogKind
import io.tv2026.android.core.db.CatalogQuery
import io.tv2026.android.core.db.CategoryEntity
import io.tv2026.android.core.db.LiveStreamEntity
import io.tv2026.android.core.db.SeriesEntity
import io.tv2026.android.core.db.SortOrder
import io.tv2026.android.core.db.VodStreamEntity
import io.tv2026.android.core.model.AccountInfo
import io.tv2026.android.core.model.Category
import io.tv2026.android.core.model.CredentialsStatus
import io.tv2026.android.core.model.EpgEntry
import io.tv2026.android.core.model.SeriesInfo
import io.tv2026.android.core.model.VodInfo
import io.tv2026.android.core.model.XtreamCredentials
import io.tv2026.android.core.net.XtreamClient
import io.tv2026.android.core.net.XtreamErrorKind
import io.tv2026.android.core.net.XtreamException
import io.tv2026.android.core.player.PlayKind
import io.tv2026.android.core.player.PlayRequest
import io.tv2026.android.core.security.CredentialStore
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class RefreshResult(val categories: Int, val items: Int)

/**
 * Single entry point for provider metadata and the local cache — the Android
 * counterpart of the desktop catalog/series/live services + repos.
 * Refreshes fetch from the provider then atomically replace the cached rows;
 * the UI only ever reads from Room (paged), never the raw 26k-item lists.
 */
class CatalogRepository(
    private val dao: CatalogDao,
    private val credentialStore: CredentialStore,
    private val clientFactory: (XtreamCredentials) -> XtreamClient = { XtreamClient(it) },
) {
    private val _credentials = MutableStateFlow(credentialStore.status())
    val credentials: StateFlow<CredentialsStatus> = _credentials.asStateFlow()

    private fun client(): XtreamClient {
        val creds = credentialStore.get()
            ?: throw XtreamException(XtreamErrorKind.NO_CREDENTIALS, "No provider configured. Open Settings.")
        return clientFactory(creds)
    }

    /** Validates the credentials against the provider before storing them. */
    suspend fun saveCredentials(creds: XtreamCredentials): AccountInfo {
        val info = clientFactory(creds).getAccountInfo()
        credentialStore.set(creds)
        _credentials.value = credentialStore.status()
        return info
    }

    fun clearCredentials() {
        credentialStore.clear()
        _credentials.value = credentialStore.status()
    }

    suspend fun testConnection(): AccountInfo = client().getAccountInfo()

    // ------------------------------------------------------------ refresh

    suspend fun refreshVod(): RefreshResult = coroutineScope {
        val c = client()
        val cats = async { c.getVodCategories() }
        val streams = async { c.getVodStreams() }
        val catRows = cats.await().toEntities(CatalogKind.VOD)
        val rows = streams.await().map {
            VodStreamEntity(
                streamId = it.streamId, name = it.name, searchName = SearchText.normalize(it.name),
                streamIcon = it.streamIcon, rating = it.rating, containerExtension = it.containerExtension,
                categoryId = it.categoryId, year = it.year, addedAt = it.addedAt, tmdbId = it.tmdbId,
            )
        }
        dao.replaceVod(catRows, groupVod(rows, catRows))
        RefreshResult(catRows.size, rows.size)
    }

    suspend fun refreshSeries(): RefreshResult = coroutineScope {
        val c = client()
        val cats = async { c.getSeriesCategories() }
        val list = async { c.getSeries() }
        val catRows = cats.await().toEntities(CatalogKind.SERIES)
        val rows = list.await().map {
            SeriesEntity(
                seriesId = it.seriesId, name = it.name, searchName = SearchText.normalize(it.name),
                cover = it.cover, rating = it.rating, categoryId = it.categoryId, year = it.year,
                lastModified = it.lastModified, plot = it.plot, genre = it.genre, tmdbId = it.tmdbId,
            )
        }
        dao.replaceSeries(catRows, groupSeries(rows, catRows))
        RefreshResult(catRows.size, rows.size)
    }

    // ------------------------------------------------------------ versions

    private fun groupVod(rows: List<VodStreamEntity>, cats: List<CategoryEntity>): List<VodStreamEntity> {
        val catName = cats.associate { it.categoryId to it.categoryName }
        val out = Versions.group(rows.map { Versions.Input(it.streamId, it.name, it.year, catName[it.categoryId], it.tmdbId) })
            .associateBy { it.id }
        return rows.map { r ->
            out[r.streamId]?.let { o -> r.copy(groupKey = o.groupKey, displayName = o.displayName, versionLabel = o.label, versionRank = o.rank, versionCount = o.count) } ?: r
        }
    }

    private fun groupSeries(rows: List<SeriesEntity>, cats: List<CategoryEntity>): List<SeriesEntity> {
        val catName = cats.associate { it.categoryId to it.categoryName }
        val out = Versions.group(rows.map { Versions.Input(it.seriesId, it.name, it.year, catName[it.categoryId], it.tmdbId) })
            .associateBy { it.id }
        return rows.map { r ->
            out[r.seriesId]?.let { o -> r.copy(groupKey = o.groupKey, displayName = o.displayName, versionLabel = o.label, versionRank = o.rank, versionCount = o.count) } ?: r
        }
    }

    /** After an app update that added grouping: group the cached catalogue without a network refresh. */
    suspend fun regroupIfNeeded() {
        if (dao.vodNeedsGrouping()) dao.rewriteVod(groupVod(dao.allVod(), dao.categoryList(CatalogKind.VOD)))
        if (dao.seriesNeedsGrouping()) dao.rewriteSeries(groupSeries(dao.allSeries(), dao.categoryList(CatalogKind.SERIES)))
    }

    /** All copies of a film, preferred first (a single-element list when it has none). */
    fun vodVersions(id: Long): Flow<List<VodStreamEntity>> = dao.vodVersions(id)
    fun seriesVersions(id: Long): Flow<List<SeriesEntity>> = dao.seriesVersions(id)

    suspend fun refreshLive(): RefreshResult = coroutineScope {
        val c = client()
        val cats = async { c.getLiveCategories() }
        val list = async { c.getLiveStreams() }
        val catRows = cats.await().toEntities(CatalogKind.LIVE)
        val rows = list.await().mapIndexed { i, it ->
            LiveStreamEntity(
                streamId = it.streamId, name = it.name, searchName = SearchText.normalize(it.name),
                icon = it.icon, number = it.number, epgChannelId = it.epgChannelId,
                categoryId = it.categoryId, hasArchive = it.hasArchive, position = i,
            )
        }
        dao.replaceLive(catRows, rows)
        RefreshResult(catRows.size, rows.size)
    }

    // ------------------------------------------------------------ reads

    fun categories(kind: CatalogKind): Flow<List<CategoryEntity>> = dao.categories(kind)

    fun vodCount(): Flow<Int> = dao.vodCount()
    fun seriesCount(): Flow<Int> = dao.seriesCount()
    fun liveCount(): Flow<Int> = dao.liveCount()

    fun vodPager(categoryId: String?, search: String, sort: SortOrder): Flow<PagingData<VodStreamEntity>> =
        Pager(PAGING) { dao.vodPaging(CatalogQuery.build("vod_streams", categoryId, search, sort, "added_at", groupIdColumn = "stream_id")) }.flow

    fun seriesPager(categoryId: String?, search: String, sort: SortOrder): Flow<PagingData<SeriesEntity>> =
        Pager(PAGING) { dao.seriesPaging(CatalogQuery.build("series", categoryId, search, sort, "last_modified", groupIdColumn = "series_id")) }.flow

    fun livePager(categoryId: String?, search: String): Flow<PagingData<LiveStreamEntity>> =
        Pager(PAGING) {
            dao.livePaging(CatalogQuery.build("live_streams", categoryId, search, SortOrder.PROVIDER, "position"))
        }.flow

    suspend fun vod(id: Long): VodStreamEntity? = dao.vod(id)
    suspend fun vodInfo(id: Long): VodInfo = client().getVodInfo(id)
    suspend fun seriesInfo(id: Long): SeriesInfo = client().getSeriesInfo(id)
    suspend fun shortEpg(streamId: Long): List<EpgEntry> = client().getShortEpg(streamId, 2)

    /**
     * Stable (unsigned) provider URL for [req]. It embeds the credentials: hand
     * it straight to the player, never log, display or persist it.
     */
    fun mediaUrl(req: PlayRequest): String {
        val c = client()
        return when (req.kind) {
            PlayKind.MOVIE -> c.buildMovieUrl(req.id, req.ext)
            PlayKind.EPISODE -> c.buildEpisodeUrl(req.id, req.ext)
            PlayKind.LIVE -> c.buildLiveUrl(req.id, req.ext.ifBlank { "ts" })
        }
    }

    /** Provider URL of a download (credentials read now, never stored with the item). */
    fun downloadUrl(item: io.tv2026.android.core.download.DownloadEntity): String {
        val c = client()
        return when (item.kind) {
            io.tv2026.android.core.download.DownloadKind.MOVIE -> c.buildMovieUrl(item.streamId, item.containerExtension)
            io.tv2026.android.core.download.DownloadKind.EPISODE -> c.buildEpisodeUrl(item.streamId, item.containerExtension)
        }
    }

    private companion object {
        val PAGING = PagingConfig(pageSize = 60, prefetchDistance = 30, enablePlaceholders = false)
    }
}

private fun List<Category>.toEntities(kind: CatalogKind) =
    mapIndexed { i, c -> CategoryEntity(kind, c.categoryId, c.categoryName, c.parentId, i) }
