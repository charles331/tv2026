package io.tv2026.android.core.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index

/** Which catalogue a category belongs to (the provider reuses ids across kinds). */
enum class CatalogKind { VOD, SERIES, LIVE }

@Entity(tableName = "categories", primaryKeys = ["kind", "category_id"])
data class CategoryEntity(
    val kind: CatalogKind,
    @ColumnInfo(name = "category_id") val categoryId: String,
    @ColumnInfo(name = "category_name") val categoryName: String,
    @ColumnInfo(name = "parent_id") val parentId: Int,
    /** Provider order, kept so the list matches the panel. */
    val position: Int,
)

@Entity(
    tableName = "vod_streams",
    primaryKeys = ["stream_id"],
    indices = [Index("category_id"), Index("added_at"), Index("search_name"), Index("group_key"), Index("tmdb_id"), Index("is_primary", "added_at")],
)
data class VodStreamEntity(
    @ColumnInfo(name = "stream_id") val streamId: Long,
    val name: String,
    @ColumnInfo(name = "search_name") val searchName: String,
    @ColumnInfo(name = "stream_icon") val streamIcon: String?,
    val rating: Double?,
    @ColumnInfo(name = "container_extension") val containerExtension: String,
    @ColumnInfo(name = "category_id") val categoryId: String,
    val year: Int?,
    @ColumnInfo(name = "added_at") val addedAt: Long?,
    /** TMDB id from the provider, when sent: the strongest "same title" signal. */
    @ColumnInfo(name = "tmdb_id") val tmdbId: Long? = null,
    /** Copies of the same title share a key (see core/data/Versions.kt); '' = not grouped yet. */
    @ColumnInfo(name = "group_key", defaultValue = "") val groupKey: String = "",
    /** Clean title of the group, e.g. "Dune" (the year has its own column). */
    @ColumnInfo(name = "display_name", defaultValue = "") val displayName: String = "",
    /** This copy's version label, e.g. "FR · 4K". */
    @ColumnInfo(name = "version_label", defaultValue = "") val versionLabel: String = "",
    /** Higher = preferred (French first, then quality). */
    @ColumnInfo(name = "version_rank", defaultValue = "0") val versionRank: Int = 0,
    @ColumnInfo(name = "version_count", defaultValue = "1") val versionCount: Int = 1,
    /** Preferred copy of its group: the unfiltered list reads only these (indexed, no GROUP BY). */
    @ColumnInfo(name = "is_primary", defaultValue = "1") val isPrimary: Boolean = true,
)

@Entity(
    tableName = "series",
    primaryKeys = ["series_id"],
    indices = [Index("category_id"), Index("last_modified"), Index("search_name"), Index("group_key"), Index("tmdb_id"), Index("is_primary", "last_modified")],
)
data class SeriesEntity(
    @ColumnInfo(name = "series_id") val seriesId: Long,
    val name: String,
    @ColumnInfo(name = "search_name") val searchName: String,
    val cover: String?,
    val rating: Double?,
    @ColumnInfo(name = "category_id") val categoryId: String,
    val year: Int?,
    @ColumnInfo(name = "last_modified") val lastModified: Long?,
    val plot: String?,
    val genre: String?,
    /** TMDB id from the provider, when sent: the strongest "same title" signal. */
    @ColumnInfo(name = "tmdb_id") val tmdbId: Long? = null,
    /** Copies of the same title share a key (see core/data/Versions.kt); '' = not grouped yet. */
    @ColumnInfo(name = "group_key", defaultValue = "") val groupKey: String = "",
    /** Clean title of the group, e.g. "Dune" (the year has its own column). */
    @ColumnInfo(name = "display_name", defaultValue = "") val displayName: String = "",
    /** This copy's version label, e.g. "FR · 4K". */
    @ColumnInfo(name = "version_label", defaultValue = "") val versionLabel: String = "",
    /** Higher = preferred (French first, then quality). */
    @ColumnInfo(name = "version_rank", defaultValue = "0") val versionRank: Int = 0,
    @ColumnInfo(name = "version_count", defaultValue = "1") val versionCount: Int = 1,
    /** Preferred copy of its group: the unfiltered list reads only these (indexed, no GROUP BY). */
    @ColumnInfo(name = "is_primary", defaultValue = "1") val isPrimary: Boolean = true,
)

@Entity(
    tableName = "live_streams",
    primaryKeys = ["stream_id"],
    indices = [Index("category_id"), Index("search_name")],
)
data class LiveStreamEntity(
    @ColumnInfo(name = "stream_id") val streamId: Long,
    val name: String,
    @ColumnInfo(name = "search_name") val searchName: String,
    val icon: String?,
    val number: Int?,
    @ColumnInfo(name = "epg_channel_id") val epgChannelId: String?,
    @ColumnInfo(name = "category_id") val categoryId: String,
    @ColumnInfo(name = "has_archive") val hasArchive: Boolean,
    /** Provider order (the panel's channel order is meaningful). */
    val position: Int,
)
