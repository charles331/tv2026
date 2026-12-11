package io.tv2026.android.core.data

import io.tv2026.android.core.db.MediaKind
import io.tv2026.android.core.db.ProgressDao
import io.tv2026.android.core.db.ProgressEntity
import io.tv2026.android.core.db.WatchedEntity
import io.tv2026.android.core.player.PlayKind
import io.tv2026.android.core.player.PlayRequest
import io.tv2026.android.core.player.ProgressStore

class RoomProgressStore(private val dao: ProgressDao) : ProgressStore {
    override suspend fun get(req: PlayRequest): Long? =
        req.mediaKind()?.let { dao.get(it, req.id)?.positionMs }

    override suspend fun save(req: PlayRequest, positionMs: Long, durationMs: Long) {
        val kind = req.mediaKind() ?: return
        dao.upsert(
            ProgressEntity(
                kind, req.id, positionMs, durationMs, req.title, System.currentTimeMillis(),
                ext = req.ext, subtitle = req.subtitle, parentId = req.parentId, image = req.image,
            ),
        )
    }

    override suspend fun clear(req: PlayRequest) {
        val kind = req.mediaKind() ?: return
        val finished = dao.get(kind, req.id)
        dao.delete(kind, req.id)
        dao.upsertWatched(WatchedEntity(kind, req.id, req.parentId, System.currentTimeMillis()))
        // Watched to the end: earlier half-watched episodes of the series must not
        // come back in "Continuer à regarder".
        if (kind == MediaKind.EPISODE && req.parentId != null) {
            dao.deleteOlderEpisodes(req.parentId, finished?.updatedAt ?: System.currentTimeMillis())
        }
    }
}

private fun PlayRequest.mediaKind(): MediaKind? = when (kind) {
    PlayKind.MOVIE -> MediaKind.MOVIE
    PlayKind.EPISODE -> MediaKind.EPISODE
    PlayKind.LIVE -> null
}
