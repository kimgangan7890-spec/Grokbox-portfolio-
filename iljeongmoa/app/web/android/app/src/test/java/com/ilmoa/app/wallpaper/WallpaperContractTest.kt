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
    // SNAP-3 (PRD_v3 12.5·12.7): v2·v3 둘 다 읽고, 출발 필드는 무시하며, 방 약속(eventId null)도 다음 일정이 된다.
    private fun snapshot(version: Int, days: List<Obj>, upcoming: List<Obj>, extra: Obj = emptyMap()): Obj =
        o("schema" to "ilmoa.snapshot", "version" to version, "generatedAt" to "2027-03-04T00:00:00+09:00", "validUntil" to "2027-03-05T00:00:00+09:00",
            "tz" to "Asia/Seoul", "privacy" to "title", "days" to days, "upcoming" to upcoming, "counts" to o("todoOpen" to 0)) + extra
    private val now = Time.iso("2027-03-04T12:00:00+09:00")
    @Test fun v2SnapshotIsReadWithoutDepartureAndTravelBecomesFree() {
        val v2 = snapshot(2, listOf(
            o("date" to "2027-03-04", "segments" to listOf(o("kind" to "free", "from" to 0, "to" to 750), o("kind" to "travel", "from" to 750, "to" to 780, "eventId" to "e1"),
                o("kind" to "event", "from" to 780, "to" to 840, "eventId" to "e1", "title" to "약속", "tight" to true), o("kind" to "free", "from" to 840, "to" to 1440))),
            o("date" to "2027-03-05", "segments" to emptyList<Any?>())),
            listOf(o("eventId" to "e1", "date" to "2027-03-04", "title" to "약속", "start" to 780, "end" to 840, "allDay" to false,
                "travelMin" to 30, "bufferMin" to 0, "prepMin" to 0, "leaveAt" to 750, "prepAt" to null, "travelQuality" to "manual")), o("meeting" to null))
        val r = SnapshotReader.read(v2, now, "Asia/Seoul")
        assertEquals("normal", r.s("status")); assertFalse(r.containsKey("departure"))
        val segs = r["snapshot"].obj().list("days")[0].obj().list("segments").map { it.obj() }
        assertEquals(listOf("free", "event", "free"), segs.map { it.s("kind") }); assertEquals(780.0, segs[0].n("to"), 0.0); assertFalse(segs[1].containsKey("tight"))
        assertEquals("e1", r["next"].obj()["nextEventId"])
        val design = design(after = listOf(o("id" to "leave", "type" to "bind.text", "bind" to "leave.countdown", "x" to 500, "y" to 900, "w" to 800, "h" to 120, "style" to o("size" to 48))))
        val plan = RenderPlan.create(o("design" to design, "snapshot" to v2, "now" to "2027-03-04T12:30:00+09:00", "tz" to "Asia/Seoul", "width" to 1000, "height" to 2000))
        assertEquals("normal", plan.s("snapshotStatus"))
        assertTrue(plan.list("commands").map { it.obj() }.first { it.s("id") == "leave" }.list("items").isEmpty())
    }
    @Test fun v3RoomMeetupWithoutEventIdIsNextAndDepartureFieldsAreIgnored() {
        val v3 = snapshot(3, listOf(
            o("date" to "2027-03-04", "segments" to listOf(o("kind" to "free", "from" to 0, "to" to 840), o("kind" to "event", "from" to 840, "to" to 930, "meetup" to true, "title" to "모임", "source" to "room"), o("kind" to "free", "from" to 930, "to" to 1440))),
            o("date" to "2027-03-05", "segments" to emptyList<Any?>())),
            listOf(o("eventId" to null, "date" to "2027-03-04", "title" to "모임", "start" to 840, "end" to 930, "allDay" to false, "source" to "room", "kind" to "meetup", "meetupId" to "m_1",
                "leaveAt" to "not-a-minute")))
        val r = SnapshotReader.read(v3, now, "Asia/Seoul")
        assertEquals("normal", r.s("status")); assertEquals("meetup:m_1", r["next"].obj()["nextEventId"])
        val design = design(after = listOf(o("id" to "title", "type" to "bind.text", "bind" to "next.title", "x" to 500, "y" to 900, "w" to 800, "h" to 120, "style" to o("size" to 48))))
        val plan = RenderPlan.create(o("design" to design, "snapshot" to v3, "now" to now, "tz" to "Asia/Seoul", "width" to 1000, "height" to 2000))
        assertEquals("모임", plan.list("commands").map { it.obj() }.first { it.s("id") == "title" }.list("items")[0].obj().s("text"))
        // eventId도 meetupId도 없는 행·v1 파일은 깨진 파일이다.
        assertEquals("broken", SnapshotReader.read(v3 + ("upcoming" to listOf(o("eventId" to null, "date" to "2027-03-04", "start" to 840, "end" to 930, "allDay" to false))), now, "Asia/Seoul").s("status"))
        assertEquals("broken", SnapshotReader.read(v3 + ("version" to 1), now, "Asia/Seoul").s("status"))
    }
    @Test fun futureRowsMatchesReadNext() {
        fun row(id: String?, start: Int, allDay: Boolean = false, extra: Obj = emptyMap()) =
            o("eventId" to id, "date" to "2027-03-04", "title" to "t", "start" to start, "end" to start + 30, "allDay" to allDay) + extra
        val v3 = snapshot(3, listOf(o("date" to "2027-03-04", "segments" to listOf(o("kind" to "free", "from" to 0, "to" to 1440))), o("date" to "2027-03-05", "segments" to emptyList<Any?>())),
            listOf(row("past", 600), row("allday", 0, allDay = true), row("b", 840), row(null, 840, extra = o("kind" to "meetup", "meetupId" to "m_1")), row("c", 900)))
        val rows = SnapshotReader.futureRows(v3, now, "Asia/Seoul")
        assertEquals(listOf("b", "meetup:m_1", "c"), rows.map { it["key"] })
        assertTrue(rows.none { it["key"] == "past" || it["key"] == "allday" })
        val r = SnapshotReader.read(v3, now, "Asia/Seoul")
        assertEquals(rows.first()["key"], r["next"].obj()["nextEventId"])
        assertEquals(rows.first()["startAt"], r["next"].obj()["nextStartAt"])
    }
    @Test fun dstWallTimesMatchSharedContract() {
        assertEquals(Time.iso("2027-11-07T05:30:00Z"), Time.timestamp("2027-11-07", 90.0, "America/New_York"))
        try { Time.timestamp("2027-03-14", 150.0, "America/New_York"); fail("nonexistent wall time must fail") } catch (_: IllegalStateException) { }
    }
}
