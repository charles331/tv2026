package io.tv2026.android.core.db

import org.junit.Assert.assertEquals
import org.junit.Test

class CatalogQueryTest {
    @Test
    fun buildsFilteredQueryWithBindArgs() {
        val q = CatalogQuery.build("vod_streams", "12", "Élé phant'", SortOrder.RECENT, "added_at")
        assertEquals(
            "SELECT * FROM vod_streams WHERE category_id = ? AND search_name LIKE ? AND search_name LIKE ? " +
                "ORDER BY added_at DESC, name COLLATE NOCASE",
            q.sql,
        )
        assertEquals(3, q.argCount)
    }

    @Test
    fun noFilters() {
        val q = CatalogQuery.build("series", null, "", SortOrder.NAME, "last_modified")
        assertEquals("SELECT * FROM series ORDER BY name COLLATE NOCASE", q.sql)
    }

    @Test
    fun unfilteredGroupedListReadsPrimaryCopiesWithoutGroupBy() {
        val q = CatalogQuery.build("vod_streams", null, " ", SortOrder.RECENT, "added_at", groupIdColumn = "stream_id")
        assertEquals("SELECT * FROM vod_streams WHERE is_primary = 1 ORDER BY added_at DESC, name COLLATE NOCASE", q.sql)
    }

    @Test
    fun filteredGroupedListStillGroups() {
        val q = CatalogQuery.build("vod_streams", "12", "", SortOrder.RECENT, "added_at", groupIdColumn = "stream_id")
        assert(q.sql.contains("GROUP BY")) { q.sql }
    }
}
