package com.ilmoa.app.wallpaper

import android.graphics.*
import kotlin.math.*

/** Android Canvas executor. Static runs retain their positions among dynamic layers. */
internal class PlanCanvas {
    private val cached = mutableMapOf<Int, Bitmap>()
    private var cacheKey: String? = null
    private var cacheDisabled = false
    fun clear() { cached.values.forEach { it.recycle() }; cached.clear(); cacheKey = null; cacheDisabled = false }
    fun draw(canvas: Canvas, plan: Obj, assets: Map<String, Bitmap>, revision: String) {
        val v = plan["viewport"].obj(); val w = v.n("width").toInt(); val h = v.n("height").toInt()
        // Pixel commands are the cache identity too: asset availability and fallback can change.
        val layers = plan.list("commands").map { it.obj() }
        val staticKey = "$revision:$w:$h:" + layers.filter { !it.b("dynamic") }.hashCode()
        if (staticKey != cacheKey) { clear(); cacheKey = staticKey }
        val runs = mutableListOf<Pair<Int, List<Obj>>>()
        var i = 0
        while (i < layers.size) { if (layers[i].b("dynamic")) { i++; continue }; val start = i; while (i < layers.size && !layers[i].b("dynamic")) i++; runs.add(start to layers.subList(start, i)) }
        if (runs.size > 4) cacheDisabled = true
        if (!cacheDisabled && cached.isEmpty()) {
            try { for ((start, run) in runs) { val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); cached[start] = bitmap; val target = Canvas(bitmap); run.forEach { layer(target, it, assets) } } }
            catch (_: OutOfMemoryError) { cached.values.forEach { it.recycle() }; cached.clear(); cacheDisabled = true }
        }
        canvas.drawColor(Color.BLACK)
        val runLengths = runs.associate { it.first to it.second.size }; i = 0
        while (i < layers.size) { val bitmap = cached[i]
            if (bitmap != null) { canvas.drawBitmap(bitmap, 0f, 0f, null); i += runLengths[i] ?: 1 }
            else { layer(canvas, layers[i], assets); i++ }
        }
    }
    private fun layer(canvas: Canvas, l: Obj, assets: Map<String, Bitmap>) {
        val save = canvas.save()
        try { canvas.translate(l.n("x").toFloat(), l.n("y").toFloat()); canvas.scale(l.n("scale").toFloat(), l.n("scale").toFloat()); canvas.rotate(l.n("rot").toFloat())
            if (l["clip"] != null) { val c = l["clip"].obj(); canvas.clipRect(c.n("x").toFloat(), c.n("y").toFloat(), (c.n("x") + c.n("w")).toFloat(), (c.n("y") + c.n("h")).toFloat()) }
            for (raw in l.list("items")) item(canvas, raw.obj(), l.n("opacity").toFloat(), assets)
        } finally { canvas.restoreToCount(save) }
    }
    private fun item(canvas: Canvas, c: Obj, alpha: Float, assets: Map<String, Bitmap>) {
        val save = canvas.save(); val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
        fun setColor(color: String) { p.color = Color.parseColor(color); p.alpha = (alpha * 255).roundToInt() }
        fun box() = RectF(c.n("x").toFloat(), c.n("y").toFloat(), (c.n("x") + c.n("w")).toFloat(), (c.n("y") + c.n("h")).toFloat())
        try {
            when (c.s("op")) {
                "text" -> {
                    canvas.clipRect((c.n("x") - c.n("w") / 2).toFloat(), (c.n("y") - c.n("h") / 2).toFloat(), (c.n("x") + c.n("w") / 2).toFloat(), (c.n("y") + c.n("h") / 2).toFloat())
                    p.typeface = Typeface.create("sans-serif", if (c.s("font") == "builtin:sans-bold") Typeface.BOLD else Typeface.NORMAL); p.textSize = c.n("size").toFloat(); p.textAlign = Paint.Align.CENTER
                    for (raw in c.list("glyphs")) { val g = raw.obj(); val x = g.n("x").toFloat(); val y = g.n("y").toFloat()
                        if (c.containsKey("shadow")) { val s = c["shadow"].obj(); p.style = Paint.Style.FILL; setColor(s.s("color")); canvas.drawText(g.s("text"), x + s.n("x").toFloat(), y + s.n("y").toFloat(), p) }
                        val outline = c["outline"].obj(); if (outline.n("width") > 0) { p.style = Paint.Style.STROKE; p.strokeWidth = (outline.n("width") * 2).toFloat(); setColor(outline.s("color")); canvas.drawText(g.s("text"), x, y, p) }
                        p.style = Paint.Style.FILL; setColor(c.s("color")); canvas.drawText(g.s("text"), x, y, p)
                    }; return
                }
                "image" -> {
                    val bitmap = assets[c.s("asset")] ?: return
                    if (c.n("rot") != 0.0) canvas.rotate(c.n("rot").toFloat()) // P1 이미지 바늘
                    if (c.containsKey("mask")) { val m = c.list("mask").map { (it as Number).toFloat() } // P1 오려 내기
                        canvas.clipPath(Path().apply { for (i in m.indices step 2) if (i == 0) moveTo(m[i], m[i + 1]) else lineTo(m[i], m[i + 1]); close() }) }
                    val target = box(); val r = minOf(c.n("radius"), c.n("w") / 2, c.n("h") / 2).toFloat(); val path = Path().apply { addRoundRect(target, r, r, Path.Direction.CW) }; canvas.clipPath(path)
                    if (c.b("flipX")) { canvas.translate((2 * c.n("x") + c.n("w")).toFloat(), 0f); canvas.scale(-1f, 1f) }
                    val crop = c["crop"].obj(); var sx = crop.n("x") * bitmap.width; var sy = crop.n("y") * bitmap.height; var sw = crop.n("w") * bitmap.width; var sh = crop.n("h") * bitmap.height
                    if (c.s("mode") == "cover") { val scale = max(c.n("w") / sw, c.n("h") / sh); val nw = c.n("w") / scale; val nh = c.n("h") / scale; sx += (sw - nw) / 2; sy += (sh - nh) / 2; sw = nw; sh = nh }
                    // Matrix preserves fractional source crop; Rect integer rounding would differ from web.
                    val matrix = Matrix().apply { setRectToRect(RectF(sx.toFloat(), sy.toFloat(), (sx + sw).toFloat(), (sy + sh).toFloat()), target, Matrix.ScaleToFit.FILL) }
                    p.alpha = (alpha * 255).roundToInt(); p.isFilterBitmap = true; canvas.drawBitmap(bitmap, matrix, p); return
                }
            }
            val path = Path()
            when (c.s("op")) {
                "rect" -> { val r = minOf(c.n("radius"), c.n("w") / 2, c.n("h") / 2).toFloat(); path.addRoundRect(box(), r, r, Path.Direction.CW) }
                "ellipse" -> path.addOval(box(), Path.Direction.CW)
                "line" -> { path.moveTo(c.n("x1").toFloat(), c.n("y1").toFloat()); path.lineTo(c.n("x2").toFloat(), c.n("y2").toFloat()) }
                "polyline" -> { val points = c.list("points").map { (it as Number).toFloat() }; for (i in points.indices step 2) if (i == 0) path.moveTo(points[i], points[i + 1]) else path.lineTo(points[i], points[i + 1]) }
                "arc" -> { val r = c.n("r").toFloat(); val dash = c.list("dash").map { (it as Number).toFloat() }; if (dash.isNotEmpty()) p.pathEffect = DashPathEffect(dash.toFloatArray(), 0f)
                    path.addArc(RectF(-r, -r, r, r), (c.n("from") / 4 - 90).toFloat(), (c.n("duration") / 4).toFloat()) }
            }
            if (c["fill"] != null) {
                p.style = Paint.Style.FILL
                if (c["fill"] is Map<*, *>) { val fill = c["fill"].obj(); p.shader = LinearGradient(0f, c.n("y").toFloat(), 0f, (c.n("y") + c.n("h")).toFloat(), Color.parseColor(fill.s("color")), Color.parseColor(fill.s("color2")), Shader.TileMode.CLAMP); p.alpha = (alpha * 255).roundToInt() }
                else setColor(c.s("fill"))
                canvas.drawPath(path, p); p.shader = null
            }
            if (c.n("width") > 0 && (c["stroke"] != null || c["color"] != null)) { p.style = Paint.Style.STROKE; p.strokeWidth = c.n("width").toFloat(); setColor(c["stroke"] as? String ?: c.s("color")); canvas.drawPath(path, p) }
        } finally { canvas.restoreToCount(save) }
    }
}
