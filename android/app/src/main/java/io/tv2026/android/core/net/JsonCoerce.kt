package io.tv2026.android.core.net

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Tolerant accessors over a parsed JSON tree. Xtream panels are inconsistent:
 * numbers arrive as strings ("5", "130"), booleans as 0/1, ids as numbers or
 * strings, and fields may be missing or null. Same rules as `toNum` / `toInt` /
 * `nonEmpty` in the desktop XtreamClient.
 */
internal fun JsonObject.prim(key: String): JsonPrimitive? =
    when (val v = this[key]) {
        null, JsonNull -> null
        is JsonPrimitive -> v
        else -> null
    }

/** Number from a number or numeric string; null on blank/garbage. */
internal fun JsonObject.num(key: String): Double? {
    val p = prim(key) ?: return null
    val s = p.content.trim()
    if (s.isEmpty()) return null
    val d = s.toDoubleOrNull() ?: return null
    return if (d.isFinite()) d else null
}

/** Truncated integer (like Math.trunc in the desktop app). */
internal fun JsonObject.long(key: String): Long? = num(key)?.toLong()

internal fun JsonObject.int(key: String): Int? = num(key)?.toInt()

/** Trimmed non-empty string from a string or number; null otherwise. */
internal fun JsonObject.str(key: String): String? {
    val p = prim(key) ?: return null
    // JSON booleans are not text values (desktop nonEmpty() accepts string|number only).
    if (!p.isString && (p.content == "true" || p.content == "false")) return null
    val t = p.content.trim()
    return t.ifEmpty { null }
}

/** Raw string content (may be empty), or null when absent. */
internal fun JsonObject.rawStr(key: String): String? = prim(key)?.content

internal fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject

internal fun JsonObject.arr(key: String): JsonArray? = this[key] as? JsonArray

/** Strings from either a JSON array of strings or a single string. */
internal fun JsonObject.stringList(key: String): List<String> =
    when (val v = this[key]) {
        is JsonArray -> v.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content?.takeIf(String::isNotEmpty) }
        is JsonPrimitive -> if (v.isString && v.content.isNotEmpty()) listOf(v.content) else emptyList()
        else -> emptyList()
    }

internal fun JsonElement.asObjectOrNull(): JsonObject? = this as? JsonObject
