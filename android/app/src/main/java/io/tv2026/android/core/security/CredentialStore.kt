package io.tv2026.android.core.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import io.tv2026.android.core.model.CredentialsStatus
import io.tv2026.android.core.model.XtreamCredentials
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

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

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        gen.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val out = cipher.iv + cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(out, Base64.NO_WRAP)
    }

    private fun decrypt(blob: String): String {
        val bytes = Base64.decode(blob, Base64.NO_WRAP)
        val iv = bytes.copyOfRange(0, IV_LEN)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
        return String(cipher.doFinal(bytes, IV_LEN, bytes.size - IV_LEN), Charsets.UTF_8)
    }

    private companion object {
        const val PREFS = "credentials"
        const val K_BASE_URL = "baseUrl"
        const val K_USERNAME = "username"
        const val K_PASSWORD = "passwordEnc"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "tv2026.credentials"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_LEN = 12
    }
}
