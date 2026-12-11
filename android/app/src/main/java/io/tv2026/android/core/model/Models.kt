package io.tv2026.android.core.model

/**
 * Domain types — Kotlin port of `src/shared/types/{catalog,series,live,settings}.ts`
 * from the desktop app. These are the only shapes the UI sees: raw provider JSON
 * never leaves `core.net`.
 */

data class XtreamCredentials(
    val baseUrl: String,
    val username: String,
    val password: String,
)

/** What the UI may know about stored credentials — never the password. */
data class CredentialsStatus(
    val configured: Boolean,
    val baseUrl: String?,
    val username: String?,
)

enum class AccountStatus { ACTIVE, EXPIRED, BANNED, DISABLED, UNKNOWN }

data class AccountInfo(
    val username: String?,
    val auth: Int,
    val status: AccountStatus,
    /** Unix epoch seconds, or null if unlimited/unknown. */
    val expiresAt: Long?,
    val maxConnections: Int?,
    val activeConnections: Int?,
    val isTrial: Boolean?,
    val serverUrl: String?,
    val serverTimezone: String?,
    val serverTimestampNow: Long?,
)

data class Category(
    val categoryId: String,
    val categoryName: String,
    val parentId: Int,
)

data class VodStream(
    val streamId: Long,
    val name: String,
    val streamIcon: String?,
    val rating: Double?,
    val containerExtension: String,
    val categoryId: String,
    val year: Int?,
    val addedAt: Long?,
    /** TMDB id when the provider sends one: identifies the film whatever its title's language. */
    val tmdbId: Long? = null,
)

data class VodInfo(
    val streamId: Long,
    val name: String,
    val title: String?,
    val year: Int?,
    val plot: String?,
    val cast: String?,
    val director: String?,
    val genre: String?,
    val durationSecs: Long?,
    val rating: Double?,
    val posterUrl: String?,
    val backdropUrls: List<String>,
    val trailer: String?,
    val containerExtension: String,
    val sizeBytes: Long?,
    val bitrate: Long?,
    val tmdbId: Long?,
)

data class SeriesStream(
    val seriesId: Long,
    val name: String,
    val cover: String?,
    val rating: Double?,
    val categoryId: String,
    val year: Int?,
    val lastModified: Long?,
    val plot: String?,
    val genre: String?,
    val tmdbId: Long? = null,
)

data class Episode(
    val episodeId: Long,
    val title: String,
    val season: Int,
    val episodeNum: Int,
    val containerExtension: String,
    val durationSecs: Long?,
    val plot: String?,
    val rating: Double?,
    val image: String?,
)

data class Season(
    val seasonNumber: Int,
    val name: String?,
    val episodes: List<Episode>,
)

data class SeriesInfo(
    val seriesId: Long,
    val name: String,
    val plot: String?,
    val cast: String?,
    val director: String?,
    val genre: String?,
    val year: Int?,
    val rating: Double?,
    val cover: String?,
    val backdropUrls: List<String>,
    val trailer: String?,
    val seasons: List<Season>,
)

data class LiveStream(
    val streamId: Long,
    val name: String,
    val icon: String?,
    val number: Int?,
    val epgChannelId: String?,
    val categoryId: String,
    val hasArchive: Boolean,
)

data class EpgEntry(
    val title: String,
    val description: String?,
    val startSecs: Long?,
    val endSecs: Long?,
    val nowPlaying: Boolean,
    val epgId: String?,
    val hasArchive: Boolean,
    /** Provider-local "YYYY-MM-DD HH:MM:SS", passed through untouched for catch-up URLs. */
    val startText: String?,
)
