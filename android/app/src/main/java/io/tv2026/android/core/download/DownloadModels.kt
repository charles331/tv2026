package io.tv2026.android.core.download

import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

/** Port of the desktop `DownloadStatus` (canceled items are simply deleted here). */
enum class DownloadStatus {
    QUEUED,
    DOWNLOADING,
    /** Transient failure; an automatic restart is scheduled (the .part is kept). */
    RETRYING,
    PAUSED,
    COMPLETED,
    FAILED,
}

/** Movie vs series episode — selects the provider URL. */
enum class DownloadKind { MOVIE, EPISODE }

@Entity(
    tableName = "downloads",
    indices = [Index(value = ["kind", "stream_id"], unique = true), Index("status")],
)
data class DownloadEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val kind: DownloadKind,
    /** Movie stream_id, or episode id for an EPISODE. */
    @ColumnInfo(name = "stream_id") val streamId: Long,
    val name: String,
    @ColumnInfo(name = "file_name") val fileName: String,
    /** Absolute path of the final file (the transfer writes `<dest>.part`). */
    @ColumnInfo(name = "dest_path") val destPath: String,
    @ColumnInfo(name = "container_extension") val containerExtension: String,
    val status: DownloadStatus,
    @ColumnInfo(name = "total_bytes") val totalBytes: Long?,
    @ColumnInfo(name = "received_bytes") val receivedBytes: Long,
    @ColumnInfo(name = "queue_position") val queuePosition: Long,
    val image: String?,
    @ColumnInfo(name = "series_id") val seriesId: Long?,
    @ColumnInfo(name = "series_name") val seriesName: String?,
    val season: Int?,
    @ColumnInfo(name = "episode_num") val episodeNum: Int?,
    val error: String?,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
) {
    val progress: Float? get() = totalBytes?.takeIf { it > 0 }?.let { (receivedBytes.toDouble() / it).toFloat().coerceIn(0f, 1f) }
}

@Dao
abstract class DownloadDao {
    @Query("SELECT * FROM downloads ORDER BY queue_position")
    abstract fun observeAll(): Flow<List<DownloadEntity>>

    @Query("SELECT * FROM downloads WHERE kind = :kind AND stream_id = :streamId")
    abstract fun observe(kind: DownloadKind, streamId: Long): Flow<DownloadEntity?>

    @Query("SELECT * FROM downloads WHERE kind = :kind")
    abstract fun observeKind(kind: DownloadKind): Flow<List<DownloadEntity>>

    @Query("SELECT * FROM downloads WHERE id = :id")
    abstract suspend fun get(id: Long): DownloadEntity?

    @Query("SELECT * FROM downloads WHERE kind = :kind AND stream_id = :streamId")
    abstract suspend fun find(kind: DownloadKind, streamId: Long): DownloadEntity?

    @Query("SELECT * FROM downloads WHERE status IN ('QUEUED', 'RETRYING') ORDER BY queue_position")
    abstract suspend fun runnable(): List<DownloadEntity>

    @Query("SELECT COUNT(*) FROM downloads WHERE status IN ('QUEUED', 'RETRYING', 'DOWNLOADING')")
    abstract suspend fun pendingCount(): Int

    @Query("SELECT COUNT(*) FROM downloads WHERE dest_path = :path")
    abstract suspend fun countWithPath(path: String): Int

    @Query("SELECT COALESCE(MAX(queue_position), 0) FROM downloads")
    abstract suspend fun maxPosition(): Long

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    abstract suspend fun insert(row: DownloadEntity): Long

    @Update
    abstract suspend fun update(row: DownloadEntity)

    @Query("UPDATE downloads SET received_bytes = :received, total_bytes = :total, updated_at = :now WHERE id = :id")
    abstract suspend fun updateProgress(id: Long, received: Long, total: Long?, now: Long)

    @Query("UPDATE downloads SET status = :status, error = :error, updated_at = :now WHERE id = :id")
    abstract suspend fun updateStatus(id: Long, status: DownloadStatus, error: String?, now: Long)

    @Query("UPDATE downloads SET queue_position = :position WHERE id = :id")
    abstract suspend fun updatePosition(id: Long, position: Long)

    /** Startup reconciliation: a transfer cannot still be running after a process restart. */
    @Query("UPDATE downloads SET status = 'QUEUED' WHERE status IN ('DOWNLOADING', 'RETRYING')")
    abstract suspend fun resetInterrupted()

    @Query("DELETE FROM downloads WHERE id = :id")
    abstract suspend fun delete(id: Long)

    @Query("DELETE FROM downloads WHERE status = 'FAILED'")
    abstract suspend fun deleteFailed()
}
