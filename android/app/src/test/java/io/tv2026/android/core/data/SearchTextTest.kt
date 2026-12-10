package io.tv2026.android.core.data

import org.junit.Assert.assertEquals
import org.junit.Test

class SearchTextTest {
    @Test
    fun normalizesAccentsLigaturesPunctuation() {
        assertEquals("elephant", SearchText.normalize("Éléphant"))
        assertEquals("oeuvre soeur", SearchText.normalize("Œuvre & sœur!"))
        assertEquals("the matrix reloaded 2003", SearchText.normalize("The Matrix: Reloaded (2003)"))
    }

    @Test
    fun likePatternsPerWordCapped() {
        assertEquals(listOf("%matrix%", "%reloaded%"), SearchText.likePatterns("  Matrix,  RELOADED "))
        assertEquals(emptyList<String>(), SearchText.likePatterns(" ;; "))
        assertEquals(SearchText.MAX_WORDS, SearchText.likePatterns("a b c d e f g h i j").size)
    }
}
