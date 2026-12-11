package io.tv2026.android.core.download

import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class BlockDownloaderTest {
    @get:Rule val tmp = TemporaryFolder()
    private val data = testBytes(10_000)
    private lateinit var srv: RangeServer
    private lateinit var part: File
    private val dl = BlockDownloader(OkHttpClient(), blockBytes = 3_000)

    @Before fun setUp() { srv = RangeServer(data); part = File(tmp.root, "x/film.mkv.part") }
    @After fun tearDown() = srv.close()

    @Test fun `downloads in bounded blocks on fresh connections`() = runBlocking {
        val total = dl.download(srv.url(), part, null)
        assertEquals(10_000L, total)
        assertArrayEquals(data, part.readBytes())
        assertEquals(listOf("bytes=0-2999", "bytes=3000-5999", "bytes=6000-8999", "bytes=9000-9999"), srv.ranges.toList())
        assertTrue(srv.connectionHeaders.all { it == "close" })
    }

    @Test fun `resumes from the existing part file`() = runBlocking {
        part.parentFile!!.mkdirs(); part.writeBytes(data.copyOfRange(0, 4_321))
        dl.download(srv.url(), part, 10_000)
        assertArrayEquals(data, part.readBytes())
        assertEquals("bytes=4321-7320", srv.ranges.first())
    }

    @Test fun `short blocks self-correct from the file size`() = runBlocking {
        srv.maxPerResponse = 1_000 // provider drops each block after 1000 bytes
        dl.download(srv.url(), part, null)
        assertArrayEquals(data, part.readBytes())
        assertEquals("bytes=1000-3999", srv.ranges[1])
    }

    @Test fun `wrong range start is an integrity error and nothing is appended`() = runBlocking {
        part.parentFile!!.mkdirs(); part.writeBytes(data.copyOfRange(0, 500))
        srv.override = { _, _ -> MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 0-2999/10000").setBody("x".repeat(3000)) }
        expect<IntegrityException> { dl.download(srv.url(), part, null) }
        assertEquals(500L, part.length())
    }

    @Test fun `206 without Content-Range is unsafe`() = runBlocking {
        srv.override = { _, _ -> MockResponse().setResponseCode(206).setBody("abc") }
        expect<IntegrityException> { dl.download(srv.url(), part, null) }
        assertEquals(0L, if (part.exists()) part.length() else 0L)
    }

    @Test fun `size change mid-transfer is fatal`() = runBlocking {
        srv.override = { i, _ -> if (i == 1) MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 3000-5999/20000").setBody("y".repeat(3000)) else null }
        expect<IntegrityException> { dl.download(srv.url(), part, null) }
        assertEquals(3_000L, part.length())
    }

    @Test fun `200 after ranges were proven is a server error, not a restart`() = runBlocking {
        srv.override = { i, _ -> if (i == 1) MockResponse().setResponseCode(200).setBody("<html>expired</html>") else null }
        expect<HttpStatusException> { dl.download(srv.url(), part, null) }
        assertEquals(3_000L, part.length())
    }

    @Test fun `server without range support streams the whole file from zero`() = runBlocking {
        part.parentFile!!.mkdirs(); part.writeBytes(byteArrayOf(9, 9, 9)) // stale bytes are replaced
        srv.override = { _, _ -> MockResponse().setResponseCode(200).setBody(okio.Buffer().write(data)) }
        assertEquals(10_000L, dl.download(srv.url(), part, null))
        assertArrayEquals(data, part.readBytes())
    }

    @Test fun `already complete file is detected`() = runBlocking {
        part.parentFile!!.mkdirs(); part.writeBytes(data)
        assertEquals(10_000L, dl.download(srv.url(), part, null)) // 416 on bytes=10000-
        assertEquals(1, srv.ranges.size)
    }

    @Test fun `stale known total contradicted on resume is fatal`(): Unit = runBlocking {
        part.parentFile!!.mkdirs(); part.writeBytes(data.copyOfRange(0, 2_000))
        expect<IntegrityException> { dl.download(srv.url(), part, knownTotal = 50_000) }
    }

    @Test fun `http errors are reported with their code`() = runBlocking {
        srv.override = { _, _ -> MockResponse().setResponseCode(403) }
        val e = expect<HttpStatusException> { dl.download(srv.url(), part, null) }
        assertEquals(403, e.code)
    }

    @Test fun `content range parsing`() {
        assertEquals(100L, parseContentRangeStart("bytes 100-199/1000"))
        assertEquals(1000L, parseContentRangeTotal("bytes 100-199/1000"))
        assertEquals(null, parseContentRangeTotal("bytes 100-199/*"))
        assertEquals(null, parseContentRangeStart("garbage"))
    }
}

inline fun <reified T : Throwable> expect(block: () -> Unit): T {
    try { block() } catch (e: Throwable) {
        if (e is T) return e
        throw AssertionError("expected ${T::class.simpleName}, got $e", e)
    }
    fail("expected ${T::class.simpleName}"); throw IllegalStateException()
}
