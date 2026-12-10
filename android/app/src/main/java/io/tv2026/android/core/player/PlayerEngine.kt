package io.tv2026.android.core.player

import android.view.ViewGroup
import kotlinx.coroutines.flow.StateFlow

/**
 * Video engine abstraction. libVLC is the default (widest codec/container
 * coverage, like mpv on desktop). An ExoPlayer engine can be added later
 * (HDR / Dolby Vision on Android TV boxes) without touching the UI or the
 * playback controller.
 */
interface PlayerEngine {
    val snapshot: StateFlow<EngineSnapshot>

    /** Creates the engine's video surface view (call from the UI thread). */
    fun createVideoView(parent: ViewGroup): android.view.View

    fun attach(view: android.view.View)
    fun detach()

    /** Opens [source] and starts playing at [startMs] (0 = beginning). */
    fun open(source: MediaSource, startMs: Long = 0)
    fun play()
    fun pause()
    fun seekTo(ms: Long)
    fun stop()
    fun selectAudio(trackId: Int)
    /** -1 disables subtitles. */
    fun selectSubtitle(trackId: Int)
    fun setScale(scale: VideoScale)
    fun release()
}

/** [uri] may embed provider credentials: never log or display it. */
data class MediaSource(val uri: String, val isLive: Boolean, val isNetwork: Boolean)

enum class EngineState { IDLE, OPENING, BUFFERING, PLAYING, PAUSED, ENDED, ERROR }

enum class VideoScale(val label: String) {
    FIT("Adapter"),
    FILL("Remplir"),
    STRETCH("Étirer"),
    RATIO_16_9("16:9"),
    RATIO_4_3("4:3"),
    ORIGINAL("Original"),
}

data class Track(val id: Int, val name: String)

data class EngineSnapshot(
    val state: EngineState = EngineState.IDLE,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val seekable: Boolean = false,
    val bufferingPercent: Float = 0f,
    val audioTracks: List<Track> = emptyList(),
    val audioTrack: Int = -1,
    val subtitleTracks: List<Track> = emptyList(),
    val subtitleTrack: Int = -1,
    val scale: VideoScale = VideoScale.FIT,
)
