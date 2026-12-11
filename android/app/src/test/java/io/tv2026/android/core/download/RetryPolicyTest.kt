package io.tv2026.android.core.download

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException

class RetryPolicyTest {
    @Test fun `progress resets the budget`() {
        var s: RetryPolicy.State? = null
        var bytes = 0L
        repeat(50) { // keeps moving forward: never gives up
            bytes += 10
            val d = RetryPolicy.next(s, bytes, 0)
            assertTrue(d.retry); assertEquals(3_000, d.delayMs); s = d.state
        }
    }

    @Test fun `gives up after the no-progress budget with growing delays`() {
        var s: RetryPolicy.State? = RetryPolicy.next(null, 100, 0).state
        val delays = mutableListOf<Long>()
        while (true) {
            val d = RetryPolicy.next(s, 100, 0)
            if (!d.retry) break
            delays += d.delayMs; s = d.state
        }
        assertEquals(RetryPolicy.BACKOFF_MS.drop(1), delays)
    }

    @Test fun `classification`() {
        assertEquals(RetryPolicy.FailureClass.FATAL, RetryPolicy.classify(IntegrityException("x")))
        assertEquals(RetryPolicy.FailureClass.FATAL, RetryPolicy.classify(InsufficientSpaceException(10, 1)))
        assertEquals(RetryPolicy.FailureClass.RETRYABLE, RetryPolicy.classify(HttpStatusException(403)))
        assertEquals(RetryPolicy.FailureClass.RETRYABLE, RetryPolicy.classify(IOException("reset")))
        assertEquals("45 s", RetryPolicy.formatDelay(45_000)); assertEquals("3 min", RetryPolicy.formatDelay(180_000))
    }
}

class FileNamesTest {
    private val root = File("/r")

    @Test fun `sanitizes for every filesystem`() {
        assertEquals("AC_DC_ Live", FileNames.sanitize("AC/DC: Live"))
        assertEquals("_CON", FileNames.sanitize("CON"))
        assertEquals("Fin", FileNames.sanitize("Fin..."))
        assertEquals("download", FileNames.sanitize("  "))
        assertFalse(FileNames.sanitize("a".repeat(400)).length > 150)
    }

    @Test fun `paths`() {
        assertEquals(File("/r/Films/Dune (2021).mkv"), FileNames.moviePath(root, "Dune (2021)", ".MKV"))
        assertEquals(
            File("/r/Séries/Dark/S01E02 - Mensonges.mp4"),
            FileNames.episodePath(root, "Dark", 1, 2, "Mensonges", "mp4"),
        )
        assertEquals(File("/r/Films/Dune (2).mkv"), FileNames.withSuffix(File("/r/Films/Dune.mkv"), 2))
        assertEquals("1,5 Go", formatBytes(1536L * 1024 * 1024))
        assertEquals("734 Mo", formatBytes(734L * 1024 * 1024))
    }
}
