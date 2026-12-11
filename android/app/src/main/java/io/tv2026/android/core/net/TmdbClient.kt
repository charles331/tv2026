package io.tv2026.android.core.net

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.concurrent.TimeUnit

class TmdbException(val authFailed: Boolean, message: String) : Exception(message)

/**
 * TMDB "trending" lists. Only public lists are fetched: nothing from the user's
 * catalogue or provider is ever sent. The key is never logged or put in
 * exception messages.
 *
 * Accepts a v3 API key (sent as `api_key`) or a v4 read access token (a JWT,
 * sent as a Bearer header).
 */
class TmdbClient(
    private val key: String,
    private val baseUrl: String = "https://api.themoviedb.org/3",
    private val http: OkHttpClient = defaultHttp,
) {
    enum class Media(val path: String) { MOVIE("movie"), TV("tv") }

    private val isToken = key.startsWith("eyJ")

    /** TMDB ids of this week's trending titles, most trending first. */
    suspend fun trending(media: Media, pages: Int = 1): List<Long> = withContext(Dispatchers.IO) {
        val ids = LinkedHashSet<Long>()
        for (page in 1..pages) {
            val url = "$baseUrl/trending/${media.path}/week".toHttpUrl().newBuilder()
                .addQueryParameter("page", page.toString())
                .apply { if (!isToken) addQueryParameter("api_key", key) }
                .build()
            val req = Request.Builder().url(url).header("Accept", "application/json")
                .apply { if (isToken) header("Authorization", "Bearer $key") }
                .build()
            val body = try {
                http.newCall(req).execute().use { res ->
                    if (res.code == 401 || res.code == 403) throw TmdbException(true, "Clé TMDB refusée.")
                    if (!res.isSuccessful) throw TmdbException(false, "TMDB a répondu HTTP ${res.code}.")
                    res.body?.string().orEmpty()
                }
            } catch (e: IOException) {
                throw TmdbException(false, "TMDB injoignable (${e.javaClass.simpleName}).")
            }
            val root = runCatching { Json.parseToJsonElement(body).jsonObject }.getOrNull()
                ?: throw TmdbException(false, "Réponse TMDB illisible.")
            val results = root["results"]?.jsonArray ?: break
            results.forEach { r -> r.jsonObject["id"]?.jsonPrimitive?.longOrNull?.let(ids::add) }
            val total = root["total_pages"]?.jsonPrimitive?.longOrNull ?: 1
            if (page >= total) break
        }
        ids.toList()
    }

    private companion object {
        val defaultHttp: OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }
}
