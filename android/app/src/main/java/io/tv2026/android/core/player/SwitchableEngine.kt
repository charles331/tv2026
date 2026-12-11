package io.tv2026.android.core.player

import android.view.View
import android.view.ViewGroup
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * A [PlayerEngine] whose implementation (VLC / ExoPlayer) can be swapped while
 * the player is open. The playback controller keeps one stable engine; after
 * [switchTo] it reopens the current source at the last position.
 * The UI must create a new video view when [kind] changes.
 */
class SwitchableEngine(
    initial: PlayerKind,
    private val scope: CoroutineScope,
    private val create: (PlayerKind) -> PlayerEngine,
) : PlayerEngine {
    private val _kind = MutableStateFlow(initial)
    val kind: StateFlow<PlayerKind> = _kind.asStateFlow()

    private var current: PlayerEngine = create(initial)
    private val _snapshot = MutableStateFlow(EngineSnapshot())
    override val snapshot: StateFlow<EngineSnapshot> = _snapshot.asStateFlow()
    private var relay: Job = relay()
    /** The chosen picture format, carried over to the next engine. */
    private var scale = VideoScale.FIT
    private var avOffsetMs = 0L

    private fun relay(): Job = scope.launch { current.snapshot.collect { _snapshot.value = it } }

    /** Releases the current engine and creates [k] (call from the main thread). Returns false if unchanged. */
    fun switchTo(k: PlayerKind): Boolean {
        if (k == _kind.value) return false
        relay.cancel()
        current.release()
        current = create(k)
        current.setScale(scale)
        current.setAvOffset(avOffsetMs)
        _snapshot.value = EngineSnapshot(scale = scale)
        relay = relay()
        _kind.value = k
        return true
    }

    override fun createVideoView(parent: ViewGroup): View = current.createVideoView(parent)
    override fun attach(view: View) = current.attach(view)
    override fun detach() = current.detach()
    override fun open(source: MediaSource, startMs: Long) = current.open(source, startMs)
    override fun play() = current.play()
    override fun pause() = current.pause()
    override fun seekTo(ms: Long) = current.seekTo(ms)
    override fun stop() = current.stop()
    override fun selectAudio(trackId: Int) = current.selectAudio(trackId)
    override fun selectSubtitle(trackId: Int) = current.selectSubtitle(trackId)
    override fun setAvOffset(soundLateMs: Long) {
        avOffsetMs = soundLateMs
        current.setAvOffset(soundLateMs)
    }
    override fun setScale(scale: VideoScale) {
        this.scale = scale
        current.setScale(scale)
    }
    override fun release() {
        relay.cancel()
        current.release()
    }
}
