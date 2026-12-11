package io.tv2026.android.core.net

/** Port of `src/main/xtream/errors.ts`. */
enum class XtreamErrorKind {
    /** auth:0, banned, disabled or expired account; HTTP 401/403/512. */
    AUTH_FAILED,
    /** DNS / connect / timeout / non-2xx. */
    NETWORK_ERROR,
    /** Unparseable or unexpected response body. */
    MALFORMED,
    /** Requested resource absent (e.g. unknown vod_id). */
    NOT_FOUND,
    /** No stored credentials to use. */
    NO_CREDENTIALS,
}

class XtreamException(
    val kind: XtreamErrorKind,
    message: String,
    /** Diagnostic detail — already credential-masked, safe to log. */
    val details: String? = null,
) : Exception(message)
