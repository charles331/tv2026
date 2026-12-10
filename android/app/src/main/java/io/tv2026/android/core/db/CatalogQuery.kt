package io.tv2026.android.core.db

import androidx.sqlite.db.SimpleSQLiteQuery
import io.tv2026.android.core.data.SearchText

enum class SortOrder { RECENT, NAME, RATING, PROVIDER }

/**
 * Builds the listing query for one catalogue table: optional category, tolerant
 * multi-word search on `search_name` (all words, any order), and a sort.
 * Only fixed identifiers are interpolated; user input goes through bind args.
 */
object CatalogQuery {
    fun build(
        table: String,
        categoryId: String?,
        search: String,
        sort: SortOrder,
        recentColumn: String,
    ): SimpleSQLiteQuery {
        val where = mutableListOf<String>()
        val args = mutableListOf<Any>()
        if (!categoryId.isNullOrEmpty()) {
            where += "category_id = ?"
            args += categoryId
        }
        for (p in SearchText.likePatterns(search)) {
            where += "search_name LIKE ?"
            args += p
        }
        val order = when (sort) {
            SortOrder.RECENT -> "$recentColumn IS NULL, $recentColumn DESC, name COLLATE NOCASE"
            SortOrder.NAME -> "name COLLATE NOCASE"
            SortOrder.RATING -> "rating IS NULL, rating DESC, name COLLATE NOCASE"
            SortOrder.PROVIDER -> "position"
        }
        val sql = buildString {
            append("SELECT * FROM ").append(table)
            if (where.isNotEmpty()) append(" WHERE ").append(where.joinToString(" AND "))
            append(" ORDER BY ").append(order)
        }
        return SimpleSQLiteQuery(sql, args.toTypedArray())
    }
}
