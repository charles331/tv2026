package io.tv2026.android.core.security

/**
 * Secret scrubbing for any message that may be logged or shown — port of
 * `src/main/log/scrub.ts`. Pure (no Android imports) so it is unit-testable.
 */
object LogScrub {
    private val rules = listOf(
        // URL userinfo: http://user:pass@host → http://***:***@host
        Regex("""\b(https?://)([^/\s:@]+):([^/\s@]+)@""", RegexOption.IGNORE_CASE) to "$1***:***@",
        // Xtream stream paths embed credentials: /live/USER/PASS/123.ts
        Regex("""/(live|movie|series|timeshift)/[^/\s]+/[^/\s]+/""", RegexOption.IGNORE_CASE) to "/$1/***/***/",
        // Ephemeral remote media / HLS session paths
        Regex("""/(media|hls)/[^/\s]+/""", RegexOption.IGNORE_CASE) to "/$1/***/",
        // Bearer tokens
        Regex("""\b(Bearer\s+)\S+""", RegexOption.IGNORE_CASE) to "$1***",
        // Credential-ish query params
        Regex(
            """([?&](?:username|user|password|pass|token|api_key|key|auth|secret|pair|t)=)[^&\s]+""",
            RegexOption.IGNORE_CASE,
        ) to "$1***",
    )

    fun scrub(text: String): String = rules.fold(text) { acc, (re, repl) -> re.replace(acc, repl) }

    /** Single line, capped length. */
    fun bound(text: String, maxLen: Int = 2000): String {
        val oneLine = text.replace(Regex("[\r\n]+"), " ⏎ ").trim()
        return if (oneLine.length > maxLen) oneLine.take(maxLen) + "…" else oneLine
    }
}
