package io.tv2026.android.core.player

/** What the "Audio" and "Sous-titres" menus say when the file leaves nothing (more) to choose. */
internal object TrackNotes {
    fun audio(s: EngineSnapshot): String? = listOfNotNull(
        when (s.audioTracks.size) {
            0 -> if (s.unreadableAudio == 0) "Aucune piste audio détectée pour l'instant." else null
            1 -> if (s.unreadableAudio == 0) "Cette vidéo n'a qu'une piste audio. Pour une autre langue, choisissez une autre version sur la fiche." else null
            else -> null
        },
        unreadable(s.unreadableAudio),
    ).joinToString("\n").ifEmpty { null }

    fun subtitles(s: EngineSnapshot): String? = listOfNotNull(
        if (s.subtitleTracks.isEmpty() && s.unreadableSubtitles == 0) {
            "Cette vidéo n'a pas de sous-titres à activer. Dans une version VOSTFR, ils sont souvent déjà dans l'image."
        } else null,
        unreadable(s.unreadableSubtitles),
    ).joinToString("\n").ifEmpty { null }

    private fun unreadable(n: Int): String? = when (n) {
        0 -> null
        1 -> "Une autre piste existe, mais ce lecteur ne sait pas la lire ici : essayez VLC."
        else -> "$n autres pistes existent, mais ce lecteur ne sait pas les lire ici : essayez VLC."
    }
}
