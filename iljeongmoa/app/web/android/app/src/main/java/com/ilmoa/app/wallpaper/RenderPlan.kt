package com.ilmoa.app.wallpaper

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import kotlin.math.*

/** Pure Kotlin counterpart to src/lib/design/renderPlan.js. No Android/UI/file APIs. */
internal object RenderPlan {
    // TODO(결정필요): renderPlan.js HAND_PIVOT과 같은 임시 기본 회전 중심점.
    private val HAND_PIVOT = o("x" to .5, "y" to .9)
    /** renderPlan.js freeToday: 지금~자정 free 합. 오늘 일정 구간이 없으면 null. TODO(DQ-76): 10분 미만 처리 미정. */
    fun freeToday(segments: List<Obj>?, minute: Double): Double? {
        if (segments == null || segments.none { it.s("kind") != "free" }) return null
        return segments.filter { it.s("kind") == "free" }.sumOf { max(0.0, it.n("to") - max(it.n("from"), minute)) }
    }
    private fun polar(r: Double, minute: Double): Pair<Double, Double> { val a = minute / 1440 * 2 * PI - PI / 2; return r * cos(a) to r * sin(a) }
    private fun chars(text: String) = text.codePoints().toArray().map { String(Character.toChars(it)) }
    private fun advance(c: String, size: Double) = (if (c.codePointAt(0) < 128) .65 else 1.0) * size
    fun text(text: String, w: Double, h: Double, style: Obj, x: Double = 0.0, y: Double = 0.0): Obj {
        val size = style.n("size"); val lineHeight = size * 1.25; val limit = max(1, min(style.n("maxLines").toInt(), max(1, floor(h / lineHeight).toInt())))
        val lines = mutableListOf(""); var truncated = false
        for (c in chars(text)) { var last = lines.last()
            if (c == "\n" || chars(last + c).sumOf { advance(it, size) } > w) { if (lines.size == limit) { truncated = true; break }; lines.add(""); last = "" }
            if (c != "\n") lines[lines.lastIndex] = last + c
        }
        if (truncated) { val last = chars(lines.last()).toMutableList(); while (last.isNotEmpty() && (last + "…").sumOf { advance(it, size) } > w) last.removeAt(last.lastIndex); lines[lines.lastIndex] = last.joinToString("") + "…" }
        val glyphs = mutableListOf<Obj>()
        lines.forEachIndexed { index, line -> val width = chars(line).sumOf { advance(it, size) }; var left = when (style.s("align")) { "left" -> -w / 2; "right" -> w / 2 - width; else -> -width / 2 }
            for (c in chars(line)) { val a = advance(c, size); glyphs.add(o("text" to c, "x" to x + left + a / 2, "y" to y + (index - (lines.size - 1) / 2.0) * lineHeight + size * .35)); left += a }
        }
        val out = o("op" to "text", "text" to text, "x" to x, "y" to y, "w" to w, "h" to h, "size" to size, "font" to style.s("font"), "color" to style.s("color"), "glyphs" to glyphs).toMutableMap()
        for (key in listOf("outline", "shadow")) if (style.containsKey(key)) out[key] = style[key]
        return out
    }
    private fun label(value: String, l: Obj, x: Double = 0.0, y: Double = 0.0, styleOverride: Obj = emptyMap()) = text(value, l.n("w"), l.n("h"), l["style"].obj() + styleOverride, x, y)
    private fun line(x1: Double, y1: Double, x2: Double, y2: Double, color: String, width: Double) = o("op" to "line", "x1" to x1, "y1" to y1, "x2" to x2, "y2" to y2, "color" to color, "width" to width)
    private fun ellipse(x: Double, y: Double, w: Double, h: Double, fill: Any?, stroke: Any? = null, width: Double = 0.0) = o("op" to "ellipse", "x" to x, "y" to y, "w" to w, "h" to h, "fill" to fill, "stroke" to stroke, "width" to width)
    private fun rect(x: Double, y: Double, w: Double, h: Double, fill: Any?, radius: Double = 0.0, stroke: Any? = null, width: Double = 0.0) = o("op" to "rect", "x" to x, "y" to y, "w" to w, "h" to h, "fill" to fill, "radius" to radius, "stroke" to stroke, "width" to width)
    private fun arc(r: Double, from: Double, duration: Double, color: String, width: Double, dash: List<Int> = emptyList()) = o("op" to "arc", "r" to r, "from" to from, "duration" to duration, "color" to color, "width" to width, "dash" to dash)
    private fun duration(m: Double): String {
        if (m < 60) return "${m.toInt()}분"
        return "${floor(m / 60).toInt()}시간" + (if (m % 60 != 0.0) " ${(m % 60).toInt()}분" else "")
    }
    private fun countdown(next: Obj, local: Obj, tz: String): String {
        if (next["nextEventId"] == null) return "표시할 다음 약속 없음"
        val date = Time.parts(next.n("nextStartAt").toLong(), tz).s("date")
        return "다음 약속까지 ${duration(next.n("nextRemainingMin"))}" + (if (date != local.s("date")) " · $date" else "") +
            (if (next.n("wholeDays") > 0) " · ${next.n("wholeDays").toInt()}일" else "") + (if (next.n("simultaneousCount") > 1) " · 동시 ${next.n("simultaneousCount").toInt()}개" else "")
    }
    private fun rounded(v: Any?): Any? = when (v) { is Number -> floor(v.toDouble() * 1e6 + .5) / 1e6; is Map<*, *> -> v.entries.associate { it.key.toString() to rounded(it.value) }; is List<*> -> v.map { rounded(it) }; else -> v }
    fun create(input: Obj, assetStates: Obj = emptyMap()): Obj {
        val width = input.n("width"); val height = input.n("height"); val v = Viewport(width, height)
        val now = when (val n = input["now"]) { is Number -> n.toLong(); is String -> Time.iso(n); else -> error("NOW") } / 60000 * 60000
        val tz = input.s("tz", TimeZone.getDefault().id); val local = Time.parts(now, tz); val minute = local.n("minute")
        val d = DesignDocument.read(input["design"]); val snap = SnapshotReader.read(input["snapshot"], now, tz); val snapshot = snap["snapshot"].obj(); val next = snap["next"].obj()
        val check = ClockCheck.check(d, v, assetStates, safeInset = input.n("safeInset", 40 * v.scale)); val commands = mutableListOf<Obj>()
        fun layer(id: String, items: List<Obj>, props: Obj = emptyMap()) { commands.add(o("op" to "layer", "id" to id, "x" to 0, "y" to 0, "scale" to 1, "rot" to 0, "opacity" to 1, "dynamic" to false, "clip" to null) + props + ("items" to items)) }
        fun image(asset: String, x: Double, y: Double, w: Double, h: Double, extras: Obj = emptyMap()): Obj? = if (assetStates[asset].obj().s("status") == "pass") o("op" to "image", "asset" to asset, "x" to x, "y" to y, "w" to w, "h" to h, "mode" to "stretch", "radius" to 0, "flipX" to false, "crop" to o("x" to 0, "y" to 0, "w" to 1, "h" to 1)) + extras else null
        layer("\$bleed", listOf(rect(0.0, 0.0, width, height, d?.get("canvas").obj().s("bleed", "#101418"))))
        for (l in d?.list("layers")?.map { it.obj() } ?: emptyList()) {
            if (!l.b("visible") || l.n("opacity") == 0.0) continue
            val items = mutableListOf<Obj>(); val s = l["style"].obj(); val lw = l.n("w"); val lh = l.n("h"); val type = l.s("type")
            val (cx, cy) = ClockCheck.center(l, v)
            val props = o("x" to cx, "y" to cy, "scale" to v.scale, "rot" to l.n("rot"), "opacity" to l.n("opacity"), "dynamic" to (type in listOf("clock.digital", "clock.analog", "ring24", "bind.text", "timeline")), "clip" to o("x" to -lw / 2, "y" to -lh / 2, "w" to lw, "h" to lh + (if (type == "ring24" && l.s("nextCountdownPlacement") == "below") 120 else 0))).toMutableMap()
            when (type) {
                "bg" -> { val f = l["fill"].obj(); val item = if (f.s("kind") == "image") image(f.s("asset"), 0.0, 0.0, width, height, o("mode" to "cover")) else rect(0.0, 0.0, width, height, if (f.s("kind") == "gradient") o("color" to f["color"], "color2" to f["color2"]) else f["color"])
                    item?.let { items.add(it) }; props.putAll(o("x" to 0, "y" to 0, "scale" to 1, "rot" to 0, "clip" to null)) }
                "clock.digital" -> { val hour = minute.toInt() / 60; val time = if (s.s("format") == "HH:mm") Time.hhmm(minute) else "${if (hour < 12) "오전" else "오후"} ${if (hour % 12 == 0) 12 else hour % 12}:${Time.hhmm(minute).takeLast(2)}"
                    val date = l.b("showDate") || l.b("showWeekday"); items.add(label(time, l, y = if (date) -lh / 4 else 0.0, styleOverride = o("size" to ClockCheck.digitalSize(l), "maxLines" to 1)))
                    if (date) { val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"), Locale.US); cal.timeInMillis = Time.date(local.s("date")); val day = "일월화수목금토"[cal.get(Calendar.DAY_OF_WEEK) - 1]
                        val value = ((if (l.b("showDate")) local.s("date") else "") + if (l.b("showWeekday")) " ${day}요일" else "").trim(); items.add(label(value, l, y = lh / 4, styleOverride = o("size" to min(32.0, lh / 4), "maxLines" to 1))) }
                }
                "clock.analog" -> {
                    // P1 이미지 바늘: 확인된 자산일 때만. 하나라도 아니면 레이어를 건너뛴다(검사 실패 → 안전 시계).
                    val hands = listOf("hourAsset", "minuteAsset").filter { l.containsKey(it) }
                    val assets = (d?.list("assets") ?: emptyList()).map { it.obj() }
                    if (hands.any { k -> assetStates[l.s(k)].obj().s("status") != "pass" || assets.none { it["id"] == l[k] } }) continue
                    val r = min(lw, lh) / 2
                    if (s.b("face")) items.add(ellipse(-r, -r, 2 * r, 2 * r, "#101418", s["color"], 2.0))
                    for (i in 0..11) { val (x1, y1) = polar(r * .9, i * 120.0); val (x2, y2) = polar(r * .82, i * 120.0)
                        if (s.b("ticks")) items.add(line(x1, y1, x2, y2, s.s("color"), 3.0))
                        if (s.b("numbers")) { val (x, y) = polar(r * .7, i * 120.0); items.add(label((if (i == 0) 12 else i).toString(), l + o("w" to r * .4, "h" to r * .3), x, y, o("size" to r * .12, "maxLines" to 1))) }
                    }
                    val (hx, hy) = polar(r * .52, (minute % 720) * 2); val (mx, my) = polar(r * .78, (minute % 60) * 24)
                    if (hands.isEmpty()) items.addAll(listOf(line(0.0, 0.0, hx, hy, s.s("color"), 8.0), line(0.0, 0.0, mx, my, s.s("color"), 5.0), ellipse(-6.0, -6.0, 12.0, 12.0, s["color"])))
                    else {
                        fun hand(key: String, length: Double, deg: Double, fallback: Obj): Obj {
                            if (!l.containsKey(key)) return fallback
                            val a = assets.first { it["id"] == l[key] }; val p = l[if (key == "hourAsset") "hourPivot" else "minutePivot"]?.obj() ?: HAND_PIVOT
                            val hh = r * length / max(p.n("y"), .05); val ww = hh * a.n("w") / a.n("h")
                            return image(a.s("id"), -p.n("x") * ww, -p.n("y") * hh, ww, hh, o("rot" to deg)) ?: fallback
                        }
                        items.add(hand("hourAsset", .52, (minute % 720) / 2, line(0.0, 0.0, hx, hy, s.s("color"), 8.0)))
                        items.add(hand("minuteAsset", .78, (minute % 60) * 6, line(0.0, 0.0, mx, my, s.s("color"), 5.0)))
                    }
                }
                "timeline" -> { val p = DesignDocument.palette + s["palette"].obj(); val vertical = l.s("orientation") == "vertical"
                    fun bar(from: Double, dur: Double, fill: Any?) = if (vertical) rect(-lw / 2, -lh / 2 + from / 1440 * lh, lw, dur / 1440 * lh, fill) else rect(-lw / 2 + from / 1440 * lw, -lh / 2, dur / 1440 * lw, lh, fill)
                    items.add(bar(0.0, 1440.0, "#28323C"))
                    val day = snapshot.list("days").map { it.obj() }.find { it.s("date") == local.s("date") }
                    for (seg in day?.list("segments")?.map { it.obj() } ?: emptyList()) { val endPast = min(minute, seg.n("to")); val startFuture = max(minute, seg.n("from"))
                        if (seg.n("from") < endPast) items.add(bar(seg.n("from"), endPast - seg.n("from"), p.s("past")))
                        if (startFuture < seg.n("to")) items.add(bar(startFuture, seg.n("to") - startFuture, p.s(seg.s("kind"))))
                    }
                    val at = minute / 1440
                    items.add(if (vertical) line(-lw / 2, -lh / 2 + at * lh, lw / 2, -lh / 2 + at * lh, s.s("color"), 5.0) else line(-lw / 2 + at * lw, -lh / 2, -lw / 2 + at * lw, lh / 2, s.s("color"), 5.0))
                }
                "ring24" -> { val thick = s.n("thickness"); val r = max(1.0, min(lw, lh) / 2 - thick / 2); val p = DesignDocument.palette + s["palette"].obj()
                    items.add(arc(r, 0.0, 1440.0, "#28323C", thick))
                    val day = snapshot.list("days").map { it.obj() }.find { it.s("date") == local.s("date") }
                    // SNAP-3: SnapshotReader가 v2 travel/prep 구간을 free로 바꿔 준다. v3 구간은 event/free뿐이라 점선은 없다(renderPlan.js와 같음).
                    for (seg in day?.list("segments")?.map { it.obj() } ?: emptyList()) { val dash = emptyList<Int>(); val endPast = min(minute, seg.n("to")); val startFuture = max(minute, seg.n("from"))
                        if (seg.n("from") < endPast) items.add(arc(r, seg.n("from"), endPast - seg.n("from"), p.s("past"), thick, dash))
                        if (startFuture < seg.n("to")) items.add(arc(r, startFuture, seg.n("to") - startFuture, p.s(seg.s("kind")), thick, dash))
                    }
                    if (next.n("arcMinutes") > 0) items.add(arc(max(1.0, r - thick), minute, next.n("arcMinutes"), "#FFD166", 10.0))
                    val (x, y) = polar(r, minute); items.add(if (l.s("currentTimeStyle") == "dot") ellipse(x - 10, y - 10, 20.0, 20.0, s["color"]) else line(0.0, 0.0, x, y, s.s("color"), 5.0))
                    if (l.s("nextCountdownPlacement") != "hidden") { val message = if (snap.b("showSchedule")) countdown(next, local, tz) else snap.s("message"); val below = l.s("nextCountdownPlacement") == "below"
                        items.add(label(message, l + o("w" to if (below) lw else lw * .6, "h" to if (below) 120.0 else lh * .5), y = if (below) lh / 2 + 60 else 0.0, styleOverride = o("size" to min(s.n("size"), 36.0), "maxLines" to 4))) }
                }
                "text" -> items.add(label(l.s("text"), l))
                "bind.text" -> {
                    val row = snapshot.list("upcoming").map { it.obj() }.find { SnapshotReader.rowKey(it) == next["nextEventId"] && it.s("date") == Time.parts(next.n("nextStartAt").toLong(), tz).s("date") }
                    val value = if (l.s("bind") == "date.today") local.s("date") else if (!snap.b("showSchedule")) snap.s("message") else when (l.s("bind")) {
                        "next.countdown" -> countdown(next, local, tz)
                        "next.title" -> if (row != null) row.s("title") else l.s("empty").ifEmpty { "오늘 일정 없음" }
                        "next.start" -> row?.let { Time.hhmm(it.n("start")) } ?: ""
                        "next.place" -> row?.s("place") ?: ""
                        // 12.4·12.5 규칙 4: 지원 중단. 그 요소만 비워 그린다(renderPlan.js와 같음).
                        "leave.countdown" -> ""
                        "free.today" -> { val day = snapshot.list("days").map { it.obj() }.find { it.s("date") == local.s("date") }
                            val m = freeToday(day?.list("segments")?.map { it.obj() }, minute)
                            if (m == null) l.s("empty").ifEmpty { "오늘은 비었어요" } else "자정까지 빈 시간 ${duration(m)}" }
                        else -> ""
                    }
                    if (value.isNotEmpty()) items.add(label(value, l))
                }
                "shape" -> items.add(when (l.s("shape")) {
                    "line" -> line(-lw / 2, -lh / 2, lw / 2, lh / 2, l.s("stroke"), l.n("strokeWidth"))
                    "circle" -> ellipse(-lw / 2, -lh / 2, lw, lh, l["fill"], l["stroke"], l.n("strokeWidth"))
                    else -> rect(-lw / 2, -lh / 2, lw, lh, l["fill"], if (l.s("shape") == "roundRect") l.n("radius") else 0.0, l["stroke"], l.n("strokeWidth"))
                })
                "image" -> { val extras = o("radius" to l.n("radius"), "flipX" to l.b("flipX")) + (if (l.containsKey("crop")) o("crop" to l["crop"]) else emptyMap()) +
                        (if (l.containsKey("mask")) o("mask" to l.list("mask").mapIndexed { i, value -> if (i % 2 == 1) -lh / 2 + (value as Number).toDouble() * lh else -lw / 2 + (value as Number).toDouble() * lw }) else emptyMap())
                    val item = image(l.s("asset"), -lw / 2, -lh / 2, lw, lh, extras)
                    if (item != null) items.add(item) else if (input.b("preview")) { items.add(rect(-lw / 2, -lh / 2, lw, lh, "#666666")); items.add(label("이미지를 찾을 수 없음", l + ("style" to o("size" to 32, "color" to "#FFFFFF", "font" to "builtin:sans", "align" to "center", "maxLines" to 2)))) }
                }
                "path" -> for (raw in l.list("strokes")) { val stroke = raw.obj(); items.add(o("op" to "polyline", "color" to stroke["color"], "width" to stroke["width"], "points" to stroke.list("points").mapIndexed { i, value -> (value as Number).toDouble() - (if (i % 2 == 1) lh else lw) / 2 })) }
            }
            layer(l.s("id"), items, props)
        }
        if (d == null || input["failureMessage"] != null) { val msg = input.s("failureMessage", "디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요")
            layer("\$message", listOf(text(msg, width * .9, height * .3, o("size" to min(width / 20, 32.0), "color" to "#FFFFFF", "font" to "builtin:sans", "align" to "center", "maxLines" to 4))), o("x" to width / 2, "y" to height / 2)) }
        if (!check.b("ok")) { val margin = max(40 * v.scale, input.n("safeInset")); val w = max(1.0, min(width * .8, width - 2 * margin)); val h = max(1.0, minOf(height * .2, width * .25, height - 2 * margin)); val size = min(w / 3.25, h * .7)
            layer("\$safeClock", listOf(rect(-w / 2, -h / 2, w, h, "#000000"), text(Time.hhmm(minute), w, h, o("size" to size, "color" to "#FFFFFF", "font" to "builtin:sans-bold", "align" to "center", "maxLines" to 1))), o("x" to width / 2, "y" to min(height / 2, margin + h / 2), "dynamic" to true)) }
        return rounded(o("version" to 1, "viewport" to v.json(), "snapshotStatus" to snap["status"], "clockCheck" to check, "next" to snap["next"], "commands" to commands)).obj()
    }
}
