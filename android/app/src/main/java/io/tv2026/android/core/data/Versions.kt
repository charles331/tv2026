package io.tv2026.android.core.data

/**
 * Groups the copies a provider lists of the same film or series
 * ("FR - Dune (2021)", "|EN| Dune (2021) 4K", "Dune [MULTI]"…) and ranks them.
 *
 * Android-only: the desktop app lists every copy separately.
 *
 * A title is split into a clean base title, a year and its tags (language,
 * quality, source). The group key is the normalised base title plus the year;
 * a copy without a year joins the group of the same title when there is
 * exactly one year for it, so remakes ("Dune (1984)" / "Dune (2021)") stay apart.
 */
object Versions {

    data class Parsed(
        /** Display title without tags, e.g. "Dune". */
        val base: String,
        val year: Int?,
        /** Language tags in canonical form: FR, VOSTFR, MULTI, VO, EN, DE… */
        val langs: List<String>,
        /** 4K, FHD, HD, SD or null. */
        val quality: String?,
        /** Other kept tags: HDR, DV, HEVC, 3D, IMAX. */
        val extras: List<String>,
    )

    // ------------------------------------------------------------ vocabulary

    private val LANG = buildMap {
        listOf("FR", "FRA", "FRE", "FRENCH", "VF", "VFF", "VFI", "VFQ", "TRUEFRENCH", "QC", "QUEBEC", "FRANCE").forEach { put(it, "FR") }
        listOf("VOSTFR", "VOST", "STFR", "SUBFR", "VOSTF").forEach { put(it, "VOSTFR") }
        listOf("MULTI", "MULTILANG", "MULTI-LANG", "MULTIAUDIO").forEach { put(it, "MULTI") }
        put("VO", "VO")
        listOf("EN", "ENG", "ENGLISH").forEach { put(it, "EN") }
        listOf("DE", "GER", "GERMAN").forEach { put(it, "DE") }
        listOf("ES", "ESP", "SPA", "SPANISH", "LAT", "LATINO").forEach { put(it, "ES") }
        listOf("IT", "ITA", "ITALIAN").forEach { put(it, "IT") }
        listOf("PT", "POR", "BR").forEach { put(it, "PT") }
        listOf("NL", "DUTCH", "BE").forEach { put(it, "NL") }
        listOf("AR", "ARA", "ARABIC").forEach { put(it, "AR") }
        listOf("TR", "TUR", "TURKISH").forEach { put(it, "TR") }
        listOf("PL", "POL").forEach { put(it, "PL") }
        listOf("RU", "RUS").forEach { put(it, "RU") }
    }
    private val QUALITY = mapOf(
        "4K" to "4K", "UHD" to "4K", "2160P" to "4K",
        "FHD" to "FHD", "1080P" to "FHD", "FULLHD" to "FHD",
        "HD" to "HD", "720P" to "HD",
        "SD" to "SD", "480P" to "SD",
    )
    private val EXTRA = mapOf(
        "HDR" to "HDR", "HDR10" to "HDR", "HDR10+" to "HDR", "DV" to "DV", "DOVI" to "DV",
        "HEVC" to "HEVC", "H265" to "HEVC", "X265" to "HEVC", "3D" to "3D", "IMAX" to "IMAX",
    )
    /** Streaming-source tags some panels prefix: removed, not shown. */
    private val SOURCE = setOf("NF", "NETFLIX", "AMZN", "PRIME", "DSNP", "DISNEY", "APPLE", "ATVP", "HBO", "MAX", "VOD", "VIP")

    private enum class Tag { LANG, QUALITY, EXTRA, SOURCE }

    private fun tagOf(token: String, allowSource: Boolean): Tag? {
        val t = token.uppercase()
        return when {
            t in LANG -> Tag.LANG
            t in QUALITY -> Tag.QUALITY
            t in EXTRA -> Tag.EXTRA
            allowSource && t in SOURCE -> Tag.SOURCE
            else -> null
        }
    }

    private val SPLIT = Regex("""[\s\-+/,.|]+""")

