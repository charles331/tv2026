package io.tv2026.android.core.download

import java.io.File

/** File-naming rules — port of `src/main/downloads/helpers.ts`. */
object FileNames {
    private val ILLEGAL = Regex("""[<>:"/\\|?*\x00-\x1f]""")
    private val SPACES = Regex("""\s+""")
    private val RESERVED = Regex("""^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$""", RegexOption.IGNORE_CASE)
    private const val MAX_NAME = 150

    /** Safe on Android, FAT32 SD cards and Windows (files may be copied to a PC). */
    fun sanitize(name: String, fallback: String = "download"): String {
        val cleaned = name.replace(ILLEGAL, "_").replace(SPACES, " ").trim().trimEnd('.').take(MAX_NAME).trim()
        if (cleaned.isEmpty()) return fallback
        return if (RESERVED.matches(cleaned)) "_$cleaned" else cleaned
    }

    fun ext(containerExtension: String, default: String = "mkv"): String =
        containerExtension.trimStart('.').trim().lowercase().ifEmpty { default }

    const val MOVIES_DIR = "Films"
    const val SERIES_DIR = "Séries"

    fun moviePath(root: File, name: String, ext: String): File =
        File(File(root, MOVIES_DIR), "${sanitize(name)}.${ext(ext)}")

    fun episodePath(root: File, seriesName: String, season: Int?, episode: Int?, title: String, ext: String): File {
        val code = buildString {
            if (season != null) append("S%02d".format(season))
            if (episode != null) append("E%02d".format(episode))
        }
        val base = listOf(code, title).filter { it.isNotBlank() }.joinToString(" - ")
        return File(File(File(root, SERIES_DIR), sanitize(seriesName, "Série")), "${sanitize(base)}.${ext(ext)}")
    }

    /** `Dune.mkv` → `Dune (2).mkv` … when another item already uses the name. */
    fun withSuffix(file: File, n: Int): File =
        File(file.parentFile, "${file.nameWithoutExtension} ($n).${file.extension}")

    fun partFile(dest: File): File = File(dest.path + ".part")
}

/** "1,8 Go", "734 Mo" (French units, like the desktop app). */
fun formatBytes(n: Long): String {
    if (n < 1024) return "$n o"
    val units = listOf("Ko", "Mo", "Go", "To")
    var v = n.toDouble() / 1024
    var i = 0
    while (v >= 1024 && i < units.lastIndex) { v /= 1024; i++ }
    val s = if (v >= 100 || i == 0) "%.0f".format(v) else "%.1f".format(v)
    return "${s.replace('.', ',')} ${units[i]}"
}
