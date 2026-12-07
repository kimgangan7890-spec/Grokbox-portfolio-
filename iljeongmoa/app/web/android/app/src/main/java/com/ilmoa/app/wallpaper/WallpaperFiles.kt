package com.ilmoa.app.wallpaper

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import java.security.MessageDigest
import kotlin.math.*

internal data class WallpaperBundle(val design: Obj?, val snapshot: Any?, val assets: Map<String, Bitmap>, val assetStates: Obj,
    val designRevision: String, val fingerprint: String, val message: String?, val designId: String?) {
    fun recycle() { assets.values.forEach { if (!it.isRecycled) it.recycle() } }
}

/** Directory.Data == Context.filesDir. This reader never writes, extracts archives or reads drafts. */
internal class WallpaperFiles(private val root: File) {
    // TODO(DQ-16): retain PRD's separate active/design/snapshot files; no auxiliary execution data.
    private fun safe(path: String): File {
        val file = File(root.canonicalFile, path); val canonical = file.canonicalFile
        require(canonical.path.startsWith(root.canonicalPath + File.separator) && file.absolutePath == canonical.path)
        return file
    }
    private fun stamp(path: String): String = try { val f = safe(path); "$path:${f.lastModified()}:${f.length()}" } catch (_: Exception) { "$path:unreadable" }
    private fun bytes(path: String, limit: Int = DesignDocument.MAX_BYTES): ByteArray? {
        val file = safe(path); if (!file.exists()) return null
        require(file.isFile && file.length() <= limit)
        return file.inputStream().use { stream ->
            val out = java.io.ByteArrayOutputStream(); val buffer = ByteArray(8192); var total = 0
            while (true) { val n = stream.read(buffer); if (n < 0) break; total += n; require(total <= limit); out.write(buffer, 0, n) }; out.toByteArray()
        }
    }
    private fun raw(path: String): String? = try { bytes(path)?.toString(Charsets.UTF_8) } catch (_: Exception) { "{}" }
    private fun revision(id: String?, assets: List<*>): String =
        (listOf(stamp("wallpaper/active.json")) + listOfNotNull(id?.let { stamp("designs/$it/design.json") }) +
            assets.map { stamp("designs/$id/${it.obj().s("file")}") }).joinToString("|")
    fun load(width: Int, height: Int, previous: WallpaperBundle?, quarantined: Boolean = false): WallpaperBundle {
        // After three draw failures do not parse/decode the same design revision again.
        if (previous != null && quarantined && revision(previous.designId, previous.design?.list("assets") ?: emptyList<Any?>()) == previous.designRevision) return previous
        val active = try { Json.parse(raw("wallpaper/active.json") ?: "{}").obj() } catch (_: Exception) { emptyMap() }
        val id = try { require(active.s("schema") == "ilmoa.wallpaper.active" && active.n("version") >= 1 && active.n("version") % 1 == 0.0); DesignDocument.id(active["designId"]) } catch (_: Exception) { null }
        val designPath = id?.let { "designs/$it/design.json" }
        val design = designPath?.let { DesignDocument.read(raw(it)) }
        val revision = revision(id, design?.list("assets") ?: emptyList<Any?>())
        val fingerprint = "$revision|${stamp("snapshot/snapshot.json")}|$width:$height"
        if (previous?.fingerprint == fingerprint) return previous
        val bitmaps = mutableMapOf<String, Bitmap>(); val states = mutableMapOf<String, Any?>()
        try {
            for (rawAsset in design?.list("assets") ?: emptyList<Any?>()) {
                val a = rawAsset.obj(); val assetId = a.s("id")
                try {
                    val data = bytes("designs/$id/${a.s("file")}") ?: error("MISSING")
                    require(data.size == a.n("bytes").toInt() && data.size >= 12 && String(data, 0, 4, Charsets.US_ASCII) == "RIFF" && String(data, 8, 4, Charsets.US_ASCII) == "WEBP")
                    val hash = MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it.toInt() and 255) }; require(hash == a.s("sha256"))
                    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }; BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
                    require(bounds.outMimeType == "image/webp" && bounds.outWidth == a.n("w").toInt() && bounds.outHeight == a.n("h").toInt() && max(bounds.outWidth, bounds.outHeight) <= 2048)
                    val v = Viewport(width.toDouble(), height.toDouble())
                    val uses = design?.list("layers")?.map { it.obj() }?.filter { it.s("asset") == assetId || it["fill"].obj().s("asset") == assetId || it.s("hourAsset") == assetId || it.s("minuteAsset") == assetId } ?: emptyList()
                    val target = uses.maxOfOrNull { if (it.s("type") == "bg") max(width, height).toDouble() else max(it.n("w"), it.n("h")) * v.scale } ?: 1.0
                    var sample = 1; while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= target) sample *= 2
                    fun decode(divisor: Int) = BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = divisor; inPreferredConfig = Bitmap.Config.ARGB_8888 })
                    val bitmap = try { decode(sample) } catch (_: OutOfMemoryError) { decode(sample * 2) }
                    require(bitmap != null); bitmaps[assetId] = bitmap; states[assetId] = o("status" to "pass")
                } catch (_: OutOfMemoryError) { states[assetId] = o("status" to "unavailable") }
                catch (_: Exception) { states[assetId] = o("status" to "fail") }
            }
            val message = if (id == null) "일정모아에서 디자인을 골라 주세요" else if (design == null) "디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요" else null
            return WallpaperBundle(design, raw("snapshot/snapshot.json"), bitmaps, states, revision, fingerprint, message, id)
        } catch (e: Throwable) { bitmaps.values.forEach { it.recycle() }; throw e }
    }
}
