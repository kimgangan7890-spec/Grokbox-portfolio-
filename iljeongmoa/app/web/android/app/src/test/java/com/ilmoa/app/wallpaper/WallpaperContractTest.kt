package com.ilmoa.app.wallpaper

import org.junit.Assert.*
import org.junit.Test

class WallpaperContractTest {
    private fun design(clock: Obj = o("id" to "clock", "type" to "clock.digital", "x" to 500, "y" to 300, "w" to 800, "h" to 180, "style" to o("size" to 120)), after: List<Obj> = emptyList()): Obj =
        o("schema" to "ilmoa.design", "version" to 1, "id" to "test", "name" to "test", "canvas" to o("frameW" to 1000, "frameH" to 2000, "fit" to "contain"), "layers" to listOf(clock) + after)
    @Test fun hiddenAndScreenOffNeverAllowFramesOrTimers() {
        val gate = RenderLifecycle(); gate.surfaceReady = true
        assertFalse(gate.canDraw); assertNull(gate.nextDelay(123456))
        gate.visible = true; assertTrue(gate.canDraw); assertEquals(56544L, gate.nextDelay(123456))
        gate.screenOn = false; repeat(300) { assertFalse(gate.canDraw); assertNull(gate.nextDelay(123456 + it * 1000L)) }
        gate.screenOn = true; assertTrue(gate.canDraw)
        gate.surfaceReady = false; assertFalse(gate.canDraw); gate.surfaceReady = true
        gate.destroyed = true; assertFalse(gate.canDraw)
    }
    @Test fun onlyThreeConsecutiveFailuresQuarantineTheSameRevision() {
        val f = RenderFailures(); f.failed("a"); f.failed("a"); assertFalse(f.blocked("a")); f.succeeded("a"); assertFalse(f.blocked("a"))
        repeat(3) { f.failed("a") }; assertTrue(f.blocked("a")); f.succeeded("a"); assertTrue(f.blocked("a")); assertFalse(f.blocked("b"))
    }
    @Test fun c6FailureCannotBecomePassAndFallbackIsLast() {
        val v = Viewport(1000.0, 2000.0); val d = DesignDocument.read(design())
        assertEquals("pass", ClockCheck.check(d, v).s("status"))
        assertEquals("unavailable", ClockCheck.check(d, v, coverage = { _, _ -> error("injected") }).s("status"))
        val covered = design(after = listOf(o("id" to "cover", "type" to "shape", "x" to 500, "y" to 300, "w" to 800, "h" to 180)))
        assertTrue("C6" in ClockCheck.check(DesignDocument.read(covered), v).list("failed"))
        val p = RenderPlan.create(o("design" to covered, "now" to "2027-03-04T11:40:00+09:00", "tz" to "Asia/Seoul", "width" to 1000, "height" to 2000))
        assertEquals("\$safeClock", p.list("commands").last().obj().s("id"))
    }
    @Test fun corruptedAndFutureFilesAreReadConservatively() {
        assertNull(DesignDocument.read("{broken"))
        assertNotNull(DesignDocument.read(design() + ("version" to 8)))
        assertNull(DesignDocument.read(design() + ("canvas" to o("frameW" to 360, "frameH" to 720, "fit" to "contain"))))
        val sanitized = DesignDocument.read(design() + o("snapshot" to o("title" to "private"), "author" to o("nick" to "별명", "email" to "private@example.invalid")))!!
        assertFalse(sanitized.containsKey("snapshot")); assertEquals(setOf("nick"), sanitized["author"].obj().keys)
        assertFalse(DesignDocument.assetPath("assets/../a.webp")); assertFalse(DesignDocument.assetPath("/assets/a.webp"))
    }
    @Test fun imageHandsCannotPassWithoutDecodedVisibleAssets() {
        val d = DesignDocument.read(design(o("id" to "hands", "type" to "clock.analog", "hourAsset" to "missing", "w" to 400, "h" to 400)))
        val c = ClockCheck.check(d, Viewport(1000.0, 2000.0)); assertFalse(c.b("ok")); assertTrue("ASSET" in c.list("failed"))
    }
    @Test fun oldFormatDesignsAreReadAndWrittenAsCurrentFormat() {
        // WP-5 버전 규칙 4: 옛 형식(1)을 읽으면 현재 형식으로 정규화(=저장)된다. P0 그리기만 쓰면 minRenderer 1(document.js와 같다).
        val p0 = DesignDocument.read(design())!!
        assertEquals(DesignDocument.DESIGN_VERSION, (p0["version"] as Number).toInt()); assertEquals(2, DesignDocument.DESIGN_VERSION)
        assertEquals(1, (p0["minRenderer"] as Number).toInt())
        val again = DesignDocument.read(p0)!!
        assertEquals(DesignDocument.DESIGN_VERSION, (again["version"] as Number).toInt()); assertEquals(p0.list("layers"), again.list("layers"))
        // 웹이 새 형식(2)으로 저장한 P0 디자인 파일을 Kotlin이 경고 대상 없이 읽는다.
        val web = """{"schema":"ilmoa.design","version":2,"minRenderer":1,"id":"w","name":"w","canvas":{"frameW":1000,"frameH":2000,"fit":"contain"},"layers":[{"id":"c","type":"clock.digital"}]}"""
        val fromWeb = DesignDocument.read(web)!!
        assertEquals(2, (fromWeb["version"] as Number).toInt()); assertEquals(1, (fromWeb["minRenderer"] as Number).toInt())
    }
    @Test fun invalidGroupValueDropsOnlyThatLayersGroup() {
        val d = DesignDocument.read(design(after = listOf(o("id" to "a", "type" to "text", "group" to "G1"), o("id" to "b", "type" to "text", "group" to o("id" to "G1")),
            o("id" to "c", "type" to "text", "group" to "../x"), o("id" to "e", "type" to "text", "group" to 7))))
        assertNotNull(d)
        val layers = d!!.list("layers").drop(1).map { it.obj() }
        assertEquals(listOf("a", "b", "c", "e"), layers.map { it.s("id") })
        assertEquals("G1", layers[0]["group"]); assertTrue(layers.drop(1).none { it.containsKey("group") })
    }
    @Test fun p1FieldsSetMinRendererOnlyWhenDrawingNeedsIt() {
        val p0 = DesignDocument.read(design())!!
        assertEquals(1, (p0["minRenderer"] as Number).toInt())
        val p1 = DesignDocument.read(design(after = listOf(o("id" to "t", "type" to "timeline", "pin" to "top", "orientation" to "vertical"))))!!
        assertEquals(2, (p1["version"] as Number).toInt()); assertEquals(2, (p1["minRenderer"] as Number).toInt())
        val t = p1.list("layers")[1].obj(); assertEquals("top", t.s("pin")); assertEquals("vertical", t.s("orientation")); assertEquals("segments", t.s("bind"))
        val grouped = DesignDocument.read(design(after = listOf(o("id" to "x", "type" to "text", "group" to "G1"))))!!
        assertEquals(2, (grouped["version"] as Number).toInt()); assertEquals(1, (grouped["minRenderer"] as Number).toInt())
        assertNull(DesignDocument.read(design(after = listOf(o("id" to "i", "type" to "image", "asset" to "a", "mask" to listOf(0, 0, 1))))))
        assertFalse(DesignDocument.read(design(after = listOf(o("id" to "x", "type" to "text", "pin" to "middle"))))!!.list("layers")[1].obj().containsKey("pin"))
        assertNotNull(DesignDocument.read(design(after = listOf(o("id" to "f", "type" to "bind.text", "bind" to "free.today")))))
    }
    @Test fun dstWallTimesMatchSharedContract() {
        assertEquals(Time.iso("2027-11-07T05:30:00Z"), Time.timestamp("2027-11-07", 90.0, "America/New_York"))
        try { Time.timestamp("2027-03-14", 150.0, "America/New_York"); fail("nonexistent wall time must fail") } catch (_: IllegalStateException) { }
    }
}
