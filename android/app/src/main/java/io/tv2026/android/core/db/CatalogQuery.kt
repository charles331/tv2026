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
        /** Set for films/series: one row per group of copies (the best-ranked one). */
        groupIdColumn: String? = null,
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
        // SQLite sorts NULLs first ascending, so last descending: no "IS NULL" term needed,
        // which lets the (is_primary, recent) index deliver the default order.
        val order = when (sort) {
            SortOrder.RECENT -> "$recentColumn DESC, name COLLATE NOCASE"
            SortOrder.NAME -> if (groupIdColumn != null) "display_name COLLATE NOCASE, name COLLATE NOCASE" else "name COLLATE NOCASE"
            SortOrder.RATING -> "rating DESC, name COLLATE NOCASE"
            SortOrder.PROVIDER -> "position"
        }
        // Unfiltered films/series: read the precomputed preferred copies. GROUP BY over the
        // whole table (200k rows) per page made opening a tab take seconds on a TV box.
        if (groupIdColumn != null && where.isEmpty()) {
            return SimpleSQLiteQuery("SELECT * FROM $table WHERE is_primary = 1 ORDER BY $order", args.toTypedArray())
        }
        val sql = buildString {
            // SQLite: with MAX(), the bare columns come from the row holding the maximum,
            // i.e. the preferred copy of each group.
            if (groupIdColumn != null) append("SELECT *, MAX(version_rank) AS best_rank FROM ").append(table)
            else append("SELECT * FROM ").append(table)
            if (where.isNotEmpty()) append(" WHERE ").append(where.joinToString(" AND "))
            if (groupIdColumn != null) append(" GROUP BY CASE WHEN group_key = '' THEN 'id:' || $groupIdColumn ELSE group_key END")
            append(" ORDER BY ").append(order)
        }
        return SimpleSQLiteQuery(sql, args.toTypedArray())
    }
}
