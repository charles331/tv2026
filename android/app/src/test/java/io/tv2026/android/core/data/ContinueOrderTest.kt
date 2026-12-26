package io.tv2026.android.core.data

import io.tv2026.android.core.db.MediaKind
import org.junit.Assert.assertEquals
import org.junit.Test

class ContinueOrderTest {
    private fun item(kind: MediaKind, id: Long) = ContinueItem(kind, id, "t$id", null, null, 1, 10, "mkv", "t$id", null)

    @Test
    fun `most recent first, films and series mixed, each kind capped`() {
        val rows = listOf(
            item(MediaKind.EPISODE, 1), item(MediaKind.MOVIE, 2), item(MediaKind.MOVIE, 3),
            item(MediaKind.MOVIE, 4), item(MediaKind.EPISODE, 5),
        )
        assertEquals(listOf(1L, 2L, 3L, 5L), rows.capPerKind(2).map { it.id })
    }
}
