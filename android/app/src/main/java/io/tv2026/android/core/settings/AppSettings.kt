package io.tv2026.android.core.settings

import android.content.Context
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

    private companion object {
        const val K_WIFI_ONLY = "downloads.wifiOnly"
    }
}