    /** Tokens of a tag group, or null if any token is not a known tag. */
    private fun tagTokens(group: String, allowSource: Boolean): List<String>? {
        val toks = group.split(SPLIT).filter { it.isNotBlank() }
        if (toks.isEmpty()) return null
        return toks.takeIf { all -> all.all { tagOf(it, allowSource) != null } }
    }

    // ---------------------------------------------------------------- parsing

    private val PREFIX = Regex("""^\s*(?:[\[(|]\s*([^\])|]{1,24}?)\s*[\])|]|([A-Za-z0-9+]{1,10}(?:[\s\-+/][A-Za-z0-9+]{1,10}){0,2}))\s*[-:|•►»]+\s*""")
    private val BRACKETED_PREFIX = Regex("""^\s*[\[(|]\s*([^\])|]{1,24}?)\s*[\])|]\s*""")
    private val GROUP = Regex("""[\[(]([^\[\]()]{1,40})[\])]""")
    private val YEAR = Regex("""^(19\d{2}|20\d{2})$""")
    private val TRAILING_TOKEN = Regex("""[\s\-|:]+([A-Za-z0-9+]{1,12})\s*$""")
    private val TRAILING_YEAR_SEP = Regex("""\s*[-–(]\s*(19\d{2}|20\d{2})\s*\)?\s*$""")
    private val SPACES = Regex("""\s+""")

    fun parse(name: String, providerYear: Int? = null, categoryName: String? = null): Parsed {
        var s = name.trim()
        val tags = mutableListOf<String>()
        var year: Int? = null

        // 1. Leading tag groups: "FR - ", "|FR| ", "[4K] ", "4K-FR : ", "NF - FR - "…
        while (true) {
            val m = PREFIX.find(s) ?: BRACKETED_PREFIX.find(s) ?: break
            val group = m.groupValues[1].ifEmpty { m.groupValues.getOrElse(2) { "" } }
            val toks = tagTokens(group, allowSource = true) ?: break
            if (s.length - m.value.length < 1) break
            tags += toks
            s = s.substring(m.value.length)
        }
        // 2. Bracketed groups anywhere: years and tag lists go, the rest stays ("(Director's Cut)").
        s = GROUP.replace(s) { m ->
            val inner = m.groupValues[1].trim()
            when {
                YEAR.matches(inner) -> { if (year == null) year = inner.toInt(); " " }
                else -> tagTokens(inner, allowSource = false)?.let { tags += it; " " } ?: m.value
            }
        }
        // 3. Trailing tags: "Dune 4K", "Dune - MULTI", "Dune VOSTFR HDR".
        while (true) {
            val m = TRAILING_TOKEN.find(s) ?: break
            val tok = m.groupValues[1]
            if (tagOf(tok, allowSource = false) == null) break
            if (s.length - m.value.length < 1) break
            tags += tok
            s = s.substring(0, m.range.first)
        }
        // 4. "Dune - 2021" / "Dune 2021" when it is the known year (never "Blade Runner 2049").
        TRAILING_YEAR_SEP.find(s)?.let { m ->
            val y = m.groupValues[1].toInt()
            if (year == null && (m.value.contains('-') || m.value.contains('–') || m.value.contains('('))) { year = y; s = s.substring(0, m.range.first) }
        }
        if (year == null && providerYear != null) {
            val suffix = " $providerYear"
            if (s.trimEnd().endsWith(suffix) && s.trimEnd().length > suffix.length) s = s.trimEnd().removeSuffix(suffix)
        }
        val base = s.replace(SPACES, " ").trim().trim('-', ':', '|', '•').trim().ifEmpty { name.trim() }

        // Category language when the title carries none ("FILMS | FRENCH", "VOD EN").
        val langTags = tags.mapNotNull { LANG[it.uppercase()] }.toMutableList()
        if (langTags.isEmpty() && categoryName != null) {
            categoryName.split(SPLIT).firstNotNullOfOrNull { LANG[it.uppercase()]?.takeIf { _ -> it.length >= 2 } }
                ?.let { langTags += it }
        }
        val quality = tags.mapNotNull { QUALITY[it.uppercase()] }.maxByOrNull { QUALITY_SCORE[it] ?: 0 }
        val extras = tags.mapNotNull { EXTRA[it.uppercase()] }.distinct()
        return Parsed(base, year ?: providerYear, langTags.distinct(), quality, extras)
    }

