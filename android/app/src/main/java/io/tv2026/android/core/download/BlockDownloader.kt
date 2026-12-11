package io.tv2026.android.core.download

import io.tv2026.android.core.net.XtreamClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.job
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream

/**
 * Block download engine — Kotlin port of `src/main/downloads/blockEngine.ts`.
 *
 * Providers pace a long streaming-style connection down to about the media
 * bitrate after an initial burst. Requesting BOUNDED ranges, each on a fresh
 * connection (`Connection: close`), keeps re-triggering that burst. Strictly
 * sequential: one request in flight, so the single-connection limit holds.
 *
 * INTEGRITY RULES (we append to a multi-GB file; a mistake silently corrupts it):
 *  - a block is appended only if its Content-Range start equals the current
 *    end of the .part; an unverifiable range is unsafe, never OK;
 *  - the total size is latched from the first 206; a later disagreement is fatal;
 *  - once a 206 proved ranges work, a later 200 is a server error, never
 *    "ranges unsupported";
 *  - the offset is re-read from the file before every block, so a short block
 *    (connection dropped mid-block) self-corrects on the next request.
 *
 * The provider URL is the stable, unsigned one: OkHttp follows the 302 to the
 * short-lived signed URL on every request, which is never stored.
 */
class BlockDownloader(
    private val http: OkHttpClient,
    private val blockBytes: Long = DEFAULT_BLOCK_BYTES,
) {
    /**
     * Downloads [url] into [part], resuming from its current size. Returns the
     * total size once `part.length() == total`.
     *
     * @param onTotal called as soon as the total size is known (space check).
     * @param onProgress called with (bytes on disk, total) as data arrives.
     */
    suspend fun download(
        url: String,
        part: File,
        knownTotal: Long?,
        onTotal: suspend (Long) -> Unit = {},
        onProgress: suspend (Long, Long?) -> Unit = { _, _ -> },
    ): Long = withContext(Dispatchers.IO) {
        var total: Long? = knownTotal?.takeIf { it > 0 }
        var rangesProven = false
        part.parentFile?.let { dir ->
            if (!dir.exists() && !dir.mkdirs()) throw LocalWriteException("Impossible de créer le dossier ${dir.name}.")
        }
        var blocks = 0
        while (true) {
            currentCoroutineContext().ensureActive()
            val offset = if (part.exists()) part.length() else 0L
            total?.let { t ->
                if (offset == t) return@withContext t
                if (offset > t) throw IntegrityException("Le fichier local dépasse la taille annoncée par le fournisseur.")
            }
            if (++blocks > MAX_BLOCKS) throw IOException("Trop de requêtes pour un seul fichier.")
            val end = (offset + blockBytes - 1).let { e -> total?.let { minOf(e, it - 1) } ?: e }

            execute(url, "bytes=$offset-$end").use { res ->
                when (res.code) {
                    206 -> {
                        val cr = res.header("Content-Range")
                        val start = parseContentRangeStart(cr)
                            ?: throw IntegrityException("Réponse partielle sans Content-Range valide.")
                        if (start != offset) {
                            throw IntegrityException("Le fournisseur a renvoyé l'octet $start au lieu de $offset.")
                        }
                        parseContentRangeTotal(cr)?.let { t ->
                            if (total != null && total != t && rangesProven) {
                                throw IntegrityException("La taille du fichier a changé chez le fournisseur.")
                            }
                            if (total != t) {
                                if (total != null && offset > 0) {
                                    // Stale size from a previous run, contradicted on the very first block.
                                    throw IntegrityException("La taille du fichier a changé chez le fournisseur.")
                                }
                                total = t
                            }
                            onTotal(t)
                        }
                        rangesProven = true
                        val body = res.body ?: throw IOException("Réponse vide.")
                        appendStream(body.byteStream(), part, append = true) { written ->
                            onProgress(offset + written, total)
                        }
                    }
                    200 -> {
                        if (rangesProven) throw HttpStatusException(200, "Réponse complète inattendue en cours de transfert.")
                        // The server ignores Range: one streamed request for the whole file, from zero.
                        val body = res.body ?: throw IOException("Réponse vide.")
                        val len = body.contentLength().takeIf { it > 0 }
                        len?.let { total = it; onTotal(it) }
                        appendStream(body.byteStream(), part, append = false) { written -> onProgress(written, total) }
                        val size = part.length()
                        if (len != null && size != len) throw IOException("Transfert incomplet ($size / $len octets).")
                        return@withContext size
                    }
                    416 -> {
                        // Asked past the end: fine only if we already have the whole file.
                        val t = total ?: parseContentRangeTotal(res.header("Content-Range"))
                        if (t != null && offset == t) return@withContext t
                        throw IntegrityException("Plage refusée par le fournisseur (fichier modifié ?).")
                    }
                    else -> throw HttpStatusException(res.code)
                }
            }
        }
        @Suppress("UNREACHABLE_CODE")
        error("unreachable")
    }

    /** Blocking execute that is cancelled with the calling coroutine. */
    private suspend fun execute(url: String, range: String): Response {
        val call = http.newCall(
            Request.Builder().url(url)
                .header("Range", range)
                .header("Connection", "close") // fresh connection per block (burst)
                .header("User-Agent", XtreamClient.USER_AGENT)
                .build(),
        )
        val handle = currentCoroutineContext().job.invokeOnCompletion { call.cancel() }
        try {
            return call.execute()
        } finally {
            handle.dispose()
        }
    }

    private suspend fun appendStream(input: InputStream, part: File, append: Boolean, onWritten: suspend (Long) -> Unit) {
        val out = try {
            FileOutputStream(part, append)
        } catch (e: IOException) {
            throw LocalWriteException("Impossible d'écrire le fichier ${part.name}.", e)
        }
        out.use { o ->
            val buf = ByteArray(BUFFER)
            var written = 0L
            input.use { inp ->
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val n = inp.read(buf) // network IOException → retryable
                    if (n < 0) break
                    try {
                        o.write(buf, 0, n)
                    } catch (e: IOException) {
                        throw LocalWriteException("Écriture impossible (espace disque ?).", e)
                    }
                    written += n
                    onWritten(written)
                }
            }
        }
    }

    companion object {
        /** Desktop default, measured on the target provider (see docs/features/download-throughput.md). */
        const val DEFAULT_BLOCK_BYTES = 2L * 1024 * 1024
        private const val BUFFER = 64 * 1024
        private const val MAX_BLOCKS = 200_000
    }
}

private val CR_START = Regex("""bytes\s+(\d+)\s*-""", RegexOption.IGNORE_CASE)
private val CR_TOTAL = Regex("""/(\d+)\s*$""")

internal fun parseContentRangeStart(cr: String?): Long? =
    cr?.let { CR_START.find(it.trim())?.groupValues?.get(1)?.toLongOrNull() }?.takeIf { it >= 0 }

internal fun parseContentRangeTotal(cr: String?): Long? =
    cr?.let { CR_TOTAL.find(it.trim())?.groupValues?.get(1)?.toLongOrNull() }?.takeIf { it > 0 }
