package io.tv2026.android.core.download

import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit

/** A provider serving one file with HTTP Range support, plus knobs to misbehave. */
class RangeServer(var data: ByteArray) {
    val server = MockWebServer()
    val ranges = CopyOnWriteArrayList<String?>()
    val connectionHeaders = CopyOnWriteArrayList<String?>()

    /** Override the response for request #n (0-based); null → normal behaviour. */
    var override: (index: Int, range: String?) -> MockResponse? = { _, _ -> null }
    /** Cap on the bytes returned per request (simulates a dropped block). */
    var maxPerResponse: Int = Int.MAX_VALUE
    /** Bytes per 10 ms (slow provider), 0 = unthrottled. */
    var throttleBytesPer10ms: Long = 0

    init {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val range = request.getHeader("Range")
                val i = ranges.size
                ranges += range
                connectionHeaders += request.getHeader("Connection")
                override(i, range)?.let { return it }
                val m = range?.let { Regex("""bytes=(\d+)-(\d*)""").find(it) }
                    ?: return body(MockResponse().setResponseCode(200), data, 0, data.size)
                val start = m.groupValues[1].toInt()
                if (start >= data.size) {
                    return MockResponse().setResponseCode(416).setHeader("Content-Range", "bytes */${data.size}")
                }
                val endIncl = m.groupValues[2].toIntOrNull()?.coerceAtMost(data.size - 1) ?: (data.size - 1)
                val len = minOf(endIncl - start + 1, maxPerResponse)
                return body(
                    MockResponse().setResponseCode(206)
                        .setHeader("Content-Range", "bytes $start-${start + len - 1}/${data.size}"),
                    data, start, len,
                )
            }
        }
        server.start()
    }

    private fun body(r: MockResponse, d: ByteArray, off: Int, len: Int): MockResponse {
        r.setBody(Buffer().write(d, off, len))
        if (throttleBytesPer10ms > 0) r.throttleBody(throttleBytesPer10ms, 10, TimeUnit.MILLISECONDS)
        return r
    }

    fun url(): String = server.url("/movie/u/p/1.mkv").toString()
    fun close() = server.shutdown()
}

fun testBytes(n: Int): ByteArray = ByteArray(n) { (it * 31 + 7).toByte() }
