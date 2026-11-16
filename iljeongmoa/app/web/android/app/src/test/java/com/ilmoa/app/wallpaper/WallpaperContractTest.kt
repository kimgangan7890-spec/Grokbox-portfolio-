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
    @Test fun dstWallTimesMatchSharedContract() {
        assertEquals(Time.iso("2027-11-07T05:30:00Z"), Time.timestamp("2027-11-07", 90.0, "America/New_York"))
        try { Time.timestamp("2027-03-14", 150.0, "America/New_York"); fail("nonexistent wall time must fail") } catch (_: IllegalStateException) { }
    }
}
