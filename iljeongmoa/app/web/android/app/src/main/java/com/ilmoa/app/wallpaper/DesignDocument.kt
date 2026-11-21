package com.ilmoa.app.wallpaper

internal object DesignDocument {
    const val MAX_BYTES = 8 * 1024 * 1024
    // 축1 P1: 형식 2(timeline·free.today·mask·pin·group). 옛 형식도 읽고, 정규화 결과는 항상 현재 형식(WP-5 버전 규칙 4, document.js와 같다).
    // minRenderer는 P1 그리기 필드가 있을 때만 2.
    const val DESIGN_VERSION = 2
    const val RENDERER_VERSION = 2
    const val MAX_MASK_POINTS = 500
    val types = setOf("bg", "clock.digital", "clock.analog", "ring24", "text", "bind.text", "image", "shape", "path", "timeline")
    // 12.4: leave.countdown은 지원 중단. 기존 디자인 파일 호환을 위해 읽기는 받고, RenderPlan은 빈 문자열로 그린다.
    val binds = setOf("next.title", "next.start", "next.place", "next.countdown", "leave.countdown", "date.today", "free.today")
    val pins = listOf("top", "bottom", "left", "right")
    // 12.4: 팔레트 travel/prep 키는 기존 디자인 파일 호환을 위해 읽기만 한다(v3 스냅샷에는 그 구간이 없다).
    val palette = o("event" to "#7AA2FF", "travel" to "#FFB86B", "prep" to "#BE9AFF", "free" to "#3DDC97", "past" to "#55606B")
    fun id(v: Any?): String { require(v is String && Regex("[A-Za-z0-9_-]{1,80}").matches(v)); return v }
    fun assetPath(v: Any?) = v is String && Regex("assets/[A-Za-z0-9]+\\.webp").matches(v)
    private fun num(m: Obj, k: String, fallback: Double, min: Double = -10000.0, max: Double = 10000.0): Double {
        if (!m.containsKey(k)) return fallback
        val n = (m[k] as? Number)?.toDouble() ?: error("NUMBER"); require(n.isFinite() && n >= min && n <= max); return n
    }
    private fun str(m: Obj, k: String, fallback: String = "", max: Int = 1000): String {
        if (!m.containsKey(k)) return fallback
        val s = m[k] as? String ?: error("TEXT"); require(s.codePointCount(0, s.length) <= max); return s
    }
    private fun bool(m: Obj, k: String, fallback: Boolean) = if (!m.containsKey(k)) fallback else m[k] as? Boolean ?: error("BOOLEAN")
    private fun choice(m: Obj, k: String, values: List<String>, fallback: String) = (m[k] as? String)?.takeIf { it in values } ?: fallback
    fun color(v: Any?, fallback: String = "#FFFFFF"): String {
        if (v == null) return fallback
        require(v is String && Regex("#[0-9a-fA-F]{6}").matches(v)); return v.uppercase()
    }
    private fun colorAt(m: Obj, key: String, fallback: String = "#FFFFFF"): String {
        require(!m.containsKey(key) || m[key] is String)
        return color(m[key], fallback)
    }
    private fun style(value: Any?): Obj {
        require(value == null || value is Map<*, *>); val s = value.obj()
        val out = o("color" to colorAt(s, "color"), "font" to choice(s, "font", listOf("builtin:sans", "builtin:sans-bold"), "builtin:sans"),
            "size" to num(s, "size", 64.0, 1.0, 1000.0), "align" to choice(s, "align", listOf("left", "center", "right"), "center"),
            "maxLines" to num(s, "maxLines", 1.0, 1.0, 10.0), "format" to choice(s, "format", listOf("HH:mm", "a h:mm"), "HH:mm"),
            "thickness" to num(s, "thickness", 48.0, 1.0, 500.0), "face" to bool(s, "face", true), "ticks" to bool(s, "ticks", true), "numbers" to bool(s, "numbers", true)).toMutableMap()
        require(out.n("maxLines") % 1 == 0.0)
        if (s.containsKey("outline")) { val a = s["outline"].obj(); out["outline"] = o("color" to colorAt(a, "color", "#000000"), "width" to num(a, "width", 2.0, 0.0, 30.0)) }
        if (s.containsKey("shadow")) { val a = s["shadow"].obj(); out["shadow"] = o("color" to colorAt(a, "color", "#000000"), "x" to num(a, "x", 2.0, -50.0, 50.0), "y" to num(a, "y", 2.0, -50.0, 50.0)) }
        if (s.containsKey("palette")) out["palette"] = palette.mapValues { (key, fallback) -> colorAt(s["palette"].obj(), key, fallback.toString()) }
        return out
    }
    private fun fill(value: Any?): Obj {
        require(value == null || value is Map<*, *>); val f = value.obj()
        return when (val kind = choice(f, "kind", listOf("solid", "gradient", "image"), "solid")) {
            "image" -> o("kind" to kind, "asset" to id(f["asset"]), "mode" to "cover")
            "gradient" -> o("kind" to kind, "color" to colorAt(f, "color", "#101418"), "color2" to colorAt(f, "color2", "#243044"))
            else -> o("kind" to kind, "color" to colorAt(f, "color", "#101418"))
        }
    }
    private fun layer(value: Any?): Obj? {
        require(value is Map<*, *>); val l = value.obj(); val type = l.s("type")
        if (type !in types || (type == "bind.text" && l.s("bind") !in binds)) return null
        val out = o("id" to id(l["id"]), "type" to type, "x" to num(l, "x", 500.0), "y" to num(l, "y", 1000.0),
            "w" to num(l, "w", 600.0, 1.0), "h" to num(l, "h", 600.0, 1.0), "rot" to num(l, "rot", 0.0, -360.0, 360.0),
            "opacity" to num(l, "opacity", 1.0, 0.0, 1.0), "visible" to bool(l, "visible", true), "locked" to bool(l, "locked", false), "name" to str(l, "name", max = 80)).toMutableMap()
        if (type != "bg" && l.s("pin") in pins) out["pin"] = l.s("pin")
        // 잘못된 group 값은 그 요소의 group만 버린다(디자인은 열림, document.js와 같다). TODO(결정필요): 묶음 저장 방식 미확정.
        (l["group"] as? String)?.takeIf { Regex("[A-Za-z0-9_-]{1,80}").matches(it) }?.let { out["group"] = it }
        if (type in listOf("clock.digital", "clock.analog", "ring24", "text", "bind.text", "timeline")) {
            require(!l.containsKey("style") || l["style"] is Map<*, *>)
            out["style"] = style(l["style"])
        }
        when (type) {
            "bg" -> { require(!l.containsKey("fill") || l["fill"] is Map<*, *>); out["fill"] = fill(l["fill"]) }
            "text" -> out["text"] = str(l, "text")
            "bind.text" -> { out["bind"] = l["bind"]; out["empty"] = str(l, "empty") }
            "clock.digital" -> { out["showDate"] = bool(l, "showDate", false); out["showWeekday"] = bool(l, "showWeekday", false) }
            "clock.analog" -> {
                for (key in listOf("hourAsset", "minuteAsset")) if (l.containsKey(key)) out[key] = id(l[key])
                for (key in listOf("hourPivot", "minutePivot")) if (l.containsKey(key)) { require(l[key] is Map<*, *>); val p = l[key].obj(); out[key] = o("x" to num(p, "x", .5, 0.0, 1.0), "y" to num(p, "y", .9, 0.0, 1.0)) }
            }
            "timeline" -> { out["bind"] = "segments"; out["orientation"] = choice(l, "orientation", listOf("horizontal", "vertical"), "horizontal") }
            // TODO(DQ-19): minute-only. TODO(DQ-79): defaults are provisional, not user decisions.
            "ring24" -> { out["bind"] = "segments"; out["currentTimeStyle"] = choice(l, "currentTimeStyle", listOf("hand", "dot"), "hand"); out["nextCountdownPlacement"] = choice(l, "nextCountdownPlacement", listOf("center", "below", "hidden"), "center") }
            "image" -> {
                out["asset"] = id(l["asset"]); out["radius"] = num(l, "radius", 0.0, 0.0, 1000.0); out["flipX"] = bool(l, "flipX", false)
                if (l.containsKey("crop")) { val c = l["crop"].obj(); val crop = o("x" to num(c, "x", 0.0, 0.0, 1.0), "y" to num(c, "y", 0.0, 0.0, 1.0), "w" to num(c, "w", 1.0, .001, 1.0), "h" to num(c, "h", 1.0, .001, 1.0))
                    require(crop.n("x") + crop.n("w") <= 1 && crop.n("y") + crop.n("h") <= 1); out["crop"] = crop }
                if (l.containsKey("mask")) { val mask = l["mask"] as? List<*> ?: error("MASK"); require(mask.size >= 6 && mask.size % 2 == 0 && mask.size <= MAX_MASK_POINTS * 2)
                    out["mask"] = mask.map { num(o("p" to it), "p", 0.0, 0.0, 1.0) } }
            }
            "shape" -> { out["shape"] = choice(l, "shape", listOf("rect", "circle", "line", "roundRect"), "rect"); out["fill"] = if (l.containsKey("fill") && l["fill"] == null) null else colorAt(l, "fill")
                out["stroke"] = colorAt(l, "stroke"); out["strokeWidth"] = num(l, "strokeWidth", 0.0, 0.0, 200.0); out["radius"] = num(l, "radius", 24.0, 0.0, 1000.0) }
            "path" -> { require(l["strokes"] is List<*> && l.list("strokes").size <= 200); var count = 0
                out["strokes"] = l.list("strokes").map { raw -> val s = raw.obj(); val points = s.list("points"); require(points.size >= 4 && points.size % 2 == 0); count += points.size / 2; require(count <= 20000)
                    o("color" to colorAt(s, "color"), "width" to num(s, "width", 6.0, 1.0, 200.0), "points" to points.map { num(o("p" to it), "p", 0.0) }) }
            }
        }
        return out
    }
    fun read(input: Any?): Obj? = try {
        val value = if (input is String) Json.parse(input) else input; require(value is Map<*, *>); val d = value.obj(); val c = d["canvas"].obj()
        require(d.s("schema") == "ilmoa.design" && d.n("version") >= 1 && d.n("version") % 1 == 0.0)
        require(c.n("frameW") == 1000.0 && c.n("frameH") == 2000.0 && c.s("fit") == "contain" && d["layers"] is List<*> && d.list("layers").size <= 60)
        require(!d.containsKey("assets") || d["assets"] is List<*>); require(d.list("assets").size <= 12)
        val assets = d.list("assets").map { raw -> val a = raw.obj(); require(a.s("kind") == "image" && assetPath(a["file"]) && a.s("mime") == "image/webp" && Regex("[0-9a-fA-F]{64}").matches(a.s("sha256")))
            val w = num(a, "w", 0.0, 1.0, 2048.0); val h = num(a, "h", 0.0, 1.0, 2048.0); val bytes = num(a, "bytes", 0.0, 1.0, MAX_BYTES.toDouble()); require(listOf(w, h, bytes).all { it > 0 && it % 1 == 0.0 })
            o("id" to id(a["id"]), "kind" to "image", "file" to a.s("file"), "mime" to "image/webp", "w" to w, "h" to h, "bytes" to bytes, "sha256" to a.s("sha256").lowercase(),
                "rights" to o("claim" to choice(a["rights"].obj(), "claim", listOf("self", "licensed", "unknown"), "unknown"), "note" to str(a["rights"].obj(), "note", max = 300))) }
        val layers = d.list("layers").mapNotNull { layer(it) }
        require(layers.map { it.s("id") }.toSet().size == layers.size && assets.map { it.s("id") }.toSet().size == assets.size && assets.map { it.s("file") }.toSet().size == assets.size && assets.sumOf { it.n("bytes") } <= MAX_BYTES)
        val minRenderer = num(d, "minRenderer", 1.0, 1.0, 100000.0); require(minRenderer % 1 == 0.0)
        val name = str(d, "name", "이름 없는 디자인", 30); require(name.isNotEmpty())
        val render = layers.any { it["type"] == "timeline" || (it["type"] == "bind.text" && it["bind"] == "free.today") || listOf("mask", "pin", "hourPivot", "minutePivot").any { k -> it.containsKey(k) } }
        val out = o("schema" to "ilmoa.design", "version" to DESIGN_VERSION, "minRenderer" to (if (minRenderer > RENDERER_VERSION) minRenderer else if (render) 2.0 else 1.0), "id" to id(d["id"]), "name" to name,
            "canvas" to o("frameW" to 1000, "frameH" to 2000, "fit" to "contain", "bleed" to colorAt(c, "bleed", "#101418")), "assets" to assets, "layers" to layers).toMutableMap()
        if (d["author"].obj().containsKey("nick")) out["author"] = o("nick" to str(d["author"].obj(), "nick", max = 30))
        for (key in listOf("createdAt", "updatedAt")) if (d.containsKey(key)) { require(d.s(key).endsWith("Z")); Time.iso(d.s(key)); out[key] = d[key] }
        out
    } catch (_: Exception) { null }
}
