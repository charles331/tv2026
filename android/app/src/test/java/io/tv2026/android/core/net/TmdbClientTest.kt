package io.tv2026.android.core.net

import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class TmdbClientTest {
    private val server = MockWebServer().apply { start() }
    private val base get() = server.url("/3").toString().trimEnd('/')

    @After fun tearDown() = server.shutdown()

    private fun page(ids: List<Long>, page: Int, total: Int) = MockResponse().setBody(
        """{"page":$page,"total_pages":$total,"results":[${ids.joinToString(",") { """{"id":$it,"title":"x"}""" }}]}""",
    )

    @Test fun v3Key_inQuery_pagesInOrder_noDuplicates() = runTest {
        server.enqueue(page(listOf(10, 20), 1, 3))
        server.enqueue(page(listOf(20, 30), 2, 3))
        val ids = TmdbClient("abc123", base).trending(TmdbClient.Media.MOVIE, pages = 2)
        assertEquals(listOf(10L, 20L, 30L), ids)
        val r1 = server.takeRequest()
        assertEquals("/3/trending/movie/week", r1.requestUrl!!.encodedPath)
        assertEquals("abc123", r1.requestUrl!!.queryParameter("api_key"))
        assertEquals("1", r1.requestUrl!!.queryParameter("page"))
        assertNull(r1.getHeader("Authorization"))
        assertEquals("2", server.takeRequest().requestUrl!!.queryParameter("page"))
    }

    @Test fun v4Token_asBearer_andStopsAtLastPage() = runTest {
        server.enqueue(page(listOf(1), 1, 1))
        val ids = TmdbClient("eyJhbGciOi.token", base).trending(TmdbClient.Media.TV, pages = 5)
        assertEquals(listOf(1L), ids)
        val r = server.takeRequest()
        assertEquals("/3/trending/tv/week", r.requestUrl!!.encodedPath)
        assertEquals("Bearer eyJhbGciOi.token", r.getHeader("Authorization"))
        assertNull(r.requestUrl!!.queryParameter("api_key"))
        assertEquals(1, server.requestCount)
    }

    @Test fun rejectedKey_isAuthFailure_andNeverInTheMessage() = runTest {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"status_message":"Invalid API key"}"""))
        try {
            TmdbClient("secret-key-123", base).trending(TmdbClient.Media.MOVIE)
            fail("expected TmdbException")
        } catch (e: TmdbException) {
            assertTrue(e.authFailed)
            assertFalse(e.message!!.contains("secret-key-123"))
        }
    }

    @Test fun serverError_isNotAuth() = runTest {
        server.enqueue(MockResponse().setResponseCode(503))
        try {
            TmdbClient("k", base).trending(TmdbClient.Media.MOVIE)
            fail("expected TmdbException")
        } catch (e: TmdbException) {
            assertFalse(e.authFailed)
        }
    }
}
