package io.tv2026.android.core.security

import android.content.Context
import io.tv2026.android.core.model.CredentialsStatus
import io.tv2026.android.core.model.XtreamCredentials

/**
 * Xtream credentials store — Android counterpart of the desktop
 * `secrets/credentials.ts` (Electron safeStorage).
 *
 * The password is encrypted with an AES-256-GCM key that lives in the Android
 * Keystore (non-exportable) and stored as base64(iv || ciphertext) in private
 * SharedPreferences. baseUrl/username are stored in clear, like on desktop.
 * The password is never written to Room or to logs; the UI only ever sees
 * [CredentialsStatus].
 */
class CredentialStore(context: Context) {
    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun get(): XtreamCredentials? {
        val baseUrl = prefs.getString(K_BASE_URL, null) ?: return null
        val username = prefs.getString(K_USERNAME, null) ?: return null
        val blob = prefs.getString(K_PASSWORD, null) ?: return null
        val password = runCatching { decrypt(blob) }.getOrNull() ?: return null
        return XtreamCredentials(baseUrl, username, password)
    }

    fun set(creds: XtreamCredentials) {
        prefs.edit()
            .putString(K_BASE_URL, creds.baseUrl.trim().trimEnd('/'))
            .putString(K_USERNAME, creds.username.trim())
            .putString(K_PASSWORD, encrypt(creds.password))
            .apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    fun status(): CredentialsStatus {
        val configured = get() != null
        return CredentialsStatus(
            configured = configured,
            baseUrl = prefs.getString(K_BASE_URL, null),
            username = prefs.getString(K_USERNAME, null),
        )
    }

    private val crypto = KeystoreCrypto(KEY_ALIAS)
    private fun encrypt(plain: String) = crypto.encrypt(plain)
    private fun decrypt(blob: String) = crypto.decrypt(blob)

    private companion object {
        const val PREFS = "credentials"
        const val K_BASE_URL = "baseUrl"
        const val K_USERNAME = "username"
        const val K_PASSWORD = "passwordEnc"
        const val KEY_ALIAS = "tv2026.credentials"
    }
}
