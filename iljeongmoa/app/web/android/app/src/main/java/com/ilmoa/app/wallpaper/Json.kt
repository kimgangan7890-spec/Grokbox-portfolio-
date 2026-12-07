package com.ilmoa.app.wallpaper

// Small bounded JSON reader usable by both Android and plain JVM tests, no extra dependency.
internal typealias Obj = Map<String, Any?>
internal fun Any?.obj(): Obj = (this as? Map<*, *>)?.entries?.associate { it.key.toString() to it.value } ?: emptyMap()
internal fun Obj.s(k: String, fallback: String = "") = this[k] as? String ?: fallback
internal fun Obj.n(k: String, fallback: Double = 0.0) = (this[k] as? Number)?.toDouble() ?: fallback
internal fun Obj.b(k: String, fallback: Boolean = false) = this[k] as? Boolean ?: fallback
internal fun Obj.list(k: String) = this[k] as? List<*> ?: emptyList<Any?>()
internal fun o(vararg entries: Pair<String, Any?>): Obj = linkedMapOf(*entries)
internal object Json {
    fun parse(text: String): Any? {
        require(text.toByteArray(Charsets.UTF_8).size <= 8 * 1024 * 1024)
        return Reader(text).read()
    }
    private class Reader(val text: String) {
        var i = 0
        fun ws() { while (i < text.length && text[i].isWhitespace()) i++ }
        fun take(c: Char) { ws(); require(i < text.length && text[i++] == c) }
        fun read(): Any? { val v = value(0); ws(); require(i == text.length); return v }
        fun value(depth: Int): Any? {
            require(depth < 64); ws(); require(i < text.length)
            return when (text[i]) {
                '{' -> { i++; val m = linkedMapOf<String, Any?>(); ws()
                    if (i < text.length && text[i] == '}') { i++; m } else {
                        while (true) { ws(); val k = string(); require(!m.containsKey(k)); take(':'); m[k] = value(depth + 1); ws()
                            if (i < text.length && text[i] == '}') { i++; break }; take(',') }
                        m
                    }
                }
                '[' -> { i++; val a = mutableListOf<Any?>(); ws()
                    if (i < text.length && text[i] == ']') { i++; a } else {
                        while (true) { a.add(value(depth + 1)); ws(); if (i < text.length && text[i] == ']') { i++; break }; take(',') }; a
                    }
                }
                '"' -> string()
                't' -> literal("true", true)
                'f' -> literal("false", false)
                'n' -> literal("null", null)
                else -> { val start = i; while (i < text.length && text[i] in "-+0123456789.eE") i++
                    val token = text.substring(start, i); require(Regex("-?(0|[1-9][0-9]*)(\\.[0-9]+)?([eE][+-]?[0-9]+)?").matches(token))
                    token.toDouble().also { require(it.isFinite()) }
                }
            }
        }
        fun literal(word: String, v: Any?): Any? { require(text.startsWith(word, i)); i += word.length; return v }
        fun string(): String {
            require(i < text.length && text[i++] == '"'); val out = StringBuilder()
            while (i < text.length) { val c = text[i++]; if (c == '"') return out.toString()
                require(c >= ' ')
                if (c != '\\') out.append(c) else { require(i < text.length); when (val e = text[i++]) {
                    '"', '\\', '/' -> out.append(e); 'b' -> out.append('\b'); 'f' -> out.append('\u000c'); 'n' -> out.append('\n'); 'r' -> out.append('\r'); 't' -> out.append('\t')
                    'u' -> { require(i + 4 <= text.length); out.append(text.substring(i, i + 4).toInt(16).toChar()); i += 4 }
                    else -> error("INVALID_JSON")
                } }
            }; error("INVALID_JSON")
        }
    }
}
