package io.tv2026.android.core.connection

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ConnectionLockTest {
    @Test
    fun acquireWhenFree_isImmediate() = runTest {
        val lock = ConnectionLock()
        val t = lock.acquire(LockHolder.DOWNLOAD)
        assertTrue(lock.isBusy())
        assertEquals(LockHolder.DOWNLOAD, lock.current())
        assertEquals(BusyState(true, LockHolder.DOWNLOAD), lock.busy.value)
        lock.release(t)
        assertFalse(lock.isBusy())
    }

    @Test
    fun fifoHandOff() = runTest {
        val lock = ConnectionLock()
        val first = lock.acquire(LockHolder.DOWNLOAD)
        val a = async(start = CoroutineStart.UNDISPATCHED) { lock.acquire(LockHolder.DOWNLOAD) }
        val b = async(start = CoroutineStart.UNDISPATCHED) { lock.acquire(LockHolder.PLAYBACK) }
        assertEquals(2, lock.waiting)
        lock.release(first)
        runCurrent()
        assertTrue(a.isCompleted); assertFalse(b.isCompleted)
        lock.release(a.await())
        runCurrent()
        assertEquals(LockHolder.PLAYBACK, b.await().holder)
    }

    @Test
    fun playbackPreemptsDownload_only() = runTest {
        val lock = ConnectionLock()
        val signals = mutableListOf<LockHolder>()
        lock.onPreemptRequested { signals += it }
        val dl = lock.acquire(LockHolder.DOWNLOAD)
        val play = async(start = CoroutineStart.UNDISPATCHED) { lock.acquire(LockHolder.PLAYBACK) }
        assertEquals(listOf(LockHolder.DOWNLOAD), signals)
        // A second download queued behind does NOT preempt.
        async(start = CoroutineStart.UNDISPATCHED) { lock.acquire(LockHolder.DOWNLOAD) }
        assertEquals(1, signals.size)
        lock.release(dl)
        assertEquals(LockHolder.PLAYBACK, play.await().holder)
        lock.reset()
    }

    @Test
    fun tryAcquire_nonBlocking() {
        val lock = ConnectionLock()
        val t = lock.tryAcquire(LockHolder.PROBE)
        assertNotNull(t)
        assertNull(lock.tryAcquire(LockHolder.PLAYBACK))
        lock.release(t!!)
        assertNotNull(lock.tryAcquire(LockHolder.PLAYBACK))
    }

    @Test
    fun staleToken_isIgnored() = runTest {
        val lock = ConnectionLock()
        val t1 = lock.acquire(LockHolder.DOWNLOAD)
        lock.release(t1)
        val t2 = lock.acquire(LockHolder.PLAYBACK)
        lock.release(t1) // stale
        assertEquals(LockHolder.PLAYBACK, lock.current())
        lock.release(t2)
    }

    @Test
    fun reset_rejectsWaiters() = runTest {
        val lock = ConnectionLock()
        lock.acquire(LockHolder.DOWNLOAD)
        val w = async(start = CoroutineStart.UNDISPATCHED) { runCatching { lock.acquire(LockHolder.PLAYBACK) } }
        lock.reset()
        assertTrue(w.await().exceptionOrNull() is LockResetException)
        assertFalse(lock.isBusy())
        assertEquals(0, lock.waiting)
    }

    @Test
    fun cancelledWaiter_leavesQueue() = runTest {
        val lock = ConnectionLock()
        val held = lock.acquire(LockHolder.DOWNLOAD)
        val w = async(start = CoroutineStart.UNDISPATCHED) { lock.acquire(LockHolder.DOWNLOAD) }
        assertEquals(1, lock.waiting)
        w.cancel()
        runCurrent()
        assertEquals(0, lock.waiting)
        lock.release(held)
        assertFalse(lock.isBusy())
    }
}
