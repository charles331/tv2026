package io.tv2026.android.core.security

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class LogScrubTest {
    @Test
    fun scrubsEverySecretShape() {
        val s = LogScrub.scrub(
            "GET http://bob:hunter2@host/live/alice/secret/1.ts?token=abc&password=p&x=1 Bearer xyz /hls/sess123/a.m3u8",
        )
        listOf("bob", "hunter2", "alice", "secret", "abc", "xyz", "sess123").forEach { assertFalse(it, s.contains(it)) }
        assertEquals(true, s.contains("x=1"))
    }

    @Test
    fun boundsToOneLine() {
        assertEquals("a ⏎ b", LogScrub.bound("a\r\nb"))
        assertEquals("ab…", LogScrub.bound("abcdef", 2))
    }
}
