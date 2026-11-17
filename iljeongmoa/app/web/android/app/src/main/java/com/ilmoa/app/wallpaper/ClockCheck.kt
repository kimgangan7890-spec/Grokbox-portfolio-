package com.ilmoa.app.wallpaper

import kotlin.math.*

internal data class Viewport(val width: Double, val height: Double) {
    init { require(width.isFinite() && height.isFinite() && width > 0 && height > 0) }
    val scale = min(width / 1000, height / 2000)
    val offsetX = (width - 1000 * scale) / 2
    val offsetY = (height - 2000 * scale) / 2
    fun json() = o("width" to width, "height" to height, "scale" to scale, "offsetX" to offsetX, "offsetY" to offsetY)
}
internal data class Box(val x: Double, val y: Double, val w: Double, val h: Double) {
    fun intersect(b: Box): Box { val nx = max(x, b.x); val ny = max(y, b.y); return Box(nx, ny, max(0.0, min(x + w, b.x + b.w) - nx), max(0.0, min(y + h, b.y + b.h) - ny)) }
    val area get() = w * h
}
internal object ClockCheck {
    fun result(status: String, failed: List<String> = emptyList(), id: String? = null) = o("status" to status, "ok" to (status == "pass"), "failed" to failed, "clockId" to id)
    /** geometry.js layerCenter와 같다. P1 pin은 실제 화면 가장자리로부터의 거리(기준 단위×배율). */
    fun center(l: Obj, v: Viewport): Pair<Double, Double> {
        val x = when (l.s("pin")) { "left" -> l.n("x") * v.scale; "right" -> v.width - (1000 - l.n("x")) * v.scale; else -> v.offsetX + l.n("x") * v.scale }
        val y = when (l.s("pin")) { "top" -> l.n("y") * v.scale; "bottom" -> v.height - (2000 - l.n("y")) * v.scale; else -> v.offsetY + l.n("y") * v.scale }
        return x to y
    }
    fun bounds(l: Obj, v: Viewport): Box {
        if (l.s("type") == "bg") return Box(0.0, 0.0, v.width, v.height)
        val angle = l.n("rot") * PI / 180; val extra = if (l.s("type") == "ring24" && l.s("nextCountdownPlacement") == "below") 120.0 else 0.0
        val w = (abs(cos(angle)) * l.n("w") + abs(sin(angle)) * (l.n("h") + extra)) * v.scale; val h = (abs(sin(angle)) * l.n("w") + abs(cos(angle)) * (l.n("h") + extra)) * v.scale
        val (cx, cy) = center(l, v)
        return Box(cx - sin(angle) * extra / 2 * v.scale - w / 2, cy + cos(angle) * extra / 2 * v.scale - h / 2, w, h)
    }
    fun digitalSize(l: Obj): Double { val s = l["style"].obj(); val advanceEm = if (s.s("format") == "a h:mm") 5.9 else 3.25
        return minOf(s.n("size"), l.n("h") / (if (l.b("showDate") || l.b("showWeekday")) 2 else 1), l.n("w") / advanceEm) }
    fun coveredArea(box: Box, covers: List<Box>): Double {
        val clipped = covers.map { box.intersect(it) }.filter { it.w > 0 && it.h > 0 }; val xs = clipped.flatMap { listOf(it.x, it.x + it.w) }.distinct().sorted(); var total = 0.0
        for (i in 0 until xs.size - 1) { val intervals = clipped.filter { it.x <= xs[i] && it.x + it.w >= xs[i + 1] }.sortedBy { it.y }; var end = Double.NEGATIVE_INFINITY; var height = 0.0
            for (c in intervals) { height += max(0.0, c.y + c.h - max(c.y, end)); end = max(end, c.y + c.h) }; total += (xs[i + 1] - xs[i]) * height }
        return total
    }
    fun check(d: Obj?, v: Viewport, assetStates: Obj = emptyMap(), coverage: (Box, List<Box>) -> Double = ::coveredArea, safeInset: Double = 40 * v.scale): Obj {
        if (d == null) return result("fail", listOf("DOCUMENT"))
        return try {
            require(safeInset.isFinite() && safeInset >= 0)
            val candidates = mutableListOf<Obj>(); val layers = d.list("layers").map { it.obj() }
            for ((i, l) in layers.withIndex()) {
                // TODO(DQ-10): ring24 does not certify a required clock yet.
                if (l.s("type") !in listOf("clock.digital", "clock.analog")) continue
                val failed = mutableListOf<String>(); var unavailable = false
                if (!l.b("visible")) failed.add("C2"); if (l.n("opacity") < .5) failed.add("C3")
                val box = bounds(l, v); val inside = box.intersect(Box(0.0, 0.0, v.width, v.height)); val inset = safeInset
                val cx = box.x + box.w / 2; val cy = box.y + box.h / 2
                if (inside.area + 1e-7 < box.area * .95 || cx < inset || cx > v.width - inset || cy < inset || cy > v.height - inset) failed.add("C4")
                val hands = l.containsKey("hourAsset") || l.containsKey("minuteAsset"); val digital = l.s("type") == "clock.digital"
                val size = if (digital) digitalSize(l) else min(l.n("w"), l.n("h"))
                if (size * v.scale * 1000 / v.width + 1e-7 < (if (digital) 56 else if (hands) 280 else 220)) failed.add("C5")
                try { val area = coverage(box, layers.drop(i + 1).filter { it.b("visible") && it.n("opacity") >= .3 }.map { bounds(it, v) }); require(area.isFinite()); if (area > box.area * .25 + 1e-7) failed.add("C6") }
                catch (_: Exception) { unavailable = true; failed.add("C6") }
                if (hands) {
                    for (key in listOf("hourAsset", "minuteAsset")) { val asset = d.list("assets").map { it.obj() }.find { it["id"] == l[key] }; val state = assetStates[asset?.s("id")].obj()
                        if (asset == null || state.s("status") == "fail" || state["visible"] == false) failed.add("ASSET")
                        else if (state.s("status") != "pass" || state["visible"] != true) { unavailable = true; failed.add("ASSET") }
                    }; if ("ASSET" !in failed) { unavailable = true; failed.add("HAND_READABILITY") }
                }
                // TODO(DQ-11): C7 remains a separate unresolved warning/block policy.
                val candidate = result(if (unavailable) "unavailable" else if (failed.isNotEmpty()) "fail" else "pass", failed.distinct(), l.s("id"))
                if (candidate.b("ok")) return candidate
                candidates.add(candidate)
            }
            candidates.find { it.s("status") == "unavailable" } ?: candidates.firstOrNull() ?: result("fail", listOf("C1"))
        } catch (_: Exception) { result("unavailable", listOf("CHECK_ERROR")) }
    }
}
