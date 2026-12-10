package io.tv2026.android.core.data

import java.text.Normalizer

/**
 * Tolerant title search — port of `src/main/store/searchText.ts`. Accents, case,
 * ligatures and punctuation are ignored and query words may appear in any order.
 *
 * Room cannot register a custom SQL function like the desktop `search_norm`,
 * so the normalised title is stored in a `search_name` column at insert time.
 */
object SearchText {
    private val DIACRITICS = Regex("\\p{Mn}+")
    private val NON_ALNUM = Regex("[^\\p{L}\\p{N}]+")
    const val MAX_WORDS = 8

    fun normalize(value: String?): String {
        if (value == null) return ""
        return Normalizer.normalize(value.lowercase(), Normalizer.Form.NFD)
            .replace(DIACRITICS, "")
            .replace("œ", "oe")
            .replace("æ", "ae")
            .replace("ß", "ss")
            .replace(NON_ALNUM, " ")
            .trim()
    }

    /** LIKE patterns, one per query word (AND-ed by the caller). Empty if nothing searchable. */
    fun likePatterns(query: String): List<String> =
        normalize(query).split(' ').filter { it.isNotEmpty() }.take(MAX_WORDS).map { "%$it%" }
}
