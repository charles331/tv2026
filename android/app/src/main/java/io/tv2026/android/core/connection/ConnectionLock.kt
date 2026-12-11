package io.tv2026.android.core.connection

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Enforces the provider's "1 simultaneous connection" limit — Kotlin port of
 * `src/main/lock/ConnectionLock.ts`. The download engine and the player must
 * never both hold a media connection.
 *
 * Non-reentrant mutex + FIFO wait queue + a priority PREEMPTION signal:
 * when a higher-priority holder (playback) queues behind a lower-priority one
 * (download), [onPreemptRequested] listeners are told which holder must yield.
 * The download engine subscribes, stops its transfer and calls [release], which
 * hands the lock to the waiting player.
 *
 * Usage:
 * ```
 * val token = connectionLock.acquire(LockHolder.PLAYBACK)
 * try { … } finally { connectionLock.release(token) }
 * ```
 * A coroutine cancelled while waiting leaves the queue cleanly.
 */
enum class LockHolder(val priority: Int) {
    /** Sub-second metadata request on the media endpoint; only via tryAcquire. */
    PROBE(0),
    DOWNLOAD(1),
    PLAYBACK(2),
}

class LockToken internal constructor(val id: Long, val holder: LockHolder)

class LockResetException : CancellationException("ConnectionLock was reset; pending acquire() canceled.")

data class BusyState(val busy: Boolean, val reason: LockHolder?)

class ConnectionLock {
    private class Waiter(val holder: LockHolder, val deferred: CompletableDeferred<LockToken>) {
        /** Set under [guard] when the lock is handed to this waiter. */
        var token: LockToken? = null
    }

    private val guard = Any()
    private var heldBy: LockToken? = null
    private val queue = ArrayDeque<Waiter>()
    private var nextId = 1L
    private val preemptListeners = CopyOnWriteArraySet<(LockHolder) -> Unit>()
    private val _busy = MutableStateFlow(BusyState(false, null))

    /** Busy state, for the UI ("download paused while playing"). */
    val busy: StateFlow<BusyState> = _busy.asStateFlow()

    fun isBusy(): Boolean = synchronized(guard) { heldBy != null }

    fun current(): LockHolder? = synchronized(guard) { heldBy?.holder }

    val waiting: Int get() = synchronized(guard) { queue.size }

    /** Suspends until the caller owns the connection. Throws [LockResetException] on [reset]. */
    suspend fun acquire(holder: LockHolder): LockToken {
        var toYield: LockHolder? = null
        val waiter: Waiter
        synchronized(guard) {
            val held = heldBy
            if (held == null) {
                return newToken(holder).also { heldBy = it; publish() }
            }
            waiter = Waiter(holder, CompletableDeferred())
            queue.addLast(waiter)
            if (holder.priority > held.holder.priority) toYield = held.holder
        }
        toYield?.let(::emitPreempt)
        try {
            return waiter.deferred.await()
        } catch (e: CancellationException) {
            // Caller cancelled while queued: leave the queue, or give the lock
            // back if it was handed to us at the same moment.
            val handedToken = synchronized(guard) { if (queue.remove(waiter)) null else waiter.token }
            handedToken?.let(::release)
            throw e
        }
    }

    /** Non-blocking acquire: a token if free, otherwise null. */
    fun tryAcquire(holder: LockHolder): LockToken? = synchronized(guard) {
        if (heldBy != null) return null
        newToken(holder).also { heldBy = it; publish() }
    }

    /** Frees the lock (token must match) and hands it to the next FIFO waiter. */
    fun release(token: LockToken) {
        val next: Pair<Waiter, LockToken>?
        synchronized(guard) {
            if (heldBy?.id != token.id) return // stale/foreign token: ignored
            val w = queue.removeFirstOrNull()
            if (w == null) {
                heldBy = null
                next = null
            } else {
                val t = newToken(w.holder)
                w.token = t
                heldBy = t
                next = w to t
            }
            publish()
        }
        next?.let { (w, t) -> w.deferred.complete(t) }
    }

    /** Graceful shutdown: force-free and reject every pending waiter. */
    fun reset() {
        val pending: List<Waiter>
        synchronized(guard) {
            heldBy = null
            pending = queue.toList()
            queue.clear()
            publish()
        }
        pending.forEach { it.deferred.completeExceptionally(LockResetException()) }
    }

    /** Called with the holder that must yield. Returns an unsubscribe function. */
    fun onPreemptRequested(listener: (LockHolder) -> Unit): () -> Unit {
        preemptListeners.add(listener)
        return { preemptListeners.remove(listener) }
    }

    private fun newToken(holder: LockHolder) = LockToken(nextId++, holder)

    private fun publish() {
        _busy.value = BusyState(heldBy != null, heldBy?.holder)
    }

    private fun emitPreempt(holder: LockHolder) {
        for (l in preemptListeners) runCatching { l(holder) }
    }
}
