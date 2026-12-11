package io.tv2026.android.core.db

import androidx.room.RoomDatabase
import androidx.paging.PagingSource
import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RawQuery
import androidx.room.Transaction
import androidx.sqlite.db.SupportSQLiteQuery
import io.tv2026.android.core.data.Versions
import kotlinx.coroutines.flow.Flow

/** The five columns grouping needs (see core/data/Versions.kt), for films and series alike. */
data class GroupingRow(
    val id: Long,
    val name: String,
    val year: Int?,
    @ColumnInfo(name = "category_id") val categoryId: String,
    @ColumnInfo(name = "tmdb_id") val tmdbId: Long?,
)

@Dao
abstract class CatalogDao(private val db: RoomDatabase) {
    /**
     * Bulk rewrite of a 200k-row table: drop its indexes, rewrite, recreate them. Maintaining
     * 7 indexes row by row (and deleting row by row: Room's invalidation trigger prevents
     * SQLite's fast truncate) made the write ~3.5x slower. Run inside the transaction, so a
     * failure restores the old rows and indexes. The SQL is Room's own, from sqlite_master.
     */
    protected suspend fun withoutIndexes(table: String, block: suspend () -> Unit) {
        val w = db.openHelper.writableDatabase
        val indexes = w.query("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL", arrayOf(table))
            .use { c -> buildList { while (c.moveToNext()) add(c.getString(0) to c.getString(1)) } }
        val t0 = android.os.SystemClock.elapsedRealtime()
        indexes.forEach { (name, _) -> w.execSQL("DROP INDEX `$name`") }
        val t1 = android.os.SystemClock.elapsedRealtime()
        block()
        val t2 = android.os.SystemClock.elapsedRealtime()
        indexes.forEach { (_, sql) -> w.execSQL(sql) }
        val t3 = android.os.SystemClock.elapsedRealtime()
        android.util.Log.i("TV2026Refresh", "$table db detail: drop ${t1 - t0} ms, delete+insert ${t2 - t1} ms, indexes ${t3 - t2} ms")
    }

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

    @Query("SELECT stream_id AS id, name, year, category_id, tmdb_id FROM vod_streams")
    abstract suspend fun vodGroupingRows(): List<GroupingRow>

    @Query("UPDATE vod_streams SET group_key = :key, display_name = :display, version_label = :label, version_rank = :rank, version_count = :count, is_primary = :primary WHERE stream_id = :id")
    protected abstract suspend fun setVodVersion(id: Long, key: String, display: String, label: String, rank: Int, count: Int, primary: Boolean)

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
        withoutIndexes("vod_streams") {
            deleteVod()
            rows.chunked(CHUNK).forEach { insertVod(it) }
        }
    }

    // ------------------------------------------------------------ series

    @RawQuery(observedEntities = [SeriesEntity::class])
    abstract fun seriesPaging(query: SupportSQLiteQuery): PagingSource<Int, SeriesEntity>

    @Query("SELECT * FROM series WHERE series_id = :id")
    abstract suspend fun series(id: Long): SeriesEntity?

    @Query("SELECT * FROM series WHERE group_key = (SELECT group_key FROM series WHERE series_id = :id) AND group_key != '' ORDER BY version_rank DESC, series_id")
    abstract fun seriesVersions(id: Long): Flow<List<SeriesEntity>>

    @Query("SELECT series_id AS id, name, year, category_id, tmdb_id FROM series")
    abstract suspend fun seriesGroupingRows(): List<GroupingRow>

    @Query("UPDATE series SET group_key = :key, display_name = :display, version_label = :label, version_rank = :rank, version_count = :count, is_primary = :primary WHERE series_id = :id")
    protected abstract suspend fun setSeriesVersion(id: Long, key: String, display: String, label: String, rank: Int, count: Int, primary: Boolean)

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
        withoutIndexes("series") {
            deleteSeries()
            rows.chunked(CHUNK).forEach { insertSeries(it) }
        }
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
        withoutIndexes("live_streams") {
            deleteLive()
            rows.chunked(CHUNK).forEach { insertLive(it) }
        }
    }

    @Transaction
    open suspend fun setVodVersions(rows: List<Versions.Output>) {
        rows.forEach { setVodVersion(it.id, it.groupKey, it.displayName, it.label, it.rank, it.count, it.primary) }
    }

    @Transaction
    open suspend fun setSeriesVersions(rows: List<Versions.Output>) {
        rows.forEach { setSeriesVersion(it.id, it.groupKey, it.displayName, it.label, it.rank, it.count, it.primary) }
    }

    private companion object {
        const val CHUNK = 500
    }
}
