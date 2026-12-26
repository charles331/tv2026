package io.tv2026.android.core.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TrackNotesTest {
    private val fr = Track(0, "Français")
    private val en = Track(1, "Anglais")

    @Test fun `nothing to explain when there is a choice`() {
        val s = EngineSnapshot(audioTracks = listOf(fr, en), subtitleTracks = listOf(fr))
        assertNull(TrackNotes.audio(s))
        assertNull(TrackNotes.subtitles(s))
    }

    @Test fun `a single audio track and no subtitles are explained`() {
        val s = EngineSnapshot(audioTracks = listOf(fr))
        assertTrue(TrackNotes.audio(s)!!.contains("qu'une piste audio"))
        assertTrue(TrackNotes.subtitles(s)!!.contains("pas de sous-titres"))
    }

    @Test fun `tracks the player cannot read are not called absent`() {
        val s = EngineSnapshot(audioTracks = listOf(fr), unreadableAudio = 1, unreadableSubtitles = 2)
        assertEquals("Une autre piste existe, mais ce lecteur ne sait pas la lire ici : essayez VLC.", TrackNotes.audio(s))
        assertEquals("2 autres pistes existent, mais ce lecteur ne sait pas les lire ici : essayez VLC.", TrackNotes.subtitles(s))
    }
}
