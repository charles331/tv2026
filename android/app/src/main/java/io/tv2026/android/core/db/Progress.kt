package io.tv2026.android.core.db

import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

enum class MediaKind { MOVIE, EPISODE }

/** Resume point of a movie or episode (port of the desktop progressRepo). */
@Entity(tableName = "progress", primaryKeys = ["kind", "media_id"])
data class ProgressEntity(
    val kind: MediaKind,
    @ColumnInfo(name = "media_id") val mediaId: Long,
    @ColumnInfo(name = "position_ms") val positionMs: Long,
    @ColumnInfo(name = "duration_ms") val durationMs: Long,
    val title: String,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
)

@Dao
abstract class ProgressDao {
    @Query("SELECT * FROM progress WHERE kind = :kind AND media_id = :id")
    abstract suspend fun get(kind: MediaKind, id: Long): ProgressEntity?

    @Query("SELECT * FROM progress WHERE kind = :kind AND media_id = :id")
    abstract fun observe(kind: MediaKind, id: Long): Flow<ProgressEntity?>

    @Query("SELECT * FROM progress WHERE kind = :kind")
    abstract fun observeAll(kind: MediaKind): Flow<List<ProgressEntity>>

    @Upsert
    abstract suspend fun upsert(row: ProgressEntity)

    @Query("DELETE FROM progress WHERE kind = :kind AND media_id = :id")
    abstract suspend fun delete(kind: MediaKind, id: Long)
}
