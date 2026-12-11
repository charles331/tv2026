package io.tv2026.android.core.download

import java.io.IOException

/**
 * Whole-download retry policy — port of `src/main/downloads/retryPolicy.ts`.
 *
 * PROGRESS RESETS THE BUDGET: a download that keeps moving forward may retry
 * indefinitely; only consecutive attempts that moved ZERO bytes count, so a
 * dead item still stops instead of looping forever.
 */
object RetryPolicy {
    /** The first delay is short: an expired signed URL is the most common failure. */
    val BACKOFF_MS = longArrayOf(3_000, 5_000, 10_000, 20_000, 45_000, 90_000, 180_000, 300_000)
    val MAX_NO_PROGRESS_ATTEMPTS = BACKOFF_MS.size

    enum class FailureClass { RETRYABLE, FATAL }

    /**
     * Integrity errors (retrying would append fresh bytes to a stale prefix) and
     * local write problems (disk full, folder gone) are fatal; everything
     * network/provider-side is retryable.
     */
    fun classify(e: Throwable): FailureClass = when (e) {
        is IntegrityException, is LocalWriteException, is InsufficientSpaceException -> FailureClass.FATAL
        is HttpStatusException, is IOException -> FailureClass.RETRYABLE
        else -> FailureClass.RETRYABLE
    }

    data class State(val attempts: Int, val bytesAtLastAttempt: Long, val retryAt: Long)

    data class Decision(val retry: Boolean, val state: State, val delayMs: Long, val progressed: Boolean)

    fun next(prev: State?, receivedBytes: Long, now: Long, maxAttempts: Int = MAX_NO_PROGRESS_ATTEMPTS): Decision {
        val progressed = prev == null || receivedBytes > prev.bytesAtLastAttempt
        val attempts = if (progressed) 1 else prev!!.attempts + 1
        if (attempts > maxAttempts) {
            return Decision(false, State(attempts, receivedBytes, now), 0, progressed)
        }
        val delay = BACKOFF_MS[minOf(attempts - 1, BACKOFF_MS.lastIndex)]
        return Decision(true, State(attempts, receivedBytes, now + delay), delay, progressed)
    }

    fun formatDelay(ms: Long): String {
        val secs = Math.round(ms / 1000.0)
        return if (secs < 60) "$secs s" else "${Math.round(secs / 60.0)} min"
    }
}

/** Bytes on disk and bytes on the server disagree: never retried automatically. */
class IntegrityException(message: String) : IOException(message)

/** Could not write to the local file (permission, folder removed, disk full). */
class LocalWriteException(message: String, cause: Throwable? = null) : IOException(message, cause)

class InsufficientSpaceException(val neededBytes: Long, val freeBytes: Long) :
    IOException("Espace insuffisant : ${formatBytes(neededBytes)} nécessaires, ${formatBytes(freeBytes)} libres.")

class HttpStatusException(val code: Int, message: String = "Le fournisseur a répondu HTTP $code.") : IOException(message)