    // ---------------------------------------------------------------- ranking

    private val QUALITY_SCORE = mapOf("4K" to 4, "FHD" to 3, "HD" to 2, "SD" to 0)
    private val LANG_SCORE = mapOf("FR" to 3, "MULTI" to 2, "VOSTFR" to 1)

    /** "French first", then quality: FR > MULTI > VOSTFR > others; 4K > FHD > HD > unknown > SD. */
    fun rank(p: Parsed): Int {
        val lang = p.langs.maxOfOrNull { LANG_SCORE[it] ?: 0 } ?: 0
        val q = p.quality?.let { QUALITY_SCORE[it] } ?: 1
        return lang * 10 + q
    }

    /** Short label for the version picker: "FR · 4K · HDR". Empty when nothing is known. */
    fun label(p: Parsed): String = (p.langs + listOfNotNull(p.quality) + p.extras).joinToString(" · ")

    // --------------------------------------------------------------- grouping

    data class Input(val id: Long, val name: String, val year: Int?, val categoryName: String?, val tmdbId: Long? = null)

    data class Output(
        val id: Long,
        val groupKey: String,
        val displayName: String,
        val label: String,
        val rank: Int,
        val count: Int,
    )

    /**
     * 1. Same provider TMDB id → same title, whatever the language ("Arrival" / "Premier Contact").
     * 2. Same clean title + year → same title, unless that would merge two different TMDB ids.
     */
    fun group(items: List<Input>): List<Output> {
        val parsed = items.map { parse(it.name, it.year, it.categoryName) }
        val n = items.size
        val parent = IntArray(n) { it }
        val tmdb = arrayOfNulls<Long>(n).also { a -> items.forEachIndexed { i, it -> a[i] = it.tmdbId } } // per root
        fun find(x: Int): Int { var r = x; while (parent[r] != r) { parent[r] = parent[parent[r]]; r = parent[r] }; return r }
        fun union(a: Int, b: Int) {
            val ra = find(a); val rb = find(b)
            if (ra == rb) return
            val ta = tmdb[ra]; val tb = tmdb[rb]
            if (ta != null && tb != null && ta != tb) return // two different films
            parent[rb] = ra
            tmdb[ra] = ta ?: tb
        }
        // 1. TMDB ids.
        items.indices.groupBy { items[it].tmdbId }.forEach { (id, idx) -> if (id != null) idx.drop(1).forEach { union(idx[0], it) } }
        // 2. Titles (+ year; a copy without a year joins the single year known for that title).
        val byTitle = items.indices.groupBy { SearchText.normalize(parsed[it].base) }
        for ((title, idx) in byTitle) {
            if (title.isEmpty()) continue
            val years = idx.mapNotNull { parsed[it].year }.distinct()
            idx.groupBy { parsed[it].year ?: years.singleOrNull() }.values.forEach { g -> g.drop(1).forEach { union(g[0], it) } }
        }
        val groups = items.indices.groupBy { find(it) }
        val out = ArrayList<Output>(n)
        for ((root, idx) in groups) {
            val best = idx.maxBy { rank(parsed[it]) }
            val key = tmdb[root]?.let { "tmdb:$it" }
                ?: SearchText.normalize(parsed[best].base).takeIf { it.isNotEmpty() }?.let { t ->
                    "$t|${idx.firstNotNullOfOrNull { parsed[it].year } ?: ""}"
                }
                ?: "id:${items[best].id}"
            // Display name: the preferred copy's clean title (French first → the French title).
            val display = parsed[best].base
            for (i in idx) out += Output(items[i].id, key, display, label(parsed[i]), rank(parsed[i]), idx.size)
        }
        return out
    }
}
