package io.tv2026.android.core.settings

import android.content.Context
import io.tv2026.android.core.player.PlayerKind
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Non-secret preferences (the desktop `settings` table). */
class AppSettings(context: Context) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    private val _wifiOnly = MutableStateFlow(prefs.getBoolean(K_WIFI_ONLY, true))
    /** Downloads wait for an unmetered network (films are several GB). */
    val wifiOnly: StateFlow<Boolean> = _wifiOnly.asStateFlow()

    fun setWifiOnly(value: Boolean) {
        prefs.edit().putBoolean(K_WIFI_ONLY, value).apply()
        _wifiOnly.value = value
    }

    private val _player = MutableStateFlow(
        prefs.getString(K_PLAYER, null)?.let { runCatching { PlayerKind.valueOf(it) }.getOrNull() } ?: PlayerKind.VLC,
    )
    /** Video engine: VLC (every codec) or ExoPlayer (device decoders, HDR). */
    val player: StateFlow<PlayerKind> = _player.asStateFlow()

    fun setPlayer(value: PlayerKind) {
        prefs.edit().putString(K_PLAYER, value.name).apply()
        _player.value = value
    }

    private companion object {
        const val K_WIFI_ONLY = "downloads.wifiOnly"
        const val K_PLAYER = "player.engine"
    }
}
