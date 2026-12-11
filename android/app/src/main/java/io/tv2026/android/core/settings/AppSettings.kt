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
        prefs.getString(K_PLAYER, null)?.let { runCatching { PlayerKind.valueOf(it) }.getOrNull() } ?: defaultPlayer(context),
    )
    /**
     * TV boxes: ExoPlayer by default (hardware decoders; VLC stuttered on the Homatics box).
     * Phones: VLC, which plays every codec.
     */
    private fun defaultPlayer(context: Context): PlayerKind =
        if (io.tv2026.android.ui.common.isTvDevice(context)) PlayerKind.EXO else PlayerKind.VLC

    /** Video engine: VLC (every codec) or ExoPlayer (device decoders, HDR). */
    val player: StateFlow<PlayerKind> = _player.asStateFlow()

    fun setPlayer(value: PlayerKind) {
        prefs.edit().putString(K_PLAYER, value.name).apply()
        _player.value = value
    }

    private val _uiMode = MutableStateFlow(
        prefs.getString(K_UI_MODE, null)?.let { runCatching { UiMode.valueOf(it) }.getOrNull() } ?: UiMode.AUTO,
    )
    /** Phone or TV layout; AUTO follows the device. */
    val uiMode: StateFlow<UiMode> = _uiMode.asStateFlow()

    fun setUiMode(value: UiMode) {
        prefs.edit().putString(K_UI_MODE, value.name).apply()
        _uiMode.value = value
    }

    private companion object {
        const val K_WIFI_ONLY = "downloads.wifiOnly"
        const val K_PLAYER = "player.engine"
        const val K_UI_MODE = "ui.mode"
    }
}

enum class UiMode(val label: String) {
    AUTO("Automatique"),
    PHONE("Téléphone"),
    TV("TV (télécommande)"),
}
