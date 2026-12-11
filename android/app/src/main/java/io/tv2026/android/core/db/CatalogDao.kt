package io.tv2026.android.core.db

import androidx.paging.PagingSource
import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RawQuery
import androidx.room.Transaction
import androidx.sqlite.db.SupportSQLiteQuery
import kotlinx.coroutines.flow.Flow

@Dao
abstract class CatalogDao {
    // ------------------------------------------------------------ categories

    @Query("SELECT * FROM categories WHERE kind = :kind")
    abstract suspend fun categoryList(kind: CatalogKind): List<CategoryEntity>

    @Query("SELECT * FROM categories WHERE kind = :kind ORDER BY position")
    abstract fun categories(kind: CatalogKind): Flow<List<CategoryEntity>>

    @Query("DELETE FROM categories WHERE kind = :kind")
    abstract suspend fun deleteCategories(kind: CatalogKind)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    abstract suspend fun insertCategories(rows: List<CategoryEntity>)

    // ------------------------------------------------------------ VOD

    @RawQuery(observedEntities = [VodStreamEntity::class])
    abstract fun vodPaging(query: SupportSQLiteQuery): PagingSource<Int, VodStreamEntity>

    @Query("SELECT * FROM vod_streams WHERE stream_id = :id")
    abstract suspend fun vod(id: Long): VodStreamEntity?

    @Query("SELECT * FROM vod_streams WHERE group_key = (SELECT group_key FROM vod_streams WHERE stream_id = :id) AND group_key != '' ORDER BY version_rank DESC, stream_id")
    abstract fun vodVersions(id: Long): Flow<List<VodStreamEntity>>

    @Query("SELECT * FROM vod_streams")
    abstract suspend fun allVod(): List<VodStreamEntity>

    @Query("SELECT EXISTS(SELECT 1 FROM vod_streams WHERE group_key = '')")
    abstract suspend fun vodNeedsGrouping(): Boolean

    @Query("SELECT COUNT(*) FROM vod_streams")
    abstract fun vodCount(): Flow<Int>

    @Query("DELETE FROM vod_streams")
    abstract suspend fun deleteVod()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    abstract suspend fun insertVod(rows: List<VodStreamEntity>)

    @Transaction
    open suspend fun replaceVod(categories: List<CategoryEntity>, rows: List<VodStreamEntity>) {
        deleteCategories(CatalogKind.VOD)
        insertCategories(categories)
        deleteVod()
        rows.chunked(CHUNK).forEach { insertVod(it) }
    }

    // ------------------------------------------------------------ series

    @RawQuery(observedEntities = [SeriesEntity::class])
    abstract fun seriesPaging(query: SupportSQLiteQuery): PagingSource<Int, SeriesEntity>

    @Query("SELECT * FROM series WHERE series_id = :id")
    abstract suspend fun series(id: Long): SeriesEntity?

    @Query("SELECT * FROM series WHERE group_key = (SELECT group_key FROM series WHERE series_id = :id) AND group_key != '' ORDER BY version_rank DESC, series_id")
    abstract fun seriesVersions(id: Long): Flow<List<SeriesEntity>>

    @Query("SELECT * FROM series")
    abstract suspend fun allSeries(): List<SeriesEntity>

    @Query("SELECT EXISTS(SELECT 1 FROM series WHERE group_key = '')")
    abstract suspend fun seriesNeedsGrouping(): Boolean

    @Query("SELECT COUNT(*) FROM series")
    abstract fun seriesCount(): Flow<Int>

    @Query("DELETE FROM series")
    abstract suspend fun deleteSeries()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    abstract suspend fun insertSeries(rows: List<SeriesEntity>)

    @Transaction
    open suspend fun replaceSeries(categories: List<CategoryEntity>, rows: List<SeriesEntity>) {
        deleteCategories(CatalogKind.SERIES)
        insertCategories(categories)
        deleteSeries()
        rows.chunked(CHUNK).forEach { insertSeries(it) }
    }

    // ------------------------------------------------------------ live

    @RawQuery(observedEntities = [LiveStreamEntity::class])
    abstract fun livePaging(query: SupportSQLiteQuery): PagingSource<Int, LiveStreamEntity>

    @Query("SELECT * FROM live_streams WHERE stream_id = :id")
    abstract suspend fun live(id: Long): LiveStreamEntity?

    @Query("SELECT COUNT(*) FROM live_streams")
    abstract fun liveCount(): Flow<Int>

    @Query("DELETE FROM live_streams")
    abstract suspend fun deleteLive()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    abstract suspend fun insertLive(rows: List<LiveStreamEntity>)

    @Transaction
    open suspend fun replaceLive(categories: List<CategoryEntity>, rows: List<LiveStreamEntity>) {
        deleteCategories(CatalogKind.LIVE)
        insertCategories(categories)
        deleteLive()
        rows.chunked(CHUNK).forEach { insertLive(it) }
    }

    @Transaction
    open suspend fun rewriteVod(rows: List<VodStreamEntity>) { rows.chunked(CHUNK).forEach { insertVod(it) } }

    @Transaction
    open suspend fun rewriteSeries(rows: List<SeriesEntity>) { rows.chunked(CHUNK).forEach { insertSeries(it) } }

    private companion object {
        const val CHUNK = 500
    }
}
